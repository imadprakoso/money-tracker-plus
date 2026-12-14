"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Check,
  Plus,
  Trash2,
} from "lucide-react";
import {
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { MonthlyReportSummary } from "@/domain/ledger";
import type { Transaction } from "@/domain/types";
import { formatMoney } from "@/domain/money";
import { getCurrentJakartaMonthKey } from "@/domain/dates";

interface DashboardResponse {
  summary: MonthlyReportSummary;
  drafts: Transaction[];
  recent_posted: Transaction[];
}

export default function DashboardPage() {
  const [month, setMonth] = useState(() => getCurrentJakartaMonthKey());
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadDashboard = useCallback(async (selectedMonth: string) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/dashboard?month=${encodeURIComponent(selectedMonth)}`);
      if (res.ok) {
        const json = (await res.json()) as DashboardResponse;
        setData(json);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard(month);
  }, [month, loadDashboard]);

  const confirmDraft = async (txId: string) => {
    setActionBusyId(txId);
    try {
      const res = await fetch(`/api/transactions/${txId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "posted" }),
      });
      if (res.ok) {
        setFeedback("Draft dikonfirmasi dan diposting ke ledger.");
        await loadDashboard(month);
      }
    } finally {
      setActionBusyId(null);
    }
  };

  const deleteDraft = async (txId: string) => {
    setActionBusyId(txId);
    try {
      const res = await fetch(`/api/transactions/${txId}`, { method: "DELETE" });
      if (res.ok) {
        setFeedback("Draft dihapus.");
        await loadDashboard(month);
      }
    } finally {
      setActionBusyId(null);
    }
  };

  const s = data?.summary;

  return (
    <div className="space-y-5">
      {/* Header + Month Picker */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Ringkasan Keuangan</h1>
          <p className="text-xs text-mutedForeground">
            Dihitung langsung dari transaksi posted (WIB / Asia/Jakarta)
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="sr-only" htmlFor="month-select">
            Pilih Bulan
          </label>
          <input
            id="month-select"
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="px-3 py-2 rounded-lg border border-cardBorder bg-card text-sm touch-target focus:outline-none focus:ring-2 focus:ring-primary"
          />
          <Link
            href="/add"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary text-primaryForeground text-sm font-semibold touch-target"
          >
            <Plus className="w-4 h-4" />
            <span>Catat</span>
          </Link>
        </div>
      </div>

      {feedback && (
        <div className="p-3 rounded-xl border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="underline font-medium"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Pending Drafts Strip */}
      {data && data.drafts.length > 0 && (
        <section
          aria-label="Draft Menunggu Konfirmasi"
          className="rounded-xl border border-amber-300 bg-amber-50/70 dark:bg-amber-950/20 dark:border-amber-800 p-4 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">
                {data.drafts.length} Draft Menunggu Review
              </h2>
              <p className="text-xs text-mutedForeground">
                Draft belum memengaruhi saldo maupun laporan bulanan.
              </p>
            </div>
            <Link
              href="/transactions?status=draft"
              className="text-xs font-medium text-primary underline"
            >
              Lihat semua
            </Link>
          </div>
          <div className="space-y-2">
            {data.drafts.slice(0, 4).map((tx) => (
              <div
                key={tx.id}
                className="flex flex-wrap items-center justify-between gap-2 bg-card border border-cardBorder rounded-lg px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium truncate">
                    {tx.description || tx.merchant || "Draft Transaksi"}
                  </div>
                  <div className="text-xs text-mutedForeground tabular-nums">
                    {tx.local_date} • {tx.input_source} •{" "}
                    <span className="font-semibold text-foreground">
                      {formatMoney(tx.amount_minor, tx.currency)}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={actionBusyId === tx.id}
                    onClick={() => confirmDraft(tx.id)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary text-primaryForeground text-xs font-semibold touch-target"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Posting</span>
                  </button>
                  <button
                    type="button"
                    disabled={actionBusyId === tx.id}
                    onClick={() => deleteDraft(tx.id)}
                    aria-label="Hapus draft"
                    className="inline-flex items-center justify-center px-2.5 py-1.5 rounded-lg border border-cardBorder text-xs text-mutedForeground hover:bg-muted touch-target"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {loading && !s ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-24 rounded-xl border border-cardBorder bg-card animate-pulse"
            />
          ))}
        </div>
      ) : s ? (
        <>
          {/* KPI Summary Cards */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border border-cardBorder bg-card p-4">
              <div className="text-xs text-mutedForeground font-medium">
                Total Saldo Aktif
              </div>
              <div
                data-testid="kpi-total-balance"
                className="text-2xl font-bold mt-1 tabular-nums"
              >
                {formatMoney(s.total_active_balance_minor)}
              </div>
              <div className="text-xs text-mutedForeground mt-1 tabular-nums">
                {s.account_balances.filter((a) => !a.is_archived).length} akun aktif
              </div>
            </div>

            <div className="rounded-xl border border-cardBorder bg-card p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs text-mutedForeground font-medium">
                  Pemasukan Bulan Ini
                </span>
                <ArrowDownLeft className="w-4 h-4 text-emerald-600" />
              </div>
              <div
                data-testid="kpi-income"
                className="text-2xl font-bold mt-1 tabular-nums text-emerald-600 dark:text-emerald-400"
              >
                {formatMoney(s.income_minor)}
              </div>
              <div className="text-xs text-mutedForeground mt-1 tabular-nums">
                Bulan lalu: {formatMoney(s.previous_period.income_minor)}
                {s.expected_income_minor > 0
                  ? ` • Ekspektasi: ${formatMoney(s.expected_income_minor)}`
                  : ""}
              </div>
            </div>

            <div className="rounded-xl border border-cardBorder bg-card p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs text-mutedForeground font-medium">
                  Pengeluaran Bulan Ini
                </span>
                <ArrowUpRight className="w-4 h-4 text-orange-600" />
              </div>
              <div
                data-testid="kpi-expense"
                className="text-2xl font-bold mt-1 tabular-nums text-orange-600 dark:text-orange-400"
              >
                {formatMoney(s.expense_minor)}
              </div>
              <div className="text-xs text-mutedForeground mt-1 tabular-nums">
                Bulan lalu: {formatMoney(s.previous_period.expense_minor)}
              </div>
            </div>

            <div className="rounded-xl border border-cardBorder bg-card p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs text-mutedForeground font-medium">
                  Arus Kas Bersih
                </span>
                <ArrowLeftRight className="w-4 h-4 text-sky-600" />
              </div>
              <div
                data-testid="kpi-net"
                className="text-2xl font-bold mt-1 tabular-nums"
              >
                {formatMoney(s.net_cash_flow_minor, "IDR", { signed: true })}
              </div>
              <div className="text-xs text-mutedForeground mt-1 tabular-nums">
                Transfer internal: {formatMoney(s.transfer_volume_minor)}
              </div>
            </div>
          </section>

          {/* Accounts & Category Chart */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="rounded-xl border border-cardBorder bg-card p-4">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold">Saldo Per Akun</h2>
                <Link href="/accounts" className="text-xs text-primary underline">
                  Kelola Akun
                </Link>
              </div>
              {s.account_balances.length === 0 ? (
                <p className="text-xs text-mutedForeground">Belum ada akun.</p>
              ) : (
                <div className="divide-y divide-cardBorder">
                  {s.account_balances
                    .filter((a) => !a.is_archived)
                    .map((acc) => (
                      <div
                        key={acc.id}
                        className="py-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-medium truncate">{acc.name}</div>
                          <div className="text-xs text-mutedForeground capitalize">
                            {acc.type.replace("_", " ")}
                          </div>
                        </div>
                        <div className="text-sm font-semibold tabular-nums shrink-0">
                          {formatMoney(acc.current_balance_minor, acc.currency)}
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </section>

            <section className="rounded-xl border border-cardBorder bg-card p-4">
              <h2 className="text-sm font-semibold mb-3">
                Pengeluaran per Kategori
              </h2>
              {s.spending_by_category.length === 0 ? (
                <p className="text-xs text-mutedForeground py-8 text-center">
                  Belum ada pengeluaran posted pada bulan {month}.
                </p>
              ) : (
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={s.spending_by_category.slice(0, 6)}
                      layout="vertical"
                      margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
                    >
                      <XAxis type="number" hide />
                      <YAxis
                        type="category"
                        dataKey="category_name"
                        width={110}
                        tick={{ fontSize: 12, fill: "var(--muted-foreground)" }}
                      />
                      <Tooltip
                        formatter={(val: number) => formatMoney(val)}
                        contentStyle={{
                          backgroundColor: "var(--card)",
                          borderColor: "var(--card-border)",
                          borderRadius: "8px",
                          fontSize: "12px",
                        }}
                      />
                      <Bar dataKey="amount_minor" radius={[0, 6, 6, 0]}>
                        {s.spending_by_category.slice(0, 6).map((entry, idx) => (
                          <Cell key={entry.category_name + idx} fill={entry.color || "#0f766e"} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>
          </div>

          {/* Budget Usage & Savings Goals */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="rounded-xl border border-cardBorder bg-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">Pemakaian Budget</h2>
                <Link href="/accounts?tab=budgets" className="text-xs text-primary underline">
                  Atur Budget
                </Link>
              </div>
              {s.budget_usage.length === 0 ? (
                <p className="text-xs text-mutedForeground">
                  Belum ada target budget untuk bulan ini.
                </p>
              ) : (
                <div className="space-y-3">
                  {s.budget_usage.map((b) => {
                    const pct = Math.min(100, Math.round(b.ratio * 100));
                    const over = b.ratio > 1;
                    return (
                      <div key={b.budget_id}>
                        <div className="flex justify-between text-xs mb-1 tabular-nums">
                          <span className="font-medium">{b.category_name}</span>
                          <span className={over ? "text-red-600 font-semibold" : "text-mutedForeground"}>
                            {formatMoney(b.spent_minor)} / {formatMoney(b.budget_minor)} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-muted overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              over ? "bg-red-500" : "bg-primary"
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="rounded-xl border border-cardBorder bg-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">Target Tabungan</h2>
                <Link href="/accounts?tab=budgets" className="text-xs text-primary underline">
                  Kelola Target
                </Link>
              </div>
              {s.savings_progress.length === 0 ? (
                <p className="text-xs text-mutedForeground">Belum ada target tabungan.</p>
              ) : (
                <div className="space-y-3">
                  {s.savings_progress.map((g) => {
                    const pct = Math.min(100, Math.round(g.progress_ratio * 100));
                    return (
                      <div key={g.id}>
                        <div className="flex justify-between text-xs mb-1 tabular-nums">
                          <span className="font-medium">{g.name}</span>
                          <span className="text-mutedForeground">
                            {formatMoney(g.effective_saved_minor)} / {formatMoney(g.target_amount_minor)} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-muted overflow-hidden">
                          <div
                            className="h-full rounded-full bg-emerald-600"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Recent Transactions */}
          <section className="rounded-xl border border-cardBorder bg-card p-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold">Transaksi Terbaru (Posted)</h2>
              <Link href="/transactions" className="text-xs text-primary underline">
                Lihat Semua
              </Link>
            </div>
            {data.recent_posted.length === 0 ? (
              <p className="text-xs text-mutedForeground">Belum ada transaksi posted.</p>
            ) : (
              <div className="divide-y divide-cardBorder">
                {data.recent_posted.slice(0, 6).map((tx) => (
                  <div
                    key={tx.id}
                    className="py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate">
                        {tx.description || tx.merchant || tx.category_name_snapshot || tx.type}
                      </div>
                      <div className="text-xs text-mutedForeground">
                        {tx.local_date} • {tx.type === "transfer" ? "Transfer" : tx.category_name_snapshot || "Tanpa kategori"}
                      </div>
                    </div>
                    <div
                      className={`text-sm font-semibold tabular-nums shrink-0 ${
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
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
