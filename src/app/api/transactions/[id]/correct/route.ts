import { NextRequest } from "next/server";
import { z } from "zod";
import { assertValidUuid } from "@/domain/errors";
import { hasProvenanceFields } from "@/domain/provenance";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { applyNoStoreHeaders, noStoreJson, toErrorResponse } from "@/lib/http";

const CorrectTransactionBodySchema = z
  .object({
    amount_minor: z.number().int().positive().safe().optional(),
    description: z.string().max(240).optional(),
    account_id: z.string().uuid().optional(),
    destination_account_id: z.string().uuid().nullable().optional(),
    category_id: z.string().uuid().nullable().optional(),
    local_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    occurred_at: z.string().min(1).max(64).optional(),
    reason: z.string().max(300).optional(),
    expected_edit_count: z.number().int().min(0).optional(),
    expected_updated_at: z.string().min(1).max(64).optional(),
    idempotency_key: z.string().min(1).max(128).optional(),
  })
  .strict();

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSessionUser();
  if ("response" in auth) return applyNoStoreHeaders(auth.response);

  try {
    const { id } = await context.params;
    const validId = assertValidUuid(id, "transaction_id");
    const rawBody = await req.json().catch(() => null);

    if (hasProvenanceFields(rawBody)) {
      return noStoreJson(
        { error: "Metadata provenance impor hanya dapat ditulis melalui jalur migrasi server." },
        { status: 400 }
      );
    }

    const parsed = CorrectTransactionBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return noStoreJson(
        {
          error: "Data koreksi transaksi tidak valid.",
          code: "invalid_correction",
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const headerIdemKey = req.headers.get("Idempotency-Key")?.trim() || undefined;
    const effectiveIdemKey = headerIdemKey || parsed.data.idempotency_key?.trim() || undefined;
    if (effectiveIdemKey && effectiveIdemKey.length > 128) {
      return noStoreJson(
        { error: "Idempotency-Key maksimal 128 karakter.", code: "invalid_idempotency_key" },
        { status: 400 }
      );
    }

    const repo = await getRepository();
    const result = await repo.correctTransaction(
      auth.user.id,
      validId,
      {
        ...parsed.data,
        idempotency_key: effectiveIdemKey,
      },
      auth.user.id
    );

    return noStoreJson(result, { status: 200 });
  } catch (err) {
    return applyNoStoreHeaders(toErrorResponse(err, 400));
  }
}
