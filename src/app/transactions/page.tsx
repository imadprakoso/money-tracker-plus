"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Ban,
  Check,
  Download,
  History,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import type { Account, Category, Transaction } from "@/domain/types";
import { formatMoney, parseIdrAmount } from "@/domain/money";
import { useBalanceVisibility } from "@/components/Providers";
import { PageHeader } from "@/components/ui/PageHeader";
import { InlineFeedback } from "@/components/ui/InlineFeedback";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { SkeletonList } from "@/components/ui/Skeleton";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import {
  getInputSourceLabel,
  getTransactionActions,
  getTransactionStatusDisplay,
  getTransactionTypeLabel,
} from "@/components/ui/formatters";

const PAGE_SIZE = 25;

export default function TransactionsPage() {
  const searchParams = useSearchParams();
  const { hideBalance } = useBalanceVisibility();
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState(searchParams.get("status") || "");
  const [typeFilter, setTypeFilter] = useState(searchParams.get("type") || "");
  const [accountFilter, setAccountFilter] = useState(
    searchParams.get("accountId") || searchParams.get("account") || ""
  );

  useEffect(() => {
    const st = searchParams.get("status");
    const tp = searchParams.get("type");
    const ac = searchParams.get("accountId") || searchParams.get("account");
    if (st !== null) setStatusFilter(st);
    if (tp !== null) setTypeFilter(tp);
    if (ac !== null) setAccountFilter(ac);
  }, [searchParams]);

  const [categoryFilter, setCategoryFilter] = useState("");
  const [search, setSearch] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingDeleteTx, setPendingDeleteTx] = useState<Transaction | null>(null);
  const [pendingVoidTx, setPendingVoidTx] = useState<Transaction | null>(null);

  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [editAmount, setEditAmount] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editAccountId, setEditAccountId] = useState("");
  const [editCategoryId, setEditCategoryId] = useState("");

  const [highlightTxId, setHighlightTxId] = useState<string | null>(null);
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
  }, [statusFilter, typeFilter, accountFilter, categoryFilter, search, startDate, endDate]);

  const hasActiveFilters = Boolean(
    statusFilter || typeFilter || accountFilter || categoryFilter || search.trim() || startDate || endDate
  );

  const resetFilters = () => {
    setStatusFilter("");
    setTypeFilter("");
    setAccountFilter("");
    setCategoryFilter("");
    setSearch("");
    setStartDate("");
    setEndDate("");
    setVisibleCount(PAGE_SIZE);
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const qs = buildQuery();
      const [txRes, accRes, catRes] = await Promise.all([
        fetch(`/api/transactions${qs ? `?${qs}` : ""}`),
        fetch("/api/accounts?includeArchived=true"),
        fetch("/api/categories?includeArchived=true"),
      ]);
      if (!txRes.ok) {
        setLoadError("Gagal memuat daftar transaksi.");
        return;
      }
      const [txJson, accJson, catJson] = await Promise.all([
        txRes.json(),
        accRes.json(),
        catRes.json(),
      ]);
      setTransactions(txJson.transactions ?? []);
      setAccounts(accJson.accounts ?? []);
      setCategories(catJson.categories ?? []);
      setVisibleCount(PAGE_SIZE);
    } catch {
      setLoadError("Koneksi terganggu saat memuat riwayat transaksi.");
    } finally {
      setLoading(false);
    }
  }, [buildQuery]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const jumpToTx = (txId: string) => {
    setHighlightTxId(txId);
    const idx = transactions.findIndex((t) => t.id === txId);
    if (idx >= visibleCount) {
      setVisibleCount(idx + 5);
    }
    window.setTimeout(() => {
      document.getElementById(`tx-${txId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 50);
  };

  const accMap = new Map(accounts.map((a) => [a.id, a.name]));

  const postDraft = async (txId: string) => {
    setErr(null);
    setMsg(null);
    setBusyId(txId);
    try {
      const res = await fetch(`/api/transactions/${txId}/post`, { method: "POST" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErr(typeof json.error === "string" ? json.error : "Gagal mencatat draft.");
        return;
      }
      setMsg("Draft berhasil dicatat dan saldo diperbarui.");
      await loadData();
    } finally {
      setBusyId(null);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDeleteTx) return;
    setErr(null);
    setMsg(null);
    setBusyId(pendingDeleteTx.id);
    try {
      const res = await fetch(`/api/transactions/${pendingDeleteTx.id}`, { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      setPendingDeleteTx(null);
      if (!res.ok) {
        setErr(typeof json.error === "string" ? json.error : "Gagal menghapus draft.");
        return;
      }
      setMsg("Draft transaksi dihapus.");
      await loadData();
    } finally {
      setBusyId(null);
    }
  };

  const confirmVoid = async (reason?: string) => {
    if (!pendingVoidTx || !reason?.trim()) return;
    setErr(null);
    setMsg(null);
    setBusyId(pendingVoidTx.id);
    try {
      const res = await fetch(`/api/transactions/${pendingVoidTx.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: reason.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErr(typeof json.error === "string" ? json.error : "Gagal membatalkan transaksi.");
        return;
      }
      setPendingVoidTx(null);
      setMsg("Transaksi dibatalkan dan transaksi pembalik telah dibuat agar saldo kembali semula.");
      await loadData();
    } finally {
      setBusyId(null);
    }
  };

  const openEditDraft = (tx: Transaction) => {
    setErr(null);
    setMsg(null);
    setEditingTx(tx);
    setEditAmount(String(tx.amount_minor));
    setEditDesc(tx.description);
    setEditDate(tx.local_date);
    setEditAccountId(tx.account_id);
    setEditCategoryId(tx.category_id ?? "");
  };

  const saveEditDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTx) return;
    setErr(null);
    setMsg(null);
    const parsedAmt = parseIdrAmount(editAmount);
    if (!parsedAmt) {
      setErr("Nominal edit draft harus berupa bilangan bulat lebih dari 0.");
      return;
    }
    setBusyId(editingTx.id);
    try {
      const res = await fetch(`/api/transactions/${editingTx.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          local_date: editDate,
          amount_minor: parsedAmt,
          description: editDesc,
          account_id: editAccountId,
          category_id: editingTx.type === "transfer" ? null : editCategoryId || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErr(typeof json.error === "string" ? json.error : "Gagal menyimpan perubahan draft.");
        return;
      }
      setEditingTx(null);
      setMsg("Perubahan draft disimpan.");
      await loadData();
    } finally {
      setBusyId(null);
    }
  };

  const exportUrl = `/api/export/csv${buildQuery() ? `?${buildQuery()}` : ""}`;
  const visibleTransactions = transactions.slice(0, visibleCount);
  const remainingCount = Math.max(0, transactions.length - visibleCount);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Riwayat Transaksi"
        description="Cari, tinjau draft, batalkan transaksi tercatat dengan aman, atau unduh laporan CSV."
        actions={
          <div className="flex items-center gap-2">
            <a href={exportUrl} className="quiet text-xs sm:text-sm touch-target">
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>Export CSV</span>
            </a>
            <Link href="/add" className="cta text-xs sm:text-sm touch-target">
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Catat</span>
            </Link>
          </div>
        }
      />

      {err && <InlineFeedback variant="error" message={err} onDismiss={() => setErr(null)} />}
      {msg && <InlineFeedback variant="success" message={msg} onDismiss={() => setMsg(null)} />}
      {loadError && (
        <InlineFeedback variant="error" message={loadError} onDismiss={() => setLoadError(null)} />
      )}

      {/* Search & Filters */}
      <section aria-label="Pencarian dan Filter Transaksi" className="panel p-4 sm:p-5 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="relative flex items-center min-w-0">
            <Search
              className="w-4 h-4 absolute left-3.5 text-mutedForeground pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              aria-label="Cari toko atau keterangan transaksi"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari toko / keterangan"
              className="control pl-10 touch-target"
            />
          </div>

          <select
            aria-label="Filter Status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="control touch-target"
          >
            <option value="">Semua Status</option>
            <option value="posted">Tercatat</option>
            <option value="draft">Draft</option>
            <option value="voided">Dibatalkan</option>
          </select>

          <select
            aria-label="Filter Jenis"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="control touch-target"
          >
            <option value="">Semua Jenis</option>
            <option value="expense">Pengeluaran</option>
            <option value="income">Pemasukan</option>
            <option value="transfer">Transfer</option>
            <option value="adjustment">Penyesuaian</option>
          </select>

          <select
            aria-label="Filter Akun"
            value={accountFilter}
            onChange={(e) => setAccountFilter(e.target.value)}
            className="control touch-target"
          >
            <option value="">Semua Akun</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter Kategori"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="control touch-target"
          >
            <option value="">Semua Kategori</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.kind === "income" ? "Pemasukan" : "Pengeluaran"})
              </option>
            ))}
          </select>

          <input
            type="date"
            aria-label="Tanggal Mulai"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="control touch-target"
          />
          <input
            type="date"
            aria-label="Tanggal Selesai"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="control touch-target"
          />

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="quiet text-xs touch-target"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reset Filter</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-mutedForeground">
          <span className="tabular-nums">{transactions.length} transaksi ditemukan</span>
          {hasActiveFilters && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {statusFilter && <span className="px-2.5 py-0.5 rounded-full bg-muted">Status: {statusFilter}</span>}
              {typeFilter && <span className="px-2.5 py-0.5 rounded-full bg-muted">Jenis: {typeFilter}</span>}
              {search.trim() && (
                <span className="px-2.5 py-0.5 rounded-full bg-muted">
                  Cari: &ldquo;{search.trim()}&rdquo;
                </span>
              )}
              {(startDate || endDate) && (
                <span className="px-2.5 py-0.5 rounded-full bg-muted">
                  Periode: {startDate || "..."} s/d {endDate || "..."}
                </span>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Inline Draft Edit Form */}
      {editingTx && (
        <form
          onSubmit={saveEditDraft}
          className="panel border-primary p-5 space-y-4 text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Edit Draft Transaksi</h2>
            <StatusBadge tone="draft" label="Draft" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="space-y-1">
              <label htmlFor="edit-tx-date" className="block text-xs font-medium text-mutedForeground">
                Tanggal
              </label>
              <input
                id="edit-tx-date"
                type="date"
                value={editDate}
                onChange={(e) => setEditDate(e.target.value)}
                className="control touch-target"
              />
            </div>
            <CurrencyInput
              id="edit-tx-amount"
              label="Nominal (IDR)"
              value={editAmount}
              onChange={setEditAmount}
              placeholder="Nominal"
            />
            <div className="space-y-1">
              <label htmlFor="edit-tx-account" className="block text-xs font-medium text-mutedForeground">
                Akun
              </label>
              <select
                id="edit-tx-account"
                value={editAccountId}
                onChange={(e) => setEditAccountId(e.target.value)}
                className="control touch-target"
              >
                {accounts
                  .filter((a) => !a.is_archived || a.id === editAccountId)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>
            </div>
            {editingTx.type !== "transfer" && (
              <div className="space-y-1">
                <label htmlFor="edit-tx-category" className="block text-xs font-medium text-mutedForeground">
                  Kategori
                </label>
                <select
                  id="edit-tx-category"
                  value={editCategoryId}
                  onChange={(e) => setEditCategoryId(e.target.value)}
                  className="control touch-target"
                >
                  <option value="">Tanpa Kategori</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
          <div className="space-y-1">
            <label htmlFor="edit-tx-desc" className="block text-xs font-medium text-mutedForeground">
              Keterangan
            </label>
            <input
              id="edit-tx-desc"
              type="text"
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              placeholder="Keterangan transaksi"
              className="control touch-target"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={busyId === editingTx.id}
              className="cta text-xs px-5 py-2.5 touch-target"
            >
              Simpan Perubahan
            </button>
            <button
              type="button"
              onClick={() => setEditingTx(null)}
              className="quiet text-xs px-4 py-2.5 touch-target"
            >
              Batal
            </button>
          </div>
        </form>
      )}

      {/* Transactions List */}
      <div className="panel divide-y divide-cardBorder/60">
        {loading ? (
          <SkeletonList rows={5} />
        ) : transactions.length === 0 ? (
          hasActiveFilters ? (
            <EmptyState
              icon={<Search className="w-5 h-5" aria-hidden="true" />}
              title="Tidak ada transaksi yang cocok"
              description="Coba ubah kata kunci pencarian atau reset filter untuk melihat semua transaksi."
              actionLabel="Reset Filter"
              onAction={resetFilters}
            />
          ) : (
            <EmptyState
              icon={<History className="w-5 h-5" aria-hidden="true" />}
              title="Belum ada transaksi tercatat"
              description="Semua transaksi draft maupun yang sudah tercatat akan muncul rapi di sini."
              actionLabel="Catat Transaksi Pertama"
              actionHref="/add"
            />
          )
        ) : (
          visibleTransactions.map((tx) => {
            const fromAcc = accMap.get(tx.account_id) || "Akun";
            const toAcc = tx.destination_account_id
              ? accMap.get(tx.destination_account_id) || "Tujuan"
              : null;
            const statusInfo = getTransactionStatusDisplay(tx);
            const actions = getTransactionActions(tx);
            const isVoided = statusInfo.key === "voided";
            const isReversal = statusInfo.key === "reversal";

            const TileIcon =
              tx.type === "income"
                ? ArrowDownLeft
                : tx.type === "expense"
                  ? ArrowUpRight
                  : tx.type === "transfer"
                    ? ArrowLeftRight
                    : SlidersHorizontal;
            const tileColor =
              tx.type === "income"
                ? "var(--income-text)"
                : tx.type === "expense"
                  ? "var(--expense-text)"
                  : "var(--muted-foreground)";

            return (
              <article
                key={tx.id}
                id={`tx-${tx.id}`}
                className={`p-4 sm:px-6 sm:py-4 transition-colors ${
                  highlightTxId === tx.id
                    ? "bg-muted/70 ring-1 ring-inset ring-primary/40"
                    : isVoided
                      ? "bg-muted/35"
                      : ""
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                    <span
                      className="grid size-11 shrink-0 place-items-center rounded-full"
                      style={{
                        color: tileColor,
                        backgroundColor: "color-mix(in srgb, currentColor 11%, var(--card))",
                      }}
                    >
                      <TileIcon className="w-5 h-5" aria-hidden="true" />
                    </span>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`text-sm font-medium break-words ${
                            isVoided ? "line-through text-mutedForeground" : "text-foreground"
                          }`}
                        >
                          {tx.description ||
                            tx.merchant ||
                            tx.category_name_snapshot ||
                            getTransactionTypeLabel(tx.type)}
                        </span>
                        <StatusBadge tone={statusInfo.key} label={statusInfo.label} />
                        {tx.is_expected && <StatusBadge tone="expected" label="Ekspektasi" />}
                      </div>

                      <div className="text-xs text-mutedForeground flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span className="tabular-nums">{tx.local_date}</span>
                        <span>•</span>
                        <span>
                          {tx.type === "transfer" && toAcc
                            ? `${fromAcc} -> ${toAcc}`
                            : `${fromAcc} • ${tx.category_name_snapshot || getTransactionTypeLabel(tx.type)}`}
                        </span>
                        <span>•</span>
                        <span>{getInputSourceLabel(tx.input_source)}</span>
                        {isVoided && tx.void_reason && (
                          <>
                            <span>•</span>
                            <span>Alasan: {tx.void_reason}</span>
                          </>
                        )}
                        {isVoided && tx.reversal_transaction_id && (
                          <>
                            <span>•</span>
                            <button
                              type="button"
                              onClick={() => jumpToTx(tx.reversal_transaction_id!)}
                              className="underline font-semibold text-foreground hover:opacity-80"
                            >
                              Lihat Pembalik #{tx.reversal_transaction_id.slice(0, 8)}
                            </button>
                          </>
                        )}
                        {isReversal && tx.reverses_transaction_id && (
                          <>
                            <span>•</span>
                            <button
                              type="button"
                              onClick={() => jumpToTx(tx.reverses_transaction_id!)}
                              className="underline font-semibold text-foreground hover:opacity-80"
                            >
                              Transaksi Asal #{tx.reverses_transaction_id.slice(0, 8)}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0 flex-wrap pl-14 sm:pl-0">
                    <div
                      className={`text-sm sm:text-base font-semibold tabular-nums ${
                        isVoided
                          ? "line-through text-mutedForeground"
                          : tx.type === "income"
                            ? "text-income"
                            : tx.type === "expense"
                              ? "text-expense"
                              : "text-foreground"
                      }`}
                    >
                      {hideBalance
                        ? "••••••"
                        : `${tx.type === "income" ? "+" : tx.type === "expense" ? "-" : ""}${formatMoney(
                            tx.amount_minor,
                            tx.currency
                          )}`}
                    </div>

                    <div className="flex items-center gap-1.5">
                      {actions.canEdit && (
                        <button
                          type="button"
                          onClick={() => openEditDraft(tx)}
                          aria-label="Edit draft"
                          className="round border border-cardBorder touch-target"
                        >
                          <Pencil className="w-4 h-4" aria-hidden="true" />
                        </button>
                      )}
                      {actions.canPost && (
                        <button
                          type="button"
                          disabled={busyId === tx.id}
                          onClick={() => postDraft(tx.id)}
                          className="cta px-3.5 py-2 text-xs touch-target disabled:opacity-50"
                        >
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Catat</span>
                        </button>
                      )}
                      {actions.canDelete && (
                        <button
                          type="button"
                          onClick={() => setPendingDeleteTx(tx)}
                          aria-label="Hapus draft"
                          className="round border border-cardBorder hover:text-expense touch-target"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      )}
                      {actions.canVoid && (
                        <button
                          type="button"
                          onClick={() => setPendingVoidTx(tx)}
                          className="quiet px-3.5 py-2 text-xs text-expense border-red-300/80 dark:border-red-900/70 hover:bg-red-50 dark:hover:bg-red-950/30 touch-target"
                        >
                          <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Batalkan</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            );
          })
        )}
      </div>

      {remainingCount > 0 && (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
            className="quiet text-xs px-5 py-2.5 touch-target"
          >
            Tampilkan lebih banyak ({remainingCount} lagi)
          </button>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingDeleteTx)}
        title="Hapus draft transaksi?"
        description={`Draft "${
          pendingDeleteTx?.description || pendingDeleteTx?.merchant || "Transaksi"
        }" akan dihapus dari daftar. Saldo akun tidak berubah karena draft belum pernah dicatat.`}
        confirmLabel="Hapus Draft"
        variant="danger"
        busy={Boolean(busyId)}
        onCancel={() => setPendingDeleteTx(null)}
        onConfirm={confirmDelete}
      />

      <ConfirmDialog
        open={Boolean(pendingVoidTx)}
        title="Batalkan transaksi tercatat?"
        description={`Transaksi "${
          pendingVoidTx?.description || pendingVoidTx?.merchant || "Transaksi"
        }" (${pendingVoidTx ? formatMoney(pendingVoidTx.amount_minor, pendingVoidTx.currency) : ""}) tetap disimpan sebagai histori bertanda Dibatalkan, dan sistem otomatis membuat satu transaksi pembalik agar saldo akun kembali seperti semula.`}
        confirmLabel="Batalkan Transaksi"
        variant="danger"
        requireReason
        reasonLabel="Alasan Pembatalan"
        reasonPlaceholder="Contoh: Salah nominal / salah rekening"
        busy={Boolean(busyId)}
        onCancel={() => setPendingVoidTx(null)}
        onConfirm={confirmVoid}
      />
    </div>
  );
}
