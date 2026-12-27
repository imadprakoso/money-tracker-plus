import type {
  Account,
  AccountReconciliation,
  Budget,
  Category,
  CurrencyCode,
  SavingsGoal,
  SavingsGoalStatus,
  Transaction,
} from "./types";
import {
  addDaysToLocalDate,
  compareTransactionsNewestFirst,
  getMonthDateBounds,
  getPreviousMonthKey,
} from "./dates";
import { ConflictError, ValidationError } from "./errors";
import { assertIntegerMinor } from "./money";
import {
  isActivePostedTransaction,
  isAuditTrailTransaction,
  isPendingDraftTransaction,
  type TransactionVisibilityView,
} from "./transaction-visibility";

export interface BalanceLedgerRow {
  id: string;
  owner_id: string;
  local_date: string;
  type: Transaction["type"];
  status: Transaction["status"];
  is_expected: boolean;
  is_refund: boolean;
  account_id: string;
  destination_account_id: string | null;
  amount_minor: number;
  currency: CurrencyCode;
  adjustment_direction: Transaction["adjustment_direction"];
  reverses_transaction_id?: string | null;
  category_id: string | null;
  deleted_at: string | null;
}

export interface SplitCategoryRef {
  transaction_id: string;
  category_id: string | null;
}

export function isVoidedTransaction(tx: Pick<Transaction, "voided_at">): boolean {
  return Boolean(tx.voided_at);
}

export function isReversalTransaction(tx: Pick<Transaction, "reverses_transaction_id">): boolean {
  return Boolean(tx.reverses_transaction_id);
}

export function assertCanEditTransaction(
  tx: Pick<Transaction, "status" | "voided_at" | "reverses_transaction_id">
): void {
  if (tx.reverses_transaction_id) {
    throw new ConflictError("Transaksi reversal tidak dapat diubah.", "cannot_edit_reversal");
  }
  if (tx.voided_at) {
    throw new ConflictError("Transaksi yang sudah dibatalkan tidak dapat diubah.", "cannot_edit_voided");
  }
  if (tx.status !== "draft") {
    throw new ConflictError(
      "Transaksi yang sudah diposting bersifat immutable. Gunakan Void jika perlu membatalkan.",
      "posted_immutable"
    );
  }
}

export function assertCanDeleteTransaction(
  tx: Pick<Transaction, "status" | "voided_at" | "reverses_transaction_id">
): void {
  if (tx.reverses_transaction_id) {
    throw new ConflictError("Transaksi reversal tidak dapat dihapus.", "cannot_delete_reversal");
  }
  if (tx.voided_at) {
    throw new ConflictError("Transaksi yang sudah dibatalkan tidak dapat dihapus.", "cannot_delete_voided");
  }
  if (tx.status !== "draft") {
    throw new ConflictError(
      "Transaksi posted tidak dapat dihapus langsung. Gunakan Void untuk membuat pembalikan dengan audit trail.",
      "cannot_delete_posted"
    );
  }
}

export function assertCanPostTransaction(
  tx: Pick<Transaction, "status" | "voided_at" | "reverses_transaction_id">
): void {
  if (tx.reverses_transaction_id) {
    throw new ConflictError("Transaksi reversal tidak dapat diposting ulang.", "cannot_post_reversal");
  }
  if (tx.voided_at) {
    throw new ConflictError("Transaksi yang sudah dibatalkan tidak dapat diposting.", "cannot_post_voided");
  }
}

export function assertCanVoidTransaction(
  tx: Pick<Transaction, "status" | "voided_at" | "reverses_transaction_id" | "reversal_transaction_id">,
  reason: string
): string {
  const trimmed = (reason ?? "").trim();
  if (!trimmed) {
    throw new ValidationError("Alasan pembatalan (void) wajib diisi.", "void_reason_required");
  }
  if (tx.reverses_transaction_id) {
    throw new ConflictError("Transaksi reversal tidak dapat di-void ulang.", "cannot_void_reversal");
  }
  if (tx.voided_at || tx.reversal_transaction_id) {
    throw new ConflictError("Transaksi ini sudah dibatalkan sebelumnya.", "already_voided", {
      reversal_transaction_id: tx.reversal_transaction_id ?? null,
    });
  }
  if (tx.status !== "posted") {
    throw new ConflictError("Hanya transaksi berstatus posted yang dapat di-void.", "cannot_void_draft");
  }
  return trimmed;
}

