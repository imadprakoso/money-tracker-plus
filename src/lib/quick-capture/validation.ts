import { z } from "zod";
import { toLocalDate } from "@/domain/dates";

export const QUICK_CAPTURE_TYPES = ["expense", "income", "transfer"] as const;
export type QuickCaptureType = (typeof QUICK_CAPTURE_TYPES)[number];

export const QUICK_CAPTURE_ENTRY_TYPES = [
  "expense",
  "income",
  "transfer",
  "receipt",
] as const;
export type QuickCaptureEntryType = (typeof QUICK_CAPTURE_ENTRY_TYPES)[number];

export function parseQuickCaptureType(
  raw: string | null | undefined
): QuickCaptureType | null {
  if (!raw || typeof raw !== "string") return null;
  const normalized = raw.trim().toLowerCase();
  if (
    normalized === "expense" ||
    normalized === "income" ||
    normalized === "transfer"
  ) {
    return normalized;
  }
  return null;
}

export function parseQuickCaptureEntryType(
  raw: string | null | undefined
): QuickCaptureEntryType | null {
  if (!raw || typeof raw !== "string") return null;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "receipt") return "receipt";
  return parseQuickCaptureType(normalized);
}

export const QuickCaptureRequestSchema = z
  .object({
    type: z.enum(QUICK_CAPTURE_TYPES),
    account_id: z.string().uuid(),
    destination_account_id: z.string().uuid().nullable().optional(),
    category_id: z.string().uuid().nullable().optional(),
    amount_minor: z.number().int().positive(),
    currency: z.enum(["IDR", "USD", "SGD", "JPY"]).default("IDR"),
    local_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .default(() => toLocalDate(new Date())),
    occurred_at: z.string().optional(),
    description: z.string().max(240).default(""),
    idempotency_key: z.string().trim().min(8).max(120),
    expected_owner_id: z.string().uuid().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.type === "transfer") {
      if (!data.destination_account_id) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["destination_account_id"],
          message: "Transfer wajib memilih akun tujuan.",
        });
      } else if (data.destination_account_id === data.account_id) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["destination_account_id"],
          message: "Akun tujuan harus berbeda dari akun asal.",
        });
      }
    }
  });

export type QuickCaptureRequest = z.infer<typeof QuickCaptureRequestSchema>;

export function createQuickCaptureIdempotencyKey(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return `qc_${crypto.randomUUID()}`;
  }
  return `qc_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Deterministic fingerprint for a Quick Capture submission payload so retrying
 * an uncertain submission reuses the same idempotency_key while changing any
 * field produces a genuinely new operation identity.
 */
export function buildQuickCaptureFingerprint(payload: {
  type: QuickCaptureType;
  account_id: string;
  destination_account_id?: string | null;
  category_id?: string | null;
  amount_minor: number;
  currency: string;
  local_date: string;
  occurred_at?: string;
  description: string;
}): string {
  return JSON.stringify([
    payload.type,
    payload.account_id,
    payload.type === "transfer" ? payload.destination_account_id ?? null : null,
    payload.type === "transfer" ? null : payload.category_id ?? null,
    payload.amount_minor,
    payload.currency,
    payload.local_date,
    payload.occurred_at ?? "",
    payload.description.trim(),
  ]);
}

export interface CanonicalQuickCapturePayload {
  type: string;
  account_id: string;
  destination_account_id?: string | null;
  category_id?: string | null;
  amount_minor: number;
  currency: string;
  local_date: string;
  description?: string | null;
}

/**
 * Compares the canonical financial fields of an existing server transaction
 * against an incoming Quick Capture request sharing the same idempotency_key.
 */
export function isSameQuickCapturePayload(
  existing: CanonicalQuickCapturePayload,
  incoming: CanonicalQuickCapturePayload
): boolean {
  const existingType = existing.type;
  const incomingType = incoming.type;
  if (existingType !== incomingType) return false;
  if (existing.account_id !== incoming.account_id) return false;
  if (existing.amount_minor !== incoming.amount_minor) return false;
  if (existing.currency !== incoming.currency) return false;
  if (existing.local_date !== incoming.local_date) return false;
  if ((existing.description ?? "").trim() !== (incoming.description ?? "").trim()) {
    return false;
  }
  if (incomingType === "transfer") {
    return (
      (existing.destination_account_id ?? null) ===
      (incoming.destination_account_id ?? null)
    );
  }
  return (existing.category_id ?? null) === (incoming.category_id ?? null);
}
