import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/auth";
import { AiUnavailableError, ConfigurationError } from "@/lib/config";
import { getRepository } from "@/lib/data";
import { getAiProviderForUser } from "@/lib/ai";
import { isAllowedProvider, isReceiptMimeSupported } from "@/lib/ai/registry";
import { AiCapabilityUnsupportedError } from "@/lib/ai/types";
import {
  FEATURE_AI_RECEIPT_SCAN,
  requireFeatureEntitlement,
} from "@/lib/entitlements";
import { enforceServerRateLimit } from "@/lib/rate-limit/server";
import { noStoreJson, verifySameOrigin } from "@/lib/http";
import { validateReceiptFile } from "@/lib/security";
import {
  isValidIsoDate,
  resolveIngestedOccurredAt,
  toLocalDate,
} from "@/domain/dates";

const AccountIdSchema = z.string().uuid();
const IdempotencyKeySchema = z.string().trim().min(8).max(120);

function sniffMimeFromMagicBytes(b: Uint8Array): string | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    b.length >= 4 &&
    b[0] === 0x89 &&
    b[1] === 0x50 &&
    b[2] === 0x4e &&
    b[3] === 0x47
  ) {
    return "image/png";
  }
  if (
    b.length >= 12 &&
    b[0] === 0x52 &&
    b[1] === 0x49 &&
    b[2] === 0x46 &&
    b[3] === 0x46 &&
    b[8] === 0x57 &&
    b[9] === 0x45 &&
    b[10] === 0x42 &&
    b[11] === 0x50
  ) {
    return "image/webp";
  }
  if (
    b.length >= 4 &&
    b[0] === 0x25 &&
    b[1] === 0x50 &&
    b[2] === 0x44 &&
    b[3] === 0x46
  ) {
    return "application/pdf";
  }
  return null;
}

function resolveUploadedMimeType(claimedMime: string, bytes: Uint8Array): string {
  const normalized = claimedMime.split(";")[0].trim().toLowerCase();
  if (normalized === "image/jpg") return "image/jpeg";
  if (!normalized || normalized === "application/octet-stream") {
    return sniffMimeFromMagicBytes(bytes) ?? (normalized || "application/octet-stream");
  }
  return normalized;
}

/**
 * First-party Quick Capture AI Receipt endpoint.
 * - Requires authenticated session + same-origin + active ai_receipt_scan entitlement
 * - Checks entitlement BEFORE rate limiting, image parsing, Gemini call, receipt storage, or draft creation
 * - Checks idempotency BEFORE calling Gemini so retries never incur duplicate extraction costs
 * - Enforces explicit account_id precedence over AI payment_method_hint (PR #31 rule)
 * - Always creates a reviewable pending draft (never posts directly)
 */
