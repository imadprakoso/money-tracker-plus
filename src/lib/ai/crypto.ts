import crypto from "node:crypto";
import { ConfigurationError, isProduction } from "@/lib/config";

export const AI_KEY_VERSION = 1;

const EPHEMERAL_DEV_KEY_SYMBOL = Symbol.for("mtp.ephemeralAiEncryptionKey");

function decodeKeyMaterial(raw: string): Buffer | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^[0-9a-f]{64}$/i.test(trimmed)) {
    return Buffer.from(trimmed, "hex");
  }
  try {
    const b64 = Buffer.from(trimmed, "base64");
    if (b64.length === 32) {
      return b64;
    }
  } catch {
    // ignore invalid base64
  }
  return null;
}

export function getAiEncryptionKey(env: NodeJS.ProcessEnv = process.env): Buffer {
  const configured = env.AI_CONFIG_ENCRYPTION_KEY;
  if (configured) {
    const parsed = decodeKeyMaterial(configured);
    if (!parsed || parsed.length !== 32) {
      throw new ConfigurationError(
        "Kunci enkripsi AI server tidak valid (harus 32 byte hex atau base64).",
        "AI_ENCRYPTION_KEY_INVALID"
      );
    }
    return parsed;
  }

  if (isProduction(env)) {
    throw new ConfigurationError(
      "Kunci enkripsi server AI belum dikonfigurasi.",
      "AI_ENCRYPTION_KEY_MISSING"
    );
  }

  const g = globalThis as Record<symbol, Buffer | undefined>;
  if (!g[EPHEMERAL_DEV_KEY_SYMBOL]) {
    g[EPHEMERAL_DEV_KEY_SYMBOL] = crypto.randomBytes(32);
  }
  return g[EPHEMERAL_DEV_KEY_SYMBOL]!;
}

export function isAiEncryptionConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  try {
    getAiEncryptionKey(env);
    return true;
  } catch {
    return false;
  }
}

export interface EncryptedSecretPayload {
  encrypted_api_key: string;
  key_iv: string;
  key_auth_tag: string;
  key_version: number;
}

export function encryptAiSecret(
  plaintextApiKey: string,
  env: NodeJS.ProcessEnv = process.env
): EncryptedSecretPayload {
  const trimmed = plaintextApiKey.trim();
  if (trimmed.length < 8) {
    throw new Error("API key terlalu pendek.");
  }
  const key = getAiEncryptionKey(env);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(trimmed, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    encrypted_api_key: ciphertext.toString("base64"),
    key_iv: iv.toString("base64"),
    key_auth_tag: authTag.toString("base64"),
    key_version: AI_KEY_VERSION,
  };
}

export function decryptAiSecret(
  payload: EncryptedSecretPayload,
  env: NodeJS.ProcessEnv = process.env
): string {
  if (payload.key_version !== AI_KEY_VERSION) {
    throw new ConfigurationError("Versi enkripsi kunci AI tidak didukung.", "AI_KEY_VERSION_UNSUPPORTED");
  }
  const key = getAiEncryptionKey(env);
  const iv = Buffer.from(payload.key_iv, "base64");
  const authTag = Buffer.from(payload.key_auth_tag, "base64");
  const ciphertext = Buffer.from(payload.encrypted_api_key, "base64");
  if (iv.length !== 12 || authTag.length !== 16 || ciphertext.length === 0) {
    throw new Error("Payload terenkripsi tidak valid.");
  }
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  return plain;
}

/**
 * Masks an API key down to non-sensitive last 4 characters only (never exposes prefixes).
 */
export function formatKeyHint(rawKey: string): string {
  const trimmed = rawKey.trim();
  const last4 = trimmed.slice(-4);
  return `••••${last4}`;
}

export function redactAiSecrets(text: string): string {
  return text
    .replace(/\bAIza[0-9A-Za-z\-_]{10,}\b/g, "••••")
    .replace(/\bsk-[0-9A-Za-z\-_]{8,}\b/g, "••••")
    .replace(/\bmtp_live_[0-9A-Za-z\-_]+\b/g, "••••");
}
