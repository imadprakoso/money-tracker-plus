import type {
  Account,
  AccountReconciliation,
  Budget,
  Category,
  CurrencyCode,
  SavingsGoal,
  Transaction,
  TransactionType,
} from "@/domain/types";
import { toLocalDate } from "@/domain/dates";
import type { BalanceLedgerRow } from "@/domain/ledger";
import { getAccountDeltaMinor } from "@/domain/ledger";
import type { Language } from "@/components/i18n/translations";
import { escapeCsvCell } from "@/components/ui/formatters";

export interface ReportSplitAmountRef {
  transaction_id: string;
  category_id: string | null;
  amount_minor: number;
}

export interface ReportInterval {
  start: string;
  end: string;
}

export interface ReportFilter extends ReportInterval {
  accountId: string;
  categoryId: string;
  type: "" | "income" | "expense" | "transfer" | "adjustment";
}

export type ReportGrain = "day" | "week" | "month";
export type ReportRangePreset =
  | "this"
  | "last"
  | "three"
  | "six"
  | "year"
  | "lastYear"
  | "custom";

export function parseUtcDayMs(day: string): number {
  return Date.parse(`${day}T00:00:00Z`);
}

export function stampUtcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function shiftIsoDay(day: string, deltaDays: number): string {
  return stampUtcDay(new Date(parseUtcDayMs(day) + 86_400_000 * deltaDays));
}

export function shiftMonthStart(day: string, offsetMonths = 0): string {
  const d = new Date(parseUtcDayMs(`${day.slice(0, 7)}-01`));
  d.setUTCMonth(d.getUTCMonth() + offsetMonths);
  return stampUtcDay(d);
}

export function countDaysInclusive(interval: ReportInterval): number {
  return (
    1 +
    Math.round(
      (parseUtcDayMs(interval.end) - parseUtcDayMs(interval.start)) / 86_400_000
    )
  );
}

export function countMonthsSpan(interval: ReportInterval): number {
  const a = new Date(parseUtcDayMs(interval.start));
  const b = new Date(parseUtcDayMs(interval.end));
  return (
    (b.getUTCFullYear() - a.getUTCFullYear()) * 12 +
    (b.getUTCMonth() - a.getUTCMonth()) +
    1
  );
}

export function getPresetRange(
  preset: Exclude<ReportRangePreset, "custom">,
  todayLocalDate: string
): ReportInterval {
  const year = Number(todayLocalDate.slice(0, 4));
  if (preset === "year") {
    return { start: `${year}-01-01`, end: todayLocalDate };
  }
  if (preset === "lastYear") {
    return { start: `${year - 1}-01-01`, end: `${year - 1}-12-31` };
  }
  if (preset === "last") {
    return {
      start: shiftMonthStart(todayLocalDate, -1),
      end: shiftIsoDay(shiftMonthStart(todayLocalDate, 0), -1),
    };
  }
  const offset = preset === "six" ? -5 : preset === "three" ? -2 : 0;
  return {
    start: shiftMonthStart(todayLocalDate, offset),
    end: todayLocalDate,
  };
}

export function getPreviousInterval(interval: ReportInterval): ReportInterval {
  const monthsCount = countMonthsSpan(interval);
  if (
    interval.start.endsWith("-01") &&
    shiftIsoDay(interval.end, 1).endsWith("-01")
  ) {
    return {
      start: shiftMonthStart(interval.start, -monthsCount),
      end: shiftIsoDay(interval.start, -1),
    };
  }
  const len = countDaysInclusive(interval);
  return {
    start: shiftIsoDay(interval.start, -len),
    end: shiftIsoDay(interval.start, -1),
  };
}

export function getAutoGrain(interval: ReportInterval): ReportGrain {
  const d = countDaysInclusive(interval);
  if (d <= 31) return "day";
  if (d <= 75) return "week";
  return "month";
}

export function touchesAccount(
  tx: Pick<Transaction, "account_id" | "destination_account_id">,
  accountId: string
): boolean {
  if (!accountId) return true;
  return tx.account_id === accountId || tx.destination_account_id === accountId;
}

export function getFilteredExpenseAmountMinor(
  tx: Transaction,
  categoryId?: string
): number {
  if (!categoryId) {
    return tx.amount_minor;
  }
  if (tx.splits.length > 0) {
    return tx.splits.reduce(
      (sum, split) => (split.category_id === categoryId ? sum + split.amount_minor : sum),
      0
    );
  }
  return tx.category_id === categoryId ? tx.amount_minor : 0;
}

