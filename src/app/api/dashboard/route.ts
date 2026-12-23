import { NextRequest } from "next/server";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { listReconciliationsForSharedRead } from "@/lib/data/reconciliation-schema";
import { applyNoStoreHeaders, noStoreJson } from "@/lib/http";
import {
  computeCategoryUsageCounts,
  computeMonthlyReport,
  computeMonthlySummariesByCurrency,
  computeScopedMonthlyReport,
  computeTransactionMonths,
  filterTransactions,
} from "@/domain/ledger";
import {
  getCurrentJakartaMonthKey,
  getMonthDateBounds,
  getPreviousMonthKey,
} from "@/domain/dates";
import type { Transaction } from "@/domain/types";

function buildBoundedTransactionContext(
  drafts: Transaction[],
  recentPosted: Transaction[],
  allTransactions: Transaction[]
): Transaction[] {
  const byId = new Map(allTransactions.map((t) => [t.id, t]));
  const contextMap = new Map<string, Transaction>();
  for (const tx of drafts) contextMap.set(tx.id, tx);
  for (const tx of recentPosted) contextMap.set(tx.id, tx);
  for (const tx of Array.from(contextMap.values())) {
    for (const linkedId of [tx.reverses_transaction_id, tx.reversal_transaction_id]) {
      if (!linkedId || contextMap.has(linkedId)) continue;
      const linked = byId.get(linkedId);
      if (linked) contextMap.set(linked.id, linked);
    }
  }
  return Array.from(contextMap.values());
}

export async function GET(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return applyNoStoreHeaders(auth.response);

  const sp = req.nextUrl.searchParams;
  const monthKey = sp.get("month") || getCurrentJakartaMonthKey();
  const filters = {
    accountId: sp.get("accountId") || undefined,
    categoryId: sp.get("categoryId") || undefined,
    type:
      (sp.get("type") as "income" | "expense" | "transfer" | "adjustment") ||
      undefined,
    search: sp.get("search") || undefined,
  };
  const hasFilters = Boolean(
    filters.accountId || filters.categoryId || filters.type || filters.search
  );
  const fallbackReason = hasFilters ? "filtered_dashboard_query" : null;

  const repo = await getRepository();
  const accountsPromise = repo.listAccounts(auth.user.id, true);

  if (fallbackReason) {
    // Explicit compatibility fallback for arbitrary query filters.
    // Never returns full `transactions` array in response_version=2.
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
    const summariesByCurrency = computeMonthlySummariesByCurrency({
      monthKey,
      accounts,
      categories,
      balanceLedgerRows: transactions,
      periodTransactions: transactions,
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
    const splitCategoryRefs = transactions.flatMap((t) =>
      t.splits.map((s) => ({ transaction_id: t.id, category_id: s.category_id }))
    );

    return noStoreJson({
      response_version: 2,
      summary,
      summaries_by_currency: summariesByCurrency,
      drafts,
      recent_posted: recentPosted,
      transaction_context: buildBoundedTransactionContext(
        drafts,
        recentPosted,
        transactions
      ),
      transaction_months: computeTransactionMonths(transactions),
      category_usage_counts: computeCategoryUsageCounts(transactions, splitCategoryRefs),
      categories,
      accounts,
      account_balances: summary.account_balances,
      budgets,
      savings_goals: savingsGoals,
      reconciliations,
    });
  }

  // Normal unfiltered path: scoped read model without full listTransactions().
  // Reconciliation read receives accountsPromise only, preserving the P0-B empty/draft/reversal
  // short-circuit while allowing exact isolated fallback when an active posted reconciliation exists.
  const currBounds = getMonthDateBounds(monthKey);
  const prevBounds = getMonthDateBounds(getPreviousMonthKey(monthKey));
  const [accounts, categories, readModel, budgets, savingsGoals, reconciliations] =
    await Promise.all([
      accountsPromise,
      repo.listCategories(auth.user.id, true),
      repo.getDashboardReadModel(auth.user.id, {
        monthKey,
        periodStartDate: prevBounds.startDate,
        periodEndDate: currBounds.endDate,
        recentLimit: 12,
      }),
      repo.listBudgets(auth.user.id, monthKey),
      repo.listSavingsGoals(auth.user.id, true),
      listReconciliationsForSharedRead(repo, auth.user.id, undefined, {
        accounts: accountsPromise,
      }),
    ]);

  const draftCount = readModel.balance_ledger_rows.filter(
    (row) => !row.deleted_at && row.status === "draft"
  ).length;
  const summary = computeScopedMonthlyReport({
    monthKey,
    accounts,
    categories,
    balanceLedgerRows: readModel.balance_ledger_rows,
    periodTransactions: readModel.period_transactions,
    draftCount,
    budgets,
    savingsGoals,
    reconciliations,
  });
  const summariesByCurrency = computeMonthlySummariesByCurrency({
    monthKey,
    accounts,
    categories,
    balanceLedgerRows: readModel.balance_ledger_rows,
    periodTransactions: readModel.period_transactions,
    budgets,
    savingsGoals,
    reconciliations,
  });

  return noStoreJson({
    response_version: 2,
    summary,
    summaries_by_currency: summariesByCurrency,
    drafts: readModel.drafts,
    recent_posted: readModel.recent_posted,
    transaction_context: readModel.transaction_context,
    transaction_months: computeTransactionMonths(readModel.balance_ledger_rows),
    category_usage_counts: computeCategoryUsageCounts(
      readModel.balance_ledger_rows,
      readModel.split_category_refs
    ),
    categories,
    accounts,
    account_balances: summary.account_balances,
    budgets,
    savings_goals: savingsGoals,
    reconciliations,
  });
}
