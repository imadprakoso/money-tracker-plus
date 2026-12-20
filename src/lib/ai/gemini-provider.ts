import type { Account, Category } from "@/domain/types";
import { toLocalDate } from "@/domain/dates";
import { redactAiSecrets } from "./crypto";
import {
  getModelCapabilities,
  isAiConfigTestStubEnabled,
  isAllowedModel,
  type AiCapabilities,
} from "./registry";
import {
  AiReceiptExtractionSchema,
  AiTextParseResultSchema,
  type AiReceiptExtractionResult,
  type AiTextParseResult,
} from "./schemas";
import type { AiConnectionTestResult, AiExtractionProvider } from "./types";

const MAX_RESPONSE_BYTES = 256 * 1024;

function runStubConnectionCheck(apiKey: string): AiConnectionTestResult {
  const lower = apiKey.toLowerCase();
  if (lower.includes("invalid") || lower.includes("wrong") || lower.includes("salah")) {
    return {
      ok: false,
      status: "invalid",
      error_code: "invalid_key",
      message: "Kunci API Gemini ditolak oleh penyedia.",
    };
  }
  if (lower.includes("ratelimit") || lower.includes("429")) {
    return {
      ok: false,
      status: "invalid",
      error_code: "rate_limited",
      message: "Batas permintaan API Gemini tercapai. Coba lagi sebentar.",
    };
  }
  if (lower.includes("timeout")) {
    return {
      ok: false,
      status: "invalid",
      error_code: "timeout",
      message: "Koneksi ke Gemini habis waktu (timeout).",
    };
  }
  if (lower.includes("unavailable") || lower.includes("503")) {
    return {
      ok: false,
      status: "invalid",
      error_code: "provider_unavailable",
      message: "Layanan Gemini sedang tidak tersedia.",
    };
  }
  return {
    ok: true,
    status: "verified",
    message: "Koneksi ke Gemini berhasil diverifikasi.",
  };
}

/**
 * Server-only Gemini multimodal extraction provider.
 * Uses structured JSON output, allowlisted models, and strict Zod validation.
 * Never logs raw sensitive user text, API keys, or images.
 */
export class GeminiAiProvider implements AiExtractionProvider {
  public readonly providerName = "gemini";
  public readonly modelName: string;
  public readonly capabilities: AiCapabilities;
  private readonly apiKey: string;

  constructor(apiKey: string, modelName = process.env.GEMINI_MODEL || "gemini-2.5-flash") {
    const trimmed = apiKey.trim();
    if (!trimmed) {
      throw new Error("GEMINI_API_KEY is required for GeminiAiProvider");
    }
    const normalizedModel = modelName.trim();
    if (!isAllowedModel("gemini", normalizedModel)) {
      throw new Error(`Model Gemini tidak diizinkan: ${normalizedModel}`);
    }
    this.apiKey = trimmed;
    this.modelName = normalizedModel;
    this.capabilities = getModelCapabilities("gemini", normalizedModel);
  }

  private endpointUrl(): string {
    return `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      this.modelName
    )}:generateContent`;
  }

  private async readBoundedText(res: Response): Promise<string> {
    const contentLength = Number(res.headers.get("content-length") ?? 0);
    if (Number.isFinite(contentLength) && contentLength > MAX_RESPONSE_BYTES) {
      throw new Error("Gemini response exceeded maximum allowed size");
    }
    const text = await res.text();
    if (Buffer.byteLength(text, "utf8") > MAX_RESPONSE_BYTES) {
      throw new Error("Gemini response exceeded maximum allowed size");
    }
    return text;
  }