export function buildReversalTransactionInput(original: Transaction, reason: string) {
  const isTransfer = original.type === "transfer";
  const baseDesc = original.description || original.merchant || original.type;
  return {
    occurred_at: new Date().toISOString(),
    local_date: original.local_date,
    type: original.type,
    status: "posted" as const,
    is_expected: original.is_expected,
    is_refund: original.is_refund,
    adjustment_direction: original.adjustment_direction,
    account_id: isTransfer && original.destination_account_id ? original.destination_account_id : original.account_id,
    destination_account_id: isTransfer ? original.account_id : null,
    transfer_group_id: isTransfer ? original.transfer_group_id : null,
    amount_minor: original.amount_minor,
    currency: original.currency,
    category_id: isTransfer ? null : original.category_id,
    category_name_snapshot: isTransfer ? null : original.category_name_snapshot,
    merchant: original.merchant,
    description: `Reversal: ${baseDesc}`.slice(0, 240),
    notes: `Void reason: ${reason.trim()}`.slice(0, 1000),
    input_source: "system" as const,
    receipt_id: null,
    voided_at: null,
    voided_by: null,
    void_reason: null,
    reversal_transaction_id: null,
    reverses_transaction_id: original.id,
  };
}

/**
 * Signed ledger effect of a single posted transaction on a given account.
 * Transfers debit source (`account_id`) and credit destination (`destination_account_id`).
 * Credit cards are liabilities modeled uniformly: spending decreases (goes more negative),
 * while a transfer/payment into the credit card account increases (moves toward 0).
 * Both voided originals and reversals stay `posted` so original + reversal net to 0.
 */
export function getAccountDeltaMinor(tx: BalanceLedgerRow, accountId: string): number {
  if (tx.deleted_at || tx.status !== "posted" || tx.is_expected) {
    return 0;
  }

  const amt = assertIntegerMinor(tx.amount_minor, "tx.amount_minor");
  const sign = tx.reverses_transaction_id ? -1 : 1;

  if (tx.type === "income") {
    return tx.account_id === accountId ? sign * amt : 0;
  }

  if (tx.type === "expense") {
    if (tx.account_id === accountId) {
      const base = tx.is_refund ? amt : -amt;
      return sign * base;
    }
    return 0;
  }

  if (tx.type === "transfer") {
    // Transfer reversals already swap account_id and destination_account_id
    let delta = 0;
    if (tx.account_id === accountId) delta -= amt;
    if (tx.destination_account_id === accountId) delta += amt;
    return delta;
  }

  if (tx.type === "adjustment") {
    if (tx.account_id !== accountId) return 0;
    const base = tx.adjustment_direction === "debit" ? -amt : amt;
    return sign * base;
  }

  return 0;
}

/**
 * Derive an account's current balance strictly from opening_balance_minor
 * + posted ledger activity + posted/reversed reconciliation adjustments.
 * Draft reconciliations are never included.
 */
export function computeAccountBalance(
  account: Account,
  transactions: ReadonlyArray<BalanceLedgerRow>,
  reconciliations: AccountReconciliation[] = []
): number {
  let balance = assertIntegerMinor(account.opening_balance_minor, "opening_balance_minor");
  for (const tx of transactions) {
    balance += getAccountDeltaMinor(tx, account.id);
  }
  for (const rec of reconciliations) {
    if (rec.account_id !== account.id) continue;
    if (rec.status !== "posted" && rec.status !== "reversed") continue;
    balance += assertIntegerMinor(rec.difference_minor, "reconciliation.difference_minor");
  }
  return balance;
}

export interface AccountWithBalance extends Account {
  current_balance_minor: number;
  reconciliation_adjustment_minor?: number;
}

export function computeAllAccountBalances(
  accounts: Account[],
  transactions: ReadonlyArray<BalanceLedgerRow>,
  reconciliations: AccountReconciliation[] = []
): AccountWithBalance[] {
  return accounts.map((acc) => {
    const recAdj = reconciliations.reduce((sum, rec) => {
      if (rec.account_id !== acc.id) return sum;
      if (rec.status !== "posted" && rec.status !== "reversed") return sum;
      return sum + assertIntegerMinor(rec.difference_minor, "reconciliation.difference_minor");
    }, 0);
    return {
      ...acc,
      current_balance_minor: computeAccountBalance(acc, transactions, reconciliations),
      reconciliation_adjustment_minor: recAdj,
    };
  });
}

