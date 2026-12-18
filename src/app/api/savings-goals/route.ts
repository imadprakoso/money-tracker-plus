import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { assertValidUuid } from "@/domain/errors";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { toErrorResponse } from "@/lib/http";
import {
  CANONICAL_ICON_IDS,
  CANONICAL_PALETTE_COLORS,
  DEFAULT_TARGET_COLOR,
  DEFAULT_TARGET_ICON,
} from "@/lib/visual-catalog";

const CreateGoalSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    target_amount_minor: z.number().int().positive(),
    current_saved_minor: z.number().int().nonnegative().default(0),
    linked_account_id: z.string().nullable().optional(),
    target_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    icon: z.enum(CANONICAL_ICON_IDS).default(DEFAULT_TARGET_ICON),
    color: z.enum(CANONICAL_PALETTE_COLORS).default(DEFAULT_TARGET_COLOR),
  })
  .strict();

export async function GET(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  const includeArchived =
    req.nextUrl.searchParams.get("includeArchived") === "true";
  const repo = await getRepository();
  const goals = await repo.listSavingsGoals(auth.user.id, includeArchived);
  return NextResponse.json({ goals });
}

export async function POST(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  try {
    const parsed = CreateGoalSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
    }
    const linkedAcc = parsed.data.linked_account_id
      ? assertValidUuid(parsed.data.linked_account_id, "linked_account_id")
      : null;

    const repo = await getRepository();
    const goal = await repo.createSavingsGoal(auth.user.id, {
      ...parsed.data,
      linked_account_id: linkedAcc,
    });
    return NextResponse.json({ goal }, { status: 201 });
  } catch (err) {
    return toErrorResponse(err, 400);
  }
}