export async function POST(req: NextRequest) {
  if (!verifySameOrigin(req)) {
    return noStoreJson(
      { code: "forbidden_origin", error: "Asal permintaan tidak diizinkan." },
      { status: 403 }
    );
  }

  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  const denied = await requireFeatureEntitlement(
    auth.user.id,
    FEATURE_AI_RECEIPT_SCAN
  );
  if (denied) return denied;

  const rateLimitRes = await enforceServerRateLimit(
    `qc-receipt:${auth.user.id}`,
    15,
    60,
    "Terlalu banyak pemindaian struk. Tunggu sebentar."
  );
  if (rateLimitRes) return rateLimitRes;

  const form = await req.formData().catch(() => null);
  if (!form) {
    return noStoreJson(
      { code: "invalid_payload", error: "FormData wajib diisi." },
      { status: 400 }
    );
  }

  const rawFile = form.get("file");
  if (!(rawFile instanceof File) || rawFile.size <= 0) {
    return noStoreJson(
      { code: "file_required", error: "Foto atau file struk wajib dipilih." },
      { status: 400 }
    );
  }

  const accountParsed = AccountIdSchema.safeParse(
    String(form.get("account_id") ?? "").trim()
  );
  if (!accountParsed.success) {
    return noStoreJson(
      {
        code: "invalid_account",
        error: "Pilih akun pembayaran terlebih dahulu.",
      },
      { status: 400 }
    );
  }

  const idempotencyParsed = IdempotencyKeySchema.safeParse(
    String(form.get("idempotency_key") ?? "").trim()
  );
  if (!idempotencyParsed.success) {
    return noStoreJson(
      {
        code: "invalid_idempotency_key",
        error: "Kunci idempotensi tidak valid.",
      },
      { status: 400 }
    );
  }

  const note = String(form.get("note") ?? "").trim().slice(0, 240);
  const accountId = accountParsed.data;
  const idempotencyKey = idempotencyParsed.data;

  const repo = await getRepository();

  const [selectedAccount, profile, categories] = await Promise.all([
    repo.getAccount(auth.user.id, accountId),
    repo.getProfile(auth.user.id),
    repo.listCategories(auth.user.id, false),
  ]);

  if (!selectedAccount) {
    return noStoreJson(
      {
        code: "invalid_account",
        error: "Akun tidak ditemukan atau tidak dapat diakses.",
      },
      { status: 400 }
    );
  }
  if (selectedAccount.is_archived) {
    return noStoreJson(
      {
        code: "archived_account",
        error: "Akun yang diarsipkan tidak dapat digunakan.",
      },
      { status: 400 }
    );
  }
  if (
    profile?.default_currency &&
    selectedAccount.currency !== profile.default_currency
  ) {
    return noStoreJson(
      {
        code: "currency_mismatch",
        error: "Akun tidak sesuai dengan buku mata uang aktif.",
      },
      { status: 400 }
    );
  }

  // Check idempotency BEFORE calling Gemini to prevent duplicate expensive extractions & drafts
  const existing = await repo.findTransactionByIdempotency(
    auth.user.id,
    idempotencyKey
  );
  if (existing) {
    const existingCat = existing.category_id
      ? categories.find((c) => c.id === existing.category_id)
      : null;
    return noStoreJson(
      {
        transaction: existing,
        deduplicated: true,
        receipt_id: existing.receipt_id,
        account_name: selectedAccount.name,
        category_name: existingCat?.name ?? null,
        merchant: existing.merchant ?? null,
        local_date: existing.local_date,
        amount_minor: existing.amount_minor,
        currency: existing.currency,
      },
      { status: 200 }
    );
  }

  const bytes = new Uint8Array(await rawFile.arrayBuffer());
  const effectiveMime = resolveUploadedMimeType(rawFile.type, bytes);
  const validation = validateReceiptFile({
    mimeType: effectiveMime,
    sizeBytes: rawFile.size,
    bytes,
  });

  if (!validation.valid) {
    const status = validation.code === "file_too_large" ? 413 : 400;
    return noStoreJson(
      { code: validation.code, error: validation.message },
      { status }
    );
  }

  let ai;
  try {
    ai = await getAiProviderForUser(auth.user.id);
  } catch (err) {
    if (err instanceof AiUnavailableError || err instanceof ConfigurationError) {
      return noStoreJson(
        { code: err.code, error: err.message },
        { status: err.statusCode }
      );
    }
    throw err;
  }

  if (!ai.capabilities.receipt_vision) {
    return noStoreJson(
      {
        code: "receipt_vision_unsupported",
        error:
          "Model AI aktif tidak mendukung pembacaan gambar struk. Pilih Gemini atau model vision di Pengaturan.",
      },
      { status: 422 }
    );
  }

  if (
    isAllowedProvider(ai.providerName) &&
    !isReceiptMimeSupported(ai.providerName, ai.modelName, effectiveMime)
  ) {
    const isPdf = effectiveMime === "application/pdf";
    return noStoreJson(
      {
        code: isPdf ? "receipt_pdf_unsupported" : "receipt_mime_unsupported",
        error: isPdf
          ? "Model AI aktif hanya mendukung file gambar (JPEG, PNG, WebP) dan belum mendukung PDF. Unggah gambar struk atau gunakan Gemini untuk PDF."
          : "Format file struk tidak didukung oleh model AI aktif.",
      },
      { status: 422 }
    );
  }

  let extracted;
  try {
    extracted = await ai.extractReceipt({
      bytes,
      mimeType: effectiveMime,
      filename: rawFile.name || "receipt.jpg",
      hintText: note,
      categories,
    });
  } catch (err) {
    if (err instanceof AiCapabilityUnsupportedError) {
      return noStoreJson(
        { code: err.code, error: err.message },
        { status: err.statusCode }
      );
    }
    return noStoreJson(
      {
        code: "extraction_failed",
        error: "Gagal mengekstrak detail struk. Pastikan foto jelas dan coba lagi.",
      },
      { status: 422 }
    );
  }

  if (
    typeof extracted.total_minor !== "number" ||
    !Number.isSafeInteger(extracted.total_minor) ||
    extracted.total_minor <= 0
  ) {
    return noStoreJson(
      {
        code: "unreadable_receipt",
        error:
          "Nominal pada struk tidak dapat terbaca. Coba foto ulang yang lebih jelas.",
      },
      { status: 422 }
    );
  }

  // PR #31 rule: explicit user-selected account_id ALWAYS wins over AI payment_method_hint
  const matchedCategory = extracted.suggested_category_name
    ? categories.find(
        (c) =>
          c.kind === "expense" &&
          c.name.toLowerCase() === extracted.suggested_category_name!.toLowerCase()
      ) ?? null
    : null;

  const receipt = await repo.createReceiptUpload(auth.user.id, {
    mime_type: effectiveMime,
    file_size_bytes: rawFile.size,
    original_filename: rawFile.name || "receipt.jpg",
    retention_policy: "keep",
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

  const { transaction, deduplicated } = await repo.createTransaction(
    auth.user.id,
    {
      local_date: draftLocalDate,
      occurred_at: draftOccurredAt,
      type: "expense",
      status: "draft",
      account_id: selectedAccount.id,
      amount_minor: extracted.total_minor,
      currency: selectedAccount.currency,
      category_id: matchedCategory?.id ?? null,
      merchant: extracted.merchant,
      description: note || (extracted.merchant ? "" : "Struk"),
      notes: "",
      input_source: "receipt",
      ai_confidence: extracted.field_confidence.total_minor ?? null,
      ai_field_confidence: extracted.field_confidence,
      receipt_id: receipt.id,
      idempotency_key: idempotencyKey,
    }
  );

  return noStoreJson(
    {
      transaction,
      deduplicated,
      receipt_id: receipt.id,
      account_name: selectedAccount.name,
      category_name: matchedCategory?.name ?? null,
      merchant: extracted.merchant ?? null,
      local_date: transaction.local_date,
      amount_minor: transaction.amount_minor,
      currency: transaction.currency,
    },
    { status: deduplicated ? 200 : 201 }
  );
}
