import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";

const PatchGoalSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  target_amount_minor: z.number().int().positive().optional(),
  current_saved_minor: z.number().int().nonnegative().optional(),
  is_archived: z.boolean().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  const parsed = PatchGoalSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const repo = await getRepository();
  const goal = await repo.updateSavingsGoal(auth.user.id, id, parsed.data);
  if (!goal) {
    return NextResponse.json({ error: "Savings goal not found" }, { status: 404 });
  }
  return NextResponse.json({ goal });
}