export interface CategorySpendingItem {
  category_id: string | null;
  category_name: string;
  color: string;
  amount_minor: number;
  transaction_count: number;
}

export interface BudgetUsageItem {
  budget_id: string;
  category_id: string;
  category_name: string;
  budget_minor: number;
  spent_minor: number;
  remaining_minor: number;
  ratio: number;
}

export interface SavingsGoalProgressItem extends SavingsGoal {
  effective_saved_minor: number;
  progress_ratio: number;
}

export interface MonthlyReportSummary {
  month_key: string;
  start_date: string;
  end_date: string;
  total_active_balance_minor: number;
  total_net_worth_minor: number;
  income_minor: number;
  expense_minor: number;
  refunds_minor: number;
  adjustments_net_minor: number;
  expected_income_minor: number;
  net_cash_flow_minor: number;
  transfer_volume_minor: number;
  draft_count: number;
  previous_period: {
    month_key: string;
    income_minor: number;
    expense_minor: number;
    net_cash_flow_minor: number;
  };
  spending_by_category: CategorySpendingItem[];
  budget_usage: BudgetUsageItem[];
  savings_progress: SavingsGoalProgressItem[];
  account_balances: AccountWithBalance[];
}

export interface TransactionFilters {
  startDate?: string;
  endDate?: string;
  accountId?: string;
  categoryId?: string;
  type?: Transaction["type"];
  status?: Transaction["status"] | "voided";
  view?: TransactionVisibilityView;
  tag?: string;
  search?: string;
}

export function filterTransactions(
  transactions: Transaction[],
  filters: TransactionFilters
): Transaction[] {
  const searchLower = filters.search?.trim().toLowerCase() ?? "";
  return transactions
    .filter((tx) => {
      if (tx.deleted_at) return false;
      if (filters.view === "active" && !isActivePostedTransaction(tx)) return false;
      if (filters.view === "drafts" && !isPendingDraftTransaction(tx)) return false;
      if (filters.view === "audit" && !isAuditTrailTransaction(tx)) return false;
      if (filters.startDate && tx.local_date < filters.startDate) return false;
      if (filters.endDate && tx.local_date > filters.endDate) return false;
      if (
        filters.accountId &&
        tx.account_id !== filters.accountId &&
        tx.destination_account_id !== filters.accountId
      ) {
        return false;
      }
      if (filters.categoryId) {
        const matchesMain = tx.category_id === filters.categoryId;
        const matchesSplit = tx.splits.some((s) => s.category_id === filters.categoryId);
        if (!matchesMain && !matchesSplit) return false;
      }
      if (filters.type && tx.type !== filters.type) return false;
      if (filters.status === "voided") {
        if (!tx.voided_at) return false;
      } else if (filters.status && tx.status !== filters.status) {
        return false;
      }
      if (filters.tag && !tx.tags.includes(filters.tag)) return false;
      if (searchLower) {
        const hay = `${tx.description} ${tx.merchant ?? ""} ${tx.notes} ${tx.category_name_snapshot ?? ""}`.toLowerCase();
        if (!hay.includes(searchLower)) return false;
      }
      return true;
    })
    .sort(compareTransactionsNewestFirst);
}

