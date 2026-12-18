import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { assertValidUuid, NotFoundError } from "@/domain/errors";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { toErrorResponse } from "@/lib/http";
import {
  CANONICAL_ICON_IDS,
  CANONICAL_PALETTE_COLORS,
} from "@/lib/visual-catalog";

const PatchGoalSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    target_amount_minor: z.number().int().positive().optional(),
    current_saved_minor: z.number().int().nonnegative().optional(),
    linked_account_id: z.string().uuid().nullable().optional(),
    target_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    icon: z.enum(CANONICAL_ICON_IDS).optional(),
    color: z.enum(CANONICAL_PALETTE_COLORS).optional(),
    status: z.enum(["active", "completed", "cancelled", "archived"]).optional(),
    is_archived: z.boolean().optional(),
  })
  .strict();

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  try {
    const { id } = await context.params;
    const validId = assertValidUuid(id, "goal_id");
    const repo = await getRepository();
    const goal = await repo.getSavingsGoal(auth.user.id, validId);
    if (!goal) {
      throw new NotFoundError("Savings goal not found");
    }
    return NextResponse.json({ goal });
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
    const validId = assertValidUuid(id, "goal_id");
    const parsed = PatchGoalSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
    }

    const repo = await getRepository();
    const goal = await repo.updateSavingsGoal(auth.user.id, validId, parsed.data);
    if (!goal) {
      throw new NotFoundError("Savings goal not found");
    }
    return NextResponse.json({ goal });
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
    const validId = assertValidUuid(id, "goal_id");
    const repo = await getRepository();
    const ok = await repo.deleteSavingsGoal(auth.user.id, validId);
    if (!ok) {
      throw new NotFoundError("Savings goal not found");
    }
    return NextResponse.json({ deleted: true });
  } catch (err) {
    return toErrorResponse(err, 400);
  }
}
