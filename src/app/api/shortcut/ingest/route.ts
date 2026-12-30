import { NextRequest, NextResponse } from "next/server";
import { getServiceRepository } from "@/lib/data";
import { getAiProviderForUser } from "@/lib/ai";
import {
  FEATURE_AI_RECEIPT_SCAN,
  requireFeatureEntitlement,
} from "@/lib/entitlements";
import {
  ACCOUNT_STATUS_UNAVAILABLE_CODE,
  ACCOUNT_SUSPENDED_CODE,
  lookupUserAccountControl,
} from "@/lib/admin/auth";
import { isAllowedProvider, isReceiptMimeSupported } from "@/lib/ai/registry";
import { AiCapabilityUnsupportedError } from "@/lib/ai/types";
import { AiUnavailableError, ConfigurationError } from "@/lib/config";
import { hashToken, MAX_RECEIPT_SIZE_BYTES, validateReceiptFile } from "@/lib/security";
import { parseIdrAmount } from "@/domain/money";
import {
  DEFAULT_TIMEZONE,
  isValidExplicitIsoTimestamp,
  isValidIsoDate,
  resolveIngestedOccurredAt,
  toLocalDate,
} from "@/domain/dates";
import { detectPossibleDuplicate } from "@/domain/ledger";
import { resolveShortcutReferences } from "@/lib/shortcuts/options";
import type { InputSource, ReceiptExtractionPayload, TransactionType } from "@/domain/types";

const MAX_MULTIPART_BODY_BYTES = MAX_RECEIPT_SIZE_BYTES + 256 * 1024;
const MULTIPART_BOUNDARY_RE = /^[A-Za-z0-9'()+_,\-./:=?]{1,70}$/;

function sniffMimeFromMagicBytes(b: Uint8Array): string | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    return "image/jpeg";
  }
  if (b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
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
  if (b.length >= 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) {
    return "application/pdf";
  }
  return null;
}

/**
 * Normalize camera/gallery MIME aliases (image/jpg -> image/jpeg) and only infer
 * from magic bytes when the client omits MIME or sends application/octet-stream.
 * Explicitly claimed mismatched types (e.g. image/png containing JPEG bytes) remain
 * untouched so validateReceiptFile() continues rejecting spoofing.
 */
function resolveUploadedMimeType(claimedMime: string, bytes: Uint8Array): string {
  const normalized = claimedMime.split(";")[0].trim().toLowerCase();
  if (normalized === "image/jpg") return "image/jpeg";
  if (!normalized || normalized === "application/octet-stream") {
    return sniffMimeFromMagicBytes(bytes) ?? (normalized || "application/octet-stream");
  }
  return normalized;
}

/**
 * Detect and parse raw multipart/form-data bytes even if the client accidentally
 * sent a conflicting or missing Content-Type header (common in iOS Shortcuts).
 */
async function tryParseMultipartFallback(
  rawBytes: Uint8Array
): Promise<{ status: "not_multipart" } | { status: "too_large" } | { status: "invalid" } | { status: "ok"; form: FormData }> {
  if (rawBytes.byteLength === 0) return { status: "not_multipart" };
  const headText = new TextDecoder("latin1").decode(rawBytes.subarray(0, Math.min(rawBytes.byteLength, 512)));
  if (!headText.startsWith("--")) return { status: "not_multipart" };
  const lineEnd = headText.indexOf("\n");
  if (lineEnd === -1) return { status: "not_multipart" };
  const boundary = headText.slice(2, lineEnd).replace(/\r$/, "");
  if (!MULTIPART_BOUNDARY_RE.test(boundary)) return { status: "not_multipart" };
  if (!/content-disposition:\s*form-data/i.test(headText)) return { status: "not_multipart" };
  if (rawBytes.byteLength > MAX_MULTIPART_BODY_BYTES) return { status: "too_large" };
  try {
    const form = await new Response(Buffer.from(rawBytes), {
      headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
    }).formData();
    return { status: "ok", form };
  } catch {
    return { status: "invalid" };
  }
}

