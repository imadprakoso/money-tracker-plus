"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Ban, Check, Download, Pencil, Search, Trash2 } from "lucide-react";
import type { Account, Category, Transaction } from "@/domain/types";
import { formatMoney, parseIdrAmount } from "@/domain/money";

export default function TransactionsPage() {
  const searchParams = useSearchParams();
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);

  const [statusFilter, setStatusFilter] = useState(searchParams.get("status") || "");
  const [typeFilter, setTypeFilter] = useState("");
  const [accountFilter, setAccountFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [search, setSearch] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [pendingVoidId, setPendingVoidId] = useState<string | null>(null);
  const [voidReason, setVoidReason] = useState("");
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

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = buildQuery();
      const [txRes, accRes, catRes] = await Promise.all([
        fetch(`/api/transactions${qs ? `?${qs}` : ""}`).then((r) => r.json()),
        fetch("/api/accounts?includeArchived=true").then((r) => r.json()),
        fetch("/api/categories?includeArchived=true").then((r) => r.json()),
      ]);
      setTransactions(txRes.transactions ?? []);
      setAccounts(accRes.accounts ?? []);
      setCategories(catRes.categories ?? []);
    } finally {
      setLoading(false);
    }
  }, [buildQuery]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const accMap = new Map(accounts.map((a) => [a.id, a.name]));

  const postDraft = async (txId: string) => {
    setErr(null);
    setMsg(null);
    const res = await fetch(`/api/transactions/${txId}/post`, { method: "POST" });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErr(typeof json.error === "string" ? json.error : "Gagal memposting draft.");
      return;
    }
    setMsg("Draft berhasil diposting ke buku besar.");
    await loadData();
  };

  const confirmDelete = async (txId: string) => {
    setErr(null);
    setMsg(null);
    const res = await fetch(`/api/transactions/${txId}`, { method: "DELETE" });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErr(typeof json.error === "string" ? json.error : "Gagal menghapus draft.");
      setPendingDeleteId(null);
      return;
    }
    setPendingDeleteId(null);
    setMsg("Draft transaksi dihapus.");
    await loadData();
  };

  const confirmVoid = async (txId: string) => {
    setErr(null);
    setMsg(null);
    if (!voidReason.trim()) {
      setErr("Alasan pembatalan (void) wajib diisi.");
      return;
    }
    const res = await fetch(`/api/transactions/${txId}/void`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: voidReason.trim() }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErr(typeof json.error === "string" ? json.error : "Gagal membatalkan transaksi.");
      return;
    }
    setPendingVoidId(null);
    setVoidReason("");
    setMsg("Transaksi dibatalkan dan entri reversal telah dibuat.");
    await loadData();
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
      setErr("Nominal edit draft harus berupa bilangan bulat > 0.");
      return;
    }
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
  };

  const exportUrl = `/api/export/csv${buildQuery() ? `?${buildQuery()}` : ""}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Riwayat Transaksi</h1>
          <p className="text-xs text-mutedForeground">
            Filter, review draft, void posted transaksi, atau export ke CSV aman dari formula injection.
          </p>
        </div>
        <a
          href={exportUrl}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-cardBorder bg-card text-xs font-semibold hover:bg-muted touch-target"
        >
          <Download className="w-4 h-4" />
          <span>Export CSV</span>
        </a>
      </div>

      {err && <div className="p-3 rounded-xl border border-red-300 bg-red-50 text-xs text-red-700">{err}</div>}
      {msg && <div className="p-3 rounded-xl border border-emerald-300 bg-emerald-50 text-xs text-emerald-700">{msg}</div>}

      {/* Filters */}
      <div className="rounded-xl border border-cardBorder bg-card p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3 top-3 text-mutedForeground" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari merchant / keterangan"
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-cardBorder bg-background text-sm touch-target"
          />
        </div>

        <select
          aria-label="Filter Status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border border-cardBorder bg-background text-sm touch-target"
        >
          <option value="">Semua Status</option>
          <option value="posted">Posted</option>
          <option value="draft">Draft</option>
          <option value="voided">Voided</option>
        </select>

        <select
          aria-label="Filter Jenis"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border border-cardBorder bg-background text-sm touch-target"
        >
          <option value="">Semua Jenis</option>
          <option value="expense">Expense</option>
          <option value="income">Income</option>
          <option value="transfer">Transfer</option>
          <option value="adjustment">Adjustment</option>
        </select>

        <select
          aria-label="Filter Akun"
          value={accountFilter}
          onChange={(e) => setAccountFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border border-cardBorder bg-background text-sm touch-target"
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
          className="px-3 py-2 rounded-lg border border-cardBorder bg-background text-sm touch-target"
        >
          <option value="">Semua Kategori</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.kind})
            </option>
          ))}
        </select>

        <input
          type="date"
          aria-label="Tanggal Mulai"
          value={startDate}
          onChange={(e) => setStartDate(e.target.value)}
          className="px-3 py-2 rounded-lg border border-cardBorder bg-background text-sm touch-target"
        />
        <input
          type="date"
          aria-label="Tanggal Selesai"
          value={endDate}
          onChange={(e) => setEndDate(e.target.value)}
          className="px-3 py-2 rounded-lg border border-cardBorder bg-background text-sm touch-target"
        />
      </div>

      {/* Inline Draft Edit Form */}
      {editingTx && (
        <form onSubmit={saveEditDraft} className="rounded-xl border border-cardBorder bg-card p-4 space-y-2.5 text-xs">
          <div className="font-semibold text-sm">Edit Draft Transaksi</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            <input
              type="date"
              value={editDate}
              onChange={(e) => setEditDate(e.target.value)}
              className="px-3 py-2 rounded-lg border border-cardBorder bg-background text-sm touch-target"
            />
            <input
              type="text"
              value={editAmount}
              onChange={(e) => setEditAmount(e.target.value)}
              placeholder="Nominal IDR"
              className="px-3 py-2 rounded-lg border border-cardBorder bg-background text-sm tabular-nums touch-target"
            />
            <select
              value={editAccountId}
              onChange={(e) => setEditAccountId(e.target.value)}
              className="px-3 py-2 rounded-lg border border-cardBorder bg-background text-sm touch-target"
            >
              {accounts.filter((a) => !a.is_archived || a.id === editAccountId).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            {editingTx.type !== "transfer" && (
              <select
                value={editCategoryId}
                onChange={(e) => setEditCategoryId(e.target.value)}
                className="px-3 py-2 rounded-lg border border-cardBorder bg-background text-sm touch-target"
              >
                <option value="">Tanpa Kategori</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
          </div>
          <input
            type="text"
            value={editDesc}
            onChange={(e) => setEditDesc(e.target.value)}
            placeholder="Keterangan"
            className="w-full px-3 py-2 rounded-lg border border-cardBorder bg-background text-sm touch-target"
          />
          <div className="flex gap-2">
            <button
              type="submit"
              className="px-3 py-2 rounded-lg bg-primary text-primaryForeground font-semibold touch-target"
            >
              Simpan Draft
            </button>
            <button
              type="button"
              onClick={() => setEditingTx(null)}
              className="px-3 py-2 rounded-lg border border-cardBorder touch-target"
            >
              Batal
            </button>
          </div>
        </form>
      )}

      {/* Transactions List */}
      <div className="rounded-xl border border-cardBorder bg-card divide-y divide-cardBorder">
        {loading ? (
          <div className="p-6 text-xs text-mutedForeground">Memuat transaksi...</div>
        ) : transactions.length === 0 ? (
          <div className="p-6 text-xs text-mutedForeground text-center">
            Tidak ada transaksi yang cocok dengan filter.
          </div>
        ) : (
          transactions.map((tx) => {
            const fromAcc = accMap.get(tx.account_id) || "Akun";
            const toAcc = tx.destination_account_id
              ? accMap.get(tx.destination_account_id) || "Tujuan"
              : null;
            const isVoided = Boolean(tx.voided_at);
            const isReversal = Boolean(tx.reverses_transaction_id);

            return (
              <div
                key={tx.id}
                id={`tx-${tx.id}`}
                className={`p-3.5 space-y-2 ${highlightTxId === tx.id ? "bg-muted/50" : ""}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`text-sm font-medium truncate ${isVoided ? "line-through text-mutedForeground" : ""}`}>
                        {tx.description || tx.merchant || tx.category_name_snapshot || tx.type}
                      </span>
                      {tx.status === "draft" && (
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200 font-semibold">
                          Draft
                        </span>
                      )}
                      {isVoided && (
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200 font-semibold">
                          Voided
                        </span>
                      )}
                      {isReversal && (
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200 font-semibold">
                          Reversal
                        </span>
                      )}
                      {tx.is_expected && (
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200">
                          Ekspektasi
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-mutedForeground mt-0.5">
                      {tx.local_date} •{" "}
                      {tx.type === "transfer" && toAcc
                        ? `${fromAcc} -> ${toAcc}`
                        : `${fromAcc} • ${tx.category_name_snapshot || tx.type}`}{" "}
                      • {tx.input_source}
                      {isVoided && tx.void_reason ? ` • Alasan void: ${tx.void_reason}` : ""}
                      {isVoided && tx.reversal_transaction_id && (
                        <>
                          {" • "}
                          <button
                            type="button"
                            onClick={() => setHighlightTxId(tx.reversal_transaction_id ?? null)}
                            className="underline font-medium"
                          >
                            Lihat Reversal #{tx.reversal_transaction_id.slice(0, 8)}
                          </button>
                        </>
                      )}
                      {isReversal && tx.reverses_transaction_id && (
                        <>
                          {" • "}
                          <button
                            type="button"
                            onClick={() => setHighlightTxId(tx.reverses_transaction_id ?? null)}
                            className="underline font-medium"
                          >
                            Asal #{tx.reverses_transaction_id.slice(0, 8)}
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <div
                      className={`text-sm font-bold tabular-nums ${
                        isVoided
                          ? "line-through text-mutedForeground"
                          : tx.type === "income"
                            ? "text-emerald-600 dark:text-emerald-400"
                            : tx.type === "transfer"
                              ? "text-sky-600 dark:text-sky-400"
                              : "text-foreground"
                      }`}
                    >
                      {tx.type === "income" ? "+" : tx.type === "expense" ? "-" : ""}
                      {formatMoney(tx.amount_minor, tx.currency)}
                    </div>

                    {tx.status === "draft" && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditDraft(tx)}
                          aria-label="Edit draft"
                          className="p-2 rounded-lg border border-cardBorder text-mutedForeground hover:bg-muted touch-target"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => postDraft(tx.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-primary text-primaryForeground text-xs font-semibold touch-target"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Posting</span>
                        </button>
                        {pendingDeleteId === tx.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => confirmDelete(tx.id)}
                              className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold touch-target"
                            >
                              Yakin
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingDeleteId(null)}
                              className="px-2 py-1.5 rounded-lg border border-cardBorder text-xs touch-target"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setPendingDeleteId(tx.id)}
                            aria-label="Hapus draft"
                            className="p-2 rounded-lg border border-cardBorder text-mutedForeground hover:bg-muted touch-target"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </>
                    )}

                    {tx.status === "posted" && !isVoided && !isReversal && (
                      <button
                        type="button"
                        onClick={() => {
                          setPendingVoidId(pendingVoidId === tx.id ? null : tx.id);
                          setVoidReason("");
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-cardBorder text-xs font-semibold text-mutedForeground hover:bg-muted touch-target"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>Void</span>
                      </button>
                    )}
                  </div>
                </div>

                {pendingVoidId === tx.id && (
                  <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                    <input
                      type="text"
                      value={voidReason}
                      onChange={(e) => setVoidReason(e.target.value)}
                      placeholder="Alasan pembatalan wajib diisi..."
                      className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-cardBorder bg-background text-sm touch-target"
                    />
                    <button
                      type="button"
                      onClick={() => confirmVoid(tx.id)}
                      className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-semibold touch-target"
                    >
                      Konfirmasi Void
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPendingVoidId(null);
                        setVoidReason("");
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-cardBorder touch-target"
                    >
                      Batal
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
