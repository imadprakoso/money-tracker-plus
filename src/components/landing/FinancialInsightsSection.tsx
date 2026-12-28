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

export function FinancialInsightsSection() {
  const { language } = useApp();
  const prefersReduced = useReducedMotion();

  return (
    <SectionContainer id="wawasan" labelledBy="insights-heading">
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

      <div className="mt-12 grid gap-5 lg:grid-cols-[1.2fr_0.8fr]">
        {/* Income vs Expense chart */}
        <MotionReveal>
          <div className="panel flex h-full flex-col justify-between gap-6 p-6 sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold tracking-tight text-foreground">
                  {pickLang(language, {
                    id: "Pemasukan vs Pengeluaran",
                    en: "Income vs Expense",
                  })}
                </h3>
                <p className="mt-0.5 text-xs text-secondary">
                  {pickLang(language, {
                    id: "Ringkasan 6 bulan terakhir (data fiktif IDR)",
                    en: "6-month overview (fictional IDR data)",
                  })}
                </p>
              </div>
              <div className="flex items-center gap-3 text-xs text-secondary">
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-foreground" aria-hidden="true" />
                  {pickLang(language, { id: "Pemasukan", en: "Income" })}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-[var(--card-border)]" aria-hidden="true" />
                  {pickLang(language, { id: "Pengeluaran", en: "Expense" })}
                </span>
              </div>
            </div>

            <div className="grid h-52 grid-cols-6 items-end gap-2.5 sm:gap-4" role="img" aria-label={pickLang(language, { id: "Grafik batang pemasukan dan pengeluaran fiktif enam bulan", en: "Six-month fictional income and expense bar chart" })}>
              {INSIGHTS_MONTHLY_SERIES.map((entry, idx) => {
                const incPct = Math.round((entry.incomeMinor / MAX_SERIES_VALUE) * 100);
                const expPct = Math.round((entry.expenseMinor / MAX_SERIES_VALUE) * 100);
                return (
                  <div key={entry.month.en} className="flex h-full flex-col justify-end gap-2">
                    <div className="flex flex-1 items-end justify-center gap-1 sm:gap-1.5">
                      <m.div
                        initial={prefersReduced ? false : { scaleY: 0 }}
                        whileInView={{ scaleY: 1 }}
                        viewport={{ once: true, amount: 0.25 }}
                        transition={{
                          duration: 0.55,
                          delay: idx * 0.05,
                          ease: [0.22, 1, 0.36, 1],
                        }}
                        style={{ height: `${incPct}%`, transformOrigin: "bottom" }}
                        className="w-full max-w-5 rounded-t-lg bg-foreground"
                      />
                      <m.div
                        initial={prefersReduced ? false : { scaleY: 0 }}
                        whileInView={{ scaleY: 1 }}
                        viewport={{ once: true, amount: 0.25 }}
                        transition={{
                          duration: 0.55,
                          delay: idx * 0.05 + 0.08,
                          ease: [0.22, 1, 0.36, 1],
                        }}
                        style={{ height: `${expPct}%`, transformOrigin: "bottom" }}
                        className="w-full max-w-5 rounded-t-lg bg-[var(--card-border)]"
                      />
                    </div>
                    <span className="text-center text-xs text-secondary">
                      {pickLang(language, entry.month)}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-3 gap-3 border-t landing-border-hairline pt-4 text-center sm:text-left">
              <div>
                <p className="text-[11px] text-secondary">
                  {pickLang(language, { id: "Masuk Des", en: "Dec Income" })}
                </p>
                <p className="amount mt-0.5 text-sm font-semibold text-income sm:text-base">
                  Rp9.500.000
                </p>
              </div>
              <div>
                <p className="text-[11px] text-secondary">
                  {pickLang(language, { id: "Keluar Des", en: "Dec Expense" })}
                </p>
                <p className="amount mt-0.5 text-sm font-semibold text-expense sm:text-base">
                  Rp5.150.000
                </p>
              </div>
              <div>
                <p className="text-[11px] text-secondary">
                  {pickLang(language, { id: "Selisih Bersih", en: "Net Cash Flow" })}
                </p>
                <p className="amount mt-0.5 text-sm font-semibold text-foreground sm:text-base">
                  +Rp4.350.000
                </p>
              </div>
            </div>
          </div>
        </MotionReveal>

        {/* Spending by category + Account overview */}
        <div className="flex flex-col gap-5">
          <MotionReveal delay={0.08}>
            <div className="panel space-y-4 p-6">
              <div>
                <h3 className="text-lg font-semibold tracking-tight text-foreground">
                  {pickLang(language, {
                    id: "Pengeluaran per Kategori",
                    en: "Spending by Category",
                  })}
                </h3>
                <p className="mt-0.5 text-xs text-secondary">
                  {pickLang(language, {
                    id: "Desember 2026 · Total Rp5.150.000",
                    en: "December 2026 · Total Rp5.150.000",
                  })}
                </p>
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
                        viewport={{ once: true, amount: 0.25 }}
                        transition={{
                          duration: 0.6,
                          delay: idx * 0.05,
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

          <MotionReveal delay={0.14}>
            <div className="panel space-y-3 p-6">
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
