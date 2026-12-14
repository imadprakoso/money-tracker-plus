import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";

const PatchCategorySchema = z.object({
  name: z.string().min(1).max(80).optional(),
  parent_id: z.string().uuid().nullable().optional(),
  icon: z.string().max(32).optional(),
  color: z.string().max(24).optional(),
  is_archived: z.boolean().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  const parsed = PatchCategorySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const repo = await getRepository();
  const category = await repo.updateCategory(auth.user.id, id, parsed.data);
  if (!category) {
    return NextResponse.json({ error: "Category not found" }, { status: 404 });
  }
  return NextResponse.json({ category });
}
