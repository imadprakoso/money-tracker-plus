"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import {
  groupAuditTransactions,
  type TransactionVisibilityView,
} from "@/domain/transaction-visibility";
import { TransactionDetailModal } from "@/components/transactions/TransactionDetailModal";
import { AuditHistoryList } from "@/components/transactions/AuditHistoryList";
import { getTransactionDisplayTitle } from "@/components/transactions/transaction-display";

const PAGE_SIZE = 20;

interface TransactionsPageResponse {
  response_version?: number;
  transactions: Transaction[];
  page?: {
    limit: number;
    total_count: number;
    next_cursor: string | null;
    has_more: boolean;
  };
}

export default function TransactionsPage() {
  const searchParams = useSearchParams();
  const { currency, hidden, language, t } = useApp();

  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<TransactionVisibilityView>(() =>
    searchParams.get("tab") === "audit" ? "audit" : "active"
  );
  const [accountFilter, setAccountFilter] = useState(
    searchParams.get("accountId") || searchParams.get("account") || ""
  );
  const [categoryFilter, setCategoryFilter] = useState(
    searchParams.get("categoryId") || ""
  );
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  // Cursor stack bound to the active currency so switching books never fires a cross-currency cursor request
  const [pageState, setPageState] = useState<{
    currency: string;
    stack: Array<string | null>;
  }>({ currency, stack: [null] });
  const cursorStack = useMemo(
    () => (pageState.currency === currency ? pageState.stack : [null]),
    [currency, pageState]
  );
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [totalCount, setTotalCount] = useState(0);

  // Bounded context cache (max 50 entries) for off-page ?inspect= deep links and cross-page original<->reversal rows
  const [detailCache, setDetailCache] = useState<Record<string, Transaction>>({});
  const [selectedId, setSelectedId] = useState<string | null>(
    searchParams.get("inspect")
  );
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const requestGenRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const inflightDetailIdsRef = useRef<Set<string>>(new Set());
  const failedDetailIdsRef = useRef<Set<string>>(new Set());
  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Sync URL query params so selecting a global search hit while already on /transactions works immediately
  const urlInspect = searchParams.get("inspect");
  const urlAccountId = searchParams.get("accountId") || searchParams.get("account") || "";
  const urlCategoryId = searchParams.get("categoryId") || "";
  const urlTab: TransactionVisibilityView =
    searchParams.get("tab") === "audit" ? "audit" : "active";
  const prevUrlSyncRef = useRef({
    inspect: urlInspect,
    accountId: urlAccountId,
    categoryId: urlCategoryId,
    tab: urlTab,
  });
  useEffect(() => {
    const prev = prevUrlSyncRef.current;
    if (prev.inspect !== urlInspect && urlInspect) {
      setSelectedId(urlInspect);
    }
    if (prev.accountId !== urlAccountId) {
      setAccountFilter(urlAccountId);
      setPageState({ currency, stack: [null] });
    }
    if (prev.categoryId !== urlCategoryId) {
      setCategoryFilter(urlCategoryId);
      setPageState({ currency, stack: [null] });
    }
    if (prev.tab !== urlTab) {
      setActiveTab(urlTab);
      setPageState({ currency, stack: [null] });
    }
    prevUrlSyncRef.current = {
      inspect: urlInspect,
      accountId: urlAccountId,
      categoryId: urlCategoryId,
      tab: urlTab,
    };
  }, [currency, urlAccountId, urlCategoryId, urlInspect, urlTab]);

  const currentPage = cursorStack.length;
  const activeCursor = cursorStack[cursorStack.length - 1] ?? null;
  const badDateRange = Boolean(startDate && endDate && startDate > endDate);

  const buildFilterQuery = useCallback(() => {
    const p = new URLSearchParams();
    if (accountFilter) p.set("accountId", accountFilter);
    if (categoryFilter) p.set("categoryId", categoryFilter);
    if (startDate) p.set("startDate", startDate);
    if (endDate) p.set("endDate", endDate);
    return p.toString();
  }, [accountFilter, categoryFilter, startDate, endDate]);

  // Load account & category metadata once on mount
  useEffect(() => {
    const controller = new AbortController();
    const opts: RequestInit = { cache: "no-store", signal: controller.signal };
    Promise.all([
      fetch("/api/accounts?includeArchived=true", opts).then(async (r) => {
        if (!r.ok) throw new Error("acc_fetch_failed");
        return r.json();
      }),
      fetch("/api/categories?includeArchived=true", opts).then(async (r) => {
        if (!r.ok) throw new Error("cat_fetch_failed");
        return r.json();
      }),
    ])
      .then(([accRes, catRes]) => {
        if (controller.signal.aborted) return;
        setAccounts(accRes.accounts ?? []);
        setCategories(catRes.categories ?? []);
      })
      .catch((error) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        if (!controller.signal.aborted) {
          setErr("Gagal memuat daftar transaksi.");
        }
      });
    return () => controller.abort();
  }, []);

  const loadPage = useCallback(
    async (cursorToken: string | null, stackDepth: number) => {
      const reqId = ++requestGenRef.current;
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      if (badDateRange) {
        setTransactions([]);
        setTotalCount(0);
        setNextCursor(null);
        setHasMore(false);
        setLoading(false);
        setErr(null);
        return;
      }

      setLoading(true);
      setErr(null);
      try {
        const p = new URLSearchParams(buildFilterQuery());
        p.set("pagination", "cursor");
        p.set("limit", String(PAGE_SIZE));
        p.set("currency", currency);
        p.set("view", activeTab);
        if (cursorToken) p.set("cursor", cursorToken);

        const res = await fetch(`/api/transactions?${p.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) throw new Error("tx_fetch_failed");
        const body = (await res.json()) as TransactionsPageResponse;
        if (reqId !== requestGenRef.current || controller.signal.aborted) {
          return;
        }
        const rows = body.transactions ?? [];
        // If last page became empty after a mutation, step back one page cleanly
        if (rows.length === 0 && stackDepth > 1) {
          setPageState((prev) => {
            const base = prev.currency === currency ? prev.stack : [null];
            return {
              currency,
              stack: base.length > 1 ? base.slice(0, -1) : base,
            };
          });
          return;
        }
        setTransactions(rows);
        setTotalCount(body.page?.total_count ?? rows.length);
        setNextCursor(body.page?.next_cursor ?? null);
        setHasMore(Boolean(body.page?.has_more));
      } catch (error) {
        if (
          (error instanceof DOMException && error.name === "AbortError") ||
          controller.signal.aborted ||
          reqId !== requestGenRef.current
        ) {
          return;
        }
        setErr("Gagal memuat daftar transaksi.");
      } finally {
        if (reqId === requestGenRef.current) {
          setLoading(false);
        }
      }
    },
    [activeTab, badDateRange, buildFilterQuery, currency]
  );

  useEffect(() => {
    void loadPage(activeCursor, currentPage);
    return () => {
      requestGenRef.current += 1;
      abortControllerRef.current?.abort();
    };
  }, [activeCursor, currentPage, loadPage]);

  // Reset pagination whenever filters change via explicit handlers
  const resetToFirstPage = () => setPageState({ currency, stack: [null] });

  const fetchTransactionById = useCallback(async (txId: string, clearSelectionOnFail = false) => {
    if (!txId || inflightDetailIdsRef.current.has(txId) || failedDetailIdsRef.current.has(txId)) {
      return;
    }
    inflightDetailIdsRef.current.add(txId);
    try {
      const res = await fetch(`/api/transactions/${encodeURIComponent(txId)}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        failedDetailIdsRef.current.add(txId);
        if (isMountedRef.current && clearSelectionOnFail) {
          setSelectedId((prev) => (prev === txId ? null : prev));
          setErr("Gagal memuat detail transaksi.");
        }
        return;
      }
      const json = await res.json();
      if (!isMountedRef.current || !json?.transaction) {
        if (!json?.transaction) failedDetailIdsRef.current.add(txId);
        return;
      }
      failedDetailIdsRef.current.delete(json.transaction.id);
      setDetailCache((prev) => {
        const next: Record<string, Transaction> = {
          ...prev,
          [json.transaction.id]: json.transaction,
        };
        const keys = Object.keys(next);
        if (keys.length > 50) {
          delete next[keys[0]];
        }
        return next;
      });
    } catch {
      failedDetailIdsRef.current.add(txId);
      if (isMountedRef.current && clearSelectionOnFail) {
        setSelectedId((prev) => (prev === txId ? null : prev));
        setErr("Gagal memuat detail transaksi.");
      }
    } finally {
      inflightDetailIdsRef.current.delete(txId);
    }
  }, []);

  const modalTransactions = useMemo(() => {
    const map = new Map<string, Transaction>();
    for (const tx of transactions) map.set(tx.id, tx);
    for (const tx of Object.values(detailCache)) map.set(tx.id, tx);
    return Array.from(map.values());
  }, [detailCache, transactions]);

  const selectedTx = useMemo(
    () =>
      selectedId
        ? transactions.find((tx) => tx.id === selectedId) ??
          detailCache[selectedId] ??
          null
        : null,
    [detailCache, selectedId, transactions]
  );

  // Bounded single-row fetch for off-page ?inspect= deep links and linked reversal/original rows
  useEffect(() => {
    if (!selectedId) return;
    const found =
      transactions.find((tx) => tx.id === selectedId) ?? detailCache[selectedId];
    if (!found) {
      if (!failedDetailIdsRef.current.has(selectedId)) {
        void fetchTransactionById(selectedId, true);
      }
      return;
    }
    for (const linkedId of [found.reversal_transaction_id, found.reverses_transaction_id]) {
      if (
        linkedId &&
        !transactions.some((tx) => tx.id === linkedId) &&
        !detailCache[linkedId] &&
        !failedDetailIdsRef.current.has(linkedId)
      ) {
        void fetchTransactionById(linkedId, false);
      }
    }
  }, [detailCache, fetchTransactionById, selectedId, transactions]);

  const activeFilterCount =
    (startDate || endDate ? 1 : 0) +
    (categoryFilter ? 1 : 0) +
    (accountFilter ? 1 : 0);

  const bookAccounts = useMemo(
    () => accounts.filter((a) => a.currency === currency),
    [accounts, currency]
  );

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const rangeStart = totalCount === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(rangeStart + Math.max(transactions.length - 1, 0), totalCount);

  const accMap = useMemo(
    () => new Map(accounts.map((a) => [a.id, a.name])),
    [accounts]
  );
  const catMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const auditGroups = useMemo(
    () => (activeTab === "audit" ? groupAuditTransactions(transactions) : []),
    [activeTab, transactions]
  );

  const exportUrl = useMemo(() => {
    const p = new URLSearchParams(buildFilterQuery());
    p.set("currency", currency);
    p.set("view", activeTab);
    return `/api/export/csv?${p.toString()}`;
  }, [activeTab, buildFilterQuery, currency]);

  const switchTab = (nextTab: TransactionVisibilityView) => {
    if (nextTab === activeTab) return;
    setActiveTab(nextTab);
    setPageState({ currency, stack: [null] });
    setMsg(null);
    setErr(null);
    if (typeof window !== "undefined") {
      const nextUrl = new URL(window.location.href);
      if (nextTab === "audit") nextUrl.searchParams.set("tab", "audit");
      else nextUrl.searchParams.delete("tab");
      window.history.replaceState(null, "", nextUrl.toString());
    }
  };

  const resetFilters = () => {
    setAccountFilter("");
    setCategoryFilter("");
    setStartDate("");
    setEndDate("");
    resetToFirstPage();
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
        <div
          role="tablist"
          aria-label={t("Tampilan riwayat")}
          className="segment mb-5 w-full sm:w-fit sm:min-w-[420px]"
        >
          <button
            type="button"
            role="tab"
            id="tab-history-active"
            aria-selected={activeTab === "active"}
            aria-controls="panel-history-list"
            onClick={() => switchTab("active")}
            className="option min-h-11 px-4 py-2 text-center leading-tight whitespace-normal sm:whitespace-nowrap"
          >
            {t("Transaksi")}
          </button>
          <button
            type="button"
            role="tab"
            id="tab-history-audit"
            aria-selected={activeTab === "audit"}
            aria-controls="panel-history-list"
            onClick={() => switchTab("audit")}
            className="option min-h-11 px-4 py-2 text-center leading-tight whitespace-normal sm:whitespace-nowrap"
          >
            {t("Dibatalkan & Pembalik")}
          </button>
        </div>

        <div className="filter-grid grid grid-cols-2 gap-3 xl:grid-cols-4">
          <label className="field">
            <span>{t("Dari tanggal")}</span>
            <input
              type="date"
              aria-label={t("Dari tanggal")}
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                resetToFirstPage();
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
                resetToFirstPage();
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
                resetToFirstPage();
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
                resetToFirstPage();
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
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-b pb-3 text-sm text-secondary">
          <div className="flex flex-wrap items-center gap-2">
            <p data-testid="transaction-count">
              {badDateRange
                ? "Periksa rentang tanggal"
                : activeTab === "audit"
                  ? totalPages > 1
                    ? `${auditGroups.length} ${t("grup koreksi")} (${t("halaman ini")}) · ${totalCount} ${t("catatan")}`
                    : `${auditGroups.length} ${t("grup koreksi")} · ${totalCount} ${t("catatan")}`
                  : `${totalCount} ${t("transaksi")}`}
            </p>
            {activeFilterCount > 0 && (
              <span
                data-testid="active-filter-count"
                className="rounded-full bg-active px-2.5 py-0.5 text-xs font-medium text-primary"
              >
                {activeFilterCount} {t("filter aktif")}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1 sm:gap-2">
            <button
              type="button"
              onClick={resetFilters}
              className="quiet min-h-11 px-3"
            >
              <RotateCcw size={16} aria-hidden="true" />
              <span>{t("Reset filter")}</span>
            </button>
            {hidden || totalCount === 0 ? (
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

        <div
          id="panel-history-list"
          role="tabpanel"
          aria-labelledby={activeTab === "audit" ? "tab-history-audit" : "tab-history-active"}
        >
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
        ) : transactions.length === 0 ? (
          <div className="py-10 text-center">
            <p className="mb-4 text-sm text-secondary">
              {activeTab === "audit"
                ? t("Tidak ada transaksi dibatalkan atau pembalik yang sesuai.")
                : t("Tidak ada transaksi yang sesuai.")}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" className="quiet" onClick={resetFilters}>
                {t("Reset filter")}
              </button>
              {activeTab === "active" && (
                <Link href="/add" className="cta text-sm">
                  {t("Catat Transaksi")}
                </Link>
              )}
            </div>
          </div>
        ) : activeTab === "audit" ? (
          <AuditHistoryList
            groups={auditGroups}
            accMap={accMap}
            catMap={catMap}
            onSelectTransaction={(id) => {
              setMsg(null);
              setErr(null);
              failedDetailIdsRef.current.delete(id);
              setSelectedId(id);
              if (!transactions.some((tx) => tx.id === id) && !detailCache[id]) {
                void fetchTransactionById(id, true);
              }
            }}
          />
        ) : (
          <ul className="divide-y">
            {transactions.map((tx, idx) => {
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
                      {(isDraft ||
                        isVoided ||
                        isReversal ||
                        isTransfer ||
                        (tx.edit_count ?? 0) > 0 ||
                        Boolean(tx.edited_at)) && (
                        <div className="flex flex-wrap justify-end gap-1">
                          {isDraft && <StatusChip status="draft" />}
                          {isVoided && <StatusChip status="voided" />}
                          {isReversal && <StatusChip status="reversal" />}
                          {isTransfer && !isDraft && !isVoided && !isReversal && (
                            <StatusChip status="transfer" />
                          )}
                          {((tx.edit_count ?? 0) > 0 || Boolean(tx.edited_at)) && (
                            <StatusChip status="edited" />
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
        </div>

        {totalCount > 0 && (totalPages > 1 || currentPage > 1) && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4 text-sm text-secondary">
            <span>
              {rangeStart}–{rangeEnd} {t("dari")} {totalCount}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="quiet min-h-11 px-3"
                aria-label="Halaman sebelumnya"
                disabled={currentPage <= 1 || loading}
                onClick={() =>
                  setPageState((prev) => {
                    const base = prev.currency === currency ? prev.stack : [null];
                    return {
                      currency,
                      stack: base.length > 1 ? base.slice(0, -1) : base,
                    };
                  })
                }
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
                disabled={!hasMore || !nextCursor || loading}
                onClick={() => {
                  if (hasMore && nextCursor) {
                    setPageState((prev) => {
                      const base = prev.currency === currency ? prev.stack : [null];
                      if (base[base.length - 1] === nextCursor) return prev;
                      return { currency, stack: [...base, nextCursor] };
                    });
                  }
                }}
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
          allTransactions={modalTransactions}
          accounts={accounts}
          categories={categories}
          onSelectTransaction={(id) => {
            failedDetailIdsRef.current.delete(id);
            setSelectedId(id);
            if (!transactions.some((tx) => tx.id === id) && !detailCache[id]) {
              void fetchTransactionById(id, true);
            }
          }}
          onMutated={async (message) => {
            setMsg(message);
            setSelectedId(null);
            failedDetailIdsRef.current.clear();
            setDetailCache({});
            await Promise.all([
              loadPage(activeCursor, currentPage),
              fetch("/api/accounts?includeArchived=true", { cache: "no-store" })
                .then((r) => (r.ok ? r.json() : null))
                .then((j) => {
                  if (j?.accounts && isMountedRef.current) setAccounts(j.accounts);
                })
                .catch(() => null),
            ]);
          }}
          onClose={() => setSelectedId(null)}
        />
      )}
    </div>
  );
}
