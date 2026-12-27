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
import { PrivateMoney } from "@/components/ui/VisibilityButton";
import { formatDateShort, formatInputSourceLabel } from "@/components/ui/formatters";
import {
  resolveTargetVisual,
  type PaletteColor,
} from "@/components/categories/category-icons";
import {
  getBudgetProgressPresentation,
  resolveBudgetVisual,
} from "@/components/budgets/budget-visuals";
import { getTransactionDisplayTitle } from "@/components/transactions/transaction-display";

function ProgressBar({
  ratio,
  over = false,
  accentColor,
  label,
}: {
  ratio: number;
  over?: boolean;
  accentColor?: PaletteColor;
  label: string;
}) {
  const safeRatio = Number.isFinite(ratio) ? ratio : 0;
  const pct = Math.max(0, Math.min(100, Math.round(safeRatio * 100)));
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
        className={`h-full rounded-full ${over ? "bg-expense" : accentColor ? "" : "bg-primary"}`}
        style={
          over || !accentColor
            ? { width: `${pct}%` }
            : { width: `${pct}%`, backgroundColor: `var(--${accentColor})` }
        }
      />
    </div>
  );
}

export function DraftReviewStrip({
  drafts,
  busyId,
  onSelect,
  onPost,
  onDelete,
}: {
  drafts: Transaction[];
  busyId: string | null;
  onSelect?: (id: string) => void;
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
          href="/transactions?view=drafts"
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
            <button
              type="button"
              onClick={() => onSelect?.(tx.id)}
              className="group min-w-0 flex-1 text-left focus-visible:outline focus-visible:outline-primary"
            >
              <p className="truncate font-medium group-hover:text-primary">
                {getTransactionDisplayTitle(tx, {
                  fallback: "Draft Transaksi",
                })}
              </p>
              <p className="text-xs text-secondary tabular-nums">
                {formatDateShort(tx.local_date, language)} ·{" "}
                {t(formatInputSourceLabel(tx.input_source))} ·{" "}
                <PrivateMoney minor={tx.amount_minor} currency={tx.currency} />
              </p>
            </button>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                disabled={busyId === tx.id}
                onClick={() => onPost(tx.id)}
                className="cta px-4 py-2 text-xs"
              >
                <Check size={15} aria-hidden="true" />
                <span>{t("Posting")}</span>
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
  spendingByCategory,
  bookCurrency,
}: {
  incomeMinor: number;
  expenseMinor: number;
  spendingByCategory: CategorySpendingItem[];
  bookCurrency: CurrencyCode;
}) {
  const { hidden, t } = useApp();
  const net = incomeMinor - expenseMinor;
  const maxBar = Math.max(incomeMinor, expenseMinor, 1);

  return (
    <div className="grid min-w-0 gap-4 md:grid-cols-2 xl:gap-5">
      <section className="panel min-w-0 p-5 sm:p-7" aria-labelledby="cashflow-heading">
        <h2 id="cashflow-heading" className="text-lg font-medium">
          {t("Arus Kas Bersih")}
        </h2>
        <p className="mt-1 text-sm text-secondary">
          {t("Selisih pemasukan dan pengeluaran bulan ini")}
        </p>
        <div className="mt-4">
          <PrivateMoney
            minor={net}
            currency={bookCurrency}
            signed={net !== 0}
            className={`block text-2xl font-semibold ${
              net > 0 ? "text-income" : net < 0 ? "text-expense" : "text-foreground"
            }`}
          />
        </div>
        <div className="mt-5 space-y-4">
          <div className="space-y-2">
            <div className="flex flex-wrap justify-between gap-1 text-sm">
              <span className="text-secondary">{t("Pemasukan")}</span>
              <PrivateMoney
                minor={incomeMinor}
                currency={bookCurrency}
                signed={incomeMinor > 0}
                className="text-income"
              />
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-income"
                style={{
                  width: `${hidden ? 0 : Math.min(100, (incomeMinor / maxBar) * 100)}%`,
                }}
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap justify-between gap-1 text-sm">
              <span className="text-secondary">{t("Pengeluaran")}</span>
              <PrivateMoney
                minor={-Math.abs(expenseMinor)}
                currency={bookCurrency}
                signed={expenseMinor > 0}
                className="text-expense"
              />
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-expense"
                style={{
                  width: `${hidden ? 0 : Math.min(100, (expenseMinor / maxBar) * 100)}%`,
                }}
              />
            </div>
          </div>
        </div>
      </section>

      <section className="panel min-w-0 p-5 sm:p-7" aria-labelledby="category-heading">
        <h2 id="category-heading" className="text-lg font-medium">
          {t("Pengeluaran per Kategori")}
        </h2>
        {spendingByCategory.length === 0 ? (
          <p className="py-8 text-center text-sm text-secondary">
            {t("Belum ada pengeluaran pada bulan ini.")}
          </p>
        ) : (
          <ul className="mt-4 space-y-4">
            {spendingByCategory.slice(0, 6).map((item) => {
              const ratio = expenseMinor > 0 ? item.amount_minor / expenseMinor : 0;
              return (
                <li key={item.category_id ?? item.category_name} className="min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1 text-sm">
                    <span>{t(item.category_name)}</span>
                    <PrivateMoney
                      minor={-Math.abs(item.amount_minor)}
                      currency={bookCurrency}
                      signed
                      className="text-expense"
                    />
                  </div>
                  <ProgressBar
                    ratio={hidden ? 0 : ratio}
                    label={`${t(item.category_name)} ${t("dari")} ${t("Pengeluaran")}`}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

export function PlansPanel({
  budgets,
  goals,
  bookCurrency,
  categoriesById,
}: {
  budgets: BudgetUsageItem[];
  goals: SavingsGoalProgressItem[];
  bookCurrency: CurrencyCode;
  categoriesById?: ReadonlyMap<string, Category>;
}) {
  const { hidden, t } = useApp();

  return (
    <div className="grid min-w-0 gap-4 md:grid-cols-2 xl:gap-5">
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
            className="text-xs text-primary hover:underline"
          >
            {t("Kelola")}
          </Link>
        </div>

        {budgets.length === 0 ? (
          <p className="py-8 text-center text-sm text-secondary">
            {t("Belum ada anggaran.")}
          </p>
        ) : (
          <>
            <p className="mt-1 text-sm text-secondary">{t("Batas bulanan")}</p>
            <ul className="mt-5 space-y-5">
              {budgets.map((b) => {
                const cat = categoriesById?.get(b.category_id);
                const visual = resolveBudgetVisual(cat, b.category_name);
                const progress = getBudgetProgressPresentation({
                  spentMinor: b.spent_minor,
                  limitMinor: b.budget_minor,
                  hidden,
                });
                const BudgetIcon = visual.icon;
                const over = progress.isOverBudget;
                return (
                  <li
                    key={b.budget_id}
                    data-budget-id={b.budget_id}
                    data-budget-category-id={b.category_id}
                    data-budget-status={progress.status}
                    className="space-y-2"
                  >
                    <div className="flex flex-wrap justify-between gap-1 text-sm">
                      <span className="inline-flex min-w-0 items-center gap-1.5 font-medium">
                        <span
                          data-color={visual.color}
                          data-icon={visual.iconKey}
                          style={{ color: `var(--${visual.color})` }}
                          className="inline-flex shrink-0 items-center"
                          aria-hidden="true"
                        >
                          <BudgetIcon size={16} />
                        </span>
                        <span className="min-w-0 break-words">
                          {t(b.category_name)}
                        </span>
                      </span>
                      <span
                        className={`flex items-center gap-1 tabular-nums ${
                          over ? "text-expense" : "text-secondary"
                        }`}
                      >
                        {over && <AlertCircle size={15} aria-hidden="true" />}
                        {progress.displayPercentText}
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
                      ratio={hidden ? 0 : progress.ratio}
                      over={over}
                      accentColor={over ? undefined : visual.color}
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
          </>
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
            className="text-xs text-primary hover:underline"
          >
            {t("Kelola")}
          </Link>
        </div>

        {goals.length === 0 ? (
          <p className="py-8 text-center text-sm text-secondary">
            {t("Belum ada target tabungan.")}
          </p>
        ) : (
          <>
            <p className="mt-1 text-sm text-secondary">{t("Progres dicatat manual")}</p>
            <ul className="mt-5 space-y-5">
              {goals.map((g) => {
                const reached = g.effective_saved_minor >= g.target_amount_minor;
                const pct = Math.round(g.progress_ratio * 100);
                const visual = resolveTargetVisual(g.icon, g.color);
                const GoalIcon = visual.icon;
                return (
                  <li key={g.id} data-goal-id={g.id} className="space-y-2">
                    <div className="flex flex-wrap justify-between gap-1 text-sm">
                      <span className="inline-flex min-w-0 items-center gap-1.5 font-medium">
                        <span
                          data-color={visual.color}
                          style={{ color: `var(--${visual.color})` }}
                          className="inline-flex shrink-0 items-center"
                          aria-hidden="true"
                        >
                          <GoalIcon size={16} />
                        </span>
                        <span className="min-w-0 break-words">{g.name}</span>
                      </span>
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
                        t("Target terpenuhi")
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
          </>
        )}
      </section>
    </div>
  );
}
