"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Download,
  Plus,
  RotateCcw,
} from "lucide-react";
import type { Account, Category, Transaction } from "@/domain/types";
import { useApp } from "@/components/Providers";
import { PageHeader } from "@/components/ui/PageHeader";
import { InlineFeedback } from "@/components/ui/Feedback";
import { StatusChip } from "@/components/ui/StatusChip";
import { Tile } from "@/components/ui/Tile";
import { PrivateMoney, VisibilityButton } from "@/components/ui/VisibilityButton";
import { resolveCategoryVisual } from "@/components/categories/category-icons";
import { formatDateShort, formatInputSourceLabel } from "@/components/ui/formatters";
import { TransactionDetailModal } from "@/components/transactions/TransactionDetailModal";

const PAGE_SIZE = 20;

export default function TransactionsPage() {
  const searchParams = useSearchParams();
  const { currency, hidden, language, t } = useApp();

  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);

  const [statusFilter, setStatusFilter] = useState(
    searchParams.get("status") || ""
  );
  const [typeFilter, setTypeFilter] = useState("");
  const [accountFilter, setAccountFilter] = useState(
    searchParams.get("accountId") || searchParams.get("account") || ""
  );
  const [categoryFilter, setCategoryFilter] = useState("");
  const [sourceFilter, setSourceFilter] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [pageIndex, setPageIndex] = useState(1);

  const [selectedId, setSelectedId] = useState<string | null>(
    searchParams.get("inspect")
  );
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const buildApiQuery = useCallback(() => {
    const p = new URLSearchParams();
    if (statusFilter === "draft" || statusFilter === "posted" || statusFilter === "voided") {
      p.set("status", statusFilter);
    }
    if (typeFilter) p.set("type", typeFilter);
    if (accountFilter) p.set("accountId", accountFilter);
    if (categoryFilter) p.set("categoryId", categoryFilter);
    if (startDate) p.set("startDate", startDate);
    if (endDate) p.set("endDate", endDate);
    return p.toString();
  }, [
    statusFilter,
    typeFilter,
    accountFilter,
    categoryFilter,
    startDate,
    endDate,
  ]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const qs = buildApiQuery();
      const [txRes, accRes, catRes] = await Promise.all([
        fetch(`/api/transactions${qs ? `?${qs}` : ""}`, {
          cache: "no-store",
        }).then((r) => r.json()),
        fetch("/api/accounts?includeArchived=true", {
          cache: "no-store",
        }).then((r) => r.json()),
        fetch("/api/categories?includeArchived=true", {
          cache: "no-store",
        }).then((r) => r.json()),
      ]);
      setTransactions(txRes.transactions ?? []);
      setAccounts(accRes.accounts ?? []);
      setCategories(catRes.categories ?? []);
      setPageIndex(1);
    } catch {
      setErr("Gagal memuat daftar transaksi.");
    } finally {
      setLoading(false);
    }
  }, [buildApiQuery]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const badDateRange = Boolean(startDate && endDate && startDate > endDate);

  const bookTransactions = useMemo(() => {
    if (badDateRange) return [];
    return transactions.filter((tx) => {
      if (tx.currency !== currency) return false;
      if (statusFilter === "reversal" && !tx.reverses_transaction_id) return false;
      if (sourceFilter) {
        if (sourceFilter === "shortcut") {
          if (!tx.input_source.startsWith("shortcut_")) return false;
        } else if (tx.input_source !== sourceFilter) {
          return false;
        }
      }
      return true;
    });
  }, [badDateRange, currency, sourceFilter, statusFilter, transactions]);

  const bookAccounts = useMemo(
    () => accounts.filter((a) => a.currency === currency),
    [accounts, currency]
  );

  const totalPages = Math.max(1, Math.ceil(bookTransactions.length / PAGE_SIZE));
  const currentPage = Math.min(pageIndex, totalPages);
  const pagedTransactions = bookTransactions.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );

  const accMap = useMemo(
    () => new Map(accounts.map((a) => [a.id, a.name])),
    [accounts]
  );
  const catMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const selectedTx =
    selectedId ? transactions.find((tx) => tx.id === selectedId) ?? null : null;

  const exportUrl = `/api/export/csv${buildApiQuery() ? `?${buildApiQuery()}` : ""}`;

  const resetFilters = () => {
    setStatusFilter("");
    setTypeFilter("");
    setAccountFilter("");
    setCategoryFilter("");
    setSourceFilter("");
    setStartDate("");
    setEndDate("");
    setPageIndex(1);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Riwayat Transaksi"
        actions={
          <>
            <VisibilityButton />
            <Link className="cta hidden text-sm sm:flex" href="/add">
              <Plus size={19} aria-hidden="true" />
              <span>{t("Catat Transaksi")}</span>
            </Link>
          </>
        }
      />

      {err && <InlineFeedback kind="error">{err}</InlineFeedback>}
      {msg && <InlineFeedback kind="success">{msg}</InlineFeedback>}

      <section
        aria-label={t("Riwayat Transaksi")}
        className="panel min-w-0 p-5 sm:p-7"
      >
        <div className="filter-grid grid grid-cols-2 gap-3 xl:grid-cols-4">
          <label className="field">
            <span>{t("Dari tanggal")}</span>
            <input
              type="date"
              aria-label={t("Dari tanggal")}
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setPageIndex(1);
              }}
              className="control"
            />
          </label>

          <label className="field">
            <span>{t("Sampai tanggal")}</span>
            <input
              type="date"
              aria-label={t("Sampai tanggal")}
              min={startDate || undefined}
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setPageIndex(1);
              }}
              className="control"
            />
          </label>

          <label className="field">
            <span>{t("Kategori")}</span>
            <select
              aria-label={t("Kategori")}
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPageIndex(1);
              }}
              className="control"
            >
              <option value="">{t("Semua kategori")}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {t(c.name)}
                  {c.is_archived ? " (arsip)" : ""}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>{t("Akun")}</span>
            <select
              aria-label={t("Akun")}
              value={accountFilter}
              onChange={(e) => {
                setAccountFilter(e.target.value);
                setPageIndex(1);
              }}
              className="control"
            >
              <option value="">{t("Semua akun")}</option>
              {bookAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>{t("Status")}</span>
            <select
              aria-label={t("Status")}
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPageIndex(1);
              }}
              className="control"
            >
              <option value="">{t("Semua status")}</option>
              <option value="posted">{t("Tercatat")}</option>
              <option value="draft">{t("Draf")}</option>
              <option value="voided">{t("Dibatalkan")}</option>
              <option value="reversal">{t("Pembalik")}</option>
            </select>
          </label>

          <label className="field">
            <span>{t("Jenis")}</span>
            <select
              aria-label={t("Jenis")}
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                setPageIndex(1);
              }}
              className="control"
            >
              <option value="">{t("Semua jenis")}</option>
              <option value="income">{t("Pemasukan")}</option>
              <option value="expense">{t("Pengeluaran")}</option>
              <option value="transfer">{t("Transfer")}</option>
              <option value="adjustment">{t("Penyesuaian")}</option>
            </select>
          </label>

          <label className="field">
            <span>{t("Sumber")}</span>
            <select
              aria-label={t("Sumber")}
              value={sourceFilter}
              onChange={(e) => {
                setSourceFilter(e.target.value);
                setPageIndex(1);
              }}
              className="control"
            >
              <option value="">{t("Semua sumber")}</option>
              <option value="manual">{t("Manual")}</option>
              <option value="receipt">{t("Upload Struk")}</option>
              <option value="csv_import">{t("Impor CSV")}</option>
              <option value="shortcut">{t("Apple Shortcut")}</option>
            </select>
          </label>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-b pb-3 text-sm text-secondary">
          <p>
            {badDateRange
              ? "Periksa rentang tanggal"
              : `${bookTransactions.length} ${t("transaksi")}`}
          </p>
          <div className="flex flex-wrap items-center gap-1 sm:gap-2">
            <button
              type="button"
              onClick={resetFilters}
              className="quiet min-h-11 px-3"
            >
              <RotateCcw size={16} aria-hidden="true" />
              <span>{t("Reset filter")}</span>
            </button>
            {hidden || bookTransactions.length === 0 ? (
              <button
                type="button"
                className="quiet min-h-11 px-3"
                disabled
              >
                <Download size={16} aria-hidden="true" />
                <span>{t("Ekspor CSV")}</span>
              </button>
            ) : (
              <a href={exportUrl} className="quiet min-h-11 px-3">
                <Download size={16} aria-hidden="true" />
                <span>{t("Ekspor CSV")}</span>
              </a>
            )}
          </div>
        </div>

        {hidden && (
          <p className="mt-3 text-xs text-secondary">
            {t("Tampilkan nominal untuk mengekspor CSV.")}
          </p>
        )}

        {loading ? (
          <div className="space-y-4 py-5" aria-busy="true" aria-label={t("Memuat riwayat")}>
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-3">
                <div className="skeleton size-11 shrink-0 rounded-full" />
                <div className="flex-1 space-y-2">
                  <div className="skeleton h-4 w-2/3 rounded-full" />
                  <div className="skeleton h-3 w-1/3 rounded-full" />
                </div>
                <div className="skeleton h-4 w-20 shrink-0 rounded-full" />
              </div>
            ))}
          </div>
        ) : pagedTransactions.length === 0 ? (
          <div className="py-10 text-center">
            <p className="mb-4 text-sm text-secondary">
              {t("Tidak ada transaksi yang sesuai.")}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" className="quiet" onClick={resetFilters}>
                {t("Reset filter")}
              </button>
              <Link href="/add" className="cta text-sm">
                {t("Catat Transaksi")}
              </Link>
            </div>
          </div>
        ) : (
          <ul className="divide-y">
            {pagedTransactions.map((tx, idx) => {
              const cat = tx.category_id ? catMap.get(tx.category_id) : undefined;
              const visual = resolveCategoryVisual(
                cat?.icon,
                cat?.color,
                cat?.name ?? tx.category_name_snapshot
              );
              const fromAcc = accMap.get(tx.account_id) || "Akun";
              const toAcc = tx.destination_account_id
                ? accMap.get(tx.destination_account_id) || "Tujuan"
                : null;
              const isDraft = tx.status === "draft";
              const isVoided = Boolean(tx.voided_at);
              const isReversal = Boolean(tx.reverses_transaction_id);
              const isTransfer = tx.type === "transfer";
              const baseSigned =
                tx.type === "income"
                  ? tx.amount_minor
                  : tx.type === "expense"
                    ? -tx.amount_minor
                    : tx.amount_minor;
              const signedMinor = isReversal ? -baseSigned : baseSigned;
              const accountLine =
                isTransfer && toAcc ? `${fromAcc} → ${toAcc}` : fromAcc;

              return (
                <li
                  key={tx.id}
                  className="transaction-enter"
                  style={{ "--item-index": Math.min(idx, 4) } as React.CSSProperties}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setMsg(null);
                      setErr(null);
                      setSelectedId(tx.id);
                    }}
                    className="group flex min-w-0 w-full items-center gap-2.5 overflow-hidden py-4 text-left sm:gap-4"
                  >
                    <Tile
                      circle
                      icon={
                        isTransfer
                          ? ArrowLeftRight
                          : isReversal
                            ? RotateCcw
                            : visual.icon
                      }
                      color="muted-foreground"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium group-hover:text-primary">
                        {tx.description ||
                          tx.merchant ||
                          cat?.name ||
                          tx.category_name_snapshot ||
                          tx.type}
                      </p>
                      <p className="mt-0.5 truncate whitespace-nowrap text-sm text-secondary">
                        {formatDateShort(tx.local_date, language)}
                        <span className="hidden sm:inline">
                          {" "}
                          · {t(formatInputSourceLabel(tx.input_source))}
                        </span>
                      </p>
                      {isTransfer && (
                        <p className="truncate text-xs text-secondary md:hidden">
                          {accountLine}
                        </p>
                      )}
                    </div>
                    <span className="hidden w-[27%] min-w-0 items-center gap-2 text-sm text-secondary md:flex">
                      <span className="truncate" title={accountLine}>
                        {accountLine}
                      </span>
                    </span>
                    <div className="min-w-0 max-w-[40%] shrink-0 space-y-1 text-right text-sm sm:min-w-[122px] sm:text-base">
                      <PrivateMoney
                        minor={isTransfer ? tx.amount_minor : signedMinor}
                        currency={tx.currency}
                        signed={!isTransfer}
                        className={
                          isVoided || isReversal || isTransfer
                            ? "text-foreground"
                            : tx.type === "income"
                              ? "text-income"
                              : "text-expense"
                        }
                      />
                      {(isDraft || isVoided || isReversal || isTransfer) && (
                        <div className="flex flex-wrap justify-end gap-1">
                          {isDraft && <StatusChip status="draft" />}
                          {isVoided && <StatusChip status="voided" />}
                          {isReversal && <StatusChip status="reversal" />}
                          {isTransfer && !isDraft && !isVoided && !isReversal && (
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
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {bookTransactions.length > 0 && totalPages > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4 text-sm text-secondary">
            <span>
              {(currentPage - 1) * PAGE_SIZE + 1}–
              {Math.min(currentPage * PAGE_SIZE, bookTransactions.length)}{" "}
              {t("dari")} {bookTransactions.length}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="quiet min-h-11 px-3"
                aria-label="Halaman sebelumnya"
                disabled={currentPage <= 1}
                onClick={() => setPageIndex((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft size={18} aria-hidden="true" />
              </button>
              <span className="tabular-nums">
                Hal. {currentPage}/{totalPages}
              </span>
              <button
                type="button"
                className="quiet min-h-11 px-3"
                aria-label="Halaman berikutnya"
                disabled={currentPage >= totalPages}
                onClick={() => setPageIndex((p) => Math.min(totalPages, p + 1))}
              >
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </section>

      {selectedTx && (
        <TransactionDetailModal
          key={selectedTx.id}
          tx={selectedTx}
          allTransactions={transactions}
          accounts={accounts}
          categories={categories}
          onSelectTransaction={(id) => setSelectedId(id)}
          onMutated={async (message) => {
            setMsg(message);
            await loadData();
          }}
          onClose={() => setSelectedId(null)}
        />
      )}
    </div>
  );
}
