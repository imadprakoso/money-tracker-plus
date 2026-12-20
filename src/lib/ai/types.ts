import { DomainError } from "@/domain/errors";
import type { Account, Category } from "@/domain/types";
import type { AiCapabilities } from "./model-catalog";
import type { AiReceiptExtractionResult, AiTextParseResult } from "./schemas";

export type AiConnectionTestErrorCode =
  | "invalid_key"
  | "rate_limited"
  | "provider_unavailable"
  | "timeout"
  | "failed";

export interface AiConnectionTestResult {
  ok: boolean;
  status: "verified" | "invalid";
  message: string;
  error_code?: AiConnectionTestErrorCode;
}

export class AiCapabilityUnsupportedError extends DomainError {
  constructor(
    message = "Model AI aktif hanya mendukung pemrosesan teks dan belum mendukung pembacaan gambar struk.",
    code = "receipt_vision_unsupported"
  ) {
    super(message, 422, code);
  }
}

export class AiExtractionError extends DomainError {
  constructor(
    message = "Ekstraksi struk gagal.",
    code = "extraction_failed",
    statusCode = 422
  ) {
    super(message, statusCode, code);
  }
}

export interface AiExtractionProvider {
  readonly providerName: string;
  readonly modelName: string;
  readonly capabilities: AiCapabilities;

  testConnection(): Promise<AiConnectionTestResult>;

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
