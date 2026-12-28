"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, CalendarDays, ChevronDown, Plus, RotateCcw } from "lucide-react";
import type { MonthlyReportSummary } from "@/domain/ledger";
import { isActivePostedTransaction } from "@/domain/transaction-visibility";
import type { Account, Category, CurrencyCode, Transaction } from "@/domain/types";
import { getCurrentJakartaMonthKey } from "@/domain/dates";
import { useApp } from "@/components/Providers";
import { PageHeader } from "@/components/ui/PageHeader";
import { InlineFeedback } from "@/components/ui/Feedback";
import { DashboardSkeleton } from "@/components/ui/Skeleton";
import { Tile } from "@/components/ui/Tile";
import { StatusChip } from "@/components/ui/StatusChip";
import { PrivateMoney } from "@/components/ui/VisibilityButton";
import { resolveCategoryVisual } from "@/components/categories/category-icons";
import { formatDateShort, formatMonthHeading } from "@/components/ui/formatters";
import { BalanceCards } from "@/components/dashboard/BalanceCards";
import {
  CashFlowPanel,
  DraftReviewStrip,
  PlansPanel,
} from "@/components/dashboard/DashboardInsights";
import { TransactionDetailModal } from "@/components/transactions/TransactionDetailModal";
import { getTransactionDisplayTitle } from "@/components/transactions/transaction-display";

interface DashboardResponse {
  response_version?: number;
  summary: MonthlyReportSummary;
  summaries_by_currency?: Partial<Record<CurrencyCode, MonthlyReportSummary>>;
  drafts: Transaction[];
  recent_posted: Transaction[];
  transaction_context?: Transaction[];
  transaction_months?: string[];
  category_usage_counts?: Record<string, number>;
  categories: Category[];
  accounts: Account[];
}

