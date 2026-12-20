import { toLocalDate } from "@/domain/dates";
import type { Account, Category } from "@/domain/types";
import { readBoundedResponseText } from "./bounded-response";
import { redactAiSecrets } from "./crypto";
import {
  getModelCapabilities,
  getProviderDefinition,
  isAiConfigTestStubEnabled,
  isAllowedModel,
  isReceiptMimeSupported,
  type AiCapabilities,
} from "./registry";
import {
  AiReceiptExtractionSchema,
  AiTextParseResultSchema,
  type AiReceiptExtractionResult,
  type AiTextParseResult,
} from "./schemas";
import {
  AiCapabilityUnsupportedError,
  AiExtractionError,
  type AiConnectionTestResult,
  type AiExtractionProvider,
} from "./types";

const DEEPSEEK_ENDPOINT = "https://api.deepseek.com/chat/completions";
const MAX_RESPONSE_BYTES = 256 * 1024;
const DEEPSEEK_PDF_UNSUPPORTED_MESSAGE =
  "DeepSeek receipt vision saat ini hanya mendukung file gambar (JPEG, PNG, WebP) dan belum mendukung PDF. Unggah gambar struk atau gunakan Gemini untuk PDF.";

function buildDeepSeekChatPayload(
  model: string,
  payload: {
    messages: Array<{ role: string; content: unknown }>;
    temperature: number;
    max_tokens: number;
    response_format?: { type: "json_object" };
  }
): Record<string, unknown> {
  return {
    model,
    ...payload,
    ...(model === "deepseek-flash" ? { thinking: { type: "disabled" } } : {}),
  };
}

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
 * Server-only DeepSeek adapter with model-specific capabilities.
 * - `deepseek-flash`: text + receipt image vision (app-supported: JPEG, PNG, WebP).
 * - Legacy `deepseek-chat` / `deepseek-reasoner`: text only.
 */
export class DeepSeekAiProvider implements AiExtractionProvider {
  public readonly providerName = "deepseek";
  public readonly modelName: string;
  public readonly capabilities: AiCapabilities;
  private readonly apiKey: string;

  constructor(
    apiKey: string,
    modelName = getProviderDefinition("deepseek").default_model
  ) {
    const trimmed = apiKey.trim();
    if (!trimmed) {
      throw new Error("API key is required for DeepSeekAiProvider");
    }
    const normalizedModel = modelName.trim();
    if (!isAllowedModel("deepseek", normalizedModel)) {
      throw new Error(`Model DeepSeek tidak diizinkan: ${normalizedModel}`);
    }
    this.apiKey = trimmed;
    this.modelName = normalizedModel;
    this.capabilities = getModelCapabilities("deepseek", normalizedModel);
  }

