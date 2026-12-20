"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, CalendarDays, ChevronDown, Plus, RotateCcw } from "lucide-react";
import type { MonthlyReportSummary } from "@/domain/ledger";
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
  const [accountsList, setAccountsList] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [selectedTxId, setSelectedTxId] = useState<string | null>(null);

  const loadDashboard = useCallback(async (selectedMonth: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [dashRes, txRes, accRes] = await Promise.all([
        fetch(`/api/dashboard?month=${encodeURIComponent(selectedMonth)}`, {
          cache: "no-store",
        }),
        fetch(`/api/transactions`, { cache: "no-store" }),
        fetch(`/api/accounts?includeArchived=true`, { cache: "no-store" }),
      ]);
      if (!dashRes.ok) {
        setErrorMsg("Data belum dapat ditampilkan. Coba muat ulang ringkasan.");
        return;
      }
      const dashJson = (await dashRes.json()) as DashboardResponse;
      const txJson = txRes.ok
        ? ((await txRes.json()) as { transactions: Transaction[] })
        : { transactions: [] };
      const accJson = accRes.ok
        ? ((await accRes.json()) as { accounts: Account[] })
        : { accounts: [] };
      setData(dashJson);
      setAllTransactions(txJson.transactions ?? []);
      setAccountsList(accJson.accounts ?? []);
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
    for (const tx of allTransactions) {
      if (!tx.deleted_at && tx.local_date.length >= 7) {
        keys.add(tx.local_date.slice(0, 7));
      }
    }
    return Array.from(keys).sort().reverse();
  }, [allTransactions, month]);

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
      }
    }

    const spendingByCategory = Array.from(catMap.values())
      .filter((x) => x.amount_minor > 0 && x.transaction_count > 0)
      .sort((a, b) => b.amount_minor - a.amount_minor);

    const bookDrafts = data.drafts.filter((d) => d.currency === currency);
    const bookRecent = data.recent_posted.filter(
      (tx) => tx.currency === currency && !tx.reverses_transaction_id
    );
    const bookBudgets = s.budget_usage.filter(
      (b) => currency === "IDR" && Boolean(b.budget_id)
    );
    const bookGoals = s.savings_progress.filter((g) => g.currency === currency);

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
  }, [allTransactions, currency, data, month]);

  const catsById = useMemo(
    () => new Map((data?.categories ?? []).map((c) => [c.id, c])),
    [data?.categories]
  );

  const selectedTx = selectedTxId
    ? allTransactions.find((tx) => tx.id === selectedTxId) ?? null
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
                          {(isVoided || isReversal || isTransfer) && (
                            <div className="flex flex-wrap justify-end gap-1">
                              {isVoided && <StatusChip status="voided" />}
                              {isReversal && <StatusChip status="reversal" />}
                              {isTransfer && !isVoided && !isReversal && (
                                <StatusChip status="transfer" />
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
          allTransactions={allTransactions}
          accounts={accountsList}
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
