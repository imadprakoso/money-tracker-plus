import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { listReconciliationsForSharedRead } from "@/lib/data/reconciliation-schema";
import { computeAllAccountBalances } from "@/domain/ledger";
import { applyNoStoreHeaders, noStoreJson, toErrorResponse } from "@/lib/http";

const CreateAccountSchema = z.object({
  name: z.string().min(1).max(80),
  type: z.enum(["cash", "bank", "ewallet", "savings", "credit_card", "other"]),
  currency: z.enum(["IDR", "USD", "SGD", "JPY"]).default("IDR"),
  opening_balance_minor: z.number().int().default(0),
  institution: z.string().max(80).nullable().optional(),
  icon: z.string().max(32).optional(),
  color: z.string().max(24).optional(),
});

export async function GET(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return applyNoStoreHeaders(auth.response);

  const includeArchived =
    req.nextUrl.searchParams.get("includeArchived") !== "false";
  const repo = await getRepository();
  const accountsPromise = repo.listAccounts(auth.user.id, includeArchived);
  const transactionsPromise = repo.listTransactions(auth.user.id);
  const [accounts, transactions, reconciliations] = await Promise.all([
    accountsPromise,
    transactionsPromise,
    listReconciliationsForSharedRead(repo, auth.user.id, undefined, {
      accounts: accountsPromise,
      transactions: transactionsPromise,
    }),
  ]);
  return noStoreJson({
    accounts: computeAllAccountBalances(accounts, transactions, reconciliations),
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return applyNoStoreHeaders(auth.response);

  try {
    const parsed = CreateAccountSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return noStoreJson({ error: parsed.error.flatten() }, { status: 400 });
    }

    const repo = await getRepository();
    const account = await repo.createAccount(auth.user.id, parsed.data);
    return noStoreJson({ account }, { status: 201 });
  } catch (err) {
    return applyNoStoreHeaders(toErrorResponse(err, 400));
  }
}
