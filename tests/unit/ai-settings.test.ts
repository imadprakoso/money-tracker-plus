import crypto from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  decryptAiSecret,
  encryptAiSecret,
  formatKeyHint,
  getAiEncryptionKey,
  redactAiSecrets,
} from "@/lib/ai/crypto";
import { DeepSeekAiProvider } from "@/lib/ai/deepseek-provider";
import {
  getProviderDefinition,
  getPublicProviderRegistry,
  isAllowedModel,
  isAllowedProvider,
} from "@/lib/ai/registry";
import { AiCapabilityUnsupportedError } from "@/lib/ai/types";
import { ConfigurationError, isDemoAuthEnabled, resolveAiProviderMode } from "@/lib/config";

describe("AI Settings Cryptography & Redaction", () => {
  const testHexKey = crypto.randomBytes(32).toString("hex");
  const testEnv = {
    NODE_ENV: "test",
    AI_CONFIG_ENCRYPTION_KEY: testHexKey,
  } as unknown as NodeJS.ProcessEnv;

  it("encrypts and decrypts with AES-256-GCM using distinct random IVs", () => {
    const secret = "AIzaTestKeyForUnitVerificationOnly1234";
    const enc1 = encryptAiSecret(secret, testEnv);
    const enc2 = encryptAiSecret(secret, testEnv);

    expect(enc1.key_iv).not.toBe(enc2.key_iv);
    expect(enc1.encrypted_api_key).not.toBe(enc2.encrypted_api_key);
    expect(enc1.encrypted_api_key).not.toContain("AIza");
    expect(enc1.key_version).toBe(1);

    expect(decryptAiSecret(enc1, testEnv)).toBe(secret);
    expect(decryptAiSecret(enc2, testEnv)).toBe(secret);
  });

  it("fails closed when key, ciphertext, or auth tag is wrong/tampered", () => {
    const secret = "sk-deepseek-unit-test-secret-9876";
    const enc = encryptAiSecret(secret, testEnv);

    const otherEnv = {
      NODE_ENV: "test",
      AI_CONFIG_ENCRYPTION_KEY: crypto.randomBytes(32).toString("hex"),
    } as unknown as NodeJS.ProcessEnv;

    expect(() => decryptAiSecret(enc, otherEnv)).toThrow();

    const tamperedTag = {
      ...enc,
      key_auth_tag: Buffer.alloc(16, 0xaa).toString("base64"),
    };
    expect(() => decryptAiSecret(tamperedTag, testEnv)).toThrow();

    const tamperedCipher = {
      ...enc,
      encrypted_api_key: Buffer.from("tampered-cipher-bytes").toString("base64"),
    };
    expect(() => decryptAiSecret(tamperedCipher, testEnv)).toThrow();
  });

  it("fails closed in production if AI_CONFIG_ENCRYPTION_KEY is missing or malformed", () => {
    expect(() =>
      getAiEncryptionKey({ NODE_ENV: "production" } as unknown as NodeJS.ProcessEnv)
    ).toThrow(ConfigurationError);

    expect(() =>
      getAiEncryptionKey({
        NODE_ENV: "production",
        AI_CONFIG_ENCRYPTION_KEY: "too-short",
      } as unknown as NodeJS.ProcessEnv)
    ).toThrow(ConfigurationError);
  });

  it("masks key hints to last 4 characters only and redacts secret tokens", () => {
    expect(formatKeyHint("AIzaSyFakeKey123456abcd")).toBe("••••abcd");
    expect(formatKeyHint("sk-unit-secret-9876")).toBe("••••9876");
    expect(formatKeyHint("AIzaSyTest")).not.toContain("AIza");

    const redacted = redactAiSecrets(
      "Error calling provider with AIzaSyFakeTokenValue123456 and sk-secret1234567890"
    );
    expect(redacted).not.toContain("AIzaSyFakeTokenValue123456");
    expect(redacted).not.toContain("sk-secret1234567890");
  });
});

describe("AI Provider Allowlist, Capabilities & DeepSeek Adapter", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("enforces strict provider & model allowlists and accurate capabilities", () => {
    expect(isAllowedProvider("gemini")).toBe(true);
    expect(isAllowedProvider("deepseek")).toBe(true);
    expect(isAllowedProvider("openai")).toBe(false);

    expect(isAllowedModel("gemini", "gemini-2.5-flash")).toBe(true);
    expect(isAllowedModel("gemini", "deepseek-chat")).toBe(false);
    expect(isAllowedModel("deepseek", "deepseek-chat")).toBe(true);
    expect(isAllowedModel("deepseek", "gpt-4o")).toBe(false);

    expect(getProviderDefinition("gemini").capabilities.receipt_vision).toBe(true);
    expect(getProviderDefinition("deepseek").capabilities.receipt_vision).toBe(false);
    expect(getProviderDefinition("deepseek").capabilities.text).toBe(true);

    const publicList = getPublicProviderRegistry();
    expect(publicList.length).toBe(2);
    expect(JSON.stringify(publicList)).not.toContain("endpoint_origin");
  });

  it("rejects DeepSeek receipt image extraction cleanly without calling fetch", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const provider = new DeepSeekAiProvider("sk-test-deepseek-1234", "deepseek-chat");

    expect(provider.capabilities).toEqual({ text: true, receipt_vision: false });
    await expect(provider.extractReceipt()).rejects.toThrow(AiCapabilityUnsupportedError);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("maps DeepSeek HTTP errors safely and parses validated JSON text response", async () => {
    const provider = new DeepSeekAiProvider("sk-test-deepseek-secret-4321", "deepseek-chat");

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: "Unauthorized" } }), { status: 401 })
    );
    const badRes = await provider.testConnection();
    expect(badRes.ok).toBe(false);
    expect(badRes.error_code).toBe("invalid_key");
    expect(badRes.message).not.toContain("sk-test-deepseek-secret-4321");

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  type: "expense",
                  amount_minor: 45000,
                  currency: "IDR",
                  local_date: "2026-12-17",
                  account_id: null,
                  account_name: "BCA",
                  destination_account_id: null,
                  destination_account_name: null,
                  category_id: null,
                  category_name: "Kopi",
                  merchant: "Kopi Tuku",
                  description: "Kopi susu",
                  field_confidence: { amount: 0.9 },
                  missing_fields: [],
                  warnings: [],
                  ambiguous_date: false,
                }),
              },
            },
          ],
        }),
        { status: 200 }
      )
    );
    const parsed = await provider.parseNaturalLanguage({
      text: "Beli kopi 45 ribu",
      accounts: [],
      categories: [],
    });
    expect(parsed.amount_minor).toBe(45000);
    expect(parsed.merchant).toBe("Kopi Tuku");
  });

  it("keeps production free of Mock AI fallback and demo auth", () => {
    expect(isDemoAuthEnabled({ NODE_ENV: "production" } as NodeJS.ProcessEnv)).toBe(false);
    expect(() =>
      resolveAiProviderMode({ NODE_ENV: "production", AI_PROVIDER: "mock" } as NodeJS.ProcessEnv)
    ).toThrow();
  });
});