function getLedgerRowFilteredExpenseAmountMinor(
  row: BalanceLedgerRow,
  splits: ReportSplitAmountRef[] | undefined,
  categoryId?: string
): number {
  if (!categoryId) {
    return row.amount_minor;
  }
  if (splits && splits.length > 0) {
    return splits.reduce(
      (sum, split) => (split.category_id === categoryId ? sum + split.amount_minor : sum),
      0
    );
  }
  return row.category_id === categoryId ? row.amount_minor : 0;
}

function matchesNonDateFilter(
  tx: Transaction,
  filter: ReportFilter,
  currency: CurrencyCode
): boolean {
  if (tx.deleted_at) return false;
  if (tx.status !== "posted") return false;
  if (tx.is_expected) return false;
  if (tx.currency !== currency) return false;
  if (!touchesAccount(tx, filter.accountId)) return false;
  if (filter.type && tx.type !== filter.type) return false;
  if (filter.categoryId) {
    if (tx.type === "transfer" || tx.type === "adjustment") return false;
    if (tx.splits.length > 0) {
      if (!tx.splits.some((s) => s.category_id === filter.categoryId)) return false;
    } else if (tx.category_id !== filter.categoryId) {
      return false;
    }
  }
  return true;
}

function matchesLedgerRowNonDateFilter(
  row: BalanceLedgerRow,
  splits: ReportSplitAmountRef[] | undefined,
  filter: ReportFilter,
  currency: CurrencyCode
): boolean {
  if (row.deleted_at) return false;
  if (row.status !== "posted") return false;
  if (row.is_expected) return false;
  if (row.currency !== currency) return false;
  if (!touchesAccount(row, filter.accountId)) return false;
  if (filter.type && row.type !== filter.type) return false;
  if (filter.categoryId) {
    if (row.type === "transfer" || row.type === "adjustment") return false;
    if (splits && splits.length > 0) {
      if (!splits.some((s) => s.category_id === filter.categoryId)) return false;
    } else if (row.category_id !== filter.categoryId) {
      return false;
    }
  }
  return true;
}

export interface ReportCategoryItem {
  categoryId: string;
  categoryName: string;
  amountMinor: number;
  transactionCount: number;
}

export interface ReportAccountMovement {
  id: string;
  name: string;
  openingMinor: number;
  incomeMinor: number;
  expensesMinor: number;
  transferInMinor: number;
  transferOutMinor: number;
  adjustmentMinor: number;
  closingMinor: number;
}

export interface ReportBudgetProgress {
  id: string;
  categoryId: string;
  categoryName: string;
  limitMinor: number;
  spentMinor: number;
  percent: number;
}

export interface ReportBucketPoint {
  start: string;
  end: string;
  incomeMinor: number;
  expensesMinor: number;
  netMinor: number;
}

export interface ComputedReport {
  currency: CurrencyCode;
  incomeMinor: number;
  expensesMinor: number;
  netMinor: number;
  endingMinor: number;
  rate: number | null;
  refundsMinor: number;
  adjustmentsNetMinor: number;
  transferVolumeMinor: number;
  categories: ReportCategoryItem[];
  accounts: ReportAccountMovement[];
  budgets: ReportBudgetProgress[];
  goals: SavingsGoal[];
  rows: Transaction[];
  postedCount: number;
}

export type ReportSummary = Omit<ComputedReport, "rows">;

