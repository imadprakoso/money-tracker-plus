import crypto from "node:crypto";
import { getLocalSessionSecret, isProduction } from "./config";
import { getSupabaseSecretKey } from "./supabase/env";

export const MAX_RECEIPT_SIZE_BYTES = 5 * 1024 * 1024; // 5 MiB
export const MAX_SIGNED_URL_TTL_SECONDS = 120;

export const ALLOWED_RECEIPT_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);

export function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}

export function generatePersonalToken(): {
  rawToken: string;
  tokenHash: string;
  tokenPrefix: string;
} {
  const random = crypto.randomBytes(24).toString("base64url");
  const rawToken = `mtp_live_${random}`;
  return {
    rawToken,
    tokenHash: hashToken(rawToken),
    tokenPrefix: rawToken.slice(0, 14),
  };
}

export function hashPassword(password: string, salt?: string): string {
  const actualSalt = salt ?? crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, actualSalt, 32).toString("hex");
  return `${actualSalt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 32).toString("hex");
  return crypto.timingSafeEqual(Buffer.from(hash, "hex"), Buffer.from(candidate, "hex"));
}

const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;

export function signSessionToken(
  payload: { userId: string; email: string },
  ttlMs: number = SESSION_TTL_MS
): string {
  const secret = getLocalSessionSecret();
  const now = Date.now();
  const body = Buffer.from(
    JSON.stringify({
      uid: payload.userId,
      email: payload.email,
      iat: now,
      exp: now + ttlMs,
    }),
    "utf8"
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifySessionToken(
  token: string,
  nowMs: number = Date.now()
): { userId: string; email: string } | null {
  if (isProduction()) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  let secret: string;
  try {
    secret = getLocalSessionSecret();
  } catch {
    return null;
  }
  const expected = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (
      typeof parsed.uid === "string" &&
      typeof parsed.email === "string" &&
      typeof parsed.exp === "number" &&
      nowMs < parsed.exp
    ) {
      return { userId: parsed.uid, email: parsed.email };
    }
    return null;
  } catch {
    return null;
  }
}

function getReceiptSigningKey(): string {
  return getSupabaseSecretKey() || getLocalSessionSecret();
}

export function signReceiptDownloadToken(params: {
  receiptId: string;
  ownerId: string;
  expiresInSeconds?: number;
  nowMs?: number;
}): { token: string; expiresInSeconds: number } {
  const ttl = Math.max(
    1,
    Math.min(MAX_SIGNED_URL_TTL_SECONDS, params.expiresInSeconds ?? 60)
  );
  const nowMs = params.nowMs ?? Date.now();
  const body = Buffer.from(
    JSON.stringify({
      rid: params.receiptId,
      oid: params.ownerId,
      exp: nowMs + ttl * 1000,
    }),
    "utf8"
  ).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getReceiptSigningKey())
    .update(body)
    .digest("base64url");
  return { token: `${body}.${sig}`, expiresInSeconds: ttl };
}

export function verifyReceiptDownloadToken(
  token: string,
  expectedReceiptId: string,
  expectedOwnerId?: string,
  nowMs: number = Date.now()
): { receiptId: string; ownerId: string } | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  let key: string;
  try {
    key = getReceiptSigningKey();
  } catch {
    return null;
  }
  const expected = crypto.createHmac("sha256", key).update(body).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (
      parsed.rid !== expectedReceiptId ||
      typeof parsed.oid !== "string" ||
      typeof parsed.exp !== "number" ||
      nowMs >= parsed.exp
    ) {
      return null;
    }
    if (expectedOwnerId && parsed.oid !== expectedOwnerId) {
      return null;
    }
    return { receiptId: parsed.rid, ownerId: parsed.oid };
  } catch {
    return null;
  }
}

const SENSITIVE_AUDIT_KEYS = new Set([
  "token",
  "raw_token",
  "token_hash",
  "password",
  "password_hash",
  "api_key",
  "encrypted_api_key",
  "key_iv",
  "key_auth_tag",
  "deepseek_api_key",
  "gemini_api_key",
  "secret",
  "bytes",
  "storage_path",
  "extracted_payload",
  "authorization",
]);

function containsSensitiveSecretString(value: string): boolean {
  return (
    value.startsWith("mtp_live_") ||
    /\bAIza[0-9A-Za-z\-_]{20,}\b/.test(value) ||
    /\bsk-[0-9A-Za-z\-_]{16,}\b/.test(value)
  );
}

export function sanitizeAuditMetadata(
  input: Record<string, unknown> | null | undefined
): Record<string, unknown> | null {
  if (!input) return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    if (SENSITIVE_AUDIT_KEYS.has(k.toLowerCase())) continue;
    if (typeof v === "string" && containsSensitiveSecretString(v)) continue;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      out[k] = sanitizeAuditMetadata(v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}

/**
 * Validate receipt file MIME type, size <= 5MB, and magic bytes to prevent spoofing.
 */
export function validateReceiptFile(params: {
  mimeType: string;
  sizeBytes: number;
  bytes: Uint8Array;
}): { valid: true } | { valid: false; code: "file_too_large" | "invalid_file_type"; message: string } {
  if (params.sizeBytes <= 0) {
    return { valid: false, code: "invalid_file_type", message: "Empty file" };
  }
  if (params.sizeBytes > MAX_RECEIPT_SIZE_BYTES) {
    return {
      valid: false,
      code: "file_too_large",
      message: "Ukuran file maksimal 5 MB.",
    };
  }
  if (!ALLOWED_RECEIPT_MIMES.has(params.mimeType)) {
    return {
      valid: false,
      code: "invalid_file_type",
      message: "Format file harus JPEG, PNG, WebP, atau PDF.",
    };
  }

  const b = params.bytes;
  const hasJpegSig = b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  const hasPngSig =
    b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  const hasWebpSig =
    b.length >= 12 &&
    b[0] === 0x52 &&
    b[1] === 0x49 &&
    b[2] === 0x46 &&
    b[3] === 0x46 &&
    b[8] === 0x57 &&
    b[9] === 0x45 &&
    b[10] === 0x42 &&
    b[11] === 0x50;
  const hasPdfSig =
    b.length >= 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;

  const sigMatches =
    (params.mimeType === "image/jpeg" && hasJpegSig) ||
    (params.mimeType === "image/png" && hasPngSig) ||
    (params.mimeType === "image/webp" && hasWebpSig) ||
    (params.mimeType === "application/pdf" && hasPdfSig);

  if (!sigMatches) {
    return {
      valid: false,
      code: "invalid_file_type",
      message: "Header biner file tidak cocok dengan tipe MIME yang diklaim.",
    };
  }

  return { valid: true };
}
