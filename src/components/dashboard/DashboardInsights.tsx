"use client";

import React from "react";
import Link from "next/link";
import { AlertCircle, Check, CheckCircle2, FileClock, Trash2 } from "lucide-react";
import type {
  BudgetUsageItem,
  CategorySpendingItem,
  SavingsGoalProgressItem,
} from "@/domain/ledger";
import type { Category, CurrencyCode, Transaction } from "@/domain/types";
import { useApp } from "@/components/Providers";
import { resolveCategoryVisual } from "@/components/categories/category-icons";
import { Tile } from "@/components/ui/Tile";
import { PrivateMoney } from "@/components/ui/VisibilityButton";
import { formatDateShort, formatDecimal } from "@/components/ui/formatters";

function ProgressBar({
  ratio,
  over = false,
  label,
}: {
  ratio: number;
  over?: boolean;
  label: string;
}) {
  const pct = Math.max(0, Math.min(100, Math.round(ratio * 100)));
  return (
    <div
      className="h-2 overflow-hidden rounded-full bg-muted"
      role="progressbar"
      aria-label={label}
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className={`h-full rounded-full ${over ? "bg-expense" : "bg-primary"}`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

export function DraftReviewStrip({
  drafts,
  busyId,
  onPost,
  onDelete,
}: {
  drafts: Transaction[];
  busyId: string | null;
  onPost: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const { t, language } = useApp();
  if (drafts.length === 0) return null;

  return (
    <section id="draf" aria-labelledby="draft-heading" className="panel min-w-0 p-5 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-muted text-[var(--warning)]">
            <FileClock size={20} aria-hidden="true" />
          </span>
          <div>
            <h2 id="draft-heading" className="text-lg font-medium">
              {t("Tinjau Draf")} ({drafts.length})
            </h2>
            <p className="text-xs text-secondary">
              {t("Draf menunggu tinjauan, belum memengaruhi saldo.")}
            </p>
          </div>
        </div>
        <Link
          href="/transactions?status=draft"
          className="text-xs font-medium text-primary hover:underline"
        >
          {t("Lihat Semua")}
        </Link>
      </div>

      <ul className="mt-4 divide-y">
        {drafts.slice(0, 4).map((tx) => (
          <li
            key={tx.id}
            className="flex flex-wrap items-center justify-between gap-3 py-3"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">
                {tx.description || tx.merchant || "Draft Transaksi"}
              </p>
              <p className="text-xs text-secondary tabular-nums">
                {formatDateShort(tx.local_date, language)} · {tx.input_source} ·{" "}
                <PrivateMoney minor={tx.amount_minor} currency={tx.currency} />
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                disabled={busyId === tx.id}
                onClick={() => onPost(tx.id)}
                className="cta px-4 py-2 text-xs"
              >
                <Check size={15} aria-hidden="true" />
                <span>Posting</span>
              </button>
              <button
                type="button"
                disabled={busyId === tx.id}
                onClick={() => onDelete(tx.id)}
                aria-label={t("Hapus Draf")}
                className="round border"
              >
                <Trash2 size={16} aria-hidden="true" />
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function CashFlowPanel({
  incomeMinor,
  expenseMinor,
  transferVolumeMinor,
  spendingByCategory,
  categories,
  bookCurrency,
}: {
  incomeMinor: number;
  expenseMinor: number;
  transferVolumeMinor: number;
  spendingByCategory: CategorySpendingItem[];
  categories: Category[];
  bookCurrency: CurrencyCode;
}) {
  const { hidden, language, t } = useApp();
  const net = incomeMinor - expenseMinor;
  const maxBar = Math.max(incomeMinor, expenseMinor, 1);
  const catById = new Map(categories.map((c) => [c.id, c]));

  return (
    <section aria-labelledby="cashflow-heading" className="panel min-w-0 p-5 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="cashflow-heading" className="text-lg font-medium">
            {t("Arus Kas Bersih")}
          </h2>
          <p className="text-xs text-secondary">
            <PrivateMoney
              minor={net}
              currency={bookCurrency}
              signed
              className={net >= 0 ? "text-income" : "text-expense"}
            />{" "}
            · {t("Transfer")}:{" "}
            <PrivateMoney minor={transferVolumeMinor} currency={bookCurrency} />
          </p>
        </div>
        <Link href="/reports" className="quiet text-xs">
          {t("Laporan")}
        </Link>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5 rounded-2xl bg-muted p-3.5">
          <div className="flex items-center justify-between text-xs text-secondary">
            <span>{t("Pemasukan")}</span>
            <PrivateMoney
              minor={incomeMinor}
              currency={bookCurrency}
              className="text-income"
            />
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-card">
            <div
              className="h-full rounded-full bg-income"
              style={{
                width: `${hidden ? 0 : Math.min(100, (incomeMinor / maxBar) * 100)}%`,
              }}
            />
          </div>
        </div>

        <div className="space-y-1.5 rounded-2xl bg-muted p-3.5">
          <div className="flex items-center justify-between text-xs text-secondary">
            <span>{t("Pengeluaran")}</span>
            <PrivateMoney
              minor={expenseMinor}
              currency={bookCurrency}
              className="text-expense"
            />
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-card">
            <div
              className="h-full rounded-full bg-expense"
              style={{
                width: `${hidden ? 0 : Math.min(100, (expenseMinor / maxBar) * 100)}%`,
              }}
            />
          </div>
        </div>
      </div>

      <div className="mt-6">
        <h3 className="mb-3 text-sm font-medium text-secondary">
          {t("Pengeluaran per Kategori")}
        </h3>
        {spendingByCategory.length === 0 ? (
          <p className="py-4 text-sm text-secondary">
            {t("Belum ada pengeluaran pada bulan ini.")}
          </p>
        ) : (
          <ul className="space-y-3">
            {spendingByCategory.slice(0, 5).map((item) => {
              const cat = item.category_id ? catById.get(item.category_id) : undefined;
              const visual = resolveCategoryVisual(
                cat?.icon,
                cat?.color,
                item.category_name
              );
              const pct =
                expenseMinor > 0 ? (item.amount_minor / expenseMinor) * 100 : 0;
              return (
                <li
                  key={item.category_id ?? item.category_name}
                  className="flex items-center gap-3"
                >
                  <Tile circle icon={visual.icon} color={visual.color} />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span className="truncate font-medium">
                        {t(item.category_name)}
                      </span>
                      <span className="text-xs text-secondary tabular-nums">
                        <PrivateMoney
                          minor={item.amount_minor}
                          currency={bookCurrency}
                        />{" "}
                        · {hidden ? "—" : `${formatDecimal(pct, language)}%`}
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{
                          width: `${
                            hidden
                              ? 0
                              : Math.min(
                                  100,
                                  (item.amount_minor /
                                    spendingByCategory[0].amount_minor) *
                                    100
                                )
                          }%`,
                        }}
                      />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

export function PlansPanel({
  budgets,
  goals,
  bookCurrency,
}: {
  budgets: BudgetUsageItem[];
  goals: SavingsGoalProgressItem[];
  bookCurrency: CurrencyCode;
}) {
  const { hidden, t } = useApp();

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <section
        id="anggaran"
        aria-labelledby="budgets-heading"
        className="panel min-w-0 p-5 sm:p-7"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="budgets-heading" className="text-lg font-medium">
            {t("Anggaran Bulanan")}
          </h2>
          <Link
            href="/accounts?tab=budgets"
            className="text-xs font-medium text-primary hover:underline"
          >
            {t("Kelola")}
          </Link>
        </div>

        {budgets.length === 0 ? (
          <p className="py-8 text-center text-sm text-secondary">
            {t("Belum ada anggaran.")}
          </p>
        ) : (
          <ul className="mt-5 space-y-5">
            {budgets.map((b) => {
              const over = b.ratio > 1;
              const pct = Math.round(b.ratio * 100);
              return (
                <li key={b.budget_id} className="space-y-2">
                  <div className="flex flex-wrap justify-between gap-1 text-sm">
                    <span className="font-medium">{t(b.category_name)}</span>
                    <span
                      className={`flex items-center gap-1 tabular-nums ${
                        over ? "text-expense" : "text-secondary"
                      }`}
                    >
                      {over && <AlertCircle size={15} aria-hidden="true" />}
                      {hidden ? "—" : `${pct}%`}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
                    <PrivateMoney
                      minor={b.spent_minor}
                      currency={bookCurrency}
                      className={over ? "text-expense" : ""}
                    />
                    <span className="text-secondary">
                      {t("dari")}{" "}
                      <PrivateMoney
                        minor={b.budget_minor}
                        currency={bookCurrency}
                      />
                    </span>
                  </div>
                  <ProgressBar
                    ratio={hidden ? 0 : b.ratio}
                    over={over}
                    label={`${t("Anggaran")} ${t(b.category_name)}`}
                  />
                  <p className={`text-xs ${over ? "text-expense" : "text-secondary"}`}>
                    {t(over ? "Melebihi anggaran" : "Sisa")}{" "}
                    <PrivateMoney
                      minor={Math.abs(b.remaining_minor)}
                      currency={bookCurrency}
                    />
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section
        id="target"
        aria-labelledby="goals-heading"
        className="panel min-w-0 p-5 sm:p-7"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="goals-heading" className="text-lg font-medium">
            {t("Target Tabungan")}
          </h2>
          <Link
            href="/accounts?tab=goals"
            className="text-xs font-medium text-primary hover:underline"
          >
            {t("Kelola")}
          </Link>
        </div>

        {goals.length === 0 ? (
          <p className="py-8 text-center text-sm text-secondary">
            {t("Belum ada target tabungan.")}
          </p>
        ) : (
          <ul className="mt-5 space-y-5">
            {goals.map((g) => {
              const reached = g.effective_saved_minor >= g.target_amount_minor;
              const pct = Math.round(g.progress_ratio * 100);
              return (
                <li key={g.id} className="space-y-2">
                  <div className="flex flex-wrap justify-between gap-1 text-sm">
                    <span className="font-medium">{g.name}</span>
                    {reached ? (
                      <span className="flex items-center gap-1 text-income">
                        <CheckCircle2 size={15} aria-hidden="true" />
                        {t("Tercapai")}
                      </span>
                    ) : (
                      <span className="text-secondary tabular-nums">
                        {hidden ? "—" : `${pct}%`}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
                    <PrivateMoney
                      minor={g.effective_saved_minor}
                      currency={g.currency}
                    />
                    <span className="text-secondary">
                      {t("dari")}{" "}
                      <PrivateMoney
                        minor={g.target_amount_minor}
                        currency={g.currency}
                      />
                    </span>
                  </div>
                  <ProgressBar
                    ratio={hidden ? 0 : g.progress_ratio}
                    label={`${t("Target")} ${g.name}`}
                  />
                  <p className="text-xs text-secondary">
                    {reached ? (
                      t("Tercapai")
                    ) : (
                      <>
                        {t("Kurang")}{" "}
                        <PrivateMoney
                          minor={Math.max(0, g.target_amount_minor - g.effective_saved_minor)}
                          currency={g.currency}
                        />
                      </>
                    )}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
