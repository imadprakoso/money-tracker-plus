"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Check, Download, Search, Trash2 } from "lucide-react";
import type { Account, Category, Transaction } from "@/domain/types";
import { formatMoney } from "@/domain/money";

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
    const res = await fetch(`/api/transactions/${txId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "posted" }),
    });
    if (res.ok) await loadData();
  };

  const confirmDelete = async (txId: string) => {
    const res = await fetch(`/api/transactions/${txId}`, { method: "DELETE" });
    if (res.ok) {
      setPendingDeleteId(null);
      await loadData();
    }
  };

  const exportUrl = `/api/export/csv${buildQuery() ? `?${buildQuery()}` : ""}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Riwayat Transaksi</h1>
          <p className="text-xs text-mutedForeground">
            Filter, review draft, atau export ke CSV aman dari formula injection.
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

            return (
              <div
                key={tx.id}
                className="p-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-medium truncate">
                      {tx.description || tx.merchant || tx.category_name_snapshot || tx.type}
                    </span>
                    {tx.status === "draft" && (
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200 font-semibold">
                        Draft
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
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div
                    className={`text-sm font-bold tabular-nums ${
                      tx.type === "income"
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
                    <button
                      type="button"
                      onClick={() => postDraft(tx.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-primary text-primaryForeground text-xs font-semibold touch-target"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Posting</span>
                    </button>
                  )}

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
                      aria-label="Hapus transaksi"
                      className="p-2 rounded-lg border border-cardBorder text-mutedForeground hover:bg-muted touch-target"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
