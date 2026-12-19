import { toLocalDate } from "@/domain/dates";
import type { Account, Category } from "@/domain/types";
import { redactAiSecrets } from "./crypto";
import { isAiConfigTestStubEnabled, isAllowedModel } from "./registry";
import { AiTextParseResultSchema, type AiReceiptExtractionResult, type AiTextParseResult } from "./schemas";
import {
  AiCapabilityUnsupportedError,
  type AiConnectionTestResult,
  type AiExtractionProvider,
} from "./types";

const DEEPSEEK_ENDPOINT = "https://api.deepseek.com/chat/completions";
const MAX_RESPONSE_BYTES = 128 * 1024;

function runStubConnectionCheck(apiKey: string): AiConnectionTestResult {
  const lower = apiKey.toLowerCase();
  if (lower.includes("invalid") || lower.includes("wrong") || lower.includes("salah")) {
    return {
      ok: false,
      status: "invalid",
      error_code: "invalid_key",
      message: "Kunci API DeepSeek ditolak oleh penyedia.",
    };
  }
  if (lower.includes("ratelimit") || lower.includes("429")) {
    return {
      ok: false,
      status: "invalid",
      error_code: "rate_limited",
      message: "Batas permintaan API DeepSeek tercapai. Coba lagi sebentar.",
    };
  }
  if (lower.includes("timeout")) {
    return {
      ok: false,
      status: "invalid",
      error_code: "timeout",
      message: "Koneksi ke DeepSeek habis waktu (timeout).",
    };
  }
  if (lower.includes("unavailable") || lower.includes("503")) {
    return {
      ok: false,
      status: "invalid",
      error_code: "provider_unavailable",
      message: "Layanan DeepSeek sedang tidak tersedia.",
    };
  }
  return {
    ok: true,
    status: "verified",
    message: "Koneksi ke DeepSeek berhasil diverifikasi.",
  };
}

/**
 * Server-only DeepSeek text adapter.
 * DeepSeek supports text parsing only; receipt image vision is explicitly unsupported.
 */
export class DeepSeekAiProvider implements AiExtractionProvider {
  public readonly providerName = "deepseek";
  public readonly modelName: string;
  public readonly capabilities = { text: true, receipt_vision: false } as const;
  private readonly apiKey: string;

  constructor(apiKey: string, modelName = "deepseek-chat") {
    const trimmed = apiKey.trim();
    if (!trimmed) {
      throw new Error("API key is required for DeepSeekAiProvider");
    }
    if (!isAllowedModel("deepseek", modelName)) {
      throw new Error(`Model DeepSeek tidak diizinkan: ${modelName}`);
    }
    this.apiKey = trimmed;
    this.modelName = modelName;
  }

  private async readBoundedText(res: Response): Promise<string> {
    const text = await res.text();
    if (Buffer.byteLength(text, "utf8") > MAX_RESPONSE_BYTES) {
      throw new Error("DeepSeek response exceeded maximum allowed size");
    }
    return text;
  }

  async testConnection(): Promise<AiConnectionTestResult> {
    if (isAiConfigTestStubEnabled()) {
      return runStubConnectionCheck(this.apiKey);
    }

    try {
      const res = await fetch(DEEPSEEK_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.modelName,
          messages: [{ role: "user", content: "Reply with OK" }],
          max_tokens: 8,
          temperature: 0,
        }),
        signal: AbortSignal.timeout(10_000),
      });

      if (res.status === 401 || res.status === 403) {
        return {
          ok: false,
          status: "invalid",
          error_code: "invalid_key",
          message: "Kunci API DeepSeek ditolak oleh penyedia.",
        };
      }
      if (res.status === 429) {
        return {
          ok: false,
          status: "invalid",
          error_code: "rate_limited",
          message: "Batas permintaan API DeepSeek tercapai. Coba lagi sebentar.",
        };
      }
      if (res.status >= 500) {
        return {
          ok: false,
          status: "invalid",
          error_code: "provider_unavailable",
          message: "Layanan DeepSeek sedang tidak tersedia.",
        };
      }
      if (!res.ok) {
        return {
          ok: false,
          status: "invalid",
          error_code: "failed",
          message: `Pengujian koneksi DeepSeek gagal (HTTP ${res.status}).`,
        };
      }

      await this.readBoundedText(res);
      return {
        ok: true,
        status: "verified",
        message: "Koneksi ke DeepSeek berhasil diverifikasi.",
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
          message: "Koneksi ke DeepSeek habis waktu (timeout).",
        };
      }
      return {
        ok: false,
        status: "invalid",
        error_code: "provider_unavailable",
        message: redactAiSecrets("Gagal menghubungi layanan DeepSeek."),
      };
    }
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
      "- Return valid JSON only matching keys: type ('income'|'expense'|'transfer'|'adjustment'), amount_minor, currency ('IDR'), local_date ('YYYY-MM-DD' or null), account_id, account_name, destination_account_id, destination_account_name, category_id, category_name, merchant, description, field_confidence (map 0..1), missing_fields (string[]), warnings (string[]), ambiguous_date (boolean).",
      `Available accounts: ${JSON.stringify(accList)}`,
      `Available categories: ${JSON.stringify(catList)}`,
      `User input: ${JSON.stringify(params.text)}`,
    ].join("\n");

    const res = await fetch(DEEPSEEK_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.modelName,
        messages: [{ role: "user", content: prompt }],
        response_format: { type: "json_object" },
        temperature: 0.1,
        max_tokens: 700,
      }),
      signal: AbortSignal.timeout(12_000),
    });

    if (!res.ok) {
      throw new Error(`DeepSeek API HTTP ${res.status}`);
    }

    const rawBody = await this.readBoundedText(res);
    const payload = JSON.parse(rawBody) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = payload.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error("Empty DeepSeek response");
    }
    const parsedJson = JSON.parse(content);
    return AiTextParseResultSchema.parse(parsedJson);
  }

  async extractReceipt(): Promise<AiReceiptExtractionResult> {
    throw new AiCapabilityUnsupportedError(
      "DeepSeek tidak mendukung pembacaan gambar struk langsung. Gunakan penyedia dengan dukungan vision (seperti Gemini) atau lengkapi transaksi secara manual.",
      "receipt_vision_unsupported"
    );
  }
}
