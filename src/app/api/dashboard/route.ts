import { NextRequest } from "next/server";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { listReconciliationsForSharedRead } from "@/lib/data/reconciliation-schema";
import { applyNoStoreHeaders, noStoreJson } from "@/lib/http";
import { computeMonthlyReport, filterTransactions } from "@/domain/ledger";
import { getCurrentJakartaMonthKey } from "@/domain/dates";

export async function GET(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return applyNoStoreHeaders(auth.response);

  const sp = req.nextUrl.searchParams;
  const monthKey = sp.get("month") || getCurrentJakartaMonthKey();
  const repo = await getRepository();

  const accountsPromise = repo.listAccounts(auth.user.id, true);
  const transactionsPromise = repo.listTransactions(auth.user.id);
  const [accounts, categories, transactions, budgets, savingsGoals, reconciliations] =
    await Promise.all([
      accountsPromise,
      repo.listCategories(auth.user.id, true),
      transactionsPromise,
      repo.listBudgets(auth.user.id, monthKey),
      repo.listSavingsGoals(auth.user.id, true),
      listReconciliationsForSharedRead(repo, auth.user.id, undefined, {
        accounts: accountsPromise,
        transactions: transactionsPromise,
      }),
    ]);

  const filters = {
    accountId: sp.get("accountId") || undefined,
    categoryId: sp.get("categoryId") || undefined,
    type:
      (sp.get("type") as "income" | "expense" | "transfer" | "adjustment") ||
      undefined,
    search: sp.get("search") || undefined,
  };

  const summary = computeMonthlyReport({
    monthKey,
    accounts,
    categories,
    transactions,
    budgets,
    savingsGoals,
    filters,
    reconciliations,
  });

  const drafts = filterTransactions(transactions, { status: "draft" });
  const recentPosted = filterTransactions(transactions, {
    ...filters,
    status: "posted",
  }).slice(0, 12);

  return noStoreJson({
    summary,
    drafts,
    recent_posted: recentPosted,
    categories,
    accounts,
    account_balances: summary.account_balances,
    budgets,
    savings_goals: savingsGoals,
    transactions,
    reconciliations,
  });
}
