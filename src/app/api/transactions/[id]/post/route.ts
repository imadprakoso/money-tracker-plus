import { NextRequest, NextResponse } from "next/server";
import { assertValidUuid, NotFoundError } from "@/domain/errors";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { toErrorResponse } from "@/lib/http";

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  try {
    const { id } = await context.params;
    const validId = assertValidUuid(id, "transaction_id");
    const repo = await getRepository();
    const posted = await repo.postDraft(auth.user.id, validId, auth.user.id);
    if (!posted) {
      throw new NotFoundError("Transaction not found");
    }

    if (posted.status === "posted" && posted.receipt_id) {
      const rec = await repo.getReceiptUpload(auth.user.id, posted.receipt_id);
      if (rec && rec.retention_policy === "delete_after_confirm") {
        await repo.deleteReceiptBinary(auth.user.id, rec.id, "confirmed");
      }
    }

    return NextResponse.json({ transaction: posted });
  } catch (err) {
    return toErrorResponse(err, 400);
  }
}
