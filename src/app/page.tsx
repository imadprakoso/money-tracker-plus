"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Check,
  History,
  PieChart,
  Plus,
  RefreshCw,
  Target,
  Trash2,
  Wallet,
} from "lucide-react";
import type { MonthlyReportSummary } from "@/domain/ledger";
import type { Transaction } from "@/domain/types";
import { formatMoney } from "@/domain/money";
import { getCurrentJakartaMonthKey } from "@/domain/dates";
import { PageHeader } from "@/components/ui/PageHeader";
import { InlineFeedback } from "@/components/ui/InlineFeedback";
import { EmptyState } from "@/components/ui/EmptyState";
import { SkeletonCard, SkeletonList } from "@/components/ui/Skeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import {
  formatMonthHeading,
  getAccountTypeLabel,
  getInputSourceLabel,
  getTransactionStatusDisplay,
} from "@/components/ui/formatters";

interface DashboardResponse {
  summary: MonthlyReportSummary;
  drafts: Transaction[];
  recent_posted: Transaction[];
}

export default function DashboardPage() {
  const [month, setMonth] = useState(() => getCurrentJakartaMonthKey());
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [pendingDeleteDraft, setPendingDeleteDraft] = useState<Transaction | null>(null);
  const [feedback, setFeedback] = useState<{ variant: "success" | "error"; message: string } | null>(
    null
  );

  const loadDashboard = useCallback(async (selectedMonth: string) => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(`/api/dashboard?month=${encodeURIComponent(selectedMonth)}`);
      if (!res.ok) {
        setLoadError("Ringkasan gagal dimuat. Coba muat ulang halaman.");
        return;
      }
      const json = (await res.json()) as DashboardResponse;
      setData(json);
    } catch {
      setLoadError("Koneksi terganggu saat memuat ringkasan.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard(month);
  }, [month, loadDashboard]);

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
        setFeedback({ variant: "success", message: "Draft berhasil dicatat dan saldo diperbarui." });
        await loadDashboard(month);
      } else {
        setFeedback({ variant: "error", message: "Gagal mencatat draft." });
      }
    } finally {
      setActionBusyId(null);
    }
  };

  const deleteDraft = async () => {
    if (!pendingDeleteDraft) return;
    const txId = pendingDeleteDraft.id;
    setActionBusyId(txId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/transactions/${txId}`, { method: "DELETE" });
      if (res.ok) {
        setPendingDeleteDraft(null);
        setFeedback({ variant: "success", message: "Draft transaksi dihapus." });
        await loadDashboard(month);
      } else {
        setFeedback({ variant: "error", message: "Draft tidak dapat dihapus." });
      }
    } finally {
      setActionBusyId(null);
    }
  };

  const s = data?.summary;
  const activeAccounts = s?.account_balances.filter((a) => !a.is_archived) ?? [];
  const totalCategorySpend = s
    ? s.spending_by_category.reduce((acc, item) => acc + item.amount_minor, 0)
    : 0;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Ringkasan Keuangan"
        description={`Periode ${formatMonthHeading(month)} • Zona waktu WIB`}
        actions={
          <div className="flex items-center gap-2">
            <label className="sr-only" htmlFor="month-select">
              Pilih Bulan
            </label>
            <input
              id="month-select"
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="px-3 py-2 rounded-xl border border-cardBorder bg-card text-xs sm:text-sm font-medium touch-target"
            />
            <Link
              href="/add"
              className="hidden sm:inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-primaryForeground text-sm font-semibold touch-target"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Catat Transaksi</span>
            </Link>
          </div>
        }
      />

      {feedback && (
        <InlineFeedback
          variant={feedback.variant}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {loadError && (
        <div className="rounded-xl border border-red-300 bg-card p-4 flex flex-wrap items-center justify-between gap-3">
          <InlineFeedback variant="error" message={loadError} />
          <button
            type="button"
            onClick={() => loadDashboard(month)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-cardBorder text-xs font-semibold hover:bg-muted touch-target"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Muat Ulang</span>
          </button>
        </div>
      )}

      {loading && !s ? (
        <div className="space-y-4">
          <SkeletonCard className="h-32" />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <SkeletonCard className="h-24" />
            <SkeletonCard className="h-24" />
            <SkeletonCard className="h-24" />
          </div>
          <div className="rounded-xl border border-cardBorder bg-card">
            <SkeletonList rows={4} />
          </div>
        </div>
      ) : s ? (
        <>
          {/* 1. Focal Balance Hero */}
          <section
            aria-label="Total Saldo Aktif"
            className="rounded-2xl border border-cardBorder bg-card p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4"
          >
            <div className="space-y-1">
              <div className="text-xs font-medium text-mutedForeground uppercase tracking-wider">
                Total Saldo Aktif
              </div>
              <div
                data-testid="kpi-total-balance"
                className="text-3xl sm:text-4xl font-bold tracking-tight tabular-nums text-foreground"
              >
                {formatMoney(s.total_active_balance_minor)}
              </div>
              <div className="text-xs text-mutedForeground tabular-nums">
                {activeAccounts.length} akun aktif
                {s.expected_income_minor > 0
                  ? ` • Pemasukan mendatang (belum cair): ${formatMoney(s.expected_income_minor)}`
                  : ""}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/add"
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-primary text-primaryForeground text-sm font-semibold touch-target"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Catat</span>
              </Link>
              <Link
                href="/accounts"
                className="inline-flex items-center px-3.5 py-2.5 rounded-xl border border-cardBorder text-xs font-semibold hover:bg-muted touch-target"
              >
                Lihat Akun
              </Link>
            </div>
          </section>

          {/* 2. Pending Drafts Strip */}
          {data && data.drafts.length > 0 && (
            <section
              aria-label="Draft Menunggu Konfirmasi"
              className="rounded-2xl border border-amber-300 bg-amber-50/70 dark:bg-amber-950/25 dark:border-amber-800 p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">
                    {data.drafts.length} Draft Menunggu Tinjauan
                  </h2>
                  <p className="text-xs text-mutedForeground">
                    Draft belum memengaruhi saldo akun maupun laporan bulanan.
                  </p>
                </div>
                <Link
                  href="/transactions?status=draft"
                  className="inline-flex items-center px-3 py-1.5 rounded-lg text-xs font-semibold text-primary hover:bg-amber-100/60 dark:hover:bg-amber-900/30 touch-target"
                >
                  Lihat semua
                </Link>
              </div>
              <div className="space-y-2">
                {data.drafts.slice(0, 4).map((tx) => (
                  <div
                    key={tx.id}
                    className="flex flex-wrap items-center justify-between gap-2 bg-card border border-cardBorder rounded-xl px-3.5 py-2.5"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="text-sm font-medium truncate text-foreground">
                        {tx.description || tx.merchant || "Draft Transaksi"}
                      </div>
                      <div className="text-xs text-mutedForeground tabular-nums">
                        {tx.local_date} • {getInputSourceLabel(tx.input_source)} •{" "}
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
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-primary text-primaryForeground text-xs font-semibold touch-target disabled:opacity-50"
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Catat Sekarang</span>
                      </button>
                      <button
                        type="button"
                        disabled={actionBusyId === tx.id}
                        onClick={() => setPendingDeleteDraft(tx)}
                        aria-label={`Hapus draft ${tx.description || tx.id}`}
                        className="inline-flex items-center justify-center p-2 rounded-xl border border-cardBorder text-mutedForeground hover:text-red-600 hover:bg-muted touch-target disabled:opacity-50"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 3. Monthly Income, Expense, Net */}
          <section aria-label="Ringkasan Bulan Terpilih" className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl border border-cardBorder bg-card p-4 space-y-1">
              <div className="flex items-center justify-between text-xs text-mutedForeground font-medium">
                <span>Pemasukan</span>
                <ArrowDownLeft className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              </div>
              <div
                data-testid="kpi-income"
                className="text-xl sm:text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400"
              >
                {formatMoney(s.income_minor)}
              </div>
              <div className="text-xs text-mutedForeground tabular-nums">
                Bulan lalu: {formatMoney(s.previous_period.income_minor)}
              </div>
            </div>

            <div className="rounded-xl border border-cardBorder bg-card p-4 space-y-1">
              <div className="flex items-center justify-between text-xs text-mutedForeground font-medium">
                <span>Pengeluaran</span>
                <ArrowUpRight className="w-4 h-4 text-red-600 dark:text-red-400" aria-hidden="true" />
              </div>
              <div
                data-testid="kpi-expense"
                className="text-xl sm:text-2xl font-bold tabular-nums text-red-600 dark:text-red-400"
              >
                {formatMoney(s.expense_minor)}
              </div>
              <div className="text-xs text-mutedForeground tabular-nums">
                Bulan lalu: {formatMoney(s.previous_period.expense_minor)}
              </div>
            </div>

            <div className="rounded-xl border border-cardBorder bg-card p-4 space-y-1">
              <div className="flex items-center justify-between text-xs text-mutedForeground font-medium">
                <span>Selisih Bulan Ini</span>
                <ArrowLeftRight className="w-4 h-4 text-primary" aria-hidden="true" />
              </div>
              <div
                data-testid="kpi-net"
                className={`text-xl sm:text-2xl font-bold tabular-nums ${
                  s.net_cash_flow_minor > 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : s.net_cash_flow_minor < 0
                      ? "text-red-600 dark:text-red-400"
                      : "text-foreground"
                }`}
              >
                {formatMoney(s.net_cash_flow_minor, "IDR", { signed: true })}
              </div>
              <div className="text-xs text-mutedForeground tabular-nums">
                {s.transfer_volume_minor > 0
                  ? `Transfer antar akun: ${formatMoney(s.transfer_volume_minor)} (tidak dihitung)`
                  : "Transfer tidak masuk pemasukan/pengeluaran"}
              </div>
            </div>
          </section>

          {/* 4. Accounts & Category Breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="rounded-xl border border-cardBorder bg-card p-4 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-2">
                <h2 className="text-sm font-semibold">Saldo Per Akun</h2>
                <Link
                  href="/accounts"
                  className="inline-flex items-center px-2.5 py-1.5 rounded-lg text-xs font-semibold text-primary hover:bg-muted touch-target"
                >
                  Kelola Akun
                </Link>
              </div>
              {activeAccounts.length === 0 ? (
                <EmptyState
                  icon={<Wallet className="w-5 h-5" aria-hidden="true" />}
                  title="Belum ada akun aktif"
                  description="Tambahkan rekening bank, e-wallet, atau kas tunai untuk mulai mencatat."
                  actionLabel="Tambah Akun"
                  actionHref="/accounts"
                />
              ) : (
                <div className="divide-y divide-cardBorder">
                  {activeAccounts.map((acc) => (
                    <div
                      key={acc.id}
                      className="py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate text-foreground">
                          {acc.name}
                        </div>
                        <div className="text-xs text-mutedForeground">
                          {getAccountTypeLabel(acc.type)}
                        </div>
                      </div>
                      <div className="text-sm font-semibold tabular-nums shrink-0 text-foreground">
                        {formatMoney(acc.current_balance_minor, acc.currency)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-xl border border-cardBorder bg-card p-4 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="text-sm font-semibold">Pengeluaran per Kategori</h2>
                <Link
                  href="/transactions?type=expense"
                  className="inline-flex items-center px-2.5 py-1.5 rounded-lg text-xs font-semibold text-primary hover:bg-muted touch-target"
                >
                  Detail
                </Link>
              </div>
              {s.spending_by_category.length === 0 ? (
                <EmptyState
                  icon={<PieChart className="w-5 h-5" aria-hidden="true" />}
                  title="Belum ada pengeluaran tercatat"
                  description={`Pengeluaran yang sudah dicatat pada ${formatMonthHeading(month)} akan dirangkum di sini.`}
                  actionLabel="Catat Pengeluaran"
                  actionHref="/add"
                />
              ) : (
                <div className="space-y-3">
                  {s.spending_by_category.slice(0, 6).map((entry) => {
                    const share =
                      totalCategorySpend > 0
                        ? Math.max(2, Math.round((entry.amount_minor / totalCategorySpend) * 100))
                        : 0;
                    return (
                      <div key={entry.category_name} className="space-y-1">
                        <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                          <span className="inline-flex items-center gap-2 font-medium text-foreground">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: entry.color || "#0f766e" }}
                              aria-hidden="true"
                            />
                            <span>{entry.category_name}</span>
                            <span className="text-mutedForeground font-normal">
                              ({entry.transaction_count}×)
                            </span>
                          </span>
                          <span className="font-semibold tabular-nums text-foreground">
                            {formatMoney(entry.amount_minor)}{" "}
                            <span className="text-mutedForeground font-normal">({share}%)</span>
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-muted overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.min(100, share)}%`,
                              backgroundColor: entry.color || "#0f766e",
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* 5. Budget & Savings Goals */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="rounded-xl border border-cardBorder bg-card p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">Pemakaian Budget</h2>
                <Link
                  href="/accounts?tab=budgets"
                  className="inline-flex items-center px-2.5 py-1.5 rounded-lg text-xs font-semibold text-primary hover:bg-muted touch-target"
                >
                  Atur Budget
                </Link>
              </div>
              {s.budget_usage.length === 0 ? (
                <EmptyState
                  title="Belum ada batas budget bulan ini"
                  description="Tetapkan batas pengeluaran per kategori agar lebih mudah memantau sisa anggaran."
                  actionLabel="Buat Budget"
                  actionHref="/accounts?tab=budgets"
                />
              ) : (
                <div className="space-y-3 pt-1">
                  {s.budget_usage.map((b) => {
                    const pct = Math.max(0, Math.min(100, Math.round(b.ratio * 100)));
                    const over = b.ratio > 1;
                    const diff = b.budget_minor - b.spent_minor;
                    return (
                      <div key={b.budget_id} className="space-y-1">
                        <div className="flex flex-wrap justify-between gap-2 text-xs tabular-nums">
                          <span className="font-medium text-foreground">{b.category_name}</span>
                          <span
                            className={
                              over
                                ? "text-red-600 dark:text-red-400 font-semibold"
                                : "text-mutedForeground"
                            }
                          >
                            {formatMoney(b.spent_minor)} / {formatMoney(b.budget_minor)} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-muted overflow-hidden">
                          <div
                            className={`h-full rounded-full ${over ? "bg-red-500" : "bg-primary"}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <div className="text-[11px] text-mutedForeground tabular-nums">
                          {diff < 0
                            ? `Melebihi batas ${formatMoney(Math.abs(diff))}`
                            : `Tersisa ${formatMoney(diff)}`}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="rounded-xl border border-cardBorder bg-card p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">Target Tabungan</h2>
                <Link
                  href="/accounts?tab=budgets"
                  className="inline-flex items-center px-2.5 py-1.5 rounded-lg text-xs font-semibold text-primary hover:bg-muted touch-target"
                >
                  Kelola Target
                </Link>
              </div>
              {s.savings_progress.length === 0 ? (
                <EmptyState
                  icon={<Target className="w-5 h-5" aria-hidden="true" />}
                  title="Belum ada target tabungan"
                  description="Tentukan target dana darurat atau tujuan tabungan dan pantau progresnya."
                  actionLabel="Tambah Target"
                  actionHref="/accounts?tab=budgets"
                />
              ) : (
                <div className="space-y-3 pt-1">
                  {s.savings_progress.map((g) => {
                    const pct = Math.max(0, Math.min(100, Math.round(g.progress_ratio * 100)));
                    return (
                      <div key={g.id} className="space-y-1">
                        <div className="flex flex-wrap justify-between gap-2 text-xs tabular-nums">
                          <span className="font-medium text-foreground">{g.name}</span>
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

          {/* 6. Recent Transactions */}
          <section className="rounded-xl border border-cardBorder bg-card p-4">
            <div className="flex items-center justify-between gap-2 mb-2">
              <h2 className="text-sm font-semibold">Transaksi Terbaru</h2>
              <Link
                href="/transactions"
                className="inline-flex items-center px-2.5 py-1.5 rounded-lg text-xs font-semibold text-primary hover:bg-muted touch-target"
              >
                Lihat Semua
              </Link>
            </div>
            {data.recent_posted.length === 0 ? (
              <EmptyState
                icon={<History className="w-5 h-5" aria-hidden="true" />}
                title="Belum ada transaksi tercatat"
                description="Catat transaksi pertamamu untuk melihat pergerakan saldo dan kategori."
                actionLabel="Catat Transaksi"
                actionHref="/add"
              />
            ) : (
              <div className="divide-y divide-cardBorder">
                {data.recent_posted.slice(0, 6).map((tx) => {
                  const statusInfo = getTransactionStatusDisplay(tx);
                  const isVoided = statusInfo.key === "voided";
                  return (
                    <div
                      key={tx.id}
                      className="py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`text-sm font-medium truncate ${
                              isVoided ? "line-through text-mutedForeground" : "text-foreground"
                            }`}
                          >
                            {tx.description || tx.merchant || tx.category_name_snapshot || tx.type}
                          </span>
                          {(statusInfo.key === "voided" || statusInfo.key === "reversal") && (
                            <StatusBadge tone={statusInfo.key} label={statusInfo.label} />
                          )}
                        </div>
                        <div className="text-xs text-mutedForeground">
                          {tx.local_date} •{" "}
                          {tx.type === "transfer"
                            ? "Transfer"
                            : tx.category_name_snapshot || "Tanpa kategori"}
                        </div>
                      </div>
                      <div
                        className={`text-sm font-semibold tabular-nums shrink-0 ${
                          isVoided
                            ? "line-through text-mutedForeground"
                            : tx.type === "income"
                              ? "text-emerald-600 dark:text-emerald-400"
                              : tx.type === "expense"
                                ? "text-red-600 dark:text-red-400"
                                : "text-foreground"
                        }`}
                      >
                        {tx.type === "income" ? "+" : tx.type === "expense" ? "-" : ""}
                        {formatMoney(tx.amount_minor, tx.currency)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      ) : null}

      <ConfirmDialog
        open={Boolean(pendingDeleteDraft)}
        title="Hapus draft transaksi?"
        description={`Draft "${
          pendingDeleteDraft?.description || pendingDeleteDraft?.merchant || "Transaksi"
        }" akan dihapus dari daftar review. Tindakan ini tidak memengaruhi saldo akun.`}
        confirmLabel="Hapus Draft"
        variant="danger"
        busy={Boolean(actionBusyId)}
        onCancel={() => setPendingDeleteDraft(null)}
        onConfirm={deleteDraft}
      />
    </div>
  );
}
