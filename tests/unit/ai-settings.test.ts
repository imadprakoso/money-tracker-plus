import { spawnSync } from "node:child_process";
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
  getModelCapabilities,
  getProviderDefinition,
  getPublicProviderRegistry,
  isAllowedModel,
  isAllowedProvider,
  isReceiptMimeSupported,
} from "@/lib/ai/registry";
import { AiCapabilityUnsupportedError } from "@/lib/ai/types";
import { ConfigurationError, isDemoAuthEnabled, resolveAiProviderMode } from "@/lib/config";
import {
  buildDeepSeekEvalRequestBody,
  generateSyntheticReceiptBytes,
} from "../../eval/receipt-eval";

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

  it("enforces strict provider & model allowlists and model-specific capabilities", () => {
    expect(isAllowedProvider("gemini")).toBe(true);
    expect(isAllowedProvider("deepseek")).toBe(true);
    expect(isAllowedProvider("openai")).toBe(false);

    expect(isAllowedModel("gemini", "gemini-2.5-flash")).toBe(true);
    expect(isAllowedModel("gemini", "deepseek-chat")).toBe(false);
    expect(isAllowedModel("deepseek", "deepseek-flash")).toBe(true);
    expect(isAllowedModel("deepseek", "deepseek-chat")).toBe(true);
    expect(isAllowedModel("deepseek", "deepseek-reasoner")).toBe(true);
    expect(isAllowedModel("deepseek", "deepseek-v4-flash-vision-exp")).toBe(false);
    expect(isAllowedModel("deepseek", "gpt-4o")).toBe(false);

    expect(getProviderDefinition("deepseek").default_model).toBe("deepseek-flash");
    expect(getModelCapabilities("gemini", "gemini-2.5-flash")).toEqual({
      text: true,
      receipt_vision: true,
    });
    expect(getModelCapabilities("deepseek", "deepseek-flash")).toEqual({
      text: true,
      receipt_vision: true,
    });
    expect(getModelCapabilities("deepseek", "deepseek-chat")).toEqual({
      text: true,
      receipt_vision: false,
    });
    expect(getModelCapabilities("deepseek", "deepseek-reasoner")).toEqual({
      text: true,
      receipt_vision: false,
    });
    expect(getModelCapabilities("deepseek", "unknown-model")).toEqual({
      text: false,
      receipt_vision: false,
    });

    expect(isReceiptMimeSupported("deepseek", "deepseek-flash", "image/jpeg")).toBe(true);
    expect(isReceiptMimeSupported("deepseek", "deepseek-flash", "image/png")).toBe(true);
    expect(isReceiptMimeSupported("deepseek", "deepseek-flash", "image/gif")).toBe(false);
    expect(isReceiptMimeSupported("deepseek", "deepseek-flash", "image/webp")).toBe(true);
    expect(isReceiptMimeSupported("deepseek", "deepseek-flash", "application/pdf")).toBe(false);
    expect(isReceiptMimeSupported("deepseek", "deepseek-chat", "image/png")).toBe(false);
    expect(isReceiptMimeSupported("gemini", "gemini-2.5-flash", "application/pdf")).toBe(true);

    const publicList = getPublicProviderRegistry();
    expect(publicList.length).toBe(2);
    expect(JSON.stringify(publicList)).not.toContain("endpoint_origin");
    const publicDeepSeek = publicList.find((p) => p.id === "deepseek");
    expect(publicDeepSeek?.default_model).toBe("deepseek-flash");
    expect(publicDeepSeek?.capabilities).toEqual({ text: true, receipt_vision: true });
    expect(
      publicDeepSeek?.model_definitions.find((m) => m.id === "deepseek-flash")?.capabilities
    ).toEqual({ text: true, receipt_vision: true });
    expect(
      publicDeepSeek?.model_definitions.find((m) => m.id === "deepseek-flash")
        ?.supported_receipt_mimes
    ).toEqual(["image/jpeg", "image/png", "image/webp"]);
    expect(
      publicDeepSeek?.model_definitions.find((m) => m.id === "deepseek-chat")?.capabilities
    ).toEqual({ text: true, receipt_vision: false });
  });

  it("extracts receipt JSON for app-supported image formats (JPEG, PNG, WebP) with deepseek-flash", async () => {
    const validExtraction = {
      merchant: "Toko Kopi Uji",
      occurred_date: "2026-12-20",
      occurred_time: "09:15",
      total_minor: 45000,
      tax_minor: 4459,
      service_charge_minor: 0,
      discount_minor: 0,
      payment_method_hint: "QRIS",
      currency: "IDR",
      receipt_number: null,
      suggested_category_name: "Coffee & Drinks",
      line_items: [{ name: "Kopi Susu", quantity: 1, amount_minor: 40541 }],
      field_confidence: { merchant: 0.9, total_minor: 0.95, receipt_number: 0.1 },
      unresolved_fields: ["receipt_number"],
    };

    const mimeFixtures: ReadonlyArray<{
      mimeType: "image/jpeg" | "image/png" | "image/webp";
      bytes: Uint8Array;
    }> = [
      { mimeType: "image/jpeg", bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 1]) },
      { mimeType: "image/png", bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
      { mimeType: "image/webp", bytes: new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]) },
    ];
    const apiKey = "sk-deepseek-flash-unit-9999";
    const provider = new DeepSeekAiProvider(apiKey);
    expect(provider.modelName).toBe("deepseek-flash");
    expect(provider.capabilities).toEqual({ text: true, receipt_vision: true });

    for (const { mimeType, bytes: sampleBytes } of mimeFixtures) {
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: JSON.stringify(validExtraction) } }],
          }),
          { status: 200 }
        )
      );

      const result = await provider.extractReceipt({
        bytes: sampleBytes,
        mimeType,
        filename: "struk-uji",
        hintText: "Kopi pagi",
        categories: [
          {
            id: "c1",
            owner_id: "u1",
            name: "Coffee & Drinks",
            kind: "expense",
            parent_id: null,
            icon: "Kopi",
            color: "pine",
            is_archived: false,
            created_at: "",
            updated_at: "",
          },
          {
            id: "c2",
            owner_id: "u1",
            name: "Gaji",
            kind: "income",
            parent_id: null,
            icon: "Gaji",
            color: "primary",
            is_archived: false,
            created_at: "",
            updated_at: "",
          },
        ],
      });

      expect(result.total_minor).toBe(45000);
      expect(result.unresolved_fields).toEqual(["receipt_number"]);
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      const [calledUrl, calledInit] = fetchSpy.mock.calls[0];
      expect(calledUrl).toBe("https://api.deepseek.com/chat/completions");
      expect(calledInit?.method).toBe("POST");
      const reqBody = JSON.parse(String(calledInit?.body)) as {
        model: string;
        response_format: { type: string };
        messages: Array<{ content: Array<{ type: string; text?: string; image_url?: { url: string } }> }>;
      };
      expect(reqBody.model).toBe("deepseek-flash");
      expect(reqBody.response_format).toEqual({ type: "json_object" });
      expect((reqBody as Record<string, unknown>).thinking).toEqual({
        type: "disabled",
      });
      const blocks = reqBody.messages[0].content;
      expect(blocks.map((b) => b.type)).toEqual(["text", "image_url"]);
      expect(blocks[0].text).toMatch(/JSON/);
      expect(blocks[0].text).toContain("Coffee & Drinks");
      expect(blocks[0].text).not.toContain("Gaji");
      expect(blocks[1].image_url?.url.startsWith(`data:${mimeType};base64,`)).toBe(true);
      fetchSpy.mockRestore();
    }
  });

  it("disables thinking mode on all deepseek-flash requests and omits it on legacy deepseek-chat", async () => {
    const flash = new DeepSeekAiProvider("sk-test-deepseek-flash-1111", "deepseek-flash");
    const legacy = new DeepSeekAiProvider("sk-test-deepseek-legacy-2222", "deepseek-chat");

    const connFlashSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [] }), { status: 200 }));
    expect((await flash.testConnection()).ok).toBe(true);
    const connFlashBody = JSON.parse(String(connFlashSpy.mock.calls[0][1]?.body)) as Record<string, unknown>;
    expect(connFlashBody.thinking).toEqual({ type: "disabled" });
    connFlashSpy.mockRestore();

    const nlpFlashSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  type: "expense",
                  amount_minor: 15000,
                  currency: "IDR",
                  local_date: "2026-12-20",
                  account_id: null,
                  account_name: null,
                  destination_account_id: null,
                  destination_account_name: null,
                  category_id: null,
                  category_name: null,
                  merchant: "Kopi",
                  description: "Kopi",
                  field_confidence: {},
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
    await flash.parseNaturalLanguage({ text: "Kopi 15rb", accounts: [], categories: [] });
    const nlpFlashBody = JSON.parse(String(nlpFlashSpy.mock.calls[0][1]?.body)) as Record<string, unknown>;
    expect(nlpFlashBody.thinking).toEqual({ type: "disabled" });
    expect(JSON.stringify(nlpFlashBody.messages)).toMatch(/JSON/);
    nlpFlashSpy.mockRestore();

    const connLegacySpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [] }), { status: 200 }));
    expect((await legacy.testConnection()).ok).toBe(true);
    const connLegacyBody = JSON.parse(String(connLegacySpy.mock.calls[0][1]?.body)) as Record<string, unknown>;
    expect("thinking" in connLegacyBody).toBe(false);
    connLegacySpy.mockRestore();

    const evalBody = buildDeepSeekEvalRequestBody("deepseek-flash", "image/png", "ZmFrZQ==");
    expect(evalBody.thinking).toEqual({ type: "disabled" });
    expect(evalBody.response_format).toEqual({ type: "json_object" });
  });

  it("rejects legacy DeepSeek text-only models, PDFs, and unsupported MIMEs without calling fetch", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const sampleBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);

    const legacyProvider = new DeepSeekAiProvider("sk-test-deepseek-1234", "deepseek-chat");
    expect(legacyProvider.capabilities).toEqual({ text: true, receipt_vision: false });
    await expect(
      legacyProvider.extractReceipt({
        bytes: sampleBytes,
        mimeType: "image/png",
        filename: "struk.png",
        categories: [],
      })
    ).rejects.toMatchObject({
      name: "AiCapabilityUnsupportedError",
      code: "receipt_vision_unsupported",
    });

    const flashProvider = new DeepSeekAiProvider("sk-test-deepseek-1234", "deepseek-flash");
    let pdfErr: Error | null = null;
    try {
      await flashProvider.extractReceipt({
        bytes: sampleBytes,
        mimeType: "application/pdf",
        filename: "struk.pdf",
        categories: [],
      });
    } catch (err) {
      pdfErr = err as Error;
    }
    expect(pdfErr).toMatchObject({ code: "receipt_pdf_unsupported" });
    expect(pdfErr?.message).not.toMatch(/\bgif\b/i);

    const gif89aBytes = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0]);
    let gifErr: Error | null = null;
    try {
      await flashProvider.extractReceipt({
        bytes: gif89aBytes,
        mimeType: "image/gif",
        filename: "struk.gif",
        categories: [],
      });
    } catch (err) {
      gifErr = err as Error;
    }
    expect(gifErr).toBeInstanceOf(AiCapabilityUnsupportedError);
    expect(gifErr).toMatchObject({ code: "receipt_mime_unsupported" });
    expect(gifErr?.message).not.toMatch(/\bgif\b/i);

    await expect(
      flashProvider.extractReceipt({
        bytes: sampleBytes,
        mimeType: "image/svg+xml",
        filename: "struk.svg",
        categories: [],
      })
    ).rejects.toThrow(AiCapabilityUnsupportedError);

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("fails safely on malformed, empty, oversized, schema-invalid, 401/403, 429, timeout, and 5xx DeepSeek vision responses without leaking secrets or image data", async () => {
    const secret = "sk-deepseek-ultra-secret-8888";
    const imageBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
    const imageB64 = Buffer.from(imageBytes).toString("base64");
    const provider = new DeepSeekAiProvider(secret, "deepseek-flash");

    const cases: Array<{ label: string; mock: () => Promise<Response> }> = [
      {
        label: "401",
        mock: async () =>
          new Response(`Unauthorized ${secret} ${imageB64}`, { status: 401 }),
      },
      {
        label: "403",
        mock: async () => new Response(`Forbidden ${secret}`, { status: 403 }),
      },
      {
        label: "429",
        mock: async () => new Response("Rate limited", { status: 429 }),
      },
      {
        label: "503",
        mock: async () => new Response("Service unavailable", { status: 503 }),
      },
      {
        label: "timeout",
        mock: async () => {
          const e = new Error(`Timed out ${secret}`);
          e.name = "TimeoutError";
          throw e;
        },
      },
      {
        label: "empty content",
        mock: async () =>
          new Response(JSON.stringify({ choices: [{ message: { content: "" } }] }), {
            status: 200,
          }),
      },
      {
        label: "malformed json",
        mock: async () =>
          new Response(
            JSON.stringify({ choices: [{ message: { content: "{bad-json" } }] }),
            { status: 200 }
          ),
      },
      {
        label: "oversized response",
        mock: async () =>
          new Response("x".repeat(300 * 1024), {
            status: 200,
            headers: { "content-length": String(300 * 1024) },
          }),
      },
      {
        label: "schema-invalid negative amount",
        mock: async () =>
          new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      merchant: "Toko",
                      occurred_date: "2026-12-20",
                      occurred_time: "10:00",
                      total_minor: -500,
                      tax_minor: 0,
                      service_charge_minor: 0,
                      discount_minor: 0,
                      payment_method_hint: null,
                      currency: "IDR",
                      receipt_number: null,
                      suggested_category_name: null,
                      line_items: [],
                      field_confidence: {},
                      unresolved_fields: [],
                    }),
                  },
                },
              ],
            }),
            { status: 200 }
          ),
      },
    ];

    for (const c of cases) {
      const spy = vi.spyOn(globalThis, "fetch").mockImplementationOnce(c.mock);
      let thrown: Error | null = null;
      try {
        await provider.extractReceipt({
          bytes: imageBytes,
          mimeType: "image/png",
          filename: "uji.png",
          categories: [],
        });
      } catch (err) {
        thrown = err instanceof Error ? err : new Error(String(err));
      }
      expect(thrown, `Expected failure for ${c.label}`).not.toBeNull();
      expect(thrown!.message, `Key leaked for ${c.label}`).not.toContain(secret);
      expect(thrown!.message, `Base64 leaked for ${c.label}`).not.toContain(imageB64);
      spy.mockRestore();
    }
  });

  it("refuses live receipt-eval without required API keys and generates valid synthetic fixture bytes", () => {
    const cleanEnv = { ...process.env };
    delete cleanEnv.DEEPSEEK_API_KEY;
    delete cleanEnv.GEMINI_API_KEY;

    const dsRun = spawnSync("node", ["eval/receipt-eval.ts", "--provider=deepseek"], {
      env: cleanEnv,
      encoding: "utf8",
    });
    expect(dsRun.status).toBe(2);
    expect(dsRun.stderr).toContain("DEEPSEEK_API_KEY");

    const gemRun = spawnSync("node", ["eval/receipt-eval.ts", "--provider=gemini"], {
      env: cleanEnv,
      encoding: "utf8",
    });
    expect(gemRun.status).toBe(2);
    expect(gemRun.stderr).toContain("GEMINI_API_KEY");

    const pngBytes = generateSyntheticReceiptBytes({
      id: "syn-test",
      filename: "test.png",
      mime_type: "image/png",
      hint_text: "Toko Uji 50000",
      receipt_lines: ["TOKO UJI", "TOTAL 50000"],
    });
    expect(Array.from(pngBytes.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);

    const pdfBytes = generateSyntheticReceiptBytes({
      id: "syn-pdf-test",
      filename: "test.pdf",
      mime_type: "application/pdf",
      hint_text: "Toko Uji PDF 92000",
      receipt_lines: ["TOKO UJI PDF", "TOTAL 92000"],
    });
    expect(Buffer.from(pdfBytes.slice(0, 5)).toString("ascii")).toBe("%PDF-");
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