function buildReportFromInputs(params: {
  accounts: Account[];
  categories: Category[];
  rows: Transaction[];
  priorOpeningDeltaByAccountId: Map<string, number>;
  budgets: Budget[];
  savingsGoals: SavingsGoal[];
  filter: ReportFilter;
  currency: CurrencyCode;
  reconciliations: AccountReconciliation[];
}): ComputedReport {
  const {
    accounts,
    categories,
    rows,
    priorOpeningDeltaByAccountId,
    budgets,
    savingsGoals,
    filter,
    currency,
    reconciliations,
  } = params;

  const catsById = new Map(categories.map((c) => [c.id, c]));

  let incomeMinor = 0;
  let expensesMinor = 0;
  let refundsMinor = 0;
  let adjustmentsNetMinor = 0;
  let transferVolumeMinor = 0;

  const catSpendMap = new Map<
    string,
    { categoryId: string; categoryName: string; amount: number; count: number }
  >();

  const addCat = (
    catId: string | null,
    snapshot: string | null,
    amt: number,
    countDelta: number
  ) => {
    const key = catId ?? "__uncategorized__";
    const cat = catId ? catsById.get(catId) : undefined;
    const name = cat?.name ?? snapshot ?? "Lainnya";
    const entry = catSpendMap.get(key) ?? {
      categoryId: catId ?? "Lainnya",
      categoryName: name,
      amount: 0,
      count: 0,
    };
    entry.amount += amt;
    entry.count += countDelta;
    catSpendMap.set(key, entry);
  };

  for (const tx of rows) {
    const sign = tx.reverses_transaction_id ? -1 : 1;

    if (tx.type === "transfer") {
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
      expensesMinor += sign * getFilteredExpenseAmountMinor(tx, filter.categoryId);
      if (tx.splits.length > 0) {
        for (const split of tx.splits) {
          if (filter.categoryId && split.category_id !== filter.categoryId) {
            continue;
          }
          addCat(
            split.category_id,
            split.category_name_snapshot ?? null,
            sign * split.amount_minor,
            sign
          );
        }
      } else {
        addCat(
          tx.category_id,
          tx.category_name_snapshot,
          sign * tx.amount_minor,
          sign
        );
      }
    }
  }

  const categoriesSummary: ReportCategoryItem[] = Array.from(catSpendMap.values())
    .filter((c) => c.amount > 0 && c.count > 0)
    .map((c) => ({
      categoryId: c.categoryId,
      categoryName: c.categoryName,
      amountMinor: c.amount,
      transactionCount: c.count,
    }))
    .sort((a, b) => b.amountMinor - a.amountMinor);

  const scopedAccounts = accounts.filter(
    (a) =>
      a.currency === currency &&
      (!filter.accountId || a.id === filter.accountId)
  );

  const accountMovements: ReportAccountMovement[] = scopedAccounts.map((acc) => {
    const hasNarrowTypeOrCat = Boolean(filter.categoryId || filter.type);
    const activeRecs = reconciliations.filter(
      (r) =>
        r.account_id === acc.id &&
        (r.status === "posted" || r.status === "reversed")
    );
    const priorRecAdj = hasNarrowTypeOrCat
      ? 0
      : activeRecs.reduce((sum, r) => {
          const recLocalDate = toLocalDate(r.cutoff_at, r.business_timezone || "Asia/Jakarta");
          return recLocalDate < filter.start ? sum + r.difference_minor : sum;
        }, 0);
    const periodRecAdj = hasNarrowTypeOrCat
      ? 0
      : activeRecs.reduce((sum, r) => {
          const recLocalDate = toLocalDate(r.cutoff_at, r.business_timezone || "Asia/Jakarta");
          return recLocalDate >= filter.start && recLocalDate <= filter.end
            ? sum + r.difference_minor
            : sum;
        }, 0);
    const openingMinor =
      (hasNarrowTypeOrCat ? 0 : acc.opening_balance_minor) +
      priorRecAdj +
      (priorOpeningDeltaByAccountId.get(acc.id) ?? 0);

    let accIncome = 0;
    let accExpenses = 0;
    let accTransferIn = 0;
    let accTransferOut = 0;
    let accAdjustment = periodRecAdj;

    for (const tx of rows) {
      if (!touchesAccount(tx, acc.id)) continue;
      const sign = tx.reverses_transaction_id ? -1 : 1;

      if (tx.type === "income" && !tx.is_refund && tx.account_id === acc.id) {
        accIncome += sign * tx.amount_minor;
      } else if (
        tx.type === "expense" &&
        !tx.is_refund &&
        tx.account_id === acc.id
      ) {
        accExpenses += sign * getFilteredExpenseAmountMinor(tx, filter.categoryId);
      } else if (tx.type === "transfer") {
        // Reversal already swapped account_id and destination_account_id
        if (tx.account_id === acc.id) accTransferOut += tx.amount_minor;
        if (tx.destination_account_id === acc.id) accTransferIn += tx.amount_minor;
      } else {
        // Refunds & adjustments directly mapped via authoritative ledger delta
        accAdjustment += getAccountDeltaMinor(tx, acc.id);
      }
    }

    const closingMinor =
      openingMinor +
      accIncome -
      accExpenses +
      accTransferIn -
      accTransferOut +
      accAdjustment;

    return {
      id: acc.id,
      name: acc.name,
      openingMinor,
      incomeMinor: accIncome,
      expensesMinor: accExpenses,
      transferInMinor: accTransferIn,
      transferOutMinor: accTransferOut,
      adjustmentMinor: accAdjustment,
      closingMinor,
    };
  });

  const monthsCount = countMonthsSpan(filter);
  const spendByCatId = new Map(
    categoriesSummary.map((c) => [c.categoryId, c.amountMinor])
  );
  const budgetItems: ReportBudgetProgress[] = budgets
    .filter(
      (b) =>
        b.currency === currency &&
        (!filter.categoryId || b.category_id === filter.categoryId) &&
        (!filter.type || filter.type === "expense")
    )
    .map((b) => {
      const cat = catsById.get(b.category_id);
      const limitMinor = b.amount_minor * monthsCount;
      const spentMinor = spendByCatId.get(b.category_id) ?? 0;
      return {
        id: b.id,
        categoryId: b.category_id,
        categoryName: cat?.name ?? "Kategori",
        limitMinor,
        spentMinor,
        percent: limitMinor > 0 ? (spentMinor / limitMinor) * 100 : 0,
      };
    });

  const netMinor = incomeMinor - expensesMinor;
  const endingMinor = accountMovements.reduce(
    (sum, acc) => sum + acc.closingMinor,
    0
  );
  const rate = incomeMinor > 0 ? (netMinor / incomeMinor) * 100 : null;

  return {
    currency,
    incomeMinor,
    expensesMinor,
    netMinor,
    endingMinor,
    rate,
    refundsMinor,
    adjustmentsNetMinor,
    transferVolumeMinor,
    categories: categoriesSummary,
    accounts: accountMovements,
    budgets: budgetItems,
    goals: savingsGoals.filter((g) => g.currency === currency && !g.is_archived),
    rows,
    postedCount: rows.length,
  };
}