  async testConnection(): Promise<AiConnectionTestResult> {
    if (isAiConfigTestStubEnabled()) {
      return runStubConnectionCheck(this.apiKey);
    }

    try {
      const res = await fetch(this.endpointUrl(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": this.apiKey,
        },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: "Reply OK" }] }],
          generationConfig: {
            temperature: 0,
            maxOutputTokens: 8,
          },
        }),
        signal: AbortSignal.timeout(10_000),
      });

      if (res.status === 400 || res.status === 401 || res.status === 403) {
        return {
          ok: false,
          status: "invalid",
          error_code: "invalid_key",
          message: "Kunci API Gemini ditolak oleh penyedia.",
        };
      }
      if (res.status === 429) {
        return {
          ok: false,
          status: "invalid",
          error_code: "rate_limited",
          message: "Batas permintaan API Gemini tercapai. Coba lagi sebentar.",
        };
      }
      if (res.status >= 500) {
        return {
          ok: false,
          status: "invalid",
          error_code: "provider_unavailable",
          message: "Layanan Gemini sedang tidak tersedia.",
        };
      }
      if (!res.ok) {
        return {
          ok: false,
          status: "invalid",
          error_code: "failed",
          message: `Pengujian koneksi Gemini gagal (HTTP ${res.status}).`,
        };
      }

      await this.readBoundedText(res);
      return {
        ok: true,
        status: "verified",
        message: "Koneksi ke Gemini berhasil diverifikasi.",
      };
    } catch (err) {
      const isTimeout =
        err instanceof Error &&
        (err.name === "TimeoutError" || err.name === "AbortError");
      if (isTimeout) {
        return {
          ok: false,
          status: "invalid",
          error_code: "timeout",
          message: "Koneksi ke Gemini habis waktu (timeout).",
        };
      }
      return {
        ok: false,
        status: "invalid",
        error_code: "provider_unavailable",
        message: redactAiSecrets("Gagal menghubungi layanan Gemini."),
      };
    }
  }

  private async callGemini(parts: Array<Record<string, unknown>>): Promise<unknown> {
    const res = await fetch(this.endpointUrl(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": this.apiKey,
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: "application/json",
        },
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      throw new Error(`Gemini API HTTP ${res.status}`);
    }

    const rawBody = await this.readBoundedText(res);
    const payload = JSON.parse(rawBody) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      throw new Error("Empty Gemini response");
    }
    return JSON.parse(rawText);
  }

  async parseNaturalLanguage(params: {
    text: string;
    accounts: Account[];
    categories: Category[];
  }): Promise<AiTextParseResult> {
    const today = toLocalDate(new Date());
    const accList = params.accounts
      .filter((a) => !a.is_archived)
      .map((a) => ({ id: a.id, name: a.name, type: a.type }));
    const catList = params.categories
      .filter((c) => !c.is_archived)
      .map((c) => ({ id: c.id, name: c.name, kind: c.kind }));

    const prompt = [
      "Extract a structured personal finance draft transaction from the Indonesian/English sentence.",
      "Rules:",
      `- Reference date in Asia/Jakarta is ${today}.`,
      "- Store money in integer minor units for IDR (e.g. 45 ribu = 45000, 8 juta = 8000000).",
      "- NEVER invent missing fields. Set unreadable/unknown fields to null and list them in missing_fields.",
      "- Return valid JSON matching keys: type ('income'|'expense'|'transfer'|'adjustment'), amount_minor, currency ('IDR'), local_date ('YYYY-MM-DD' or null), account_id, account_name, destination_account_id, destination_account_name, category_id, category_name, merchant, description, field_confidence (map 0..1), missing_fields (string[]), warnings (string[]), ambiguous_date (boolean).",
      `Available accounts: ${JSON.stringify(accList)}`,
      `Available categories: ${JSON.stringify(catList)}`,
      `User input: ${JSON.stringify(params.text)}`,
    ].join("\n");

    const raw = await this.callGemini([{ text: prompt }]);
    return AiTextParseResultSchema.parse(raw);
  }

  async extractReceipt(params: {
    bytes: Uint8Array;
    mimeType: string;
    filename: string;
    hintText?: string;
    categories: Category[];
  }): Promise<AiReceiptExtractionResult> {
    const catNames = params.categories
      .filter((c) => !c.is_archived && c.kind === "expense")
      .map((c) => c.name);

    const prompt = [
      "Extract structured receipt fields from this image/PDF for Money Tracker+.",
      "Rules:",
      "- Amounts in integer IDR minor units (e.g. Rp 45.000 = 45000).",
      "- NEVER fabricate any unreadable or missing value. Return null and include field name in unresolved_fields.",
      "- Return JSON with keys: merchant, occurred_date (YYYY-MM-DD or null), occurred_time (HH:MM or null), total_minor, tax_minor, service_charge_minor, discount_minor, payment_method_hint, currency ('IDR'), receipt_number, suggested_category_name, line_items ([{name, quantity, amount_minor}]), field_confidence ({field: 0..1}), unresolved_fields (string[]).",
      `Allowed category suggestions: ${JSON.stringify(catNames)}`,
      params.hintText ? `User hint: ${params.hintText}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    const base64 = Buffer.from(params.bytes).toString("base64");
    const raw = await this.callGemini([
      { text: prompt },
      {
        inlineData: {
          mimeType: params.mimeType,
          data: base64,
        },
      },
    ]);

    return AiReceiptExtractionSchema.parse(raw);
  }
}
