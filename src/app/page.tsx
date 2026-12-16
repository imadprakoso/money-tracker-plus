"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  Banknote,
  Check,
  ChevronRight,
  CreditCard,
  Eye,
  EyeOff,
  History,
  Landmark,
  PieChart,
  PiggyBank,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Smartphone,
  Target,
  Trash2,
  Wallet,
} from "lucide-react";
import type { MonthlyReportSummary } from "@/domain/ledger";
import type { AccountType, Transaction } from "@/domain/types";
import { formatMoney } from "@/domain/money";
import { getCurrentJakartaMonthKey } from "@/domain/dates";
import { useBalanceVisibility } from "@/components/Providers";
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

function AccountTypeIcon({ type }: { type: AccountType }) {
  switch (type) {
    case "bank":
      return <Landmark className="w-5 h-5" aria-hidden="true" />;
    case "ewallet":
      return <Smartphone className="w-5 h-5" aria-hidden="true" />;
    case "cash":
      return <Banknote className="w-5 h-5" aria-hidden="true" />;
    case "savings":
      return <PiggyBank className="w-5 h-5" aria-hidden="true" />;
    case "credit_card":
      return <CreditCard className="w-5 h-5" aria-hidden="true" />;
    default:
      return <Wallet className="w-5 h-5" aria-hidden="true" />;
  }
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
  const { hideBalance, toggleHideBalance } = useBalanceVisibility();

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
    <div className="space-y-6">
      <PageHeader
        title="Ringkasan Keuangan"
        description={`Periode ${formatMonthHeading(month)} • Zona waktu WIB`}
        actions={
          <div className="flex items-center gap-2.5">
            <label className="sr-only" htmlFor="month-select">
              Pilih Bulan
            </label>
            <input
              id="month-select"
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="quiet px-3.5 py-2 text-xs sm:text-sm touch-target"
            />
            <Link href="/add" className="hidden sm:inline-flex cta touch-target">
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
        <div className="panel border-red-300 dark:border-red-800 p-4 flex flex-wrap items-center justify-between gap-3">
          <InlineFeedback variant="error" message={loadError} />
          <button
            type="button"
            onClick={() => loadDashboard(month)}
            className="quiet text-xs touch-target"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Muat Ulang</span>
          </button>
        </div>
      )}

      {loading && !s ? (
        <div className="space-y-5">
          <div className="grid gap-4 md:grid-cols-[1.15fr_1.4fr] xl:grid-cols-[1.05fr_1.45fr]">
            <SkeletonCard className="h-[224px]" />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <SkeletonCard className="h-[224px]" />
              <SkeletonCard className="h-[224px] hidden sm:block" />
            </div>
          </div>
          <div className="panel">
            <SkeletonList rows={4} />
          </div>
        </div>
      ) : s ? (
        <>
          {/* 1. Astra Top Row: Focal Balance Card + Horizontal Account Carousel */}
          <div className="grid gap-4 md:grid-cols-[1.15fr_1.4fr] xl:grid-cols-[1.05fr_1.45fr] xl:gap-5">
            <section
              aria-label="Total Saldo Aktif"
              className="hero relative flex min-h-[218px] min-w-0 flex-col justify-between gap-5 overflow-hidden p-5 sm:p-6"
            >
              <div className="space-y-2 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-xs sm:text-sm font-medium text-mutedForeground">
                      Total Saldo Aktif
                    </span>
                    <button
                      type="button"
                      onClick={toggleHideBalance}
                      aria-label={hideBalance ? "Tampilkan saldo" : "Sembunyikan saldo"}
                      title={hideBalance ? "Tampilkan saldo" : "Sembunyikan saldo"}
                      className="inline-grid size-9 place-items-center rounded-full text-mutedForeground hover:bg-muted hover:text-foreground touch-target"
                    >
                      {hideBalance ? (
                        <EyeOff className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  <Link
                    href="/accounts"
                    className="quiet px-3.5 py-1.5 text-xs shrink-0 touch-target"
                  >
                    Lihat Akun
                  </Link>
                </div>

                <div
                  data-testid="kpi-total-balance"
                  className="text-2xl sm:text-3xl xl:text-balance font-bold tracking-tight tabular-nums text-foreground truncate"
                  title={hideBalance ? undefined : formatMoney(s.total_active_balance_minor)}
                >
                  {hideBalance ? "••••••" : formatMoney(s.total_active_balance_minor)}
                </div>

                <div className="text-xs text-mutedForeground tabular-nums">
                  {activeAccounts.length} akun aktif
                  {s.expected_income_minor > 0
                    ? ` • Pemasukan mendatang (belum cair): ${
                        hideBalance ? "••••••" : formatMoney(s.expected_income_minor)
                      }`
                    : ""}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="hero-stat min-w-0 overflow-hidden px-3 py-2.5 space-y-1">
                  <div className="flex items-center gap-1.5 text-xs text-mutedForeground font-medium min-w-0">
                    <span
                      className="grid size-5 shrink-0 place-items-center rounded-full text-income"
                      style={{ backgroundColor: "color-mix(in srgb, var(--income) 15%, transparent)" }}
                    >
                      <ArrowDownLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    </span>
                    <span className="truncate">Pemasukan</span>
                  </div>
                  <div
                    data-testid="kpi-income"
                    className="text-sm sm:text-base xl:text-lg font-semibold tabular-nums text-income truncate"
                    title={hideBalance ? undefined : formatMoney(s.income_minor)}
                  >
                    {hideBalance ? "••••••" : formatMoney(s.income_minor)}
                  </div>
                  <div className="text-[11px] text-mutedForeground tabular-nums truncate">
                    Bulan lalu:{" "}
                    {hideBalance ? "••••••" : formatMoney(s.previous_period.income_minor)}
                  </div>
                </div>

                <div className="hero-stat min-w-0 overflow-hidden px-3 py-2.5 space-y-1">
                  <div className="flex items-center gap-1.5 text-xs text-mutedForeground font-medium min-w-0">
                    <span
                      className="grid size-5 shrink-0 place-items-center rounded-full text-expense"
                      style={{ backgroundColor: "color-mix(in srgb, var(--expense) 15%, transparent)" }}
                    >
                      <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </span>
                    <span className="truncate">Pengeluaran</span>
                  </div>
                  <div
                    data-testid="kpi-expense"
                    className="text-sm sm:text-base xl:text-lg font-semibold tabular-nums text-expense truncate"
                    title={hideBalance ? undefined : formatMoney(s.expense_minor)}
                  >
                    {hideBalance ? "••••••" : formatMoney(s.expense_minor)}
                  </div>
                  <div className="text-[11px] text-mutedForeground tabular-nums truncate">
                    Bulan lalu:{" "}
                    {hideBalance ? "••••••" : formatMoney(s.previous_period.expense_minor)}
                  </div>
                </div>
              </div>
            </section>

            {/* Account Card Carousel */}
            {activeAccounts.length === 0 ? (
              <section className="panel p-5 flex items-center justify-center min-h-[218px]">
                <EmptyState
                  icon={<Wallet className="w-5 h-5" aria-hidden="true" />}
                  title="Belum ada akun aktif"
                  description="Tambahkan rekening bank, e-wallet, atau kas tunai untuk mulai mencatat."
                  actionLabel="Tambah Akun"
                  actionHref="/accounts"
                />
              </section>
            ) : (
              <section
                aria-label="Saldo Per Akun"
                tabIndex={0}
                className="flex min-w-0 snap-x snap-mandatory gap-4 overflow-x-auto no-scrollbar pb-1 items-stretch"
              >
                {activeAccounts.map((acc) => (
                  <Link
                    key={acc.id}
                    href={`/transactions?account=${encodeURIComponent(acc.id)}`}
                    className="panel panel-interactive group relative flex min-h-[218px] min-w-0 w-[78%] shrink-0 snap-start flex-col justify-between gap-4 overflow-hidden p-5 sm:w-[calc(50%-8px)] xl:w-[calc(50%-10px)] xl:p-6"
                  >
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 140 110"
                      className="pointer-events-none absolute bottom-0 right-0 w-[120px] text-primary"
                      fill="none"
                    >
                      {Array.from({ length: 16 }, (_, i) => (
                        <ellipse
                          key={i}
                          cx={157 - i * 1.2}
                          cy={140 - i * 1.9}
                          rx={40 + i * 5.7}
                          ry={39 + i * 2.4}
                          opacity=".12"
                          stroke="currentColor"
                          strokeWidth="1.2"
                          transform="rotate(-32 145 115)"
                        />
                      ))}
                    </svg>
                    <div className="flex items-center justify-between">
                      <span className="grid size-10 place-items-center rounded-2xl bg-muted text-foreground">
                        <AccountTypeIcon type={acc.type} />
                      </span>
                      <ChevronRight
                        className="w-5 h-5 text-mutedForeground group-hover:text-foreground transition-colors"
                        aria-hidden="true"
                      />
                    </div>
                    <div className="relative min-w-0 space-y-1">
                      <h2 className="text-sm sm:text-base font-medium text-foreground truncate pr-4">
                        {acc.name}
                      </h2>
                      <p
                        className="text-xl xl:text-2xl font-semibold tracking-tight tabular-nums text-foreground truncate"
                        title={
                          hideBalance
                            ? undefined
                            : formatMoney(acc.current_balance_minor, acc.currency)
                        }
                      >
                        {hideBalance
                          ? "••••••"
                          : formatMoney(acc.current_balance_minor, acc.currency)}
                      </p>
                      <p className="text-xs text-mutedForeground truncate">
                        {getAccountTypeLabel(acc.type)}
                      </p>
                    </div>
                  </Link>
                ))}
              </section>
            )}
          </div>

          {/* 2. Pending Drafts Strip */}
          {data && data.drafts.length > 0 && (
            <section
              aria-label="Draft Menunggu Konfirmasi"
              className="panel border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/25 p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-foreground">
                    {data.drafts.length} Draft Menunggu Tinjauan
                  </h2>
                  <p className="text-xs text-mutedForeground">
                    Draft belum memengaruhi saldo akun maupun laporan bulanan.
                  </p>
                </div>
                <Link
                  href="/transactions?status=draft"
                  className="quiet text-xs px-3.5 py-1.5 touch-target"
                >
                  Lihat semua
                </Link>
              </div>
              <div className="space-y-2.5">
                {data.drafts.slice(0, 4).map((tx) => (
                  <div
                    key={tx.id}
                    className="flex flex-wrap items-center justify-between gap-2.5 bg-card border border-cardBorder rounded-2xl px-4 py-3"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="text-sm font-medium truncate text-foreground">
                        {tx.description || tx.merchant || "Draft Transaksi"}
                      </div>
                      <div className="text-xs text-mutedForeground tabular-nums">
                        {tx.local_date} • {getInputSourceLabel(tx.input_source)} •{" "}
                        <span className="font-semibold text-foreground">
                          {hideBalance ? "••••••" : formatMoney(tx.amount_minor, tx.currency)}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={actionBusyId === tx.id}
                        onClick={() => confirmDraft(tx.id)}
                        className="cta px-3.5 py-2 text-xs touch-target disabled:opacity-50"
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Catat Sekarang</span>
                      </button>
                      <button
                        type="button"
                        disabled={actionBusyId === tx.id}
                        onClick={() => setPendingDeleteDraft(tx)}
                        aria-label={`Hapus draft ${tx.description || tx.id}`}
                        className="round border border-cardBorder hover:text-expense touch-target disabled:opacity-50"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 3. Net Cash Flow & Transfer Exclusion Summary */}
          <section
            aria-label="Ringkasan Bulan Terpilih"
            className="panel px-5 py-4 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-muted text-foreground">
                <ArrowLeftRight className="w-4 h-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-medium text-foreground">Selisih Bulan Ini</div>
                <div className="text-xs text-mutedForeground tabular-nums">
                  {s.transfer_volume_minor > 0
                    ? `Transfer antar akun: ${
                        hideBalance ? "••••••" : formatMoney(s.transfer_volume_minor)
                      } (tidak dihitung)`
                    : "Transfer tidak masuk pemasukan/pengeluaran"}
                </div>
              </div>
            </div>
            <div
              data-testid="kpi-net"
              className={`text-lg sm:text-xl font-bold tabular-nums ${
                s.net_cash_flow_minor > 0
                  ? "text-income"
                  : s.net_cash_flow_minor < 0
                    ? "text-expense"
                    : "text-foreground"
              }`}
            >
              {hideBalance
                ? "••••••"
                : formatMoney(s.net_cash_flow_minor, "IDR", { signed: true })}
            </div>
          </section>

          {/* 4. Category Breakdown + Budgets & Goals */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 xl:gap-5">
            <section className="panel p-5 sm:p-6 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-4">
                <h2 className="text-base font-semibold text-foreground">Pengeluaran per Kategori</h2>
                <Link
                  href="/transactions?type=expense"
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:text-foreground touch-target"
                >
                  <span>Detail</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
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
                <div className="space-y-3.5">
                  {s.spending_by_category.slice(0, 6).map((entry) => {
                    const share =
                      totalCategorySpend > 0
                        ? Math.max(2, Math.round((entry.amount_minor / totalCategorySpend) * 100))
                        : 0;
                    return (
                      <div key={entry.category_name} className="space-y-1.5">
                        <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs sm:text-sm">
                          <span className="inline-flex items-center gap-2 font-medium text-foreground">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: entry.color || "#5c5c5c" }}
                              aria-hidden="true"
                            />
                            <span>{entry.category_name}</span>
                            <span className="text-mutedForeground font-normal text-xs">
                              ({entry.transaction_count}×)
                            </span>
                          </span>
                          <span className="font-semibold tabular-nums text-foreground">
                            {hideBalance ? "••••••" : formatMoney(entry.amount_minor)}{" "}
                            <span className="text-mutedForeground font-normal text-xs">
                              ({share}%)
                            </span>
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-muted overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.min(100, share)}%`,
                              backgroundColor: entry.color || "#5c5c5c",
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <div className="space-y-4 xl:space-y-5">
              <section className="panel p-5 sm:p-6 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-foreground">Pemakaian Budget</h2>
                  <Link
                    href="/accounts?tab=budgets"
                    className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:text-foreground touch-target"
                  >
                    <span>Atur Budget</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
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
                  <div className="space-y-3">
                    {s.budget_usage.map((b) => {
                      const pct = Math.max(0, Math.min(100, Math.round(b.ratio * 100)));
                      const over = b.ratio > 1;
                      const diff = b.budget_minor - b.spent_minor;
                      return (
                        <div key={b.budget_id} className="space-y-1.5">
                          <div className="flex flex-wrap justify-between gap-2 text-xs tabular-nums">
                            <span className="font-medium text-foreground">{b.category_name}</span>
                            <span className={over ? "text-expense font-semibold" : "text-mutedForeground"}>
                              {hideBalance
                                ? "••••••"
                                : `${formatMoney(b.spent_minor)} / ${formatMoney(b.budget_minor)}`}{" "}
                              ({pct}%)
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
                              ? `Melebihi batas ${hideBalance ? "••••••" : formatMoney(Math.abs(diff))}`
                              : `Tersisa ${hideBalance ? "••••••" : formatMoney(diff)}`}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="panel p-5 sm:p-6 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-foreground">Target Tabungan</h2>
                  <Link
                    href="/accounts?tab=budgets"
                    className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:text-foreground touch-target"
                  >
                    <span>Kelola Target</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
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
                  <div className="space-y-3">
                    {s.savings_progress.map((g) => {
                      const pct = Math.max(0, Math.min(100, Math.round(g.progress_ratio * 100)));
                      return (
                        <div key={g.id} className="space-y-1.5">
                          <div className="flex flex-wrap justify-between gap-2 text-xs tabular-nums">
                            <span className="font-medium text-foreground">{g.name}</span>
                            <span className="text-mutedForeground">
                              {hideBalance
                                ? "••••••"
                                : `${formatMoney(g.effective_saved_minor)} / ${formatMoney(
                                    g.target_amount_minor
                                  )}`}{" "}
                              ({pct}%)
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-muted overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${pct}%`,
                                backgroundColor: "var(--income)",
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
          </div>

          {/* 5. Recent Transactions (Astra list styling) */}
          <section className="panel p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-base font-semibold text-foreground">Transaksi Terbaru</h2>
              <Link
                href="/transactions"
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:text-foreground touch-target"
              >
                <span>Lihat Semua</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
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
              <ul className="divide-y divide-cardBorder/60">
                {data.recent_posted.slice(0, 6).map((tx) => {
                  const statusInfo = getTransactionStatusDisplay(tx);
                  const isVoided = statusInfo.key === "voided";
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
                    <li key={tx.id}>
                      <Link
                        href="/transactions"
                        className="group flex min-w-0 items-center gap-3 py-3.5 hover:opacity-90 transition-opacity"
                      >
                        <span
                          className="grid size-11 shrink-0 place-items-center rounded-full"
                          style={{
                            color: tileColor,
                            backgroundColor: "color-mix(in srgb, currentColor 11%, var(--card))",
                          }}
                        >
                          <TileIcon className="w-5 h-5" aria-hidden="true" />
                        </span>
                        <div className="min-w-0 flex-1 space-y-0.5">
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
                          <div className="text-xs text-mutedForeground truncate">
                            {tx.local_date} •{" "}
                            {tx.type === "transfer"
                              ? "Transfer"
                              : tx.category_name_snapshot || "Tanpa kategori"}
                          </div>
                        </div>
                        <div
                          className={`text-sm sm:text-base font-medium tabular-nums shrink-0 ${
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
                      </Link>
                    </li>
                  );
                })}
              </ul>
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
