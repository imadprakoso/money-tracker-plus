import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { assertValidUuid } from "@/domain/errors";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { toErrorResponse } from "@/lib/http";

const VoidTransactionSchema = z.object({
  reason: z.string().trim().min(1, "Alasan pembatalan wajib diisi.").max(300),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  try {
    const { id } = await context.params;
    const validId = assertValidUuid(id, "transaction_id");
    const parsed = VoidTransactionSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
    }

    const repo = await getRepository();
    const result = await repo.voidTransaction(
      auth.user.id,
      validId,
      parsed.data.reason,
      auth.user.id
    );

    return NextResponse.json(
      { transaction: result.original, reversal: result.reversal },
      { status: 201 }
    );
  } catch (err) {
    return toErrorResponse(err, 400);
  }
}