  private async readBoundedText(res: Response): Promise<string> {
    return readBoundedResponseText(
      res,
      MAX_RESPONSE_BYTES,
      () =>
        new AiExtractionError(
          "Respons penyedia AI melebihi batas ukuran yang diizinkan.",
          "provider_response_too_large"
        )
    );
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
        body: JSON.stringify(
          buildDeepSeekChatPayload(this.modelName, {
            messages: [{ role: "user", content: "Reply with OK" }],
            max_tokens: 8,
            temperature: 0,
          })
        ),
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
      body: JSON.stringify(
        buildDeepSeekChatPayload(this.modelName, {
          messages: [{ role: "user", content: prompt }],
          response_format: { type: "json_object" },
          temperature: 0.1,
          max_tokens: 700,
        })
      ),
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

  async extractReceipt(params: {
    bytes: Uint8Array;
    mimeType: string;
    filename: string;
    hintText?: string;
    categories: Category[];
  }): Promise<AiReceiptExtractionResult> {
    if (!this.capabilities.receipt_vision) {
      throw new AiCapabilityUnsupportedError(
        `Model DeepSeek aktif (${this.modelName}) hanya mendukung pemrosesan teks dan tidak mendukung pembacaan gambar struk langsung. Pilih deepseek-flash atau Gemini di Pengaturan.`,
        "receipt_vision_unsupported"
      );
    }

    const normalizedMime = params.mimeType.trim().toLowerCase();
    if (!isReceiptMimeSupported("deepseek", this.modelName, normalizedMime)) {
      if (normalizedMime === "application/pdf") {
        throw new AiCapabilityUnsupportedError(
          DEEPSEEK_PDF_UNSUPPORTED_MESSAGE,
          "receipt_pdf_unsupported"
        );
      }
      throw new AiCapabilityUnsupportedError(
        "Format file struk tidak didukung oleh DeepSeek receipt vision di aplikasi ini. Gunakan JPEG, PNG, atau WebP.",
        "receipt_mime_unsupported"
      );
    }

    const catNames = params.categories
      .filter((c) => !c.is_archived && c.kind === "expense")
      .map((c) => c.name);

    const prompt = [
      "Extract structured receipt fields from this image for Money Tracker+.",
      "Rules:",
      "- Amounts in integer IDR minor units (e.g. Rp 45.000 = 45000).",
      "- NEVER fabricate any unreadable or missing value. Return null and include field name in unresolved_fields.",
      "- Return valid JSON only with keys: merchant, occurred_date (YYYY-MM-DD or null), occurred_time (HH:MM or null), total_minor, tax_minor, service_charge_minor, discount_minor, payment_method_hint, currency ('IDR'), receipt_number, suggested_category_name, line_items ([{name, quantity, amount_minor}]), field_confidence ({field: 0..1}), unresolved_fields (string[]).",
      `Allowed category suggestions: ${JSON.stringify(catNames)}`,
      params.hintText ? `User hint: ${params.hintText}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    const base64 = Buffer.from(params.bytes).toString("base64");
    const dataUrl = `data:${normalizedMime};base64,${base64}`;

    let res: Response;
    try {
      res = await fetch(DEEPSEEK_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(
          buildDeepSeekChatPayload(this.modelName, {
            messages: [
              {
                role: "user",
                content: [
                  { type: "text", text: prompt },
                  { type: "image_url", image_url: { url: dataUrl } },
                ],
              },
            ],
            response_format: { type: "json_object" },
            temperature: 0.1,
            max_tokens: 1200,
          })
        ),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (err) {
      const isTimeout =
        err instanceof Error &&
        (err.name === "TimeoutError" || err.name === "AbortError");
      if (isTimeout) {
        throw new AiExtractionError(
          "Koneksi ke DeepSeek habis waktu (timeout).",
          "timeout",
          504
        );
      }
      throw new AiExtractionError(
        "Gagal menghubungi layanan DeepSeek untuk ekstraksi struk.",
        "provider_unavailable",
        502
      );
    }

    if (res.status === 401 || res.status === 403) {
      throw new AiExtractionError(
        "Kunci API DeepSeek ditolak oleh penyedia.",
        "invalid_key",
        422
      );
    }
    if (res.status === 429) {
      throw new AiExtractionError(
        "Batas permintaan API DeepSeek tercapai. Coba lagi sebentar.",
        "rate_limited",
        429
      );
    }
    if (res.status >= 500) {
      throw new AiExtractionError(
        "Layanan DeepSeek sedang tidak tersedia.",
        "provider_unavailable",
        502
      );
    }
    if (!res.ok) {
      throw new AiExtractionError(
        `Ekstraksi struk DeepSeek gagal (HTTP ${res.status}).`,
        "extraction_failed",
        422
      );
    }

    const rawBody = await this.readBoundedText(res);
    let content: string | undefined;
    try {
      const payload = JSON.parse(rawBody) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      content = payload.choices?.[0]?.message?.content;
    } catch {
      throw new AiExtractionError(
        "Respons JSON dari DeepSeek tidak valid.",
        "extraction_failed",
        422
      );
    }

    if (!content || !content.trim()) {
      throw new AiExtractionError(
        "Respons ekstraksi struk dari DeepSeek kosong.",
        "extraction_failed",
        422
      );
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(content);
    } catch {
      throw new AiExtractionError(
        "Hasil ekstraksi struk DeepSeek bukan JSON yang valid.",
        "extraction_failed",
        422
      );
    }

    const validated = AiReceiptExtractionSchema.safeParse(parsedJson);
    if (!validated.success) {
      throw new AiExtractionError(
        "Hasil ekstraksi struk DeepSeek tidak sesuai skema yang diizinkan.",
        "extraction_failed",
        422
      );
    }

    return validated.data;
  }
}
