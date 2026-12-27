"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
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
import {
  parseTransactionsTab,
  reconcileDraftSelection,
  type BulkDraftDeleteResponse,
  type BulkDraftPostResponse,
} from "@/domain/draft-review";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { TransactionDetailModal } from "@/components/transactions/TransactionDetailModal";
import { AuditHistoryList } from "@/components/transactions/AuditHistoryList";
import { DraftsList } from "@/components/transactions/DraftsList";
import { getTransactionDisplayTitle } from "@/components/transactions/transaction-display";

const PAGE_SIZE = 20;

interface TransactionsPageResponse {
  response_version?: number;
  transactions: Transaction[];
  page?: {
    limit: number;
    total_count: number;
    draft_count?: number;
    next_cursor: string | null;
    has_more: boolean;
  };
}

export default function TransactionsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { currency, hidden, language, t } = useApp();

  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<TransactionVisibilityView>(() =>
    parseTransactionsTab({
      view: searchParams.get("view"),
      tab: searchParams.get("tab"),
    })
  );
  const [draftCount, setDraftCount] = useState(0);

  // Filters for Posted Transactions & Voided/Reversals tabs
  const [accountFilter, setAccountFilter] = useState(
    searchParams.get("accountId") || searchParams.get("account") || ""
  );
  const [categoryFilter, setCategoryFilter] = useState(
    searchParams.get("categoryId") || ""
  );
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  // Independent filters for Drafts tab
  const [draftSearch, setDraftSearch] = useState("");
  const [draftType, setDraftType] = useState("");
  const [draftAccountFilter, setDraftAccountFilter] = useState("");
  const [draftCategoryFilter, setDraftCategoryFilter] = useState("");
  const [draftStartDate, setDraftStartDate] = useState("");
  const [draftEndDate, setDraftEndDate] = useState("");

  // Draft multi-selection & bulk action states
  const [selectedDraftIds, setSelectedDraftIds] = useState<Set<string>>(
    () => new Set()
  );
  const [draftBusyId, setDraftBusyId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [confirmDraftAction, setConfirmDraftAction] = useState<
    | null
    | { kind: "bulk_post"; ids: string[] }
    | { kind: "bulk_delete"; ids: string[] }
    | { kind: "single_post"; id: string }
    | { kind: "single_delete"; id: string }
  >(null);
  const [detailInitialMode, setDetailInitialMode] = useState<"view" | "edit">("view");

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
  const urlTab: TransactionVisibilityView = parseTransactionsTab({
    view: searchParams.get("view"),
    tab: searchParams.get("tab"),
  });
  const prevUrlSyncRef = useRef({
    inspect: urlInspect,
    accountId: urlAccountId,
    categoryId: urlCategoryId,
    tab: urlTab,
  });
  useEffect(() => {
    const prev = prevUrlSyncRef.current;
    if (prev.inspect !== urlInspect && urlInspect) {
      setDetailInitialMode("view");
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
      setSelectedDraftIds(new Set());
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
  const isDraftsTab = activeTab === "drafts";
  const badDateRange = isDraftsTab
    ? Boolean(draftStartDate && draftEndDate && draftStartDate > draftEndDate)
    : Boolean(startDate && endDate && startDate > endDate);

  const buildFilterQuery = useCallback(() => {
    const p = new URLSearchParams();
    if (isDraftsTab) {
      if (draftAccountFilter) p.set("accountId", draftAccountFilter);
      if (draftCategoryFilter && draftType !== "transfer") {
        p.set("categoryId", draftCategoryFilter);
      }
      if (draftType) p.set("type", draftType);
      if (draftStartDate) p.set("startDate", draftStartDate);
      if (draftEndDate) p.set("endDate", draftEndDate);
      if (draftSearch.trim()) p.set("search", draftSearch.trim());
    } else {
      if (accountFilter) p.set("accountId", accountFilter);
      if (categoryFilter) p.set("categoryId", categoryFilter);
      if (startDate) p.set("startDate", startDate);
      if (endDate) p.set("endDate", endDate);
    }
    return p.toString();
  }, [
    accountFilter,
    categoryFilter,
    draftAccountFilter,
    draftCategoryFilter,
    draftEndDate,
    draftSearch,
    draftStartDate,
    draftType,
    endDate,
    isDraftsTab,
    startDate,
  ]);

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
        if (typeof body.page?.draft_count === "number") {
          setDraftCount(body.page.draft_count);
        }
        setNextCursor(body.page?.next_cursor ?? null);
        setHasMore(Boolean(body.page?.has_more));
        if (activeTab === "drafts") {
          const visibleIds = rows.map((r) => r.id);
          setSelectedDraftIds((prev) => reconcileDraftSelection(prev, visibleIds));
        } else {
          setSelectedDraftIds((prev) => (prev.size > 0 ? new Set() : prev));
        }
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
  const resetToFirstPage = () => {
    setSelectedDraftIds(new Set());
    setPageState({ currency, stack: [null] });
  };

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

  const activeFilterCount = isDraftsTab
    ? (draftStartDate || draftEndDate ? 1 : 0) +
      (draftCategoryFilter && draftType !== "transfer" ? 1 : 0) +
      (draftAccountFilter ? 1 : 0) +
      (draftType ? 1 : 0) +
      (draftSearch.trim() ? 1 : 0)
    : (startDate || endDate ? 1 : 0) +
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
    setSelectedDraftIds(new Set());
    setPageState({ currency, stack: [null] });
    setMsg(null);
    setErr(null);
    if (typeof window !== "undefined") {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.delete("tab");
      if (nextTab === "active") nextUrl.searchParams.delete("view");
      else nextUrl.searchParams.set("view", nextTab);
      const href = `${nextUrl.pathname}${nextUrl.search}`;
      router.push(href, { scroll: false });
    }
  };

  const resetFilters = () => {
    if (isDraftsTab) {
      setDraftSearch("");
      setDraftType("");
      setDraftAccountFilter("");
      setDraftCategoryFilter("");
      setDraftStartDate("");
      setDraftEndDate("");
    } else {
      setAccountFilter("");
      setCategoryFilter("");
      setStartDate("");
      setEndDate("");
    }
    resetToFirstPage();
  };

  const refreshAfterDraftMutation = async (feedbackMessage: string | null, errorMessage?: string | null) => {
    if (feedbackMessage) setMsg(feedbackMessage);
    if (errorMessage) setErr(errorMessage);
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
  };

  const executeConfirmedDraftAction = async () => {
    if (!confirmDraftAction) return;
    const action = confirmDraftAction;
    setMsg(null);
    setErr(null);

    if (action.kind === "single_post") {
      setDraftBusyId(action.id);
      try {
        const res = await fetch(`/api/transactions/${action.id}/post`, { method: "POST" });
        const json = await res.json().catch(() => ({}));
        setConfirmDraftAction(null);
        if (!res.ok) {
          setErr(typeof json.error === "string" ? json.error : "Gagal memposting draft.");
          return;
        }
        await refreshAfterDraftMutation("Draf berhasil diposting.");
      } catch {
        setConfirmDraftAction(null);
        setErr("Gagal memposting draft.");
      } finally {
        setDraftBusyId(null);
      }
      return;
    }

    if (action.kind === "single_delete") {
      setDraftBusyId(action.id);
      try {
        const res = await fetch(`/api/transactions/${action.id}`, { method: "DELETE" });
        const json = await res.json().catch(() => ({}));
        setConfirmDraftAction(null);
        if (!res.ok) {
          setErr(typeof json.error === "string" ? json.error : "Gagal menghapus draft.");
          return;
        }
        setSelectedDraftIds((prev) => {
          const next = new Set(prev);
          next.delete(action.id);
          return next;
        });
        await refreshAfterDraftMutation("Draf dihapus.");
      } catch {
        setConfirmDraftAction(null);
        setErr("Gagal menghapus draft.");
      } finally {
        setDraftBusyId(null);
      }
      return;
    }

    if (action.kind === "bulk_post") {
      setBulkBusy(true);
      try {
        const res = await fetch("/api/transactions/drafts/bulk-post", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids: action.ids }),
        });
        const json = (await res.json().catch(() => null)) as BulkDraftPostResponse | null;
        setConfirmDraftAction(null);
        if (!res.ok || !json) {
          setErr("Gagal memposting draf terpilih.");
          return;
        }
        const okCount = json.posted_count;
        const issueCount = json.failed_count + json.already_posted_count;
        const summary =
          issueCount > 0
            ? `${okCount} draf berhasil diposting. ${issueCount} draf memerlukan perbaikan.`
            : `${okCount} draf berhasil diposting.`;
        const firstErr = json.results.find((r) => !r.ok)?.error ?? null;
        setSelectedDraftIds(new Set());
        await refreshAfterDraftMutation(okCount > 0 ? summary : null, issueCount > 0 ? (okCount === 0 ? firstErr || summary : summary) : null);
      } catch {
        setConfirmDraftAction(null);
        setErr("Gagal memposting draf terpilih.");
      } finally {
        setBulkBusy(false);
      }
      return;
    }

    if (action.kind === "bulk_delete") {
      setBulkBusy(true);
      try {
        const res = await fetch("/api/transactions/drafts/bulk-delete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids: action.ids }),
        });
        const json = (await res.json().catch(() => null)) as BulkDraftDeleteResponse | null;
        setConfirmDraftAction(null);
        if (!res.ok || !json) {
          setErr("Gagal menghapus draf terpilih.");
          return;
        }
        const okCount = json.deleted_count;
        const failCount = json.failed_count;
        const summary =
          failCount > 0
            ? `${okCount} draf dihapus. ${failCount} draf gagal dihapus.`
            : `${okCount} draf dihapus.`;
        setSelectedDraftIds(new Set());
        await refreshAfterDraftMutation(okCount > 0 ? summary : null, failCount > 0 ? summary : null);
      } catch {
        setConfirmDraftAction(null);
        setErr("Gagal menghapus draf terpilih.");
      } finally {
        setBulkBusy(false);
      }
    }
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
          className="segment mb-5 grid w-full grid-cols-3 sm:inline-grid sm:w-fit sm:min-w-[500px]"
        >
          <button
            type="button"
            role="tab"
            id="tab-history-active"
            aria-selected={activeTab === "active"}
            aria-controls="panel-history-list"
            onClick={() => switchTab("active")}
            className="option min-h-11 px-2 py-2 text-center text-xs leading-tight whitespace-normal sm:px-4 sm:text-sm sm:whitespace-nowrap"
          >
            {t("Transaksi")}
          </button>
          <button
            type="button"
            role="tab"
            id="tab-history-drafts"
            aria-selected={activeTab === "drafts"}
            aria-controls="panel-history-list"
            onClick={() => switchTab("drafts")}
            className="option min-h-11 px-2 py-2 text-center text-xs leading-tight whitespace-normal sm:px-4 sm:text-sm sm:whitespace-nowrap"
          >
            {t("Draf")} ({draftCount})
          </button>
          <button
            type="button"
            role="tab"
            id="tab-history-audit"
            aria-selected={activeTab === "audit"}
            aria-controls="panel-history-list"
            onClick={() => switchTab("audit")}
            className="option min-h-11 px-2 py-2 text-center text-xs leading-tight whitespace-normal sm:px-4 sm:text-sm sm:whitespace-nowrap"
          >
            {t("Dibatalkan & Pembalik")}
          </button>
        </div>

        {isDraftsTab ? (
          <div className="filter-grid grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <label className="field">
              <span>{t("Cari deskripsi")}</span>
              <input
                type="search"
                aria-label={t("Cari deskripsi")}
                value={draftSearch}
                onChange={(e) => {
                  setDraftSearch(e.target.value);
                  resetToFirstPage();
                }}
                placeholder={t("Cari deskripsi draf…")}
                className="control"
              />
            </label>

            <label className="field">
              <span>{t("Jenis transaksi")}</span>
              <select
                aria-label={t("Jenis transaksi")}
                value={draftType}
                onChange={(e) => {
                  setDraftType(e.target.value);
                  if (e.target.value === "transfer") setDraftCategoryFilter("");
                  resetToFirstPage();
                }}
                className="control"
              >
                <option value="">{t("Semua jenis")}</option>
                <option value="expense">{t("Pengeluaran")}</option>
                <option value="income">{t("Pemasukan")}</option>
                <option value="transfer">{t("Transfer")}</option>
              </select>
            </label>

            <label className="field">
              <span>{t("Akun")}</span>
              <select
                aria-label={t("Akun")}
                value={draftAccountFilter}
                onChange={(e) => {
                  setDraftAccountFilter(e.target.value);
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

            <label className="field">
              <span>{t("Kategori")}</span>
              <select
                aria-label={t("Kategori")}
                value={draftCategoryFilter}
                disabled={draftType === "transfer"}
                onChange={(e) => {
                  setDraftCategoryFilter(e.target.value);
                  resetToFirstPage();
                }}
                className="control"
              >
                <option value="">{t("Semua kategori")}</option>
                {categories
                  .filter((c) => !draftType || draftType === "transfer" || c.kind === draftType)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {t(c.name)}
                      {c.is_archived ? " (arsip)" : ""}
                    </option>
                  ))}
              </select>
            </label>

            <label className="field">
              <span>{t("Dari tanggal")}</span>
              <input
                type="date"
                aria-label={t("Dari tanggal")}
                value={draftStartDate}
                onChange={(e) => {
                  setDraftStartDate(e.target.value);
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
                min={draftStartDate || undefined}
                value={draftEndDate}
                onChange={(e) => {
                  setDraftEndDate(e.target.value);
                  resetToFirstPage();
                }}
                className="control"
              />
            </label>
          </div>
        ) : (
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
        )}

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-b pb-3 text-sm text-secondary">
          <div className="flex flex-wrap items-center gap-2">
            <p data-testid="transaction-count">
              {badDateRange
                ? "Periksa rentang tanggal"
                : activeTab === "audit"
                  ? totalPages > 1
                    ? `${auditGroups.length} ${t("grup koreksi")} (${t("halaman ini")}) · ${totalCount} ${t("catatan")}`
                    : `${auditGroups.length} ${t("grup koreksi")} · ${totalCount} ${t("catatan")}`
                  : activeTab === "drafts"
                    ? `${totalCount} ${t("draf")}`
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
            {!isDraftsTab && (
              hidden || totalCount === 0 ? (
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
              )
            )}
          </div>
        </div>

        {hidden && !isDraftsTab && (
          <p className="mt-3 text-xs text-secondary">
            {t("Tampilkan nominal untuk mengekspor CSV.")}
          </p>
        )}

        <div
          id="panel-history-list"
          role="tabpanel"
          aria-labelledby={
            activeTab === "audit"
              ? "tab-history-audit"
              : activeTab === "drafts"
                ? "tab-history-drafts"
                : "tab-history-active"
          }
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
                : activeTab === "drafts"
                  ? t("Tidak ada draf yang sesuai.")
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
        ) : activeTab === "drafts" ? (
          <DraftsList
            drafts={transactions}
            accMap={accMap}
            catMap={catMap}
            selectedIds={selectedDraftIds}
            busyId={draftBusyId}
            bulkBusy={bulkBusy}
            onToggleOne={(id) =>
              setSelectedDraftIds((prev) => {
                const next = new Set(prev);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
              })
            }
            onToggleAllVisible={() => {
              const visibleIds = transactions.map((d) => d.id);
              const allChecked =
                visibleIds.length > 0 && visibleIds.every((id) => selectedDraftIds.has(id));
              setSelectedDraftIds(allChecked ? new Set() : new Set(visibleIds));
            }}
            onClearSelection={() => setSelectedDraftIds(new Set())}
            onRequestBulkPost={() => {
              const ids = transactions.map((d) => d.id).filter((id) => selectedDraftIds.has(id));
              if (ids.length > 0) setConfirmDraftAction({ kind: "bulk_post", ids });
            }}
            onRequestBulkDelete={() => {
              const ids = transactions.map((d) => d.id).filter((id) => selectedDraftIds.has(id));
              if (ids.length > 0) setConfirmDraftAction({ kind: "bulk_delete", ids });
            }}
            onOpenDetail={(id) => {
              setMsg(null);
              setErr(null);
              setDetailInitialMode("view");
              setSelectedId(id);
            }}
            onEditDraft={(id) => {
              setMsg(null);
              setErr(null);
              setDetailInitialMode("edit");
              setSelectedId(id);
            }}
            onRequestPostOne={(id) => setConfirmDraftAction({ kind: "single_post", id })}
            onRequestDeleteOne={(id) => setConfirmDraftAction({ kind: "single_delete", id })}
          />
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
          key={`${selectedTx.id}-${detailInitialMode}`}
          tx={selectedTx}
          allTransactions={modalTransactions}
          accounts={accounts}
          categories={categories}
          initialMode={detailInitialMode}
          onSelectTransaction={(id) => {
            failedDetailIdsRef.current.delete(id);
            setDetailInitialMode("view");
            setSelectedId(id);
            if (!transactions.some((tx) => tx.id === id) && !detailCache[id]) {
              void fetchTransactionById(id, true);
            }
          }}
          onMutated={async (message) => {
            setSelectedId(null);
            setDetailInitialMode("view");
            setSelectedDraftIds(new Set());
            await refreshAfterDraftMutation(message);
          }}
          onClose={() => {
            setSelectedId(null);
            setDetailInitialMode("view");
          }}
        />
      )}

      {confirmDraftAction && (
        <ConfirmDialog
          title={
            confirmDraftAction.kind === "bulk_post"
              ? `${t("Posting Draf Terpilih?")} (${confirmDraftAction.ids.length})`
              : confirmDraftAction.kind === "bulk_delete"
                ? `${t("Hapus Draf Terpilih?")} (${confirmDraftAction.ids.length})`
                : confirmDraftAction.kind === "single_post"
                  ? "Posting Draf"
                  : "Hapus Draf?"
          }
          message={
            confirmDraftAction.kind === "bulk_post"
              ? t("Posting akan mencatat draf terpilih ke buku kas serta memperbarui saldo akun dan laporan keuangan.")
              : confirmDraftAction.kind === "bulk_delete"
                ? t("Draf terpilih yang belum diposting akan dihapus. Saldo akun tidak berubah dan tidak ada pembalik yang dibuat.")
                : confirmDraftAction.kind === "single_post"
                  ? "Posting akan mencatat transaksi ke buku kas dan memperbarui saldo akun."
                  : "Draf yang belum diposting akan dihapus. Saldo akun tidak berubah."
          }
          confirmLabel={
            confirmDraftAction.kind === "bulk_post"
              ? "Posting Terpilih"
              : confirmDraftAction.kind === "bulk_delete"
                ? "Hapus Terpilih"
                : confirmDraftAction.kind === "single_post"
                  ? "Posting"
                  : "Hapus Draf"
          }
          destructive={
            confirmDraftAction.kind === "bulk_delete" ||
            confirmDraftAction.kind === "single_delete"
          }
          busy={bulkBusy || draftBusyId !== null}
          onConfirm={() => void executeConfirmedDraftAction()}
          onCancel={() => {
            if (!bulkBusy && draftBusyId === null) setConfirmDraftAction(null);
          }}
        />
      )}
    </div>
  );
}
