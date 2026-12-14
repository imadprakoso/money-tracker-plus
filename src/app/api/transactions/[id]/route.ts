import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";

const PatchTransactionSchema = z.object({
  local_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  type: z.enum(["income", "expense", "transfer", "adjustment"]).optional(),
  status: z.enum(["draft", "posted"]).optional(),
  is_expected: z.boolean().optional(),
  is_refund: z.boolean().optional(),
  adjustment_direction: z.enum(["credit", "debit"]).nullable().optional(),
  account_id: z.string().min(1).optional(),
  destination_account_id: z.string().nullable().optional(),
  amount_minor: z.number().int().positive().optional(),
  category_id: z.string().nullable().optional(),
  merchant: z.string().max(160).nullable().optional(),
  description: z.string().max(240).optional(),
  notes: z.string().max(1000).optional(),
  tags: z.array(z.string().max(40)).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  const parsed = PatchTransactionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const repo = await getRepository();
  try {
    const isSimplePost =
      parsed.data.status === "posted" && Object.keys(parsed.data).length === 1;
    const updated = isSimplePost
      ? await repo.postDraft(auth.user.id, id)
      : await repo.updateTransaction(auth.user.id, id, parsed.data);
    if (!updated) {
      return NextResponse.json({ error: "Transaction not found" }, { status: 404 });
    }

    if (updated.status === "posted" && updated.receipt_id) {
      const rec = await repo.getReceiptUpload(auth.user.id, updated.receipt_id);
      if (rec && rec.retention_policy === "delete_after_confirm") {
        await repo.deleteReceiptBinary(auth.user.id, rec.id, "confirmed");
      }
    }

    return NextResponse.json({ transaction: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update transaction" },
      { status: 400 }
    );
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  const repo = await getRepository();
  const ok = await repo.softDeleteTransaction(auth.user.id, id);
  if (!ok) {
    return NextResponse.json({ error: "Transaction not found" }, { status: 404 });
  }
  return NextResponse.json({ deleted: true });
}