function summarizePeriodTotals(
  transactions: Transaction[],
  startDate: string,
  endDate: string,
  categoriesById: Map<string, Category>,
  filters?: TransactionFilters
) {
  let incomeMinor = 0;
  let expenseMinor = 0;
  let refundsMinor = 0;
  let adjustmentsNetMinor = 0;
  let expectedIncomeMinor = 0;
  let transferVolumeMinor = 0;

  const categorySpendMap = new Map<
    string,
    { category_id: string | null; name: string; color: string; amount: number; count: number }
  >();

  const addCatSpend = (
    catId: string | null,
    snapshot: string | null,
    amt: number,
    countDelta = 1
  ) => {
    const cat = catId ? categoriesById.get(catId) : undefined;
    const key = catId ?? "__uncategorized__";
    const name = cat?.name ?? snapshot ?? "Uncategorized";
    const color = cat?.color ?? "#64748b";
    const entry = categorySpendMap.get(key) ?? {
      category_id: catId,
      name,
      color,
      amount: 0,
      count: 0,
    };
    entry.amount += amt;
    entry.count += countDelta;
    categorySpendMap.set(key, entry);
  };

  for (const tx of transactions) {
    if (tx.deleted_at) continue;
    if (tx.local_date < startDate || tx.local_date > endDate) continue;
    if (
      filters?.accountId &&
      tx.account_id !== filters.accountId &&
      tx.destination_account_id !== filters.accountId
    ) {
      continue;
    }
    if (filters?.categoryId && tx.category_id !== filters.categoryId) {
      if (!tx.splits.some((s) => s.category_id === filters.categoryId)) continue;
    }
    if (filters?.type && tx.type !== filters.type) continue;
    if (filters?.tag && !tx.tags.includes(filters.tag)) continue;
    if (filters?.search) {
      const hay = `${tx.description} ${tx.merchant ?? ""} ${tx.notes}`.toLowerCase();
      if (!hay.includes(filters.search.toLowerCase())) continue;
    }

    // Drafts NEVER affect posted financial reports
    if (tx.status !== "posted") continue;

    const sign = tx.reverses_transaction_id ? -1 : 1;

    // Expected future income is tracked strictly separately from received income
    if (tx.is_expected) {
      if (tx.type === "income") {
        expectedIncomeMinor += sign * tx.amount_minor;
      }
      continue;
    }

    if (tx.type === "transfer") {
      // Transfers NEVER count as income or expense
      transferVolumeMinor += sign * tx.amount_minor;
      continue;
    }

    if (tx.type === "adjustment") {
      adjustmentsNetMinor +=
        sign * (tx.adjustment_direction === "debit" ? -tx.amount_minor : tx.amount_minor);
      continue;
    }

    if (tx.type === "income") {
      if (tx.is_refund) {
        refundsMinor += sign * tx.amount_minor;
      } else {
        incomeMinor += sign * tx.amount_minor;
      }
      continue;
    }

    if (tx.type === "expense") {
      if (tx.is_refund) {
        refundsMinor += sign * tx.amount_minor;
        continue;
      }
      expenseMinor += sign * tx.amount_minor;

      if (tx.splits.length > 0) {
        for (const split of tx.splits) {
          addCatSpend(
            split.category_id,
            split.category_name_snapshot ?? null,
            sign * split.amount_minor,
            sign
          );
        }
      } else {
        addCatSpend(tx.category_id, tx.category_name_snapshot, sign * tx.amount_minor, sign);
      }
    }
  }

  const spendingByCategory: CategorySpendingItem[] = Array.from(categorySpendMap.values())
    .filter((x) => x.amount > 0 && x.count > 0)
    .map((x) => ({
      category_id: x.category_id,
      category_name: x.name,
      color: x.color,
      amount_minor: x.amount,
      transaction_count: x.count,
    }))
    .sort((a, b) => b.amount_minor - a.amount_minor);

  return {
    incomeMinor,
    expenseMinor,
    refundsMinor,
    adjustmentsNetMinor,
    expectedIncomeMinor,
    netCashFlowMinor: incomeMinor - expenseMinor,
    transferVolumeMinor,
    spendingByCategory,
  };
}

export const SUPPORTED_CURRENCIES: readonly CurrencyCode[] = ["IDR", "USD", "SGD", "JPY"];

export function computeTransactionMonths(
  rows: ReadonlyArray<Pick<BalanceLedgerRow, "local_date" | "deleted_at">>
): string[] {
  const keys = new Set<string>();
  for (const row of rows) {
    if (!row.deleted_at && row.local_date.length >= 7) {
      keys.add(row.local_date.slice(0, 7));
    }
  }
  return Array.from(keys).sort().reverse();
}