function normalizeShortcutMode(raw: string, fallback: InputSource): InputSource {
  if (
    raw === "shortcut_text" ||
    raw === "shortcut_voice" ||
    raw === "shortcut_form" ||
    raw === "shortcut_image"
  ) {
    return raw;
  }
  return fallback;
}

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

  const controlLookup = await lookupUserAccountControl(ownerId);
  if (controlLookup.dbError || controlLookup.serviceUnavailable) {
    return NextResponse.json(
      {
        code: ACCOUNT_STATUS_UNAVAILABLE_CODE,
        message: "Account status verification is temporarily unavailable.",
      },
      { status: 503, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }
  if (controlLookup.control.status === "suspended") {
    return NextResponse.json(
      { code: ACCOUNT_SUSPENDED_CODE, message: "Account is suspended." },
      { status: 403, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }

  const allowed = await repo.checkAndIncrementRateLimit(`shortcut:${ownerId}`, 30, 60);
  if (!allowed) {
    return NextResponse.json(
      { code: "rate_limited", message: "Rate limit exceeded." },
      { status: 429 }
    );
  }

  const contentTypeLower = (req.headers.get("content-type") || "").toLowerCase();
  let idempotencyKey = req.headers.get("idempotency-key")?.trim() || null;
  let mode: InputSource = "shortcut_text";
  let text = "";
  let amountHint: number | null = null;
  let accountHint = "";
  let accountIdHint: string | null = null;
  let destAccountHint = "";
  let destAccountIdHint: string | null = null;
  let categoryHint = "";
  let categoryIdHint: string | null = null;
  let explicitType: TransactionType | null = null;
  let localDateHint: string | null = null;
  let occurredAtHint: string | null = null;
  let fileObj: File | null = null;

  interface ParsedTextFields {
    mode: InputSource;
    text: string;
    idempotencyKey: string | null;
    accountHint: string;
    accountIdHint: string | null;
    destAccountHint: string;
    destAccountIdHint: string | null;
    categoryHint: string;
    categoryIdHint: string | null;
    localDateHint: string | null;
    occurredAtHint: string | null;
    explicitType: TransactionType | null;
    amountHint: number | null;
  }

  const parseTextFormFields = (
    getField: (key: string) => string | null,
    defaultMode: InputSource
  ): { error: NextResponse } | { data: ParsedTextFields } => {
    const rawMode = getField("mode") ?? "";
    const rawIdem = getField("idempotency_key")?.trim() || null;
    const rawDate = getField("local_date")?.trim() ?? "";
    const rawOccurredAt = getField("occurred_at")?.trim() ?? "";
    const rawType = getField("type")?.trim() ?? "";
    const rawAmtMinor = getField("amount_minor")?.trim() ?? "";
    const rawAmt = getField("amount")?.trim() ?? "";
    let parsedAmt: number | null = null;
    if (rawAmtMinor) {
      const parsedMinor = Number(rawAmtMinor);
      if (!/^\d+$/.test(rawAmtMinor) || !Number.isSafeInteger(parsedMinor) || parsedMinor <= 0) {
        return {
          error: NextResponse.json(
            { code: "missing_information", message: "amount_minor must be positive integer" },
            { status: 400 }
          ),
        };
      }
      parsedAmt = parsedMinor;
    } else if (rawAmt) {
      parsedAmt = parseIdrAmount(rawAmt);
    }
    return {
      data: {
        text: getField("text") ?? "",
        mode: normalizeShortcutMode(rawMode, defaultMode),
        idempotencyKey: rawIdem,
        accountHint: getField("account") ?? "",
        accountIdHint: getField("account_id")?.trim() || null,
        destAccountHint: getField("destination_account") ?? "",
        destAccountIdHint: getField("destination_account_id")?.trim() || null,
        categoryHint: getField("category") ?? "",
        categoryIdHint: getField("category_id")?.trim() || null,
        localDateHint: /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null,
        occurredAtHint: rawOccurredAt || null,
        explicitType:
          rawType === "income" ||
          rawType === "expense" ||
          rawType === "transfer" ||
          rawType === "adjustment"
            ? rawType
            : null,
        amountHint: parsedAmt,
      },
    };
  };

  const assignParsedFields = (parsed: ParsedTextFields) => {
    text = parsed.text;
    mode = parsed.mode;
    idempotencyKey = idempotencyKey || parsed.idempotencyKey;
    accountHint = parsed.accountHint;
    accountIdHint = parsed.accountIdHint;
    destAccountHint = parsed.destAccountHint;
    destAccountIdHint = parsed.destAccountIdHint;
    categoryHint = parsed.categoryHint;
    categoryIdHint = parsed.categoryIdHint;
    localDateHint = parsed.localDateHint;
    occurredAtHint = parsed.occurredAtHint;
    explicitType = parsed.explicitType;
    amountHint = parsed.amountHint;
  };

  const parseFormData = (
    form: FormData
  ): { error: NextResponse } | { data: ParsedTextFields; file: File | null } => {
    const maybeFile = form.get("file");
    const file = maybeFile instanceof File && maybeFile.size > 0 ? maybeFile : null;
    const getStr = (k: string): string | null => {
      const v = form.get(k);
      return typeof v === "string" ? v : null;
    };
    const res = parseTextFormFields(getStr, "shortcut_image");
    if ("error" in res) return res;
    return { data: res.data, file };
  };

  if (contentTypeLower.includes("multipart/form-data")) {
    const form = await req.formData().catch(() => null);
    if (!form) {
      return NextResponse.json(
        { code: "missing_information", message: "Invalid multipart form." },
        { status: 400 }
      );
    }
    const parsedForm = parseFormData(form);
    if ("error" in parsedForm) return parsedForm.error;
    fileObj = parsedForm.file;
    assignParsedFields(parsedForm.data);
  } else if (contentTypeLower.includes("application/x-www-form-urlencoded")) {
    const rawText = await req.text().catch(() => "");
    const params = new URLSearchParams(rawText);
    const parsedParams = parseTextFormFields((k) => params.get(k), "shortcut_form");
    if ("error" in parsedParams) return parsedParams.error;
    assignParsedFields(parsedParams.data);
    if (parsedParams.data.mode === "shortcut_image") {
      return NextResponse.json(
        {
          code: "missing_information",
          message:
            "Receipt image upload requires multipart/form-data with a binary 'file' field (in Apple Shortcuts, set the 'file' Form field type to File, not Text, and omit manual Content-Type header).",
        },
        { status: 400 }
      );
    }
  } else {
    const rawBytes = new Uint8Array(await req.arrayBuffer().catch(() => new ArrayBuffer(0)));
    const mpFallback = await tryParseMultipartFallback(rawBytes);
    if (mpFallback.status === "too_large") {
      return NextResponse.json(
        { code: "file_too_large", message: "Ukuran file maksimal 5 MB." },
        { status: 413 }
      );
    }
    if (mpFallback.status === "invalid") {
      return NextResponse.json(
        { code: "missing_information", message: "Invalid multipart form." },
        { status: 400 }
      );
    }
    if (mpFallback.status === "ok") {
      const parsedForm = parseFormData(mpFallback.form);
      if ("error" in parsedForm) return parsedForm.error;
      fileObj = parsedForm.file;
      assignParsedFields(parsedForm.data);
    } else {
      let body: Record<string, unknown> | null = null;
      try {
        const textBody = new TextDecoder("utf-8").decode(rawBytes);
        const parsed = JSON.parse(textBody) as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          body = parsed as Record<string, unknown>;
        }
      } catch {
        body = null;
      }
      if (!body) {
        return NextResponse.json(
          { code: "missing_information", message: "Invalid JSON payload." },
          { status: 400 }
        );
      }
      text = typeof body.text === "string" ? body.text : "";
      const rawMode = typeof body.mode === "string" ? body.mode : "shortcut_text";
      mode = normalizeShortcutMode(rawMode, "shortcut_text");
      idempotencyKey =
        idempotencyKey ||
        (typeof body.idempotency_key === "string" ? body.idempotency_key.trim() : null);
      accountHint = typeof body.account === "string" ? body.account : "";
      accountIdHint =
        typeof body.account_id === "string" && body.account_id.trim()
          ? body.account_id.trim()
          : null;
      destAccountHint =
        typeof body.destination_account === "string" ? body.destination_account : "";
      destAccountIdHint =
        typeof body.destination_account_id === "string" && body.destination_account_id.trim()
          ? body.destination_account_id.trim()
          : null;
      categoryHint = typeof body.category === "string" ? body.category : "";
      categoryIdHint =
        typeof body.category_id === "string" && body.category_id.trim()
          ? body.category_id.trim()
          : null;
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
  }

  if (!idempotencyKey) {
    return NextResponse.json(
      { code: "missing_information", message: "Idempotency-Key header or field is required." },
      { status: 400 }
    );
  }

  // Enforce ai_receipt_scan entitlement BEFORE idempotency, image processing, Gemini call, receipt persistence, or draft creation.
  // Manual Apple Shortcut modes (expense/income/transfer without receipt images) remain completely unaffected.
  if (mode === "shortcut_image" || fileObj !== null) {
    const denied = await requireFeatureEntitlement(
      ownerId,
      FEATURE_AI_RECEIPT_SCAN,
      { shortcutFormat: true }
    );
    if (denied) return denied;
  }

  if (mode === "shortcut_image" && !fileObj) {
    return NextResponse.json(
      {
        code: "missing_information",
        message: "Receipt image file is required for shortcut_image mode.",
      },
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

  const [profile, accounts, categories, existingTxs] = await Promise.all([
    repo.getProfile(ownerId),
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
    const effectiveMime = resolveUploadedMimeType(fileObj.type, bytes);
    const validFile = validateReceiptFile({
      mimeType: effectiveMime,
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
      !isReceiptMimeSupported(ai.providerName, ai.modelName, effectiveMime)
    ) {
      const isPdf = effectiveMime === "application/pdf";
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
        mimeType: effectiveMime,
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
      mime_type: effectiveMime,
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
    if (!categoryIdHint && !categoryHint.trim() && extracted.suggested_category_name) {
      categoryHint = extracted.suggested_category_name;
    }
    if (!accountIdHint && !accountHint.trim() && extracted.payment_method_hint) {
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

  const resolvedRefs = resolveShortcutReferences({
    accounts,
    categories,
    activeCurrency: profile?.default_currency ?? null,
    parsedType,
    accountIdHint,
    accountNameHint: accountHint,
    destAccountIdHint,
    destAccountNameHint: destAccountHint,
    categoryIdHint,
    categoryNameHint: categoryHint,
    nlpAccountId: parsedAccountId,
    nlpDestAccountId: parsedDestAccountId,
    nlpCategoryId: parsedCategoryId,
  });

  if (!resolvedRefs.ok) {
    return NextResponse.json(
      { code: resolvedRefs.code, message: resolvedRefs.message },
      { status: resolvedRefs.status }
    );
  }

  const finalAccount = resolvedRefs.account;
  parsedDestAccountId = resolvedRefs.destinationAccountId;
  parsedCategoryId = resolvedRefs.categoryId;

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
      currency: finalAccount.currency,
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