function sortReportRows(rows: Transaction[]): Transaction[] {
  return [...rows].sort((a, b) => {
    if (a.local_date !== b.local_date) {
      return b.local_date.localeCompare(a.local_date);
    }
    return b.occurred_at.localeCompare(a.occurred_at);
  });
}

export function computeCanonicalReport(params: {
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  savingsGoals: SavingsGoal[];
  filter: ReportFilter;
  currency: CurrencyCode;
  reconciliations?: AccountReconciliation[];
}): ComputedReport {
  const {
    accounts,
    categories,
    transactions,
    budgets,
    savingsGoals,
    filter,
    currency,
    reconciliations = [],
  } = params;

  const scopedTxs = transactions.filter((tx) =>
    matchesNonDateFilter(tx, filter, currency)
  );
  const rows = sortReportRows(
    scopedTxs.filter((tx) => tx.local_date >= filter.start && tx.local_date <= filter.end)
  );

  const priorOpeningDeltaByAccountId = new Map<string, number>();
  for (const acc of accounts) {
    if (acc.currency !== currency || (filter.accountId && acc.id !== filter.accountId)) {
      continue;
    }
    const delta = scopedTxs.reduce((sum, tx) => {
      if (tx.local_date >= filter.start || !touchesAccount(tx, acc.id)) return sum;
      if (
        filter.categoryId &&
        tx.type === "expense" &&
        !tx.is_refund &&
        tx.account_id === acc.id
      ) {
        const sign = tx.reverses_transaction_id ? -1 : 1;
        return sum - sign * getFilteredExpenseAmountMinor(tx, filter.categoryId);
      }
      return sum + getAccountDeltaMinor(tx, acc.id);
    }, 0);
    priorOpeningDeltaByAccountId.set(acc.id, delta);
  }

  return buildReportFromInputs({
    accounts,
    categories,
    rows,
    priorOpeningDeltaByAccountId,
    budgets,
    savingsGoals,
    filter,
    currency,
    reconciliations,
  });
}

