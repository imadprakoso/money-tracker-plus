import { NextRequest, NextResponse } from "next/server";
import { getServiceRepository } from "@/lib/data";
import { getAiProviderForUser } from "@/lib/ai";
import { isAllowedProvider, isReceiptMimeSupported } from "@/lib/ai/registry";
import { AiCapabilityUnsupportedError } from "@/lib/ai/types";
import { AiUnavailableError, ConfigurationError } from "@/lib/config";
import { hashToken, validateReceiptFile } from "@/lib/security";
import { parseIdrAmount } from "@/domain/money";
import {
  DEFAULT_TIMEZONE,
  isValidExplicitIsoTimestamp,
  isValidIsoDate,
  resolveIngestedOccurredAt,
  toLocalDate,
} from "@/domain/dates";
import { detectPossibleDuplicate } from "@/domain/ledger";
import type { InputSource, ReceiptExtractionPayload, TransactionType } from "@/domain/types";

/**
 * Apple Shortcut secure ingestion endpoint.
 * - Requires revocable Bearer personal token (SHA-256 hash lookup)
 * - Rate limit + atomic idempotency check
 * - Fails closed in production if Supabase or Gemini (when AI needed) is missing
 * - Always creates a reviewable `draft` transaction (never silently posts)
 */
export async function POST(req: NextRequest) {
  let repo;
  try {
    repo = getServiceRepository();
  } catch (err) {
    if (err instanceof ConfigurationError) {
      return NextResponse.json(
        { code: err.code, message: err.message },
        { status: err.statusCode }
      );
    }
    throw err;
  }

  const authHeader = req.headers.get("authorization") || "";
  const rawToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

  if (!rawToken) {
    return NextResponse.json(
      { code: "authentication_failed", message: "Missing Bearer personal token." },
      { status: 401 }
    );
  }

  const verified = await repo.verifyPersonalTokenHash(hashToken(rawToken));
  if (!verified) {
    return NextResponse.json(
      { code: "authentication_failed", message: "Invalid or revoked personal token." },
      { status: 401 }
    );
  }

  const { owner_id: ownerId, token } = verified;

  const allowed = await repo.checkAndIncrementRateLimit(`shortcut:${ownerId}`, 30, 60);
  if (!allowed) {
    return NextResponse.json(
      { code: "rate_limited", message: "Rate limit exceeded." },
      { status: 429 }
    );
  }

  const contentType = req.headers.get("content-type") || "";
  let idempotencyKey = req.headers.get("idempotency-key")?.trim() || null;
  let mode: InputSource = "shortcut_text";
  let text = "";
  let amountHint: number | null = null;
  let accountHint = "";
  let destAccountHint = "";
  let categoryHint = "";
  let explicitType: TransactionType | null = null;
  let localDateHint: string | null = null;
  let occurredAtHint: string | null = null;
  let fileObj: File | null = null;

  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData().catch(() => null);
    if (!form) {
      return NextResponse.json(
        { code: "missing_information", message: "Invalid multipart form." },
        { status: 400 }
      );
    }
    text = String(form.get("text") || "");
    const rawMode = String(form.get("mode") || "shortcut_image");
    mode =
      rawMode === "shortcut_text" ||
      rawMode === "shortcut_voice" ||
      rawMode === "shortcut_form" ||
      rawMode === "shortcut_image"
        ? rawMode
        : "shortcut_image";
    idempotencyKey =
      idempotencyKey || (form.get("idempotency_key") ? String(form.get("idempotency_key")) : null);
    accountHint = String(form.get("account") || "");
    destAccountHint = String(form.get("destination_account") || "");
    categoryHint = String(form.get("category") || "");
    const rawFormDate = form.get("local_date");
    if (typeof rawFormDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(rawFormDate.trim())) {
      localDateHint = rawFormDate.trim();
    }
    const rawFormOccurredAt = form.get("occurred_at");
    if (typeof rawFormOccurredAt === "string" && rawFormOccurredAt.trim()) {
      occurredAtHint = rawFormOccurredAt.trim();
    }
    const maybeFile = form.get("file");
    if (maybeFile instanceof File) {
      fileObj = maybeFile;
    }
  } else {
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { code: "missing_information", message: "Invalid JSON payload." },
        { status: 400 }
      );
    }
    text = typeof body.text === "string" ? body.text : "";
    const rawMode = typeof body.mode === "string" ? body.mode : "shortcut_text";
    mode =
      rawMode === "shortcut_voice" ||
      rawMode === "shortcut_form" ||
      rawMode === "shortcut_image"
        ? rawMode
        : "shortcut_text";
    idempotencyKey =
      idempotencyKey ||
      (typeof body.idempotency_key === "string" ? body.idempotency_key.trim() : null);
    accountHint = typeof body.account === "string" ? body.account : "";
    destAccountHint = typeof body.destination_account === "string" ? body.destination_account : "";
    categoryHint = typeof body.category === "string" ? body.category : "";
    localDateHint =
      typeof body.local_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.local_date)
        ? body.local_date
        : null;
    occurredAtHint =
      typeof body.occurred_at === "string" && body.occurred_at.trim()
        ? body.occurred_at.trim()
        : null;
    if (
      body.type === "income" ||
      body.type === "expense" ||
      body.type === "transfer" ||
      body.type === "adjustment"
    ) {
      explicitType = body.type;
    }
    if (typeof body.amount_minor === "number") {
      if (!Number.isSafeInteger(body.amount_minor) || body.amount_minor <= 0) {
        return NextResponse.json(
          { code: "missing_information", message: "amount_minor must be positive integer" },
          { status: 400 }
        );
      }
      amountHint = body.amount_minor;
    } else if (typeof body.amount === "string" || typeof body.amount === "number") {
      amountHint = parseIdrAmount(body.amount);
    }
  }

  if (!idempotencyKey) {
    return NextResponse.json(
      { code: "missing_information", message: "Idempotency-Key header or field is required." },
      { status: 400 }
    );
  }

  if (localDateHint && !isValidIsoDate(localDateHint)) {
    return NextResponse.json(
      { code: "missing_information", message: "Invalid local_date (expected real YYYY-MM-DD)." },
      { status: 400 }
    );
  }
  if (occurredAtHint) {
    if (!isValidExplicitIsoTimestamp(occurredAtHint)) {
      return NextResponse.json(
        {
          code: "missing_information",
          message: "occurred_at must be a valid ISO-8601 timestamp with explicit offset or Z.",
        },
        { status: 400 }
      );
    }
    const occurredLocalDate = toLocalDate(occurredAtHint, DEFAULT_TIMEZONE);
    if (localDateHint && occurredLocalDate !== localDateHint) {
      return NextResponse.json(
        {
          code: "missing_information",
          message: "occurred_at date in Asia/Jakarta does not match local_date.",
        },
        { status: 400 }
      );
    }
    if (!localDateHint) {
      localDateHint = occurredLocalDate;
    }
  }

  const existing = await repo.findTransactionByIdempotency(ownerId, idempotencyKey);
  if (existing) {
    await repo.touchPersonalToken(token.id);
    return NextResponse.json(
      {
        code: "draft_created",
        duplicate_retry: true,
        transaction_id: existing.id,
        status: existing.status,
      },
      { status: 200 }
    );
  }

  const [accounts, categories, existingTxs] = await Promise.all([
    repo.listAccounts(ownerId, false),
    repo.listCategories(ownerId, false),
    repo.listTransactions(ownerId),
  ]);

  if (accounts.length === 0) {
    return NextResponse.json(
      { code: "missing_information", message: "No active account configured." },
      { status: 422 }
    );
  }

  let receiptId: string | null = null;
  let pendingReceipt: {
    mime_type: string;
    file_size_bytes: number;
    original_filename: string;
    bytes: Uint8Array;
    extracted_payload: ReceiptExtractionPayload;
  } | null = null;
  let parsedAmount = amountHint;
  let parsedDate = localDateHint;
  let parsedTime: string | null = null;
  let parsedType: TransactionType = explicitType ?? "expense";
  let parsedAccountId: string | null = null;
  let parsedDestAccountId: string | null = null;
  let parsedCategoryId: string | null = null;
  let merchant: string | null = null;
  let confidence: number | null = null;
  let fieldConf: Record<string, number> | null = null;

  if (fileObj) {
    const bytes = new Uint8Array(await fileObj.arrayBuffer());
    const validFile = validateReceiptFile({
      mimeType: fileObj.type,
      sizeBytes: fileObj.size,
      bytes,
    });
    if (!validFile.valid) {
      return NextResponse.json(
        {
          code: validFile.code === "file_too_large" ? "file_too_large" : "extraction_failed",
          message: validFile.message,
        },
        { status: validFile.code === "file_too_large" ? 413 : 400 }
      );
    }

    let ai;
    try {
      ai = await getAiProviderForUser(ownerId);
    } catch (err) {
      if (err instanceof AiUnavailableError || err instanceof ConfigurationError) {
        return NextResponse.json(
          { code: err.code, message: err.message },
          { status: err.statusCode }
        );
      }
      throw err;
    }

    if (!ai.capabilities.receipt_vision) {
      return NextResponse.json(
        {
          code: "receipt_vision_unsupported",
          message:
            "Active AI model does not support direct receipt vision extraction.",
        },
        { status: 422 }
      );
    }

    if (
      isAllowedProvider(ai.providerName) &&
      !isReceiptMimeSupported(ai.providerName, ai.modelName, fileObj.type)
    ) {
      const isPdf = fileObj.type.trim().toLowerCase() === "application/pdf";
      return NextResponse.json(
        {
          code: isPdf ? "receipt_pdf_unsupported" : "receipt_mime_unsupported",
          message: isPdf
            ? "DeepSeek receipt vision currently accepts image files only (JPEG, PNG, WebP) and does not support PDF. Upload an image or switch to Gemini."
            : "Unsupported receipt file format for the active AI model.",
        },
        { status: 422 }
      );
    }

    let extracted;
    try {
      extracted = await ai.extractReceipt({
        bytes,
        mimeType: fileObj.type,
        filename: fileObj.name || "shortcut-receipt.jpg",
        hintText: text,
        categories,
      });
    } catch (err) {
      if (err instanceof AiCapabilityUnsupportedError) {
        return NextResponse.json(
          { code: err.code, message: err.message },
          { status: err.statusCode }
        );
      }
      return NextResponse.json(
        { code: "extraction_failed", message: "Receipt extraction failed." },
        { status: 422 }
      );
    }
    pendingReceipt = {
      mime_type: fileObj.type,
      file_size_bytes: fileObj.size,
      original_filename: fileObj.name || "shortcut-receipt.jpg",
      bytes,
      extracted_payload: extracted,
    };
    parsedAmount = parsedAmount ?? extracted.total_minor;
    parsedDate = parsedDate ?? extracted.occurred_date;
    parsedTime = extracted.occurred_time ?? null;
    merchant = extracted.merchant;
    fieldConf = extracted.field_confidence;
    confidence = extracted.field_confidence.total_minor ?? null;
    if (!categoryHint && extracted.suggested_category_name) {
      categoryHint = extracted.suggested_category_name;
    }
    if (!accountHint && extracted.payment_method_hint) {
      accountHint = extracted.payment_method_hint;
    }
  }

  if (text && !parsedAmount) {
    let ai;
    try {
      ai = await getAiProviderForUser(ownerId);
    } catch (err) {
      if (err instanceof AiUnavailableError || err instanceof ConfigurationError) {
        return NextResponse.json(
          { code: err.code, message: err.message },
          { status: err.statusCode }
        );
      }
      throw err;
    }

    let nlp;
    try {
      nlp = await ai.parseNaturalLanguage({ text, accounts, categories });
    } catch {
      return NextResponse.json(
        { code: "extraction_failed", message: "Text parsing failed." },
        { status: 422 }
      );
    }
    parsedAmount = nlp.amount_minor;
    parsedDate = parsedDate ?? nlp.local_date;
    parsedType = explicitType ?? nlp.type;
    parsedAccountId = nlp.account_id;
    parsedDestAccountId = nlp.destination_account_id;
    parsedCategoryId = nlp.category_id;
    fieldConf = nlp.field_confidence;
    confidence = nlp.field_confidence.amount ?? null;
  }

  if (!parsedAmount) {
    return NextResponse.json(
      {
        code: "missing_information",
        message: "Could not determine transaction amount.",
        receipt_id: receiptId,
      },
      { status: 422 }
    );
  }

  if (!parsedAccountId && accountHint) {
    const found = accounts.find((a) =>
      a.name.toLowerCase().includes(accountHint.toLowerCase())
    );
    parsedAccountId = found?.id ?? null;
  }
  const finalAccount = accounts.find((a) => a.id === parsedAccountId) ?? accounts[0];

  if (parsedType === "transfer" && !parsedDestAccountId && destAccountHint) {
    const foundDest = accounts.find((a) =>
      a.name.toLowerCase().includes(destAccountHint.toLowerCase())
    );
    parsedDestAccountId = foundDest?.id ?? null;
  }

  if (
    parsedType === "transfer" &&
    (!parsedDestAccountId || parsedDestAccountId === finalAccount.id)
  ) {
    return NextResponse.json(
      {
        code: "missing_information",
        message: "Transfer requires a distinct destination account.",
      },
      { status: 422 }
    );
  }

  if (!parsedCategoryId && categoryHint && parsedType !== "transfer") {
    const foundCat = categories.find(
      (c) =>
        !c.is_archived &&
        c.name.toLowerCase().includes(categoryHint.toLowerCase())
    );
    parsedCategoryId = foundCat?.id ?? null;
  }

  const now = new Date();
  const finalDate =
    parsedDate && isValidIsoDate(parsedDate) ? parsedDate : toLocalDate(now, DEFAULT_TIMEZONE);
  const finalOccurredAt = resolveIngestedOccurredAt({
    localDate: finalDate,
    explicitOccurredAt: occurredAtHint,
    extractedTime: parsedTime,
    now,
  });
  const dupWarn = detectPossibleDuplicate(
    {
      local_date: finalDate,
      amount_minor: parsedAmount,
      type: parsedType,
      account_id: finalAccount.id,
      merchant,
      description: text,
    },
    existingTxs
  );

  if (pendingReceipt) {
    const receipt = await repo.createReceiptUpload(ownerId, {
      mime_type: pendingReceipt.mime_type,
      file_size_bytes: pendingReceipt.file_size_bytes,
      original_filename: pendingReceipt.original_filename,
      retention_policy: "keep",
      bytes: pendingReceipt.bytes,
      status: "extracted",
      extracted_payload: pendingReceipt.extracted_payload,
    });
    receiptId = receipt.id;
  }

  const { transaction, deduplicated } = await repo.createTransaction(
    ownerId,
    {
      local_date: finalDate,
      occurred_at: finalOccurredAt,
      type: parsedType,
      status: "draft",
      account_id: finalAccount.id,
      destination_account_id: parsedType === "transfer" ? parsedDestAccountId : null,
      amount_minor: parsedAmount,
      currency: "IDR",
      category_id: parsedType === "transfer" ? null : parsedCategoryId,
      merchant,
      description:
        text ||
        (merchant
          ? ""
          : parsedType === "adjustment"
            ? "Apple Shortcut Adjustment"
            : "Apple Shortcut Draft"),
      input_source: mode,
      ai_confidence: confidence,
      ai_field_confidence: fieldConf,
      receipt_id: receiptId,
      idempotency_key: idempotencyKey,
    },
    "apple_shortcut"
  );

  await repo.touchPersonalToken(token.id);

  return NextResponse.json(
    {
      code: dupWarn.duplicate ? "duplicate_suspected" : "draft_created",
      duplicate_retry: deduplicated,
      duplicate_suspected: dupWarn.duplicate,
      warning: dupWarn.reason ?? null,
      transaction_id: transaction.id,
      status: transaction.status,
      amount_minor: transaction.amount_minor,
    },
    { status: deduplicated ? 200 : 201 }
  );
}
