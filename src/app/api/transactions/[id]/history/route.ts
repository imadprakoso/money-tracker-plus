import { NextRequest } from "next/server";
import { assertValidUuid, NotFoundError } from "@/domain/errors";
import { extractCorrectionHistoryFromAuditLogs } from "@/domain/transaction-correction";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { applyNoStoreHeaders, noStoreJson, toErrorResponse } from "@/lib/http";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSessionUser();
  if ("response" in auth) return applyNoStoreHeaders(auth.response);

  try {
    const { id } = await context.params;
    const validId = assertValidUuid(id, "transaction_id");
    const repo = await getRepository();

    const tx = await repo.getTransaction(auth.user.id, validId);
    if (!tx) {
      throw new NotFoundError("Transaksi tidak ditemukan.");
    }

    const logs = await repo.listAuditLogs(auth.user.id, 100, {
      entityId: validId,
    });
    const history = extractCorrectionHistoryFromAuditLogs(validId, logs);

    return noStoreJson({
      history,
      edit_count: tx.edit_count ?? 0,
      edited_at: tx.edited_at ?? null,
    });
  } catch (err) {
    return applyNoStoreHeaders(toErrorResponse(err, 400));
  }
}
