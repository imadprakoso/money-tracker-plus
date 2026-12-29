import { NextRequest, NextResponse } from "next/server";
import { requireSessionUser } from "@/lib/auth";
import { AiUnavailableError, ConfigurationError } from "@/lib/config";
import { getRepository } from "@/lib/data";
import { getAiProviderForUser } from "@/lib/ai";
import {
  FEATURE_AI_RECEIPT_SCAN,
  requireFeatureEntitlement,
} from "@/lib/entitlements";
import { isAllowedProvider, isReceiptMimeSupported } from "@/lib/ai/registry";
import { AiCapabilityUnsupportedError } from "@/lib/ai/types";
import { enforceServerRateLimit } from "@/lib/rate-limit/server";
import { noStoreJson } from "@/lib/http";
import { validateReceiptFile } from "@/lib/security";
import { isValidIsoDate, resolveIngestedOccurredAt, toLocalDate } from "@/domain/dates";
import type { ReceiptRetentionPolicy } from "@/domain/types";

export async function POST(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  const denied = await requireFeatureEntitlement(
    auth.user.id,
    FEATURE_AI_RECEIPT_SCAN
  );
  if (denied) return denied;

  const repo = await getRepository();
  let ai;
  try {
    ai = await getAiProviderForUser(auth.user.id);
  } catch (err) {
    if (err instanceof AiUnavailableError || err instanceof ConfigurationError) {
      return NextResponse.json(
        { code: err.code, error: err.message },
        { status: err.statusCode }
      );
    }
    throw err;
  }

  const rateLimitRes = await enforceServerRateLimit(
    `receipt-up:${auth.user.id}`,
    20,
    60,
    "Terlalu banyak upload struk."
  );
  if (rateLimitRes) return rateLimitRes;

  const form = await req.formData().catch(() => null);
  if (!form) {
    return NextResponse.json({ error: "FormData wajib diisi." }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "File struk tidak ditemukan." }, { status: 400 });
  }

  const retentionRaw = String(form.get("retention_policy") || "keep");
  const retentionPolicy: ReceiptRetentionPolicy =
    retentionRaw === "delete_after_extraction" ||
    retentionRaw === "delete_after_confirm"
      ? retentionRaw
      : "keep";

  const hintText = String(form.get("hint") || "");
  const createDraftParam = String(form.get("create_draft") || "true") !== "false";

  const bytes = new Uint8Array(await file.arrayBuffer());
  const validation = validateReceiptFile({
    mimeType: file.type,
    sizeBytes: file.size,
    bytes,
  });

  if (!validation.valid) {
    const status = validation.code === "file_too_large" ? 413 : 400;
    return NextResponse.json(
      { code: validation.code, error: validation.message },
      { status }
    );
  }

  const [accounts, categories] = await Promise.all([
    repo.listAccounts(auth.user.id, false),
    repo.listCategories(auth.user.id, false),
  ]);

  if (!ai.capabilities.receipt_vision) {
    const receipt = await repo.createReceiptUpload(auth.user.id, {
      mime_type: file.type,
      file_size_bytes: file.size,
      original_filename: file.name || "receipt.jpg",
      retention_policy: retentionPolicy,
      bytes,
      status: "pending",
      extracted_payload: null,
    });

    const signed =
      retentionPolicy !== "delete_after_extraction"
        ? await repo.createSignedReceiptUrl(auth.user.id, receipt.id, 60)
        : null;

    return NextResponse.json(
      {
        receipt: {
          ...receipt,
          storage_path: null,
        },
        signed_url: signed?.signed_url ?? null,
        expires_in_seconds: signed?.expires_in_seconds ?? null,
        extracted: null,
        suggested_account_id: accounts[0]?.id ?? null,
        suggested_category_id: null,
        draft_transaction_id: null,
        warning_code: "receipt_vision_unsupported",
        warning:
          `Model AI aktif (${ai.providerName} · ${ai.modelName}) hanya mendukung pemrosesan teks dan tidak mendukung pembacaan gambar struk langsung. Silakan isi detail transaksi secara manual atau pilih deepseek-flash / Gemini di Pengaturan.`,
      },
      { status: 201 }
    );
  }

  if (
    isAllowedProvider(ai.providerName) &&
    !isReceiptMimeSupported(ai.providerName, ai.modelName, file.type)
  ) {
    const isPdf = file.type.trim().toLowerCase() === "application/pdf";
    return NextResponse.json(
      {
        code: isPdf ? "receipt_pdf_unsupported" : "receipt_mime_unsupported",
        error: isPdf
          ? "DeepSeek receipt vision saat ini hanya mendukung file gambar (JPEG, PNG, WebP) dan belum mendukung PDF. Unggah gambar struk atau gunakan Gemini untuk PDF."
          : "Format file struk tidak didukung oleh model AI aktif.",
      },
      { status: 422 }
    );
  }

  let extracted;
  try {
    extracted = await ai.extractReceipt({
      bytes,
      mimeType: file.type,
      filename: file.name || "receipt.jpg",
      hintText,
      categories,
    });
  } catch (err) {
    if (err instanceof AiCapabilityUnsupportedError) {
      return NextResponse.json(
        { code: err.code, error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { code: "extraction_failed", error: "Ekstraksi struk gagal." },
      { status: 422 }
    );
  }

  const receipt = await repo.createReceiptUpload(auth.user.id, {
    mime_type: file.type,
    file_size_bytes: file.size,
    original_filename: file.name || "receipt.jpg",
    retention_policy: retentionPolicy,
    bytes,
    status: "extracted",
    extracted_payload: extracted,
  });

  await repo.logAiExtractionJob(auth.user.id, {
    provider: ai.providerName,
    model: ai.modelName,
    input_kind: "receipt_image",
    status: extracted.unresolved_fields.length > 0 ? "partial" : "succeeded",
    confidence: extracted.field_confidence.total_minor ?? null,
    output_json: null,
    error_code: null,
  });

  const matchedAccount =
    (extracted.payment_method_hint
      ? accounts.find((a) =>
          a.name.toLowerCase().includes(extracted.payment_method_hint!.toLowerCase())
        )
      : undefined) ?? accounts[0];

  const matchedCategory = extracted.suggested_category_name
    ? categories.find(
        (c) =>
          c.kind === "expense" &&
          c.name.toLowerCase() === extracted.suggested_category_name!.toLowerCase()
      )
    : undefined;

  let createdDraftId: string | null = null;
  if (createDraftParam && matchedAccount && extracted.total_minor) {
    const now = new Date();
    const draftLocalDate =
      extracted.occurred_date && isValidIsoDate(extracted.occurred_date)
        ? extracted.occurred_date
        : toLocalDate(now);
    const draftOccurredAt = resolveIngestedOccurredAt({
      localDate: draftLocalDate,
      extractedTime: extracted.occurred_time,
      now,
    });
    const { transaction } = await repo.createTransaction(auth.user.id, {
      local_date: draftLocalDate,
      occurred_at: draftOccurredAt,
      type: "expense",
      status: "draft",
      account_id: matchedAccount.id,
      amount_minor: extracted.total_minor,
      currency: extracted.currency ?? "IDR",
      category_id: matchedCategory?.id ?? null,
      merchant: extracted.merchant,
      description: extracted.merchant
        ? ""
        : receipt.original_filename || "receipt",
      input_source: "receipt",
      ai_confidence: extracted.field_confidence.total_minor ?? null,
      ai_field_confidence: extracted.field_confidence,
      receipt_id: receipt.id,
    });
    createdDraftId = transaction.id;
  }

  const signed =
    retentionPolicy !== "delete_after_extraction"
      ? await repo.createSignedReceiptUrl(auth.user.id, receipt.id, 60)
      : null;

  return noStoreJson(
    {
      receipt: {
        ...receipt,
        storage_path: null, // Never leak internal bucket path in API response
      },
      signed_url: signed?.signed_url ?? null,
      expires_in_seconds: signed?.expires_in_seconds ?? null,
      extracted,
      suggested_account_id: matchedAccount?.id ?? null,
      suggested_category_id: matchedCategory?.id ?? null,
      draft_transaction_id: createdDraftId,
    },
    { status: 201 }
  );
}
