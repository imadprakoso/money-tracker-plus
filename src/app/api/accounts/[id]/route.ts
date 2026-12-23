import { NextRequest } from "next/server";
import { z } from "zod";
import { assertValidUuid, NotFoundError } from "@/domain/errors";
import { computeAccountBalance } from "@/domain/ledger";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { listReconciliationsForSharedRead } from "@/lib/data/reconciliation-schema";
import { applyNoStoreHeaders, noStoreJson, toErrorResponse } from "@/lib/http";

const PatchAccountSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  type: z.enum(["cash", "bank", "ewallet", "savings", "credit_card", "other"]).optional(),
  institution: z.string().max(80).nullable().optional(),
  icon: z.string().max(32).optional(),
  color: z.string().max(24).optional(),
  is_archived: z.boolean().optional(),
  opening_balance_minor: z.number().int().optional(),
  opening_balance_reason: z.string().trim().max(240).optional(),
  reason: z.string().trim().max(240).optional(),
});

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSessionUser();
  if ("response" in auth) return applyNoStoreHeaders(auth.response);

  try {
    const { id } = await context.params;
    const validId = assertValidUuid(id, "account_id");
    const repo = await getRepository();
    const account = await repo.getAccount(auth.user.id, validId);
    if (!account) {
      throw new NotFoundError("Account not found");
    }
    const transactionsPromise = repo.listTransactions(auth.user.id);
    const [transactions, usageCount, reconciliations] = await Promise.all([
      transactionsPromise,
      repo.getAccountUsageCount(auth.user.id, validId),
      listReconciliationsForSharedRead(repo, auth.user.id, validId, {
        accounts: [account],
        transactions: transactionsPromise,
      }),
    ]);
    return noStoreJson({
      account: {
        ...account,
        current_balance_minor: computeAccountBalance(account, transactions, reconciliations),
        usage_count: usageCount,
      },
    });
  } catch (err) {
    return applyNoStoreHeaders(toErrorResponse(err, 400));
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSessionUser();
  if ("response" in auth) return applyNoStoreHeaders(auth.response);

  try {
    const { id } = await context.params;
    const validId = assertValidUuid(id, "account_id");
    const parsed = PatchAccountSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return noStoreJson({ error: parsed.error.flatten() }, { status: 400 });
    }

    const repo = await getRepository();
    const account = await repo.updateAccount(auth.user.id, validId, parsed.data, auth.user.id);
    if (!account) {
      throw new NotFoundError("Account not found");
    }
    return noStoreJson({ account });
  } catch (err) {
    return applyNoStoreHeaders(toErrorResponse(err, 400));
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSessionUser();
  if ("response" in auth) return applyNoStoreHeaders(auth.response);

  try {
    const { id } = await context.params;
    const validId = assertValidUuid(id, "account_id");
    const repo = await getRepository();
    const ok = await repo.deleteAccount(auth.user.id, validId, auth.user.id);
    if (!ok) {
      throw new NotFoundError("Account not found");
    }
    return noStoreJson({ deleted: true });
  } catch (err) {
    return applyNoStoreHeaders(toErrorResponse(err, 400));
  }
}
