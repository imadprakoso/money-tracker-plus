import { parseIndonesianTransactionText } from "@/domain/nlp-parser";
import { parseIdrAmount } from "@/domain/money";
import { toLocalDate } from "@/domain/dates";
import type { Account, Category } from "@/domain/types";
import {
  AiReceiptExtractionSchema,
  AiTextParseResultSchema,
  type AiReceiptExtractionResult,
  type AiTextParseResult,
} from "./schemas";
import type { AiConnectionTestResult, AiExtractionProvider } from "./types";

/**
 * Deterministic AI provider used for local development and automated tests.
 * Never invents unreadable receipt fields; explicitly marks them null & unresolved.
 */
export class MockAiProvider implements AiExtractionProvider {
  public readonly providerName = "mock";
  public readonly modelName = "deterministic-local-v1";
  public readonly capabilities = { text: true, receipt_vision: true } as const;

  async testConnection(): Promise<AiConnectionTestResult> {
    return {
      ok: true,
      status: "verified",
      message: "Mode uji lokal aktif.",
    };
  }

  async parseNaturalLanguage(params: {
    text: string;
    accounts: Account[];
    categories: Category[];
  }): Promise<AiTextParseResult> {
    const parsed = parseIndonesianTransactionText(
      params.text,
      params.accounts,
      params.categories
    );
    return AiTextParseResultSchema.parse(parsed);
  }

  async extractReceipt(params: {
    bytes: Uint8Array;
    mimeType: string;
    filename: string;
    hintText?: string;
    categories: Category[];
  }): Promise<AiReceiptExtractionResult> {
    const combinedHint = `${params.filename} ${params.hintText ?? ""}`.trim();
    const lower = combinedHint.toLowerCase();

    // Check if caller/test explicitly simulates blurry/unreadable receipt
    const blurry = /\b(blur|unreadable|buram|kosong)\b/i.test(lower);
    if (blurry) {
      return AiReceiptExtractionSchema.parse({
        merchant: null,
        occurred_date: null,
        occurred_time: null,
        total_minor: null,
        tax_minor: null,
        service_charge_minor: null,
        discount_minor: null,
        payment_method_hint: null,
        currency: "IDR",
        receipt_number: null,
        suggested_category_name: null,
        line_items: [],
        field_confidence: { merchant: 0.1, total_minor: 0.1, occurred_date: 0.1 },
        unresolved_fields: ["merchant", "total_minor", "occurred_date", "payment_method_hint"],
      });
    }

    const totalFromHint = parseIdrAmount(combinedHint) ?? 68_500;
    const isCoffee = /\b(kopi|coffee|tuku|starbucks|kopken|fore|point)\b/i.test(lower);
    const merchant = isCoffee
      ? "Toko Kopi Tuku"
      : /\bindomaret\b/i.test(lower)
        ? "Indomaret"
        : "Merchant Struk";
    const suggestedCat = isCoffee
      ? "Coffee & Drinks"
      : /\bindomaret\b/i.test(lower)
        ? "Shopping"
        : "Food & Dining";

    const subtotal = Math.round(totalFromHint / 1.11);
    const tax = totalFromHint - subtotal;

    return AiReceiptExtractionSchema.parse({
      merchant,
      occurred_date: toLocalDate(new Date()),
      occurred_time: "12:30",
      total_minor: totalFromHint,
      tax_minor: tax,
      service_charge_minor: 0,
      discount_minor: 0,
      payment_method_hint: /\bbca\b/i.test(lower) ? "BCA" : null,
      currency: "IDR",
      receipt_number: null,
      suggested_category_name: suggestedCat,
      line_items: [
        {
          name: isCoffee ? "Es Kopi Susu Tetangga" : "Item Struk Utama",
          quantity: 1,
          amount_minor: subtotal,
        },
      ],
      field_confidence: {
        merchant: 0.88,
        occurred_date: 0.84,
        total_minor: 0.91,
        tax_minor: 0.78,
        receipt_number: 0.2,
        payment_method_hint: /\bbca\b/i.test(lower) ? 0.82 : 0.15,
      },
      unresolved_fields: /\bbca\b/i.test(lower)
        ? ["receipt_number"]
        : ["receipt_number", "payment_method_hint"],
    });
  }
}
