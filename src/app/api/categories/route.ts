import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/auth";
import { CANONICAL_PALETTE_COLORS } from "@/lib/category-palette";
import { getRepository } from "@/lib/data";
import { toErrorResponse } from "@/lib/http";

const CreateCategorySchema = z.object({
  name: z.string().min(1).max(80),
  kind: z.enum(["income", "expense"]),
  parent_id: z.string().uuid().nullable().optional(),
  icon: z.string().max(32).optional(),
  color: z.enum(CANONICAL_PALETTE_COLORS).optional(),
});

export async function GET(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  const includeArchived =
    req.nextUrl.searchParams.get("includeArchived") !== "false";
  const repo = await getRepository();
  const categories = await repo.listCategories(auth.user.id, includeArchived);
  return NextResponse.json({ categories });
}

export async function POST(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  try {
    const parsed = CreateCategorySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
    }

    const repo = await getRepository();
    const category = await repo.createCategory(auth.user.id, parsed.data);
    return NextResponse.json({ category }, { status: 201 });
  } catch (err) {
    return toErrorResponse(err, 400);
  }
}
