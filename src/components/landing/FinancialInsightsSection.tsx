"use client";

import React from "react";
import { m, useReducedMotion } from "motion/react";
import { useApp } from "@/components/Providers";
import {
  HERO_PREVIEW_ACCOUNTS,
  INSIGHTS_CATEGORIES,
  INSIGHTS_MONTHLY_SERIES,
  formatDemoIdr,
  pickLang,
} from "@/lib/landing/demo-data";
import { SectionContainer } from "@/components/landing/shared/SectionContainer";
import { SectionHeading } from "@/components/landing/shared/SectionHeading";
import { MotionReveal } from "@/components/landing/shared/MotionReveal";

const MAX_SERIES_VALUE = 10_500_000;
const LATEST_SERIES = INSIGHTS_MONTHLY_SERIES[INSIGHTS_MONTHLY_SERIES.length - 1];
const LATEST_NET_MINOR = LATEST_SERIES.incomeMinor - LATEST_SERIES.expenseMinor;
const SAVINGS_RATE_PCT = Math.round((LATEST_NET_MINOR / LATEST_SERIES.incomeMinor) * 100);

export function FinancialInsightsSection() {
  const { language } = useApp();
  const prefersReduced = useReducedMotion();

  return (
    <SectionContainer id="wawasan" labelledBy="insights-heading" surface="tinted">
      <MotionReveal>
        <SectionHeading
          id="insights-heading"
          eyebrow={pickLang(language, { id: "Laporan & Wawasan", en: "Reports & Insights" })}
          title={pickLang(language, {
            id: "Lebih dari sekadar mencatat.",
            en: "More than just logging.",
          })}
          description={pickLang(language, {
            id: "Pahami pola pengeluaran dan lihat gambaran keuanganmu dengan lebih jelas.",
            en: "Spot spending patterns and see your financial picture with clarity.",
          })}
        />
      </MotionReveal>

      <div className="mt-8 grid gap-4 sm:mt-10 lg:grid-cols-[1.22fr_0.78fr]">
        {/* Primary card: Net cash flow prominent + 6-month chart */}
        <MotionReveal>
          <div className="landing-card flex h-full flex-col justify-between gap-6 p-6 sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-secondary">
                  {pickLang(language, {
                    id: "Arus Kas Bersih · Desember 2026",
                    en: "Net Cash Flow · December 2026",
                  })}
                </p>
                <div className="mt-1 flex flex-wrap items-baseline gap-2.5">
                  <p className="amount text-3xl font-bold tracking-tight text-foreground sm:text-[34px]">
                    {formatDemoIdr(LATEST_NET_MINOR, { signed: true })}
                  </p>
                  <span className="rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-income">
                    {SAVINGS_RATE_PCT}% {pickLang(language, { id: "tersisa", en: "retained" })}
                  </span>
                </div>
              </div>

              <span className="rounded-full border landing-border-hairline landing-surface-soft px-3 py-1 text-[11px] font-medium text-secondary">
                {pickLang(language, {
                  id: "Data simulasi · IDR",
                  en: "Fictional data · IDR",
                })}
              </span>
            </div>

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-secondary">
                <span className="font-medium text-foreground">
                  {pickLang(language, {
                    id: "Pemasukan vs Pengeluaran (6 bulan)",
                    en: "Income vs Expense (6 months)",
                  })}
                </span>
                <div className="flex items-center gap-3.5">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-2.5 rounded-full bg-foreground" aria-hidden="true" />
                    {pickLang(language, { id: "Pemasukan", en: "Income" })}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="size-2.5 rounded-full"
                      style={{
                        backgroundColor:
                          "color-mix(in srgb, var(--foreground) 34%, var(--background))",
                      }}
                      aria-hidden="true"
                    />
                    {pickLang(language, { id: "Pengeluaran", en: "Expense" })}
                  </span>
                </div>
              </div>

              <div className="relative rounded-2xl landing-surface-soft px-3 pb-3 pt-5 sm:px-5">
                {/* Subtle horizontal reference lines */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-3 bottom-10 top-5 flex flex-col justify-between sm:inset-x-5"
                >
                  {[0, 1, 2].map((line) => (
                    <div
                      key={line}
                      className="w-full border-t"
                      style={{
                        borderColor: "color-mix(in srgb, var(--card-border) 50%, transparent)",
                      }}
                    />
                  ))}
                </div>

                <div
                  className="relative grid h-48 grid-cols-6 items-end gap-2.5 sm:gap-4"
                  role="img"
                  aria-label={pickLang(language, {
                    id: "Grafik batang pemasukan dan pengeluaran fiktif enam bulan",
                    en: "Six-month fictional income and expense bar chart",
                  })}
                >
                  {INSIGHTS_MONTHLY_SERIES.map((entry, idx) => {
                    const incPct = Math.round((entry.incomeMinor / MAX_SERIES_VALUE) * 100);
                    const expPct = Math.round((entry.expenseMinor / MAX_SERIES_VALUE) * 100);
                    return (
                      <div key={entry.month.en} className="flex h-full flex-col justify-end gap-2">
                        <div className="flex flex-1 items-end justify-center gap-1 border-b landing-border-hairline sm:gap-1.5">
                          <m.div
                            initial={prefersReduced ? false : { scaleY: 0 }}
                            whileInView={{ scaleY: 1 }}
                            viewport={{ once: true, amount: 0.2 }}
                            transition={{
                              duration: 0.48,
                              delay: idx * 0.04,
                              ease: [0.22, 1, 0.36, 1],
                            }}
                            style={{ height: `${incPct}%`, transformOrigin: "bottom" }}
                            className="w-full max-w-5 rounded-t-md bg-foreground"
                          />
                          <m.div
                            initial={prefersReduced ? false : { scaleY: 0 }}
                            whileInView={{ scaleY: 1 }}
                            viewport={{ once: true, amount: 0.2 }}
                            transition={{
                              duration: 0.48,
                              delay: idx * 0.04 + 0.06,
                              ease: [0.22, 1, 0.36, 1],
                            }}
                            style={{
                              height: `${expPct}%`,
                              transformOrigin: "bottom",
                              backgroundColor:
                                "color-mix(in srgb, var(--foreground) 34%, var(--background))",
                            }}
                            className="w-full max-w-5 rounded-t-md"
                          />
                        </div>
                        <span className="text-center text-xs font-medium text-secondary">
                          {pickLang(language, entry.month)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 border-t landing-border-hairline pt-4 sm:grid-cols-3">
              <div>
                <p className="text-[11px] font-medium text-secondary">
                  {pickLang(language, { id: "Pemasukan Des", en: "Dec Income" })}
                </p>
                <p className="amount mt-0.5 text-sm font-semibold text-income sm:text-base">
                  {formatDemoIdr(LATEST_SERIES.incomeMinor)}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium text-secondary">
                  {pickLang(language, { id: "Pengeluaran Des", en: "Dec Expense" })}
                </p>
                <p className="amount mt-0.5 text-sm font-semibold text-expense sm:text-base">
                  {formatDemoIdr(LATEST_SERIES.expenseMinor)}
                </p>
              </div>
              <div className="col-span-2 sm:col-span-1">
                <p className="text-[11px] font-medium text-secondary">
                  {pickLang(language, { id: "Selisih Bersih", en: "Net Cash Flow" })}
                </p>
                <p className="amount mt-0.5 text-sm font-semibold text-foreground sm:text-base">
                  {formatDemoIdr(LATEST_NET_MINOR, { signed: true })}
                </p>
              </div>
            </div>
          </div>
        </MotionReveal>

        {/* Secondary stack: Category distribution + Account balances */}
        <div className="flex flex-col gap-4">
          <MotionReveal delay={0.06}>
            <div className="landing-card space-y-4 p-6">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold tracking-tight text-foreground sm:text-[18px]">
                    {pickLang(language, {
                      id: "Pengeluaran per Kategori",
                      en: "Spending by Category",
                    })}
                  </h3>
                  <p className="mt-0.5 text-xs text-secondary">
                    {pickLang(language, {
                      id: "Desember 2026",
                      en: "December 2026",
                    })}
                  </p>
                </div>
                <span className="amount shrink-0 text-sm font-semibold text-expense">
                  {formatDemoIdr(LATEST_SERIES.expenseMinor)}
                </span>
              </div>

              <div className="space-y-3">
                {INSIGHTS_CATEGORIES.map((cat, idx) => (
                  <div key={cat.name.en} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium text-foreground">
                        {pickLang(language, cat.name)}
                      </span>
                      <span className="amount shrink-0 text-secondary">
                        {formatDemoIdr(cat.amountMinor)} · {cat.share}%
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-muted">
                      <m.div
                        initial={prefersReduced ? false : { width: 0 }}
                        whileInView={{ width: `${cat.share}%` }}
                        viewport={{ once: true, amount: 0.2 }}
                        transition={{
                          duration: 0.48,
                          delay: idx * 0.04,
                          ease: [0.22, 1, 0.36, 1],
                        }}
                        className="h-full rounded-full"
                        style={{ backgroundColor: cat.color }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </MotionReveal>

          <MotionReveal delay={0.1}>
            <div className="landing-card space-y-3 p-6">
              <h3 className="text-base font-semibold tracking-tight text-foreground">
                {pickLang(language, {
                  id: "Ringkasan Saldo Akun",
                  en: "Account Balance Overview",
                })}
              </h3>
              <ul className="divide-y text-sm">
                {HERO_PREVIEW_ACCOUNTS.map((acc) => {
                  const name =
                    typeof acc.name === "string" ? acc.name : pickLang(language, acc.name);
                  return (
                    <li
                      key={name}
                      className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                    >
                      <span className="truncate text-secondary">{name}</span>
                      <span
                        className={`amount shrink-0 font-semibold ${
                          acc.balanceMinor < 0 ? "text-expense" : "text-foreground"
                        }`}
                      >
                        {formatDemoIdr(acc.balanceMinor)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </MotionReveal>
        </div>
      </div>
    </SectionContainer>
  );
}
