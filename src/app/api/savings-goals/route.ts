import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";

const CreateGoalSchema = z.object({
  name: z.string().min(1).max(100),
  target_amount_minor: z.number().int().positive(),
  current_saved_minor: z.number().int().nonnegative().default(0),
  linked_account_id: z.string().nullable().optional(),
  target_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});

export async function GET() {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  const repo = await getRepository();
  const goals = await repo.listSavingsGoals(auth.user.id);
  return NextResponse.json({ goals });
}

export async function POST(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  const parsed = CreateGoalSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const repo = await getRepository();
  try {
    const goal = await repo.createSavingsGoal(auth.user.id, parsed.data);
    return NextResponse.json({ goal }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create goal" },
      { status: 400 }
    );
  }
}
