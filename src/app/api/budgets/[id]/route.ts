import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { assertValidUuid, NotFoundError } from "@/domain/errors";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { toErrorResponse } from "@/lib/http";

const PatchBudgetSchema = z.object({
  amount_minor: z.number().int().positive(),
});

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  try {
    const { id } = await context.params;
    const validId = assertValidUuid(id, "budget_id");
    const repo = await getRepository();
    const budget = await repo.getBudget(auth.user.id, validId);
    if (!budget) {
      throw new NotFoundError("Budget not found");
    }
    return NextResponse.json({ budget });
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
    const validId = assertValidUuid(id, "budget_id");
    const parsed = PatchBudgetSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
    }

    const repo = await getRepository();
    const budget = await repo.updateBudget(auth.user.id, validId, parsed.data.amount_minor);
    if (!budget) {
      throw new NotFoundError("Budget not found");
    }
    return NextResponse.json({ budget });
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
    const validId = assertValidUuid(id, "budget_id");
    const repo = await getRepository();
    const ok = await repo.deleteBudget(auth.user.id, validId);
    if (!ok) {
      throw new NotFoundError("Budget not found");
    }
    return NextResponse.json({ deleted: true });
  } catch (err) {
    return toErrorResponse(err, 400);
  }
}
