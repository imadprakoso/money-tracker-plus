import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { assertValidUuid, NotFoundError } from "@/domain/errors";
import { requireSessionUser } from "@/lib/auth";
import { CANONICAL_PALETTE_COLORS } from "@/lib/category-palette";
import { getRepository } from "@/lib/data";
import { toErrorResponse } from "@/lib/http";

const PatchCategorySchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  kind: z.enum(["income", "expense"]).optional(),
  parent_id: z.string().uuid().nullable().optional(),
  icon: z.string().max(32).optional(),
  color: z.enum(CANONICAL_PALETTE_COLORS).optional(),
  is_archived: z.boolean().optional(),
  reason: z.string().trim().max(240).optional(),
});

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  try {
    const { id } = await context.params;
    const validId = assertValidUuid(id, "category_id");
    const repo = await getRepository();
    const category = await repo.getCategory(auth.user.id, validId);
    if (!category) {
      throw new NotFoundError("Category not found");
    }
    const usageCount = await repo.getCategoryUsageCount(auth.user.id, validId);
    return NextResponse.json({
      category: {
        ...category,
        usage_count: usageCount,
      },
    });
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
    const validId = assertValidUuid(id, "category_id");
    const parsed = PatchCategorySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
    }

    const repo = await getRepository();
    const category = await repo.updateCategory(auth.user.id, validId, parsed.data, auth.user.id);
    if (!category) {
      throw new NotFoundError("Category not found");
    }
    return NextResponse.json({ category });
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
    const validId = assertValidUuid(id, "category_id");
    const repo = await getRepository();
    const ok = await repo.deleteCategory(auth.user.id, validId, auth.user.id);
    if (!ok) {
      throw new NotFoundError("Category not found");
    }
    return NextResponse.json({ deleted: true });
  } catch (err) {
    return toErrorResponse(err, 400);
  }
}