export function computeScopedCanonicalReport(params: {
  accounts: Account[];
  categories: Category[];
  balanceLedgerRows: BalanceLedgerRow[];
  splitAmountRefs?: ReportSplitAmountRef[];
  periodTransactions: Transaction[];
  budgets: Budget[];
  savingsGoals: SavingsGoal[];
  filter: ReportFilter;
  currency: CurrencyCode;
  reconciliations?: AccountReconciliation[];
}): ComputedReport {
  const {
    accounts,
    categories,
    balanceLedgerRows,
    splitAmountRefs = [],
    periodTransactions,
    budgets,
    savingsGoals,
    filter,
    currency,
    reconciliations = [],
  } = params;

  const rows = sortReportRows(
    periodTransactions.filter(
      (tx) =>
        matchesNonDateFilter(tx, filter, currency) &&
        tx.local_date >= filter.start &&
        tx.local_date <= filter.end
    )
  );

  const splitsByTxId = new Map<string, ReportSplitAmountRef[]>();
  if (filter.categoryId && splitAmountRefs.length > 0) {
    for (const ref of splitAmountRefs) {
      const existing = splitsByTxId.get(ref.transaction_id);
      if (existing) {
        existing.push(ref);
      } else {
        splitsByTxId.set(ref.transaction_id, [ref]);
      }
    }
  }

  const scopedPriorRows = balanceLedgerRows.filter(
    (row) =>
      row.local_date < filter.start &&
      matchesLedgerRowNonDateFilter(
        row,
        filter.categoryId ? splitsByTxId.get(row.id) : undefined,
        filter,
        currency
      )
  );

  const priorOpeningDeltaByAccountId = new Map<string, number>();
  for (const acc of accounts) {
    if (acc.currency !== currency || (filter.accountId && acc.id !== filter.accountId)) {
      continue;
    }
    const delta = scopedPriorRows.reduce((sum, row) => {
      if (!touchesAccount(row, acc.id)) return sum;
      if (
        filter.categoryId &&
        row.type === "expense" &&
        !row.is_refund &&
        row.account_id === acc.id
      ) {
        const sign = row.reverses_transaction_id ? -1 : 1;
        return (
          sum -
          sign *
            getLedgerRowFilteredExpenseAmountMinor(
              row,
              splitsByTxId.get(row.id),
              filter.categoryId
            )
        );
      }
      return sum + getAccountDeltaMinor(row, acc.id);
    }, 0);
    priorOpeningDeltaByAccountId.set(acc.id, delta);
  }

  return buildReportFromInputs({
    accounts,
    categories,
    rows,
    priorOpeningDeltaByAccountId,
    budgets,
    savingsGoals,
    filter,
    currency,
    reconciliations,
  });
}

export function computeBucketPoints(
  rows: Transaction[],
  interval: ReportInterval | ReportFilter,
  grain: ReportGrain,
  categoryId?: string
): ReportBucketPoint[] {
  const activeCategoryId =
    categoryId ?? ("categoryId" in interval ? interval.categoryId : undefined);
  const groups = new Map<string, Transaction[]>();

  for (const tx of rows) {
    if (
      tx.deleted_at ||
      tx.status !== "posted" ||
      tx.is_expected ||
      tx.type === "transfer" ||
      tx.type === "adjustment" ||
      tx.is_refund
    ) {
      continue;
    }
    if (tx.local_date < interval.start || tx.local_date > interval.end) {
      continue;
    }
    const rawStart =
      grain === "month"
        ? `${tx.local_date.slice(0, 7)}-01`
        : grain === "week"
          ? shiftIsoDay(
              interval.start,
              7 *
                Math.floor(
                  (parseUtcDayMs(tx.local_date) - parseUtcDayMs(interval.start)) /
                    (7 * 86_400_000)
                )
            )
          : tx.local_date;
    const key = rawStart < interval.start ? interval.start : rawStart;
    const list = groups.get(key) ?? [];
    list.push(tx);
    groups.set(key, list);
  }

  return Array.from(groups.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([start, items]) => {
      const naturalEnd =
        grain === "month"
          ? shiftIsoDay(shiftMonthStart(start, 1), -1)
          : shiftIsoDay(start, grain === "week" ? 6 : 0);
      const end = naturalEnd > interval.end ? interval.end : naturalEnd;

      let incomeMinor = 0;
      let expensesMinor = 0;
      for (const tx of items) {
        const sign = tx.reverses_transaction_id ? -1 : 1;
        if (tx.type === "income") incomeMinor += sign * tx.amount_minor;
        if (tx.type === "expense") {
          expensesMinor += sign * getFilteredExpenseAmountMinor(tx, activeCategoryId);
        }
      }

      return {
        start,
        end,
        incomeMinor,
        expensesMinor,
        netMinor: incomeMinor - expensesMinor,
      };
    });
}

