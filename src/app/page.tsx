"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CalendarDays, ChevronRight } from "lucide-react";
import type { MonthlyReportSummary } from "@/domain/ledger";
import type { Category, CurrencyCode, Transaction } from "@/domain/types";
import { getCurrentJakartaMonthKey } from "@/domain/dates";
import { useApp } from "@/components/Providers";
import { PageHeader } from "@/components/ui/PageHeader";
import { InlineFeedback } from "@/components/ui/Feedback";
import { DashboardSkeleton } from "@/components/ui/Skeleton";
import { Tile } from "@/components/ui/Tile";
import { StatusChip } from "@/components/ui/StatusChip";
import { PrivateMoney } from "@/components/ui/VisibilityButton";
import { resolveCategoryVisual } from "@/components/categories/category-icons";
import { formatDateShort } from "@/components/ui/formatters";
import { BalanceCards } from "@/components/dashboard/BalanceCards";
import {
  CashFlowPanel,
  DraftReviewStrip,
  PlansPanel,
} from "@/components/dashboard/DashboardInsights";

interface DashboardResponse {
  summary: MonthlyReportSummary;
  drafts: Transaction[];
  recent_posted: Transaction[];
  categories: Category[];
}

export default function DashboardPage() {
  const { currency, language, t } = useApp();
  const [month, setMonth] = useState(() => getCurrentJakartaMonthKey());
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [allTransactions, setAllTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadDashboard = useCallback(async (selectedMonth: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [dashRes, txRes] = await Promise.all([
        fetch(`/api/dashboard?month=${encodeURIComponent(selectedMonth)}`, {
          cache: "no-store",
        }),
        fetch(`/api/transactions`, { cache: "no-store" }),
      ]);
      if (!dashRes.ok) {
        setErrorMsg("Data belum dapat ditampilkan. Coba muat ulang ringkasan.");
        return;
      }
      const dashJson = (await dashRes.json()) as DashboardResponse;
      const txJson = txRes.ok
        ? ((await txRes.json()) as { transactions: Transaction[] })
        : { transactions: [] };
      setData(dashJson);
      setAllTransactions(txJson.transactions ?? []);
    } catch {
      setErrorMsg("Data belum dapat ditampilkan. Coba muat ulang ringkasan.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard(month);
  }, [month, loadDashboard]);

  const confirmDraft = async (txId: string) => {
    setActionBusyId(txId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/transactions/${txId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "posted" }),
      });
      if (res.ok) {
        setFeedback("Draf berhasil diposting.");
        await loadDashboard(month);
      }
    } finally {
      setActionBusyId(null);
    }
  };

  const deleteDraft = async (txId: string) => {
    setActionBusyId(txId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/transactions/${txId}`, { method: "DELETE" });
      if (res.ok) {
        setFeedback("Draf dihapus.");
        await loadDashboard(month);
      }
    } finally {
      setActionBusyId(null);
    }
  };

  const bookData = useMemo(() => {
    const s = data?.summary;
    if (!s || !data) return null;
    const bookAccounts = s.account_balances.filter(
      (a) => a.currency === currency
    );
    const activeBookAccounts = bookAccounts.filter((a) => !a.is_archived);
    const totalActiveMinor = activeBookAccounts.reduce(
      (sum, acc) => sum + acc.current_balance_minor,
      0
    );

    const monthStart = `${month}-01`;
    const monthEnd = `${month}-31`;
    const bookPostedMonth = allTransactions.filter(
      (tx) =>
        !tx.deleted_at &&
        tx.status === "posted" &&
        !tx.is_expected &&
        tx.currency === currency &&
        tx.local_date >= monthStart &&
        tx.local_date <= monthEnd
    );

    // Recompute book-scoped totals consistently with src/domain/ledger.ts
    let incomeMinor = 0;
    let expenseMinor = 0;
    let transferVolumeMinor = 0;
    const catMap = new Map<string, { category_id: string | null; category_name: string; amount_minor: number; transaction_count: number; color: string }>();
    const catsById = new Map(data.categories.map((c) => [c.id, c]));

    for (const tx of bookPostedMonth) {
      const sign = tx.reverses_transaction_id ? -1 : 1;
      if (tx.type === "income" && !tx.is_refund) {
        incomeMinor += sign * tx.amount_minor;
      } else if (tx.type === "expense" && !tx.is_refund) {
        expenseMinor += sign * tx.amount_minor;
        if (tx.splits.length > 0) {
          for (const split of tx.splits) {
            const cId = split.category_id;
            const c = cId ? catsById.get(cId) : undefined;
            const key = cId ?? "__uncat__";
            const entry = catMap.get(key) ?? {
              category_id: cId,
              category_name: c?.name ?? split.category_name_snapshot ?? "Lainnya",
              color: c?.color ?? "primary",
              amount_minor: 0,
              transaction_count: 0,
            };
            entry.amount_minor += sign * split.amount_minor;
            entry.transaction_count += sign;
            catMap.set(key, entry);
          }
        } else {
          const cId = tx.category_id;
          const c = cId ? catsById.get(cId) : undefined;
          const key = cId ?? "__uncat__";
          const entry = catMap.get(key) ?? {
            category_id: cId,
            category_name: c?.name ?? tx.category_name_snapshot ?? "Lainnya",
            color: c?.color ?? "primary",
            amount_minor: 0,
            transaction_count: 0,
          };
          entry.amount_minor += sign * tx.amount_minor;
          entry.transaction_count += sign;
          catMap.set(key, entry);
        }
      } else if (tx.type === "transfer") {
        transferVolumeMinor += sign * tx.amount_minor;
      }
    }

    const spendingByCategory = Array.from(catMap.values())
      .filter((x) => x.amount_minor > 0 && x.transaction_count > 0)
      .sort((a, b) => b.amount_minor - a.amount_minor);

    // Filter drafts & recent posted by active book currency
    const bookDrafts = data.drafts.filter((d) => d.currency === currency);
    const bookRecent = data.recent_posted.filter((tx) => tx.currency === currency);

    // Filter budgets & goals by active book currency (note: API defaults currency to IDR)
    const activeCatIds = new Set(bookAccounts.map(() => true));
    void activeCatIds;
    const bookBudgets = s.budget_usage.filter((b) => {
      const hasTxOrBook = currency === "IDR";
      return hasTxOrBook && Boolean(b.budget_id);
    });
    const bookGoals = s.savings_progress.filter((g) => g.currency === currency);

    return {
      bookAccounts,
      totalActiveMinor,
      incomeMinor,
      expenseMinor,
      transferVolumeMinor,
      spendingByCategory,
      bookDrafts,
      bookRecent,
      bookBudgets,
      bookGoals,
    };
  }, [allTransactions, currency, data, month]);

  const catsById = useMemo(
    () => new Map((data?.categories ?? []).map((c) => [c.id, c])),
    [data?.categories]
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ringkasan Keuangan"
        actions={
          <label className="inline-flex items-center gap-2 rounded-full border bg-card px-3.5 py-2 text-sm">
            <CalendarDays size={16} className="text-secondary" aria-hidden="true" />
            <span className="sr-only">{t("Bulan transaksi")}</span>
            <input
              id="month-select"
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="bg-transparent text-sm text-foreground focus:outline-none"
            />
          </label>
        }
      />

      {feedback && <InlineFeedback kind="success">{feedback}</InlineFeedback>}
      {errorMsg && (
        <div className="panel space-y-3 p-5">
          <InlineFeedback kind="error">{errorMsg}</InlineFeedback>
          <button
            type="button"
            className="quiet"
            onClick={() => loadDashboard(month)}
          >
            {t("Coba lagi")}
          </button>
        </div>
      )}

      {loading && !data ? (
        <DashboardSkeleton />
      ) : bookData && data ? (
        <>
          <BalanceCards
            totalBalanceMinor={bookData.totalActiveMinor}
            incomeMinor={bookData.incomeMinor}
            expenseMinor={bookData.expenseMinor}
            accounts={bookData.bookAccounts}
            bookCurrency={currency as CurrencyCode}
          />

          <DraftReviewStrip
            drafts={bookData.bookDrafts}
            busyId={actionBusyId}
            onPost={confirmDraft}
            onDelete={deleteDraft}
          />

          <CashFlowPanel
            incomeMinor={bookData.incomeMinor}
            expenseMinor={bookData.expenseMinor}
            transferVolumeMinor={bookData.transferVolumeMinor}
            spendingByCategory={bookData.spendingByCategory}
            categories={data.categories}
            bookCurrency={currency as CurrencyCode}
          />

          <section
            aria-labelledby="recent-heading"
            className="panel min-w-0 p-5 sm:p-7"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 id="recent-heading" className="text-lg font-medium">
                {t("Transaksi Terakhir")}
              </h2>
              <Link
                href="/transactions"
                className="text-xs font-medium text-primary hover:underline"
              >
                {t("Lihat Semua")}
              </Link>
            </div>

            {bookData.bookRecent.length === 0 ? (
              <p className="py-8 text-center text-sm text-secondary">
                {t("Belum ada transaksi pada bulan ini.")}
              </p>
            ) : (
              <ul className="mt-4 divide-y">
                {bookData.bookRecent.slice(0, 8).map((tx, idx) => {
                  const cat = tx.category_id ? catsById.get(tx.category_id) : undefined;
                  const visual = resolveCategoryVisual(
                    cat?.icon,
                    cat?.color,
                    cat?.name ?? tx.category_name_snapshot
                  );
                  const isTransfer = tx.type === "transfer";
                  const isVoided = Boolean(tx.voided_at);
                  const isReversal = Boolean(tx.reverses_transaction_id);
                  const signedMinor =
                    tx.type === "income"
                      ? tx.amount_minor
                      : tx.type === "expense"
                        ? -tx.amount_minor
                        : tx.amount_minor;

                  return (
                    <li
                      key={tx.id}
                      style={{ "--item-index": idx } as React.CSSProperties}
                      className="transaction-enter"
                    >
                      <Link
                        href={`/transactions?inspect=${encodeURIComponent(tx.id)}`}
                        className="group flex items-center gap-3 py-3.5 hover:opacity-90"
                      >
                        <Tile circle icon={visual.icon} color={visual.color} />
                        <div className="min-w-0 flex-1">
                          <p
                            className={`truncate font-medium ${
                              isVoided ? "line-through text-secondary" : ""
                            }`}
                          >
                            {tx.description ||
                              tx.merchant ||
                              cat?.name ||
                              tx.category_name_snapshot ||
                              tx.type}
                          </p>
                          <p className="truncate text-xs text-secondary">
                            {formatDateShort(tx.local_date, language)} ·{" "}
                            {isTransfer
                              ? t("Transfer")
                              : t(cat?.name ?? tx.category_name_snapshot ?? "Lainnya")}
                          </p>
                        </div>
                        <div className="shrink-0 space-y-1 text-right">
                          <PrivateMoney
                            minor={isTransfer ? tx.amount_minor : signedMinor}
                            currency={tx.currency}
                            signed={!isTransfer && !isVoided}
                            className={
                              isVoided || isTransfer
                                ? "text-secondary"
                                : tx.type === "income"
                                  ? "text-income"
                                  : ""
                            }
                          />
                          {(isVoided || isReversal || isTransfer) && (
                            <div className="flex justify-end gap-1">
                              {isVoided && <StatusChip status="voided" />}
                              {isReversal && <StatusChip status="reversal" />}
                              {isTransfer && !isVoided && !isReversal && (
                                <StatusChip status="transfer" />
                              )}
                            </div>
                          )}
                        </div>
                        <ChevronRight
                          size={17}
                          aria-hidden="true"
                          className="hidden text-secondary opacity-60 group-hover:opacity-100 sm:block"
                        />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <PlansPanel
            budgets={bookData.bookBudgets}
            goals={bookData.bookGoals}
            bookCurrency={currency as CurrencyCode}
          />
        </>
      ) : null}
    </div>
  );
}
