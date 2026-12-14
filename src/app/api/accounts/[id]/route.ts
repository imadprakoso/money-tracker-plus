import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";

const PatchAccountSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  type: z.enum(["cash", "bank", "ewallet", "savings", "credit_card", "other"]).optional(),
  institution: z.string().max(80).nullable().optional(),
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
  const parsed = PatchAccountSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const repo = await getRepository();
  const account = await repo.updateAccount(auth.user.id, id, parsed.data);
  if (!account) {
    return NextResponse.json({ error: "Account not found" }, { status: 404 });
  }
  return NextResponse.json({ account });
}
