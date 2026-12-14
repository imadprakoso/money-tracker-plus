// Supabase Edge Function: Apple Shortcut Ingestion Endpoint
// - Authenticates via revocable personal Bearer token (SHA-256 hash in personal_api_tokens)
// - Enforces 5MB file limit, MIME magic bytes, atomic RPC rate limit, and idempotency key deduplication
// - Always creates a 'draft' transaction (never posts directly from AI)

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIMES = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function validateMagicBytes(mime: string, b: Uint8Array): boolean {
  if (mime === "image/jpeg") return b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (mime === "image/png") return b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  if (mime === "image/webp") {
    return (
      b.length >= 12 &&
      b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
      b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50
    );
  }
  if (mime === "application/pdf") return b.length >= 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;
  return false;
}

function jakartaToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function parseIdrQuick(text: string): number | null {
  const m = text.toLowerCase().match(/(\d+(?:[.,]\d+)?)\s*(juta|jt|ribu|rb|k)\b/);
  if (m) {
    const base = Number(m[1].replace(",", "."));
    const mult = m[2].startsWith("j") ? 1_000_000 : 1_000;
    return Math.round(base * mult);
  }
  const plain = text.match(/(?:rp\.?\s*)?(\d{1,3}(?:[.,]\d{3})+|\d{4,})/i);
  if (plain) {
    const clean = Number(plain[1].replace(/[.,]/g, ""));
    return Number.isFinite(clean) && clean > 0 ? clean : null;
  }
  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return Response.json({ code: "method_not_allowed", message: "Use POST" }, { status: 405 });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey =
    Deno.env.get("SHORTCUT_INGEST_SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) {
    return Response.json({ code: "server_misconfigured", message: "Missing Supabase server env" }, { status: 500 });
  }

  const authHeader = req.headers.get("authorization") ?? "";
  const rawToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!rawToken) {
    return Response.json({ code: "authentication_failed", message: "Missing Bearer token" }, { status: 401 });
  }

  const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const tokenHash = await sha256Hex(rawToken);

  const { data: tokenRow, error: tokenErr } = await supabase
    .from("personal_api_tokens")
    .select("id, owner_id, revoked_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (tokenErr || !tokenRow || tokenRow.revoked_at) {
    return Response.json({ code: "authentication_failed", message: "Invalid or revoked token" }, { status: 401 });
  }

  const ownerId = tokenRow.owner_id as string;

  // Atomic DB rate limit: max 30 requests / 60s per owner
  const { data: allowed, error: rlErr } = await supabase.rpc("check_and_increment_rate_limit", {
    p_bucket_key: `shortcut:${ownerId}`,
    p_limit: 30,
    p_window_seconds: 60,
  });

  if (rlErr || allowed !== true) {
    return Response.json({ code: "rate_limited", message: "Too many requests" }, { status: 429 });
  }

  const ALLOWED_MODES = new Set([
    "shortcut_text",
    "shortcut_voice",
    "shortcut_form",
    "shortcut_image",
  ]);
  const contentType = req.headers.get("content-type") ?? "";
  let idempotencyKey = req.headers.get("idempotency-key")?.trim() || null;
  let mode = "shortcut_text";
  let text = "";
  let amountMinor: number | null = null;
  let accountHint = "";
  let destAccountHint = "";
  let categoryHint = "";
  let txType: "income" | "expense" | "transfer" | "adjustment" = "expense";
  let imageBytes: Uint8Array | null = null;
  let imageMime = "";
  let filename = "shortcut-upload";

  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData();
    text = String(form.get("text") ?? "");
    const rawMode = form.get("mode");
    mode = typeof rawMode === "string" && rawMode.length > 0 ? rawMode : "shortcut_image";
    if (!ALLOWED_MODES.has(mode)) {
      return Response.json({ code: "missing_information", message: "Unsupported ingestion mode" }, { status: 400 });
    }
    const rawType = form.get("type");
    if (rawType !== null && rawType !== "") {
      if (rawType !== "income" && rawType !== "expense" && rawType !== "transfer" && rawType !== "adjustment") {
        return Response.json({ code: "missing_information", message: "Unsupported transaction type" }, { status: 400 });
      }
      txType = rawType;
    }
    idempotencyKey = idempotencyKey || (form.get("idempotency_key") ? String(form.get("idempotency_key")) : null);
    accountHint = String(form.get("account") ?? "");
    destAccountHint = String(form.get("destination_account") ?? "");
    categoryHint = String(form.get("category") ?? "");
    const file = form.get("file");
    if (file instanceof File) {
      if (file.size <= 0 || file.size > MAX_BYTES) {
        return Response.json({ code: "file_too_large", message: "Max 5MB" }, { status: 413 });
      }
      if (!ALLOWED_MIMES.has(file.type)) {
        return Response.json({ code: "invalid_file_type", message: "Unsupported file type" }, { status: 400 });
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!validateMagicBytes(file.type, bytes)) {
        return Response.json({ code: "invalid_file_type", message: "File header mismatch" }, { status: 400 });
      }
      imageBytes = bytes;
      imageMime = file.type;
      filename = file.name || "receipt.jpg";
    }
  } else {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return Response.json({ code: "missing_information", message: "Invalid JSON body" }, { status: 400 });
    }
    text = typeof body.text === "string" ? body.text : "";
    if (body.mode !== undefined) {
      if (typeof body.mode !== "string" || !ALLOWED_MODES.has(body.mode)) {
        return Response.json({ code: "missing_information", message: "Unsupported ingestion mode" }, { status: 400 });
      }
      mode = body.mode;
    }
    idempotencyKey = idempotencyKey || (typeof body.idempotency_key === "string" ? body.idempotency_key : null);
    accountHint = typeof body.account === "string" ? body.account : "";
    destAccountHint = typeof body.destination_account === "string" ? body.destination_account : "";
    categoryHint = typeof body.category === "string" ? body.category : "";
    if (typeof body.amount_minor === "number" && Number.isSafeInteger(body.amount_minor) && body.amount_minor > 0) {
      amountMinor = body.amount_minor;
    }
    if (body.type !== undefined) {
      if (body.type === "income" || body.type === "expense" || body.type === "transfer" || body.type === "adjustment") {
        txType = body.type;
      } else {
        return Response.json({ code: "missing_information", message: "Unsupported transaction type" }, { status: 400 });
      }
    }
  }

  if (!idempotencyKey) {
    return Response.json({ code: "missing_information", message: "Idempotency-Key required" }, { status: 400 });
  }

  const { data: existingIdem } = await supabase
    .from("transactions")
    .select("id, status")
    .eq("owner_id", ownerId)
    .eq("idempotency_key", idempotencyKey)
    .is("deleted_at", null)
    .maybeSingle();

  if (existingIdem) {
    return Response.json({
      code: "draft_created",
      duplicate_retry: true,
      transaction_id: existingIdem.id,
      status: existingIdem.status,
    });
  }

  const parsedAmount = amountMinor ?? parseIdrQuick(text);
  if (!parsedAmount) {
    return Response.json({ code: "missing_information", message: "Amount could not be parsed" }, { status: 422 });
  }

  const { data: accounts } = await supabase
    .from("accounts")
    .select("id, name")
    .eq("owner_id", ownerId)
    .eq("is_archived", false);

  if (!accounts || accounts.length === 0) {
    return Response.json({ code: "missing_information", message: "No active accounts found" }, { status: 422 });
  }

  const matchedAccount =
    accounts.find((a) => accountHint && a.name.toLowerCase().includes(accountHint.toLowerCase())) ??
    accounts.find((a) => text && text.toLowerCase().includes(a.name.toLowerCase())) ??
    accounts[0];

  let destAccountId: string | null = null;
  let transferGroupId: string | null = null;
  if (txType === "transfer") {
    const destAcc = accounts.find(
      (a) => destAccountHint && a.name.toLowerCase().includes(destAccountHint.toLowerCase())
    );
    if (!destAcc || destAcc.id === matchedAccount.id) {
      return Response.json(
        { code: "missing_information", message: "Transfer requires a distinct destination account" },
        { status: 422 }
      );
    }
    destAccountId = destAcc.id;
    transferGroupId = crypto.randomUUID();
  }

  const { data: categories } = await supabase
    .from("categories")
    .select("id, name")
    .eq("owner_id", ownerId)
    .eq("is_archived", false);

  const matchedCategory =
    txType === "transfer"
      ? null
      : categories?.find((c) => categoryHint && c.name.toLowerCase().includes(categoryHint.toLowerCase())) ?? null;

  let receiptId: string | null = null;
  if (imageBytes) {
    const ext = imageMime === "image/png" ? "png" : imageMime === "image/webp" ? "webp" : imageMime === "application/pdf" ? "pdf" : "jpg";
    const storagePath = `${ownerId}/${crypto.randomUUID()}.${ext}`;
    const { error: upErr } = await supabase.storage.from("receipts").upload(storagePath, imageBytes, {
      contentType: imageMime,
      upsert: false,
    });
    if (upErr) {
      return Response.json({ code: "extraction_failed", message: "Receipt storage upload failed" }, { status: 500 });
    }
    const { data: rec } = await supabase
      .from("receipt_uploads")
      .insert({
        owner_id: ownerId,
        storage_path: storagePath,
        mime_type: imageMime,
        file_size_bytes: imageBytes.byteLength,
        original_filename: filename,
        retention_policy: "keep",
        status: "extracted",
      })
      .select("id")
      .single();
    receiptId = rec?.id ?? null;
  }

  const now = new Date();
  const { data: inserted, error: txErr } = await supabase
    .from("transactions")
    .insert({
      owner_id: ownerId,
      occurred_at: now.toISOString(),
      local_date: jakartaToday(),
      type: txType,
      status: "draft",
      account_id: matchedAccount.id,
      destination_account_id: destAccountId,
      transfer_group_id: transferGroupId,
      amount_minor: parsedAmount,
      currency: "IDR",
      category_id: matchedCategory?.id ?? null,
      category_name_snapshot: matchedCategory?.name ?? null,
      description: text.slice(0, 200),
      input_source: mode,
      receipt_id: receiptId,
      idempotency_key: idempotencyKey,
    })
    .select("id, status")
    .single();

  // Concurrent race with same Idempotency-Key -> return existing row cleanly
  if (txErr?.code === "23505") {
    const { data: existingRace } = await supabase
      .from("transactions")
      .select("id, status")
      .eq("owner_id", ownerId)
      .eq("idempotency_key", idempotencyKey)
      .is("deleted_at", null)
      .maybeSingle();

    if (existingRace) {
      await supabase.from("personal_api_tokens").update({ last_used_at: now.toISOString() }).eq("id", tokenRow.id);
      return Response.json({
        code: "draft_created",
        duplicate_retry: true,
        transaction_id: existingRace.id,
        status: existingRace.status,
      });
    }
  }

  if (txErr || !inserted) {
    return Response.json({ code: "extraction_failed", message: "Failed to persist draft" }, { status: 500 });
  }

  await supabase.from("personal_api_tokens").update({ last_used_at: now.toISOString() }).eq("id", tokenRow.id);

  return Response.json(
    { code: "draft_created", duplicate_retry: false, transaction_id: inserted.id, status: "draft" },
    { status: 201 }
  );
});
