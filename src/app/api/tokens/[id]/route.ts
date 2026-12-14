import { NextRequest, NextResponse } from "next/server";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  const repo = await getRepository();
  const ok = await repo.revokePersonalToken(auth.user.id, id);
  if (!ok) {
    return NextResponse.json({ error: "Token not found or already revoked" }, { status: 404 });
  }
  return NextResponse.json({ revoked: true });
}
