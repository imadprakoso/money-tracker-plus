import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  DEFAULT_TIMEZONE,
  isValidExplicitIsoTimestamp,
  isValidIsoDate,
  toLocalDate,
} from "@/domain/dates";
import { assertValidUuid, NotFoundError } from "@/domain/errors";
import { hasProvenanceFields } from "@/domain/provenance";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { toErrorResponse } from "@/lib/http";

const PatchTransactionSchema = z.object({
  local_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  occurred_at: z.string().optional(),
  type: z.enum(["income", "expense", "transfer", "adjustment"]).optional(),
  status: z.enum(["draft", "posted"]).optional(),
  is_expected: z.boolean().optional(),
  is_refund: z.boolean().optional(),
  adjustment_direction: z.enum(["credit", "debit"]).nullable().optional(),
  account_id: z.string().uuid().optional(),
  destination_account_id: z.string().uuid().nullable().optional(),
  amount_minor: z.number().int().positive().optional(),
  category_id: z.string().uuid().nullable().optional(),
  merchant: z.string().max(160).nullable().optional(),
  description: z.string().max(240).optional(),
  notes: z.string().max(1000).optional(),
  tags: z.array(z.string().max(40)).optional(),
});

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  try {
    const { id } = await context.params;
    const validId = assertValidUuid(id, "transaction_id");
    const repo = await getRepository();
    const tx = await repo.getTransaction(auth.user.id, validId);
    if (!tx) {
      throw new NotFoundError("Transaction not found");
    }
    return NextResponse.json({ transaction: tx });
  } catch (err) {
    return toErrorResponse(err, 400);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  try {
    const { id } = await context.params;
    const validId = assertValidUuid(id, "transaction_id");
    const rawBody = await req.json().catch(() => null);
    // Import provenance metadata is server-only and cannot be mutated via the public API.
    if (hasProvenanceFields(rawBody)) {
      return NextResponse.json(
        { error: "Metadata provenance impor hanya dapat ditulis melalui jalur migrasi server." },
        { status: 400 }
      );
    }

    const parsed = PatchTransactionSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
    }

    if (parsed.data.local_date !== undefined && !isValidIsoDate(parsed.data.local_date)) {
      return NextResponse.json(
        { error: "Tanggal transaksi (local_date) tidak valid." },
        { status: 400 }
      );
    }

    const repo = await getRepository();
    if (parsed.data.occurred_at !== undefined) {
      if (!isValidExplicitIsoTimestamp(parsed.data.occurred_at)) {
        return NextResponse.json(
          {
            error:
              "Waktu transaksi (occurred_at) harus berupa ISO-8601 valid dengan offset eksplisit atau Z.",
          },
          { status: 400 }
        );
      }
      let targetLocalDate = parsed.data.local_date;
      if (!targetLocalDate) {
        const existing = await repo.getTransaction(auth.user.id, validId);
        if (!existing) {
          throw new NotFoundError("Transaction not found");
        }
        targetLocalDate = existing.local_date;
      }
      if (toLocalDate(parsed.data.occurred_at, DEFAULT_TIMEZONE) !== targetLocalDate) {
        return NextResponse.json(
          {
            error:
              "Tanggal pada waktu transaksi (occurred_at) di zona Asia/Jakarta tidak sesuai dengan local_date.",
          },
          { status: 400 }
        );
      }
    }

    const isSimplePost =
      parsed.data.status === "posted" && Object.keys(parsed.data).length === 1;
    const updated = isSimplePost
      ? await repo.postDraft(auth.user.id, validId, auth.user.id)
      : await repo.updateTransaction(auth.user.id, validId, parsed.data, auth.user.id);
    if (!updated) {
      throw new NotFoundError("Transaction not found");
    }

    if (updated.status === "posted" && updated.receipt_id) {
      const rec = await repo.getReceiptUpload(auth.user.id, updated.receipt_id);
      if (rec && rec.retention_policy === "delete_after_confirm") {
        await repo.deleteReceiptBinary(auth.user.id, rec.id, "confirmed");
      }
    }

    return NextResponse.json({ transaction: updated });
  } catch (err) {
    return toErrorResponse(err, 400);
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  try {
    const { id } = await context.params;
    const validId = assertValidUuid(id, "transaction_id");
    const repo = await getRepository();
    const ok = await repo.softDeleteTransaction(auth.user.id, validId, auth.user.id);
    if (!ok) {
      throw new NotFoundError("Transaction not found");
    }
    return NextResponse.json({ deleted: true });
  } catch (err) {
    return toErrorResponse(err, 400);
  }
}
