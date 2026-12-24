"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Clock,
  Loader2,
  Search,
  Tag,
  WalletCards,
  X,
} from "lucide-react";
import type {
  GlobalSearchAccountHit,
  GlobalSearchCategoryHit,
  GlobalSearchResult,
  GlobalSearchTransactionHit,
} from "@/domain/search";
import {
  readRecentSearchQueries,
  recordRecentSearchQuery,
} from "@/domain/search";
import { useApp } from "@/components/Providers";
import { StatusChip } from "@/components/ui/StatusChip";
import { formatDateShort } from "@/components/ui/formatters";
import { formatAccountTypeLabel } from "@/components/accounts/reconciliation-ui-helpers";

type FlatResultItem =
  | { kind: "transaction"; key: string; href: string; data: GlobalSearchTransactionHit }
  | { kind: "account"; key: string; href: string; data: GlobalSearchAccountHit }
  | { kind: "category"; key: string; href: string; data: GlobalSearchCategoryHit };

const DEBOUNCE_MS = 250;

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}

export function GlobalSearch() {
  const router = useRouter();
  const { formatMoney, language, t } = useApp();

  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const abortRef = useRef<AbortController | null>(null);
  const reqIdRef = useRef(0);
  const restoreFocusRef = useRef(true);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [recentQueries, setRecentQueries] = useState<string[]>([]);
  const [results, setResults] = useState<GlobalSearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);

  const trimmedQuery = query.trim();

  const closeOverlay = useCallback((restoreFocus = true) => {
    restoreFocusRef.current = restoreFocus;
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    abortRef.current?.abort();
    reqIdRef.current += 1;
    if (dialogRef.current?.open) {
      dialogRef.current.close();
    }
    setOpen(false);
    setLoading(false);
    setActiveIndex(-1);
    if (restoreFocus && triggerRef.current?.isConnected) {
      triggerRef.current.focus({ preventScroll: true });
    }
  }, []);

  const openOverlay = useCallback(() => {
    setQuery("");
    setResults(null);
    setRecentQueries(readRecentSearchQueries());
    setError(null);
    setActiveIndex(-1);
    setOpen(true);
  }, []);

  // Global Cmd+K / Ctrl+K shortcut (ignores editable inputs)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        if (!open && (isEditableTarget(e.target) || isEditableTarget(document.activeElement))) {
          return;
        }
        e.preventDefault();
        if (open) {
          closeOverlay(true);
        } else {
          openOverlay();
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [closeOverlay, open, openOverlay]);

  // Open native modal dialog & manage focus restoration
  useEffect(() => {
    const el = dialogRef.current;
    const triggerEl = triggerRef.current;
    if (!open || !el) return;
    restoreFocusRef.current = true;
    if (!el.open) {
      el.showModal();
    }
    inputRef.current?.focus({ preventScroll: true });
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      abortRef.current?.abort();
      if (el.open) el.close();
      if (restoreFocusRef.current && triggerEl?.isConnected) {
        triggerEl.focus({ preventScroll: true });
      }
    };
  }, [open]);

  const executeSearch = useCallback(async (q: string) => {
    const reqId = ++reqIdRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(q)}&limit=8`, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (reqId !== reqIdRef.current || controller.signal.aborted) return;
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error ?? "Gagal menjalankan pencarian.");
        setResults(null);
        return;
      }
      const data = (await res.json()) as GlobalSearchResult;
      if (reqId !== reqIdRef.current || controller.signal.aborted) return;
      setResults(data);
      setActiveIndex(
        data.transactions.length + data.accounts.length + data.categories.length > 0 ? 0 : -1
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (reqId === reqIdRef.current) {
        setError("Koneksi bermasalah saat mencari. Coba lagi.");
        setResults(null);
      }
    } finally {
      if (reqId === reqIdRef.current) {
        setLoading(false);
      }
    }
  }, []);

  // Debounced search effect (~250ms)
  useEffect(() => {
    if (!open) return;
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);

    if (!trimmedQuery) {
      abortRef.current?.abort();
      reqIdRef.current += 1;
      setResults(null);
      setError(null);
      setLoading(false);
      setActiveIndex(-1);
      return;
    }

    setLoading(true);
    debounceTimerRef.current = setTimeout(() => {
      void executeSearch(trimmedQuery);
    }, DEBOUNCE_MS);

    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, [executeSearch, open, trimmedQuery]);

  const flatItems = useMemo<FlatResultItem[]>(() => {
    if (!results) return [];
    const list: FlatResultItem[] = [];
    for (const tx of results.transactions) {
      list.push({
        kind: "transaction",
        key: `tx:${tx.id}`,
        href: `/transactions?inspect=${encodeURIComponent(tx.id)}`,
        data: tx,
      });
    }
    for (const acc of results.accounts) {
      list.push({
        kind: "account",
        key: `acc:${acc.id}`,
        href: `/transactions?accountId=${encodeURIComponent(acc.id)}`,
        data: acc,
      });
    }
    for (const cat of results.categories) {
      list.push({
        kind: "category",
        key: `cat:${cat.id}`,
        href: `/transactions?categoryId=${encodeURIComponent(cat.id)}`,
        data: cat,
      });
    }
    return list;
  }, [results]);

  const navigateToItem = useCallback(
    (item: FlatResultItem) => {
      const next = recordRecentSearchQuery(trimmedQuery);
      setRecentQueries(next);
      closeOverlay(false);
      router.push(item.href);
    },
    [closeOverlay, router, trimmedQuery]
  );

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" && flatItems.length > 0) {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % flatItems.length);
    } else if (e.key === "ArrowUp" && flatItems.length > 0) {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? flatItems.length - 1 : prev - 1));
    } else if (e.key === "Enter" && activeIndex >= 0 && flatItems[activeIndex]) {
      e.preventDefault();
      navigateToItem(flatItems[activeIndex]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeOverlay(true);
    }
  };

  const handleRecentClick = (term: string) => {
    setQuery(term);
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    void executeSearch(term);
    inputRef.current?.focus({ preventScroll: true });
  };

  const txOffset = 0;
  const accOffset = results?.transactions.length ?? 0;
  const catOffset = accOffset + (results?.accounts.length ?? 0);
  const totalResults = flatItems.length;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="round bg-muted text-foreground"
        onClick={openOverlay}
        aria-label={t("Cari transaksi, akun, atau kategori")}
        title={t("Cari (Ctrl+K / ⌘K)")}
        data-testid="global-search-trigger"
      >
        <Search size={19} aria-hidden="true" />
      </button>

      {open && (
        <dialog
          ref={dialogRef}
          data-testid="global-search-dialog"
          aria-label={t("Cari transaksi, akun, atau kategori")}
          onCancel={(e) => {
            e.preventDefault();
            closeOverlay(true);
          }}
          onClick={(e) => {
            if (e.target === dialogRef.current) closeOverlay(true);
          }}
          className="m-0 h-dvh w-screen max-w-none bg-transparent p-0 backdrop:bg-[var(--overlay)] sm:mx-auto sm:my-[8vh] sm:h-auto sm:max-h-[82vh] sm:w-[min(580px,calc(100vw-32px))]"
        >
          <div
            className="flex h-full flex-col bg-card pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] sm:max-h-[82vh] sm:rounded-3xl sm:border sm:p-0 sm:shadow-2xl"
            style={{ borderColor: "color-mix(in srgb, var(--card-border) 55%, transparent)" }}
          >
            <div
              className="flex items-center gap-2 border-b px-4 py-3 sm:px-5"
              style={{ borderColor: "color-mix(in srgb, var(--card-border) 45%, transparent)" }}
            >
              <Search size={20} className="shrink-0 text-secondary" aria-hidden="true" />
              <input
                ref={inputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleInputKeyDown}
                placeholder={t("Cari transaksi, akun, kategori, atau nominal…")}
                aria-label={t("Kata kunci pencarian")}
                data-testid="global-search-input"
                autoComplete="off"
                spellCheck={false}
                className="min-h-11 min-w-0 flex-1 bg-transparent text-[16px] text-foreground placeholder:text-secondary focus:outline-none [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    inputRef.current?.focus({ preventScroll: true });
                  }}
                  aria-label={t("Hapus kata kunci")}
                  className="round size-11 text-secondary hover:bg-muted"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                onClick={() => closeOverlay(true)}
                aria-label={t("Tutup pencarian")}
                className="quiet min-h-11 shrink-0 px-3 text-sm"
              >
                <span>{t("Tutup")}</span>
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-4">
              {!trimmedQuery ? (
                recentQueries.length > 0 ? (
                  <section aria-label={t("Pencarian terakhir")} className="space-y-1">
                    <h2 className="px-2 pb-1 text-xs font-medium uppercase tracking-wide text-secondary">
                      {t("Pencarian terakhir")}
                    </h2>
                    {recentQueries.map((term) => (
                      <button
                        key={term}
                        type="button"
                        onClick={() => handleRecentClick(term)}
                        className="flex min-h-11 w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left text-sm text-foreground hover:bg-muted"
                      >
                        <Clock size={16} className="shrink-0 text-secondary" aria-hidden="true" />
                        <span className="truncate">{term}</span>
                      </button>
                    ))}
                  </section>
                ) : (
                  <p className="px-3 py-8 text-center text-sm text-secondary">
                    {t("Ketik nama merchant, catatan, akun, kategori, atau nominal.")}
                  </p>
                )
              ) : loading ? (
                <div aria-busy="true" aria-label={t("Mencari")} className="space-y-2 p-2">
                  <div className="flex items-center gap-2 px-1 pb-1 text-xs text-secondary">
                    <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                    <span>{t("Mencari…")}</span>
                  </div>
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="flex items-center gap-3 rounded-2xl px-2 py-2">
                      <div className="skeleton size-9 rounded-full" />
                      <div className="flex-1 space-y-1.5">
                        <div className="skeleton h-4 w-2/5 rounded-full" />
                        <div className="skeleton h-3 w-1/4 rounded-full" />
                      </div>
                      <div className="skeleton h-4 w-20 rounded-full" />
                    </div>
                  ))}
                </div>
              ) : error ? (
                <p role="alert" className="px-3 py-8 text-center text-sm text-expense">
                  {error}
                </p>
              ) : results && totalResults === 0 ? (
                <p
                  data-testid="global-search-empty"
                  className="px-3 py-10 text-center text-sm text-secondary"
                >
                  {`Tidak ada hasil untuk "${trimmedQuery}"`}
                </p>
              ) : results ? (
                <div className="space-y-4">
                  {results.transactions.length > 0 && (
                    <section aria-label="Transaksi" className="space-y-1">
                      <h2 className="px-2 pb-0.5 text-xs font-medium uppercase tracking-wide text-secondary">
                        Transaksi
                      </h2>
                      {results.transactions.map((tx, idx) => {
                        const flatIdx = txOffset + idx;
                        const active = flatIdx === activeIndex;
                        const title =
                          tx.merchant?.trim() ||
                          tx.description?.trim() ||
                          tx.category_name_snapshot ||
                          "Transaksi";
                        return (
                          <button
                            key={tx.id}
                            type="button"
                            data-testid="global-search-result-tx"
                            data-active={active ? "true" : "false"}
                            onMouseEnter={() => setActiveIndex(flatIdx)}
                            onClick={() => navigateToItem(flatItems[flatIdx])}
                            className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-2xl px-3 py-2.5 text-left ${
                              active ? "bg-active" : "hover:bg-muted"
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="truncate text-sm font-medium text-foreground">
                                  {title}
                                </span>
                                {tx.status === "draft" && (
                                  <StatusChip status="draft" />
                                )}
                              </div>
                              <p className="truncate text-xs text-secondary">
                                {[
                                  tx.account_name,
                                  tx.category_name_snapshot,
                                  formatDateShort(tx.local_date, language),
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </p>
                            </div>
                            <span
                              className={`shrink-0 text-sm font-semibold tabular-nums ${
                                tx.type === "income"
                                  ? "text-income"
                                  : tx.type === "expense"
                                    ? "text-expense"
                                    : "text-foreground"
                              }`}
                            >
                              {tx.type === "expense" ? "-" : tx.type === "income" ? "+" : ""}
                              {formatMoney(tx.amount_minor, { currency: tx.currency })}
                            </span>
                          </button>
                        );
                      })}
                    </section>
                  )}

                  {results.accounts.length > 0 && (
                    <section aria-label="Akun" className="space-y-1">
                      <h2 className="px-2 pb-0.5 text-xs font-medium uppercase tracking-wide text-secondary">
                        Akun
                      </h2>
                      {results.accounts.map((acc, idx) => {
                        const flatIdx = accOffset + idx;
                        const active = flatIdx === activeIndex;
                        return (
                          <button
                            key={acc.id}
                            type="button"
                            data-testid="global-search-result-account"
                            data-active={active ? "true" : "false"}
                            onMouseEnter={() => setActiveIndex(flatIdx)}
                            onClick={() => navigateToItem(flatItems[flatIdx])}
                            className={`flex min-h-11 w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left ${
                              active ? "bg-active" : "hover:bg-muted"
                            }`}
                          >
                            <WalletCards
                              size={18}
                              className="shrink-0 text-secondary"
                              aria-hidden="true"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-medium text-foreground">
                                {acc.name}
                              </p>
                              <p className="truncate text-xs text-secondary">
                                {[formatAccountTypeLabel(acc.type), acc.institution]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </section>
                  )}

                  {results.categories.length > 0 && (
                    <section aria-label="Kategori" className="space-y-1">
                      <h2 className="px-2 pb-0.5 text-xs font-medium uppercase tracking-wide text-secondary">
                        Kategori
                      </h2>
                      {results.categories.map((cat, idx) => {
                        const flatIdx = catOffset + idx;
                        const active = flatIdx === activeIndex;
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            data-testid="global-search-result-category"
                            data-active={active ? "true" : "false"}
                            onMouseEnter={() => setActiveIndex(flatIdx)}
                            onClick={() => navigateToItem(flatItems[flatIdx])}
                            className={`flex min-h-11 w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left ${
                              active ? "bg-active" : "hover:bg-muted"
                            }`}
                          >
                            <Tag size={18} className="shrink-0 text-secondary" aria-hidden="true" />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-medium text-foreground">
                                {cat.name}
                              </p>
                              <p className="text-xs text-secondary">
                                {cat.kind === "income" ? "Pemasukan" : "Pengeluaran"}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </section>
                  )}
                </div>
              ) : null}
            </div>

            <div
              className="hidden items-center justify-between border-t px-5 py-2.5 text-xs text-secondary sm:flex"
              style={{ borderColor: "color-mix(in srgb, var(--card-border) 45%, transparent)" }}
            >
              <span>↑↓ Navigasi · Enter Buka · Esc Tutup</span>
              <span>⌘K / Ctrl+K</span>
            </div>
          </div>
        </dialog>
      )}
    </>
  );
}
