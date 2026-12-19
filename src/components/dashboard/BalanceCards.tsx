"use client";

import React, { type CSSProperties, type ReactNode } from "react";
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

export function WalletCard({
  account,
  value,
  large = false,
  action,
}: {
  account: AccountWithBalance;
  value: number;
  large?: boolean;
  action?: ReactNode;
}) {
  const { hidden, formatMoney, t } = useApp();
  const visual = resolveAccountVisual(account.type);
  const balText = hidden
    ? "••••••"
    : formatMoney(value, { currency: account.currency });

  return (
    <div
      className={`panel group relative flex min-w-0 flex-col justify-between gap-4 overflow-hidden hover:border-primary ${
        large
          ? "p-6 sm:p-7"
          : "w-[77%] shrink-0 snap-start p-5 sm:w-[calc(50%-8px)] xl:w-[calc(50%-10px)] xl:p-6"
      }`}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 140 110"
        className="pointer-events-none absolute bottom-0 right-0 w-[120px]"
        fill="none"
        style={{ color: `var(--${visual.color})` }}
      >
        {Array.from({ length: 19 }, (_, i) => (
          <ellipse
            key={i}
            cx={157 - i * 1.2}
            cy={140 - i * 1.9}
            rx={40 + i * 5.7}
            ry={39 + i * 2.4}
            opacity=".14"
            stroke="currentColor"
            strokeWidth="1.2"
            transform="rotate(-32 145 115)"
          />
        ))}
      </svg>

      <div className="relative flex items-center justify-between gap-2">
        <Tile icon={visual.icon} color={visual.color} plain />
        <div className="flex items-center gap-2">
          {action}
          <Link
            href={`/transactions?accountId=${encodeURIComponent(account.id)}`}
            aria-label={`${t("Riwayat")} ${account.name}`}
            className="round"
          >
            <ChevronRight
              size={19}
              className="text-secondary group-hover:text-primary"
              aria-hidden="true"
            />
          </Link>
        </div>
      </div>

      <Link
        href={`/transactions?accountId=${encodeURIComponent(account.id)}`}
        className="amount-container relative block min-w-0 overflow-hidden"
      >
        <h3 className="block max-w-full truncate pr-6 font-medium" title={account.name}>
          {account.name}
        </h3>
        <p
          className={`amount my-1 block max-w-full truncate whitespace-nowrap font-bold tracking-tight ${
            large ? "fit-wallet-large" : "fit-wallet"
          }`}
          style={fitStyle(balText)}
          title={hidden ? undefined : balText}
        >
          {balText}
        </p>
        <p className="block max-w-full truncate whitespace-nowrap text-sm text-secondary">
          {t(visual.labelId)}
          {account.institution ? ` · ${account.institution}` : ""} ·{" "}
          {t(account.is_archived ? "Diarsipkan" : "Aktif")}
        </p>
      </Link>
    </div>
  );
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
          <div className="flex items-center gap-1 text-sm text-secondary">
            <span>{t("Saldo Total")}</span>
            <VisibilityButton />
          </div>
          <p
            data-testid="kpi-total-balance"
            className="amount fit-balance mt-0.5 block max-w-full truncate whitespace-nowrap font-bold tracking-tight"
            style={fitStyle(totalText)}
            title={hidden ? undefined : totalText}
          >
            {totalText}
          </p>
        </div>

        <div className="relative grid grid-cols-2 gap-3">
          <div className="hero-stat min-w-0 overflow-hidden rounded-2xl px-2.5 py-2 sm:px-3">
            <div className="hero-stat-label mb-1 flex min-w-0 items-center gap-1.5 text-xs text-secondary min-[380px]:text-sm">
              <span
                className="grid size-5 place-items-center rounded-full text-income"
                style={{
                  backgroundColor:
                    "color-mix(in srgb, var(--income-text) 18%, transparent)",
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
                    "color-mix(in srgb, var(--expense-text) 18%, transparent)",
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
        <section className="panel flex min-h-[218px] min-w-0 flex-col items-center justify-center gap-3 p-5 text-center">
          <WalletCards className="text-secondary" size={30} aria-hidden="true" />
          <h2 className="text-lg font-medium">{t("Belum ada akun")}</h2>
          <p className="text-sm text-secondary">
            {t("Tambahkan akun sebelum mencatat transaksi.")} ({bookCurrency})
          </p>
          <Link href="/accounts" className="cta text-sm">
            {t("Buka Akun")}
          </Link>
        </section>
      ) : (
        <div
          role="region"
          tabIndex={0}
          aria-label={t("Akun Saya")}
          className="account-carousel flex min-w-0 snap-x snap-mandatory gap-4 overflow-x-auto pb-1 xl:gap-5"
        >
          {carouselAccounts.map((acc) => (
            <WalletCard
              key={acc.id}
              account={acc}
              value={acc.current_balance_minor}
              large={carouselAccounts.length === 1}
            />
          ))}
        </div>
      )}
    </div>
  );
}
