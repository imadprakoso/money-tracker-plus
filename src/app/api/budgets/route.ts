import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { getCurrentJakartaMonthKey } from "@/domain/dates";

const UpsertBudgetSchema = z.object({
  category_id: z.string().min(1),
  month_key: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .default(() => getCurrentJakartaMonthKey()),
  amount_minor: z.number().int().positive(),
});

export async function GET(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  const monthKey = req.nextUrl.searchParams.get("month") || undefined;
  const repo = await getRepository();
  const budgets = await repo.listBudgets(auth.user.id, monthKey);
  return NextResponse.json({ budgets });
}

export async function POST(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  const parsed = UpsertBudgetSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const repo = await getRepository();
  try {
    const budget = await repo.upsertBudget(auth.user.id, parsed.data);
    return NextResponse.json({ budget }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save budget" },
      { status: 400 }
    );
  }
}