export function buildReportSummaryCsv(params: {
  filter: ReportFilter;
  report: ComputedReport;
  previousReport?: ReportSummary;
  t: (s: string) => string;
}): string {
  const { filter, report, previousReport, t } = params;
  const rows: (string | number)[][] = [
    ["start", "end", "currency", "account_id", "category_id", "type"],
    [
      filter.start,
      filter.end,
      report.currency,
      filter.accountId,
      filter.categoryId,
      filter.type,
    ],
    ["metric", "amount_minor_or_percent", "previous"],
    ["income", report.incomeMinor, previousReport?.incomeMinor ?? ""],
    ["expenses", report.expensesMinor, previousReport?.expensesMinor ?? ""],
    ["net", report.netMinor, previousReport?.netMinor ?? ""],
    ["ending", report.endingMinor, previousReport?.endingMinor ?? ""],
    [
      "rate",
      report.rate === null ? "" : Number(report.rate.toFixed(2)),
      previousReport?.rate === null || previousReport?.rate === undefined
        ? ""
        : Number(previousReport.rate.toFixed(2)),
    ],
    ["category", "expense_minor", "previous_minor"],
  ];

  for (const cat of report.categories) {
    const prevCat = previousReport?.categories.find(
      (c) => c.categoryId === cat.categoryId
    );
    rows.push([
      t(cat.categoryName),
      cat.amountMinor,
      previousReport ? (prevCat?.amountMinor ?? 0) : "",
    ]);
  }

  rows.push([
    "account",
    "opening",
    "income",
    "expenses",
    "transfer_in",
    "transfer_out",
    "adjustment",
    "ending",
  ]);
  for (const acc of report.accounts) {
    rows.push([
      acc.name,
      acc.openingMinor,
      acc.incomeMinor,
      acc.expensesMinor,
      acc.transferInMinor,
      acc.transferOutMinor,
      acc.adjustmentMinor,
      acc.closingMinor,
    ]);
  }

  rows.push(["budget", "limit_minor", "spent_minor"]);
  for (const b of report.budgets) {
    rows.push([t(b.categoryName), b.limitMinor, b.spentMinor]);
  }

  return (
    "\uFEFF" +
    rows.map((r) => r.map((cell) => escapeCsvCell(cell)).join(",")).join("\r\n")
  );
}

export function buildReportDetailCsv(params: {
  rows: Transaction[];
  accounts: Account[];
  categories: Category[];
  language?: Language;
  t: (s: string) => string;
}): string {
  const { rows, accounts, categories, t } = params;
  const accMap = new Map(accounts.map((a) => [a.id, a.name]));
  const catMap = new Map(categories.map((c) => [c.id, c.name]));

  const header = [
    "id",
    "local_date",
    "type",
    "status",
    "account",
    "destination_account",
    "category",
    "description",
    "merchant",
    "amount_minor",
    "currency",
    "voided_at",
    "void_reason",
    "reversal_transaction_id",
    "reverses_transaction_id",
  ];

  const lines = rows.map((tx) => {
    const visualStatus = tx.voided_at
      ? "voided"
      : tx.reverses_transaction_id
        ? "reversal"
        : tx.status;
    return [
      tx.id,
      tx.local_date,
      tx.type as TransactionType,
      visualStatus,
      accMap.get(tx.account_id) ?? "",
      tx.destination_account_id
        ? accMap.get(tx.destination_account_id) ?? ""
        : "",
      tx.category_id
        ? t(catMap.get(tx.category_id) ?? tx.category_name_snapshot ?? "")
        : "",
      tx.description,
      tx.merchant ?? "",
      tx.amount_minor,
      tx.currency,
      tx.voided_at ?? "",
      tx.void_reason ?? "",
      tx.reversal_transaction_id ?? "",
      tx.reverses_transaction_id ?? "",
    ];
  });

  return (
    "\uFEFF" +
    [header, ...lines]
      .map((r) => r.map((cell) => escapeCsvCell(cell)).join(","))
      .join("\r\n")
  );
}