export function computeCategoryUsageCounts(
  rows: ReadonlyArray<Pick<BalanceLedgerRow, "id" | "type" | "category_id" | "deleted_at">>,
  splitRefs: ReadonlyArray<SplitCategoryRef>
): Record<string, number> {
  const splitsByTx = new Map<string, Array<string | null>>();
  for (const ref of splitRefs) {
    const list = splitsByTx.get(ref.transaction_id) ?? [];
    list.push(ref.category_id);
    splitsByTx.set(ref.transaction_id, list);
  }
  const counts: Record<string, number> = {};
  for (const row of rows) {
    if (row.deleted_at || row.type === "transfer") continue;
    const txSplits = splitsByTx.get(row.id);
    if (txSplits && txSplits.length > 0) {
      for (const catId of txSplits) {
        if (catId) {
          counts[catId] = (counts[catId] ?? 0) + 1;
        }
      }
    } else if (row.category_id) {
      counts[row.category_id] = (counts[row.category_id] ?? 0) + 1;
    }
  }
  return counts;
}

export function computeScopedMonthlyReport(params: {
  monthKey: string;
  accounts: Account[];
  categories: Category[];
  balanceLedgerRows: ReadonlyArray<BalanceLedgerRow>;
  periodTransactions: Transaction[];
  draftCount: number;
  budgets: Budget[];
  savingsGoals: SavingsGoal[];
  filters?: TransactionFilters;
  reconciliations?: AccountReconciliation[];
}): MonthlyReportSummary {
  const {
    monthKey,
    accounts,
    categories,
    balanceLedgerRows,
    periodTransactions,
    draftCount,
    budgets,
    savingsGoals,
    filters,
    reconciliations = [],
  } = params;
  const bounds = getMonthDateBounds(monthKey);
  const prevMonthKey = getPreviousMonthKey(monthKey);
  const prevBounds = getMonthDateBounds(prevMonthKey);

  const categoriesById = new Map(categories.map((c) => [c.id, c]));
  const accountBalances = computeAllAccountBalances(accounts, balanceLedgerRows, reconciliations);

  // Total active balances exclude archived accounts, while net worth includes all
  const totalActiveBalance = accountBalances
    .filter((a) => !a.is_archived)
    .reduce((acc, a) => acc + a.current_balance_minor, 0);
  const totalNetWorth = accountBalances.reduce((acc, a) => acc + a.current_balance_minor, 0);

  const curr = summarizePeriodTotals(
    periodTransactions,
    bounds.startDate,
    bounds.endDate,
    categoriesById,
    filters
  );
  const prev = summarizePeriodTotals(
    periodTransactions,
    prevBounds.startDate,
    prevBounds.endDate,
    categoriesById,
    filters
  );

  const spendByCatId = new Map<string, number>();
  for (const item of curr.spendingByCategory) {
    if (item.category_id) spendByCatId.set(item.category_id, item.amount_minor);
  }

  const budgetUsage: BudgetUsageItem[] = budgets
    .filter((b) => b.month_key === monthKey)
    .map((b) => {
      const cat = categoriesById.get(b.category_id);
      const spent = spendByCatId.get(b.category_id) ?? 0;
      return {
        budget_id: b.id,
        category_id: b.category_id,
        category_name: cat?.name ?? "Category",
        budget_minor: b.amount_minor,
        spent_minor: spent,
        remaining_minor: b.amount_minor - spent,
        ratio: b.amount_minor > 0 ? spent / b.amount_minor : 0,
      };
    });

  const savingsProgress: SavingsGoalProgressItem[] = savingsGoals
    .filter((g) => !g.is_archived && (g.status ?? "active") === "active")
    .map((g) => {
      const effectiveSaved = g.current_saved_minor;
      return {
        ...g,
        effective_saved_minor: effectiveSaved,
        progress_ratio:
          g.target_amount_minor > 0 ? effectiveSaved / g.target_amount_minor : 0,
      };
    });

  return {
    month_key: monthKey,
    start_date: bounds.startDate,
    end_date: bounds.endDate,
    total_active_balance_minor: totalActiveBalance,
    total_net_worth_minor: totalNetWorth,
    income_minor: curr.incomeMinor,
    expense_minor: curr.expenseMinor,
    refunds_minor: curr.refundsMinor,
    adjustments_net_minor: curr.adjustmentsNetMinor,
    expected_income_minor: curr.expectedIncomeMinor,
    net_cash_flow_minor: curr.netCashFlowMinor,
    transfer_volume_minor: curr.transferVolumeMinor,
    draft_count: draftCount,
    previous_period: {
      month_key: prevMonthKey,
      income_minor: prev.incomeMinor,
      expense_minor: prev.expenseMinor,
      net_cash_flow_minor: prev.netCashFlowMinor,
    },
    spending_by_category: curr.spendingByCategory,
    budget_usage: budgetUsage,
    savings_progress: savingsProgress,
    account_balances: accountBalances,
  };
}

