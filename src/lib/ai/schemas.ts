import { z } from "zod";

export const AiTextParseResultSchema = z.object({
  type: z.enum(["income", "expense", "transfer", "adjustment"]),
  amount_minor: z.number().int().positive().nullable(),
  currency: z.enum(["IDR", "USD", "SGD", "JPY"]).default("IDR"),
  local_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  account_id: z.string().nullable(),
  account_name: z.string().nullable(),
  destination_account_id: z.string().nullable(),
  destination_account_name: z.string().nullable(),
  category_id: z.string().nullable(),
  category_name: z.string().nullable(),
  merchant: z.string().nullable(),
  description: z.string().max(240),
  field_confidence: z.record(z.string(), z.number().min(0).max(1)),
  missing_fields: z.array(z.string()),
  warnings: z.array(z.string()),
  ambiguous_date: z.boolean(),
});

export type AiTextParseResult = z.infer<typeof AiTextParseResultSchema>;

export const AiReceiptLineItemSchema = z.object({
  name: z.string().min(1).max(160),
  quantity: z.number().positive().nullable(),
  amount_minor: z.number().int().nonnegative().nullable(),
});

export const AiReceiptExtractionSchema = z.object({
  merchant: z.string().max(160).nullable(),
  occurred_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  occurred_time: z
    .string()
    .regex(/^\d{2}:\d{2}(?::\d{2})?$/)
    .nullable(),
  total_minor: z.number().int().positive().nullable(),
  tax_minor: z.number().int().nonnegative().nullable(),
  service_charge_minor: z.number().int().nonnegative().nullable(),
  discount_minor: z.number().int().nonnegative().nullable(),
  payment_method_hint: z.string().max(80).nullable(),
  currency: z.enum(["IDR", "USD", "SGD", "JPY"]).nullable(),
  receipt_number: z.string().max(80).nullable(),
  suggested_category_name: z.string().max(80).nullable(),
  line_items: z.array(AiReceiptLineItemSchema).default([]),
  field_confidence: z.record(z.string(), z.number().min(0).max(1)),
  unresolved_fields: z.array(z.string()).default([]),
});

export type AiReceiptExtractionResult = z.infer<typeof AiReceiptExtractionSchema>;
