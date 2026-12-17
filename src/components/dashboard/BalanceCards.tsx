"use client";

import React, { type CSSProperties } from "react";
import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, ChevronRight, WalletCards } from "lucide-react";
import type { AccountWithBalance } from "@/domain/ledger";
import type { CurrencyCode } from "@/domain/types";
import { useApp } from "@/components/Providers";
import { resolveAccountVisual } from "@/components/categories/category-icons";
import { Tile } from "@/components/ui/Tile";
import { VisibilityButton } from "@/components/ui/VisibilityButton";

function fitStyle(value: string): CSSProperties {
  return { "--amount-fit": 1.58 / Math.max(1, value.length) } as CSSProperties;
}

export function BalanceCards({
  totalBalanceMinor,
  incomeMinor,
  expenseMinor,
  accounts,
  bookCurrency,
}: {
  totalBalanceMinor: number;
  incomeMinor: number;
  expenseMinor: number;
  accounts: AccountWithBalance[];
  bookCurrency: CurrencyCode;
}) {
  const { hidden, formatMoney, t } = useApp();

  const totalText = hidden
    ? "••••••"
    : formatMoney(totalBalanceMinor, { currency: bookCurrency });
  const incomeText = hidden
    ? "••••••"
    : incomeMinor === 0
      ? formatMoney(0, { currency: bookCurrency })
      : formatMoney(incomeMinor, { signed: true, currency: bookCurrency });
  const expenseText = hidden
    ? "••••••"
    : expenseMinor === 0
      ? formatMoney(0, { currency: bookCurrency })
      : formatMoney(-Math.abs(expenseMinor), { currency: bookCurrency });

  const activeAccounts = accounts.filter((a) => !a.is_archived);
  const carouselAccounts = activeAccounts.slice(0, 6);

  return (
    <div className="grid gap-4 md:grid-cols-[1.15fr_1.4fr] xl:grid-cols-[1.05fr_1.45fr] xl:gap-5">
      <section
        aria-label={t("Total Saldo Aktif")}
        className="hero relative flex min-h-[218px] min-w-0 flex-col justify-between gap-6 overflow-hidden rounded-card p-5 sm:gap-7 sm:p-6 xl:p-7"
      >
        <div className="amount-container relative">
          <div className="flex items-center justify-between gap-2 text-sm text-secondary">
            <div className="flex items-center gap-1">
              <span>{t("Total Saldo Aktif")}</span>
              <VisibilityButton />
            </div>
            <Link
              href="/accounts"
              className="text-xs font-medium text-primary hover:underline"
            >
              {t("Lihat akun")}
            </Link>
          </div>
          <p
            data-testid="kpi-total-balance"
            className="amount fit-balance mt-1 block max-w-full truncate whitespace-nowrap font-bold tracking-tight"
            style={fitStyle(totalText)}
            title={hidden ? undefined : totalText}
          >
            {totalText}
          </p>
          <p className="mt-1 text-xs text-secondary tabular-nums">
            {activeAccounts.length} {t("Aktif").toLowerCase()} · {bookCurrency}
          </p>
        </div>

        <div className="relative grid grid-cols-2 gap-3">
          <div className="hero-stat min-w-0 overflow-hidden rounded-2xl px-2.5 py-2 sm:px-3">
            <div className="hero-stat-label mb-1 flex min-w-0 items-center gap-1.5 text-xs text-secondary min-[380px]:text-sm">
              <span
                className="grid size-5 place-items-center rounded-full text-income"
                style={{
                  backgroundColor:
                    "color-mix(in srgb, var(--income-text) 16%, transparent)",
                }}
              >
                <ArrowDownLeft size={14} aria-hidden="true" />
              </span>
              <span className="min-w-0 truncate">{t("Pemasukan")}</span>
            </div>
            <span
              data-testid="kpi-income"
              style={fitStyle(incomeText)}
              className="amount fit-summary block max-w-full truncate whitespace-nowrap text-income"
              title={hidden ? undefined : incomeText}
            >
              {incomeText}
            </span>
          </div>

          <div className="hero-stat min-w-0 overflow-hidden rounded-2xl px-2.5 py-2 sm:px-3">
            <div className="hero-stat-label mb-1 flex min-w-0 items-center gap-1.5 text-xs text-secondary min-[380px]:text-sm">
              <span
                className="grid size-5 place-items-center rounded-full text-expense"
                style={{
                  backgroundColor:
                    "color-mix(in srgb, var(--expense-text) 16%, transparent)",
                }}
              >
                <ArrowUpRight size={14} aria-hidden="true" />
              </span>
              <span className="min-w-0 truncate">{t("Pengeluaran")}</span>
            </div>
            <span
              data-testid="kpi-expense"
              style={fitStyle(expenseText)}
              className="amount fit-summary block max-w-full truncate whitespace-nowrap text-expense"
              title={hidden ? undefined : expenseText}
            >
              {expenseText}
            </span>
          </div>
        </div>
      </section>

      {carouselAccounts.length === 0 ? (
        <section className="panel flex min-h-[188px] flex-col justify-between gap-4 p-6">
          <div className="flex items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-muted text-secondary">
              <WalletCards size={21} aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-base font-medium">{t("Belum ada akun aktif")}</h2>
              <p className="mt-1 text-sm leading-5 text-secondary">
                {t("Tambahkan akun sebelum mencatat transaksi.")} ({bookCurrency})
              </p>
            </div>
          </div>
          <Link href="/accounts" className="quiet w-fit">
            {t("Buka Akun")}
          </Link>
        </section>
      ) : (
        <div
          aria-label={t("Akun Saya")}
          className="account-carousel flex min-w-0 snap-x snap-mandatory gap-4 overflow-x-auto pb-1 xl:gap-5"
        >
          {carouselAccounts.map((acc) => {
            const visual = resolveAccountVisual(acc.type);
            const balText = hidden
              ? "••••••"
              : formatMoney(acc.current_balance_minor, { currency: acc.currency });
            const single = carouselAccounts.length === 1;
            return (
              <Link
                key={acc.id}
                href={`/transactions?accountId=${encodeURIComponent(acc.id)}`}
                className={`panel pressable flex min-h-[188px] shrink-0 snap-start flex-col justify-between gap-4 p-5 ${
                  single
                    ? "w-full"
                    : "w-[77%] sm:w-[calc(50%-8px)] xl:w-[calc(50%-10px)]"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <Tile icon={visual.icon} color={visual.color} />
                  <span className="text-xs text-secondary">
                    {acc.institution || t(visual.labelId)}
                  </span>
                </div>
                <div className="amount-container min-w-0 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate font-medium">{acc.name}</p>
                    <ChevronRight
                      size={16}
                      className="shrink-0 text-secondary"
                      aria-hidden="true"
                    />
                  </div>
                  <p
                    className={`amount block max-w-full truncate whitespace-nowrap font-bold ${
                      single ? "fit-wallet-large" : "fit-wallet"
                    }`}
                    style={fitStyle(balText)}
                    title={hidden ? undefined : balText}
                  >
                    {balText}
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