export function computeMonthlySummariesByCurrency(params: {
  monthKey: string;
  accounts: Account[];
  categories: Category[];
  balanceLedgerRows: ReadonlyArray<BalanceLedgerRow>;
  periodTransactions: Transaction[];
  budgets: Budget[];
  savingsGoals: SavingsGoal[];
  filters?: TransactionFilters;
  reconciliations?: AccountReconciliation[];
}): Partial<Record<CurrencyCode, MonthlyReportSummary>> {
  const {
    monthKey,
    accounts,
    categories,
    balanceLedgerRows,
    periodTransactions,
    budgets,
    savingsGoals,
    filters,
    reconciliations = [],
  } = params;
  const present = new Set<CurrencyCode>();
  const supported = new Set<string>(SUPPORTED_CURRENCIES);
  const add = (cur: string | undefined | null) => {
    if (cur && supported.has(cur)) present.add(cur as CurrencyCode);
  };
  for (const a of accounts) add(a.currency);
  for (const t of periodTransactions) add(t.currency);
  for (const b of budgets) add(b.currency ?? "IDR");
  for (const g of savingsGoals) add(g.currency ?? "IDR");

  const result: Partial<Record<CurrencyCode, MonthlyReportSummary>> = {};
  for (const cur of SUPPORTED_CURRENCIES) {
    if (!present.has(cur)) continue;
    const curRows = balanceLedgerRows.filter((r) => r.currency === cur);
    const curDraftCount = curRows.filter((r) => !r.deleted_at && r.status === "draft").length;
    result[cur] = computeScopedMonthlyReport({
      monthKey,
      accounts: accounts.filter((a) => a.currency === cur),
      categories,
      balanceLedgerRows: curRows,
      periodTransactions: periodTransactions.filter((t) => t.currency === cur),
      draftCount: curDraftCount,
      budgets: budgets.filter((b) => (b.currency ?? "IDR") === cur),
      savingsGoals: savingsGoals.filter((g) => (g.currency ?? "IDR") === cur),
      filters,
      reconciliations,
    });
  }
  return result;
}

export function computeMonthlyReport(params: {
  monthKey: string;
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  savingsGoals: SavingsGoal[];
  filters?: TransactionFilters;
  reconciliations?: AccountReconciliation[];
}): MonthlyReportSummary {
  const draftCount = params.transactions.filter(
    (tx) => !tx.deleted_at && tx.status === "draft"
  ).length;
  return computeScopedMonthlyReport({
    monthKey: params.monthKey,
    accounts: params.accounts,
    categories: params.categories,
    balanceLedgerRows: params.transactions,
    periodTransactions: params.transactions,
    draftCount,
    budgets: params.budgets,
    savingsGoals: params.savingsGoals,
    filters: params.filters,
    reconciliations: params.reconciliations,
  });
}

/**
 * Checks whether a candidate transaction looks like a duplicate of a recent existing transaction.
 * Does NOT flag solely on same date + same amount without context, unless amount+account+type match.
 */
export function detectPossibleDuplicate(
  candidate: {
    local_date: string;
    amount_minor: number;
    type: Transaction["type"];
    account_id?: string | null;
    merchant?: string | null;
    description?: string | null;
  },
  existing: Transaction[]
): { duplicate: boolean; matched_transaction_id?: string; reason?: string } {
  const minDate = addDaysToLocalDate(candidate.local_date, -1);
  const maxDate = addDaysToLocalDate(candidate.local_date, 1);
  const candText = `${candidate.merchant ?? ""} ${candidate.description ?? ""}`
    .trim()
    .toLowerCase();

  for (const tx of existing) {
    if (tx.deleted_at) continue;
    if (tx.amount_minor !== candidate.amount_minor) continue;
    if (tx.type !== candidate.type) continue;
    if (tx.local_date < minDate || tx.local_date > maxDate) continue;

    const sameAccount =
      candidate.account_id && tx.account_id === candidate.account_id;
    const txText = `${tx.merchant ?? ""} ${tx.description}`.trim().toLowerCase();
    const similarText =
      Boolean(candText && txText) &&
      (txText.includes(candText) || candText.includes(txText));

    if (tx.local_date === candidate.local_date && (sameAccount || similarText)) {
      return {
        duplicate: true,
        matched_transaction_id: tx.id,
        reason: `Transaksi serupa ditemukan pada ${tx.local_date} (${tx.description || tx.merchant || "tanpa keterangan"}).`,
      };
    }
  }

  return { duplicate: false };
}

