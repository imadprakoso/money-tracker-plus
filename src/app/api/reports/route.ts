import { NextRequest } from "next/server";
import { assertValidUuid, ValidationError } from "@/domain/errors";
import type { CurrencyCode, Transaction, TransactionType } from "@/domain/types";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { listReconciliationsForSharedRead } from "@/lib/data/reconciliation-schema";
import { applyNoStoreHeaders, noStoreJson, toErrorResponse } from "@/lib/http";
import {
  computeBucketPoints,
  computeScopedCanonicalReport,
  getPreviousInterval,
  type ReportFilter,
} from "@/components/reports/report-engine";

const ALLOWED_CURRENCIES = new Set<CurrencyCode>(["IDR", "USD", "SGD", "JPY"]);
const ALLOWED_TYPES = new Set<TransactionType>([
  "income",
  "expense",
  "transfer",
  "adjustment",
]);
const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

function isValidCalendarDate(value: string): boolean {
  const match = ISO_DATE_REGEX.exec(value);
  if (!match) return false;
  if (value < "1900-01-01" || value > "9998-12-31") return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function parseReportQuery(sp: URLSearchParams): {
  filter: ReportFilter;
  currency: CurrencyCode;
} {
  const start = (sp.get("start") ?? "").trim();
  const end = (sp.get("end") ?? "").trim();
  if (!start || !end || !isValidCalendarDate(start) || !isValidCalendarDate(end)) {
    throw new ValidationError("Rentang tanggal laporan tidak valid.", "invalid_report_date");
  }
  if (start > end) {
    throw new ValidationError(
      "Tanggal awal laporan tidak boleh melebihi tanggal akhir.",
      "invalid_report_range"
    );
  }

  const rawCurrency = (sp.get("currency") ?? "IDR").trim().toUpperCase();
  if (!ALLOWED_CURRENCIES.has(rawCurrency as CurrencyCode)) {
    throw new ValidationError("Mata uang laporan tidak valid.", "invalid_report_currency");
  }
  const currency = rawCurrency as CurrencyCode;

  const rawType = (sp.get("type") ?? "").trim();
  if (rawType && !ALLOWED_TYPES.has(rawType as TransactionType)) {
    throw new ValidationError("Jenis transaksi laporan tidak valid.", "invalid_report_type");
  }
  const type = (rawType || "") as ReportFilter["type"];

  const rawAccountId = (sp.get("accountId") ?? "").trim();
  const accountId = rawAccountId ? assertValidUuid(rawAccountId, "accountId") : "";

  const rawCategoryId = (sp.get("categoryId") ?? "").trim();
  const categoryId = rawCategoryId ? assertValidUuid(rawCategoryId, "categoryId") : "";

  return {
    filter: { start, end, accountId, categoryId, type },
    currency,
  };
}

export async function GET(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return applyNoStoreHeaders(auth.response);

  try {
    const { filter, currency } = parseReportQuery(req.nextUrl.searchParams);
    const prevInterval = getPreviousInterval(filter);
    const prevFilter: ReportFilter = { ...filter, ...prevInterval };

    const repo = await getRepository();
    const accountsPromise = repo.listAccounts(auth.user.id, true);

    const [accounts, categories, readModel, budgets, savingsGoals, reconciliations] =
      await Promise.all([
        accountsPromise,
        repo.listCategories(auth.user.id, true),
        repo.getReportsReadModel(auth.user.id, {
          periodStartDate: prevInterval.start,
          periodEndDate: filter.end,
          includeSplitAmounts: Boolean(filter.categoryId),
        }),
        // Omit monthKey to preserve exact legacy Reports budget semantics.
        repo.listBudgets(auth.user.id),
        repo.listSavingsGoals(auth.user.id, true),
        listReconciliationsForSharedRead(repo, auth.user.id, undefined, {
          accounts: accountsPromise,
          includeWarnings: false,
        }),
      ]);

    const report = computeScopedCanonicalReport({
      accounts,
      categories,
      balanceLedgerRows: readModel.balance_ledger_rows,
      splitAmountRefs: readModel.split_amount_refs,
      periodTransactions: readModel.period_transactions,
      budgets,
      savingsGoals,
      filter,
      currency,
      reconciliations,
    });

    const previousReport = computeScopedCanonicalReport({
      accounts,
      categories,
      balanceLedgerRows: readModel.balance_ledger_rows,
      splitAmountRefs: readModel.split_amount_refs,
      periodTransactions: readModel.period_transactions,
      budgets,
      savingsGoals,
      filter: prevFilter,
      currency,
      reconciliations,
    });

    const hasPreviousData = previousReport.postedCount > 0;
    const previousBucketPoints = hasPreviousData
      ? {
          day: computeBucketPoints(
            previousReport.rows,
            prevInterval,
            "day",
            filter.categoryId
          ),
          week: computeBucketPoints(
            previousReport.rows,
            prevInterval,
            "week",
            filter.categoryId
          ),
          month: computeBucketPoints(
            previousReport.rows,
            prevInterval,
            "month",
            filter.categoryId
          ),
        }
      : { day: [], week: [], month: [] };

    // Bounded linked context: ONLY original/reversal rows referenced by current report.rows
    // that are not already present in report.rows.
    const reportRowIds = new Set(report.rows.map((tx) => tx.id));
    const lookupById = new Map<string, Transaction>();
    for (const tx of readModel.period_transactions) lookupById.set(tx.id, tx);
    for (const tx of readModel.linked_transactions) lookupById.set(tx.id, tx);

    const linkedMap = new Map<string, Transaction>();
    for (const tx of report.rows) {
      for (const linkedId of [tx.reverses_transaction_id, tx.reversal_transaction_id]) {
        if (!linkedId || reportRowIds.has(linkedId) || linkedMap.has(linkedId)) continue;
        const linked = lookupById.get(linkedId);
        if (linked) linkedMap.set(linked.id, linked);
      }
    }

    const { rows: _previousRows, ...previousReportSummary } = previousReport;
    void _previousRows;

    return noStoreJson({
      response_version: 1,
      filter,
      currency,
      previous_interval: prevInterval,
      report,
      previous_report: previousReportSummary,
      previous_bucket_points: previousBucketPoints,
      linked_transactions: Array.from(linkedMap.values()),
      accounts,
      categories,
    });
  } catch (err) {
    return applyNoStoreHeaders(toErrorResponse(err, 500));
  }
}
