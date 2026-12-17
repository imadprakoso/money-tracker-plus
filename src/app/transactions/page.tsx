"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  RotateCcw,
  Search,
} from "lucide-react";
import type { Account, Category, Transaction } from "@/domain/types";
import { useApp } from "@/components/Providers";
import { PageHeader } from "@/components/ui/PageHeader";
import { InlineFeedback, EmptyState } from "@/components/ui/Feedback";
import { StatusChip } from "@/components/ui/StatusChip";
import { Tile } from "@/components/ui/Tile";
import { PrivateMoney } from "@/components/ui/VisibilityButton";
import { resolveCategoryVisual } from "@/components/categories/category-icons";
import { formatDateShort } from "@/components/ui/formatters";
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
    searchParams.get("accountId") || ""
  );
  const [categoryFilter, setCategoryFilter] = useState("");
  const [search, setSearch] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [pageIndex, setPageIndex] = useState(1);

  const [selectedId, setSelectedId] = useState<string | null>(
    searchParams.get("inspect")
  );
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const buildQuery = useCallback(() => {
    const p = new URLSearchParams();
    if (statusFilter) p.set("status", statusFilter);
    if (typeFilter) p.set("type", typeFilter);
    if (accountFilter) p.set("accountId", accountFilter);
    if (categoryFilter) p.set("categoryId", categoryFilter);
    if (search.trim()) p.set("search", search.trim());
    if (startDate) p.set("startDate", startDate);
    if (endDate) p.set("endDate", endDate);
    return p.toString();
  }, [
    statusFilter,
    typeFilter,
    accountFilter,
    categoryFilter,
    search,
    startDate,
    endDate,
  ]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const qs = buildQuery();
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
  }, [buildQuery]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const bookTransactions = useMemo(
    () => transactions.filter((tx) => tx.currency === currency),
    [transactions, currency]
  );

  const bookAccounts = useMemo(
    () => accounts.filter((a) => a.currency === currency),
    [accounts, currency]
  );

  const totalPages = Math.max(1, Math.ceil(bookTransactions.length / PAGE_SIZE));
  const pagedTransactions = bookTransactions.slice(
    (pageIndex - 1) * PAGE_SIZE,
    pageIndex * PAGE_SIZE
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

  const exportUrl = `/api/export/csv${buildQuery() ? `?${buildQuery()}` : ""}`;

  const resetFilters = () => {
    setStatusFilter("");
    setTypeFilter("");
    setAccountFilter("");
    setCategoryFilter("");
    setSearch("");
    setStartDate("");
    setEndDate("");
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Riwayat Transaksi"
        subtitle={`${bookTransactions.length} ${t("transaksi")} · ${currency}`}
        actions={
          hidden ? (
            <button type="button" className="quiet" disabled>
              <Download size={16} aria-hidden="true" />
              <span>{t("Ekspor CSV")}</span>
            </button>
          ) : (
            <a href={exportUrl} className="quiet">
              <Download size={16} aria-hidden="true" />
              <span>{t("Ekspor CSV")}</span>
            </a>
          )
        }
      />

      {hidden && (
        <p className="text-xs text-secondary">
          {t("Tampilkan nominal untuk mengekspor CSV.")}
        </p>
      )}
      {err && <InlineFeedback kind="error">{err}</InlineFeedback>}
      {msg && <InlineFeedback kind="success">{msg}</InlineFeedback>}

      <section aria-label="Filter transaksi" className="panel space-y-3 p-4 sm:p-5">
        <div className="filter-grid grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search
              size={16}
              aria-hidden="true"
              className="pointer-events-none absolute left-3.5 top-4 text-secondary"
            />
            <input
              type="text"
              aria-label="Cari transaksi"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari merchant / keterangan"
              className="control pl-10"
            />
          </div>

          <select
            aria-label={t("Status")}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="control"
          >
            <option value="">{t("Semua status")}</option>
            <option value="posted">{t("Tercatat")}</option>
            <option value="draft">{t("Draf")}</option>
            <option value="voided">{t("Dibatalkan")}</option>
          </select>

          <select
            aria-label={t("Jenis")}
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="control"
          >
            <option value="">{t("Semua jenis")}</option>
            <option value="expense">{t("Pengeluaran")}</option>
            <option value="income">{t("Pemasukan")}</option>
            <option value="transfer">{t("Transfer")}</option>
            <option value="adjustment">{t("Penyesuaian")}</option>
          </select>

          <select
            aria-label={t("Akun")}
            value={accountFilter}
            onChange={(e) => setAccountFilter(e.target.value)}
            className="control"
          >
            <option value="">{t("Semua akun")}</option>
            {bookAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>

          <select
            aria-label={t("Kategori")}
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="control"
          >
            <option value="">{t("Semua kategori")}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {t(c.name)} ({c.kind})
              </option>
            ))}
          </select>

          <input
            type="date"
            aria-label={t("Dari tanggal")}
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="control"
          />

          <input
            type="date"
            aria-label={t("Sampai tanggal")}
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="control"
          />

          <button type="button" onClick={resetFilters} className="quiet">
            <RotateCcw size={15} aria-hidden="true" />
            <span>{t("Reset filter")}</span>
          </button>
        </div>
      </section>

      {loading ? (
        <div className="panel space-y-4 p-6">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-center gap-3">
              <div className="skeleton size-11 rounded-full" />
              <div className="flex-1 space-y-2">
                <div className="skeleton h-4 w-1/2 rounded-full" />
                <div className="skeleton h-3 w-1/3 rounded-full" />
              </div>
              <div className="skeleton h-4 w-20 rounded-full" />
            </div>
          ))}
        </div>
      ) : pagedTransactions.length === 0 ? (
        <EmptyState
          title="Tidak ada transaksi yang sesuai."
          action={
            <button type="button" className="quiet" onClick={resetFilters}>
              {t("Reset filter")}
            </button>
          }
        />
      ) : (
        <section className="panel overflow-hidden">
          <ul className="divide-y px-4 sm:px-6">
            {pagedTransactions.map((tx) => {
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

              return (
                <li key={tx.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setMsg(null);
                      setErr(null);
                      setSelectedId(tx.id);
                    }}
                    className="group flex w-full items-center gap-3 py-4 text-left hover:opacity-90"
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
                        {isTransfer && toAcc
                          ? `${fromAcc} → ${toAcc}`
                          : `${t(
                              cat?.name ?? tx.category_name_snapshot ?? tx.type
                            )} · ${fromAcc}`}
                      </p>
                    </div>
                    <div className="shrink-0 space-y-1 text-right">
                      <PrivateMoney
                        minor={isTransfer ? tx.amount_minor : signedMinor}
                        currency={tx.currency}
                        signed={!isTransfer && !isVoided}
                        className={
                          isVoided || isReversal || isTransfer
                            ? "text-secondary"
                            : tx.type === "income"
                              ? "text-income"
                              : ""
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

          {totalPages > 1 && (
            <div className="flex items-center justify-between border-t px-4 py-3 text-sm sm:px-6">
              <button
                type="button"
                className="quiet"
                disabled={pageIndex <= 1}
                onClick={() => setPageIndex((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft size={16} aria-hidden="true" />
                <span>Sebelumnya</span>
              </button>
              <span className="text-xs text-secondary tabular-nums">
                {pageIndex} / {totalPages}
              </span>
              <button
                type="button"
                className="quiet"
                disabled={pageIndex >= totalPages}
                onClick={() => setPageIndex((p) => Math.min(totalPages, p + 1))}
              >
                <span>Berikutnya</span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </div>
          )}
        </section>
      )}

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