export function validateSavingsGoalTransition(
  prev: Pick<SavingsGoal, "status" | "is_archived" | "completed_at" | "cancelled_at">,
  patch: { status?: SavingsGoalStatus; is_archived?: boolean },
  nowIso: string = new Date().toISOString()
): {
  status: SavingsGoalStatus;
  is_archived: boolean;
  completed_at: string | null;
  cancelled_at: string | null;
} {
  const currStatus: SavingsGoalStatus = prev.status ?? (prev.is_archived ? "archived" : "active");

  if (patch.status !== undefined && patch.is_archived !== undefined) {
    if (patch.status === "archived" && patch.is_archived === false) {
      throw new ValidationError("Status archived tidak konsisten dengan is_archived=false.");
    }
    if (patch.status !== "archived" && patch.is_archived === true) {
      throw new ValidationError("is_archived=true hanya valid bersama status='archived'.");
    }
  }

  let nextStatus: SavingsGoalStatus = currStatus;
  if (patch.status !== undefined) {
    nextStatus = patch.status;
  } else if (patch.is_archived === true) {
    nextStatus = "archived";
  } else if (patch.is_archived === false && currStatus === "archived") {
    nextStatus = "active";
  }

  if (nextStatus !== currStatus) {
    if (currStatus === "active") {
      // active -> completed | cancelled | archived are all valid
    } else if (currStatus === "completed" || currStatus === "cancelled") {
      if (nextStatus !== "archived") {
        throw new ConflictError(
          `Target berstatus ${currStatus} hanya dapat diarsipkan, tidak dapat diubah ke ${nextStatus}.`,
          "invalid_goal_transition"
        );
      }
    } else if (currStatus === "archived") {
      if (prev.completed_at || prev.cancelled_at) {
        throw new ConflictError(
          "Target yang sudah selesai atau dibatalkan sebelumnya tidak dapat dibuka kembali dari arsip.",
          "invalid_goal_transition"
        );
      }
      if (nextStatus !== "active") {
        throw new ConflictError(
          `Target arsip hanya dapat diaktifkan kembali ke status active.`,
          "invalid_goal_transition"
        );
      }
    }
  }

  let nextCompletedAt = prev.completed_at ?? null;
  let nextCancelledAt = prev.cancelled_at ?? null;
  if (nextStatus === "completed") {
    nextCompletedAt = prev.completed_at ?? nowIso;
    nextCancelledAt = null;
  } else if (nextStatus === "cancelled") {
    nextCancelledAt = prev.cancelled_at ?? nowIso;
    nextCompletedAt = null;
  }

  return {
    status: nextStatus,
    is_archived: nextStatus === "archived",
    completed_at: nextCompletedAt,
    cancelled_at: nextCancelledAt,
  };
}

export function assertCanDeleteSavingsGoal(
  goal: Pick<
    SavingsGoal,
    "current_saved_minor" | "linked_account_id" | "status" | "is_archived" | "completed_at" | "cancelled_at"
  >
): void {
  const status = goal.status ?? (goal.is_archived ? "archived" : "active");
  if (
    goal.current_saved_minor > 0 ||
    Boolean(goal.linked_account_id) ||
    status === "completed" ||
    status === "cancelled" ||
    Boolean(goal.completed_at) ||
    Boolean(goal.cancelled_at)
  ) {
    throw new ConflictError(
      "Target tabungan yang sudah memiliki progres, akun tertaut, atau riwayat selesai/batal tidak dapat dihapus permanen. Gunakan arsip.",
      "goal_in_use"
    );
  }
}
