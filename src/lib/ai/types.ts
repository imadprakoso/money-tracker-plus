import type { Account, Category } from "@/domain/types";
import type { AiReceiptExtractionResult, AiTextParseResult } from "./schemas";

export interface AiExtractionProvider {
  readonly providerName: string;
  readonly modelName: string;

  parseNaturalLanguage(params: {
    text: string;
    accounts: Account[];
    categories: Category[];
  }): Promise<AiTextParseResult>;

  extractReceipt(params: {
    bytes: Uint8Array;
    mimeType: string;
    filename: string;
    hintText?: string;
    categories: Category[];
  }): Promise<AiReceiptExtractionResult>;
}
