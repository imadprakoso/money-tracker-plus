import { NextRequest } from "next/server";
import { assertValidUuid, NotFoundError } from "@/domain/errors";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { applyNoStoreHeaders, noStoreJson, toErrorResponse } from "@/lib/http";

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSessionUser();
  if ("response" in auth) return applyNoStoreHeaders(auth.response);

  try {
    const { id } = await context.params;
    const validId = assertValidUuid(id, "token_id");
    const repo = await getRepository();
    const ok = await repo.revokePersonalToken(auth.user.id, validId);
    if (!ok) {
      throw new NotFoundError("Token not found or already revoked");
    }
    return noStoreJson({ revoked: true });
  } catch (err) {
    return applyNoStoreHeaders(toErrorResponse(err, 400));
  }
}