export default function DashboardPage() {
  const { currency, language, t } = useApp();
  const [month, setMonth] = useState(() => getCurrentJakartaMonthKey());
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [selectedTxId, setSelectedTxId] = useState<string | null>(null);

  const transactionContext = useMemo(() => {
    const map = new Map<string, Transaction>();
    for (const tx of data?.transaction_context ?? []) map.set(tx.id, tx);
    for (const tx of data?.drafts ?? []) if (!map.has(tx.id)) map.set(tx.id, tx);
    for (const tx of data?.recent_posted ?? []) if (!map.has(tx.id)) map.set(tx.id, tx);
    return Array.from(map.values());
  }, [data]);
  const accountsList = useMemo(() => data?.accounts ?? [], [data]);

  const loadDashboard = useCallback(async (selectedMonth: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const dashRes = await fetch(
        `/api/dashboard?month=${encodeURIComponent(selectedMonth)}`,
        { cache: "no-store" }
      );
      if (!dashRes.ok) {
        setErrorMsg("Data belum dapat ditampilkan. Coba muat ulang ringkasan.");
        return;
      }
      const dashJson = (await dashRes.json()) as DashboardResponse;
      setData(dashJson);
    } catch {
      setErrorMsg("Data belum dapat ditampilkan. Coba muat ulang ringkasan.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard(month);
  }, [month, loadDashboard]);

  const monthOptions = useMemo(() => {
    const keys = new Set<string>([month, getCurrentJakartaMonthKey()]);
    for (const m of data?.transaction_months ?? []) {
      if (m.length >= 7) keys.add(m.slice(0, 7));
    }
    return Array.from(keys).sort().reverse();
  }, [data?.transaction_months, month]);

  const confirmDraft = async (txId: string) => {
    setActionBusyId(txId);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/transactions/${txId}/post`, {
        method: "POST",
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setFeedback("Draf berhasil diposting.");
        await loadDashboard(month);
      } else {
        setErrorMsg(
          typeof json.error === "string"
            ? json.error
            : "Gagal memposting draft."
        );
      }
    } catch {
      setErrorMsg("Gagal memposting draft.");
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
    if (!data) return null;
    const bookCurrency = currency as CurrencyCode;
    const hasCurrencyMap = Boolean(data.summaries_by_currency);
    const curSummary = hasCurrencyMap
      ? data.summaries_by_currency?.[bookCurrency]
      : data.summary;

    const bookAccounts = curSummary
      ? curSummary.account_balances
      : [];
    const totalActiveMinor = curSummary
      ? curSummary.total_active_balance_minor
      : 0;
    const incomeMinor = curSummary ? curSummary.income_minor : 0;
    const expenseMinor = curSummary ? curSummary.expense_minor : 0;
    const spendingByCategory = curSummary ? curSummary.spending_by_category : [];
    const bookBudgets = curSummary ? curSummary.budget_usage : [];
    const bookGoals = curSummary ? curSummary.savings_progress : [];

    const bookDrafts = data.drafts.filter((d) => d.currency === bookCurrency);
    const bookRecent = data.recent_posted.filter(
      (tx) => tx.currency === bookCurrency && isActivePostedTransaction(tx)
    );

    return {
      bookAccounts,
      totalActiveMinor,
      incomeMinor,
      expenseMinor,
      spendingByCategory,
      bookDrafts,
      bookRecent,
      bookBudgets,
      bookGoals,
    };
  }, [currency, data]);

  const catsById = useMemo(
    () => new Map((data?.categories ?? []).map((c) => [c.id, c])),
    [data?.categories]
  );

  const selectedTx = selectedTxId
    ? transactionContext.find((tx) => tx.id === selectedTxId) ?? null
    : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ringkasan"
        actions={
          <>
            <label className="quiet relative cursor-pointer gap-2 has-[:focus-visible]:outline has-[:focus-visible]:outline-primary max-sm:border-0 max-sm:bg-transparent max-sm:px-0">
              <CalendarDays
                size={17}
                className="hidden text-secondary sm:block"
                aria-hidden="true"
              />
              <span>{formatMonthHeading(month, language)}</span>
              <ChevronDown size={16} aria-hidden="true" />
              <select
                id="month-select"
                aria-label={t("Bulan transaksi")}
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                disabled={loading}
                className="absolute inset-0 w-full cursor-pointer rounded-full opacity-0"
              >
                {monthOptions.map((m) => (
                  <option key={m} value={m}>
                    {formatMonthHeading(m, language)}
                  </option>
                ))}
              </select>
            </label>
            <Link className="cta hidden text-sm sm:flex" href="/add">
              <Plus size={19} aria-hidden="true" />
              <span>{t("Catat Transaksi")}</span>
            </Link>
          </>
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
            onSelect={(id) => setSelectedTxId(id)}
            onPost={confirmDraft}
            onDelete={deleteDraft}
          />

          <section
            aria-labelledby="recent-heading"
            className="panel min-w-0 px-4 pb-2 pt-5 sm:px-7 sm:pb-3 sm:pt-7"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 id="recent-heading" className="text-lg font-medium">
                {t("Transaksi Terakhir")}
              </h2>
              <Link
                href="/transactions"
                className="pressable inline-flex items-center gap-1 text-sm text-secondary hover:text-primary"
              >
                <span>{t("Lihat Semua")}</span>
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </div>

            {bookData.bookRecent.length === 0 ? (
              <p className="py-8 text-center text-sm text-secondary">
                {t("Belum ada transaksi pada bulan ini.")}
              </p>
            ) : (
              <ul className="divide-y">
                {bookData.bookRecent.slice(0, 6).map((tx, idx) => {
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
                      style={{ "--item-index": Math.min(idx, 4) } as React.CSSProperties}
                      className="transaction-enter"
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedTxId(tx.id)}
                        className="group flex w-full min-w-0 items-center gap-2.5 overflow-hidden py-4 text-left sm:gap-4"
                      >
                        <Tile
                          circle
                          icon={isReversal ? RotateCcw : visual.icon}
                          color={
                            isTransfer || isReversal
                              ? "muted-foreground"
                              : visual.color
                          }
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium group-hover:text-primary">
                            {getTransactionDisplayTitle(tx, {
                              categoryName: cat?.name,
                              fallback: tx.type,
                            })}
                          </p>
                          <p className="mt-0.5 truncate whitespace-nowrap text-sm text-secondary">
                            {formatDateShort(tx.local_date, language)}
                          </p>
                        </div>
                        <div className="min-w-0 max-w-[42%] shrink-0 space-y-1 text-right text-sm sm:text-base">
                          <PrivateMoney
                            minor={isTransfer ? tx.amount_minor : signedMinor}
                            currency={tx.currency}
                            signed={!isTransfer}
                            className={
                              isVoided || isTransfer || isReversal
                                ? "text-foreground"
                                : tx.type === "income"
                                  ? "text-income"
                                  : "text-expense"
                            }
                          />
                          {(isVoided ||
                            isReversal ||
                            isTransfer ||
                            (tx.edit_count ?? 0) > 0 ||
                            Boolean(tx.edited_at)) && (
                            <div className="flex flex-wrap justify-end gap-1">
                              {isVoided && <StatusChip status="voided" />}
                              {isReversal && <StatusChip status="reversal" />}
                              {isTransfer && !isVoided && !isReversal && (
                                <StatusChip status="transfer" />
                              )}
                              {((tx.edit_count ?? 0) > 0 || Boolean(tx.edited_at)) && (
                                <StatusChip status="edited" />
                              )}
                            </div>
                          )}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <CashFlowPanel
            incomeMinor={bookData.incomeMinor}
            expenseMinor={bookData.expenseMinor}
            spendingByCategory={bookData.spendingByCategory}
            bookCurrency={currency as CurrencyCode}
          />

          <PlansPanel
            budgets={bookData.bookBudgets}
            goals={bookData.bookGoals}
            bookCurrency={currency as CurrencyCode}
            categoriesById={catsById}
          />
        </>
      ) : null}

      {selectedTx && (
        <TransactionDetailModal
          key={selectedTx.id}
          tx={selectedTx}
          allTransactions={transactionContext}
          accounts={accountsList.map((acc) => {
            const withBal = bookData?.bookAccounts.find((b) => b.id === acc.id);
            return withBal ? { ...acc, current_balance_minor: withBal.current_balance_minor } : acc;
          })}
          categories={data?.categories ?? []}
          onSelectTransaction={(id) => setSelectedTxId(id)}
          onMutated={async (message) => {
            setFeedback(message);
            await loadDashboard(month);
          }}
          onClose={() => setSelectedTxId(null)}
        />
      )}
    </div>
  );
}
