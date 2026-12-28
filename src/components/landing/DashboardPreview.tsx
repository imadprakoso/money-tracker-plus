"use client";

import React, { useRef } from "react";
import { m, useReducedMotion, useScroll, useTransform } from "motion/react";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Coffee,
  CreditCard,
  FileClock,
  Landmark,
  PiggyBank,
  ShoppingBag,
} from "lucide-react";
import { useApp } from "@/components/Providers";
import {
  HERO_PREVIEW_ACCOUNTS,
  HERO_PREVIEW_TRANSACTIONS,
  formatDemoIdr,
  pickLang,
} from "@/lib/landing/demo-data";
import { DesktopFrame, PhoneFrame } from "@/components/landing/shared/DeviceFrame";
import { DuitPlusMark } from "@/components/landing/LandingNavbar";

const ACCOUNT_ICONS = [Landmark, PiggyBank, CreditCard] as const;

export function DashboardPreview() {
  const { language } = useApp();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const prefersReduced = useReducedMotion();

  const { scrollYProgress } = useScroll({
    target: wrapperRef,
    offset: ["start end", "end start"],
  });

  const desktopY = useTransform(scrollYProgress, [0, 1], [10, -14]);
  const phoneY = useTransform(scrollYProgress, [0, 1], [24, -28]);

  return (
    <div ref={wrapperRef} className="relative mx-auto mt-10 w-full max-w-[1040px] sm:mt-14">
      <m.div style={prefersReduced ? undefined : { y: desktopY }}>
        <DesktopFrame url="duitplus.my.id">
          <div className="grid grid-cols-1 lg:grid-cols-[188px_1fr]">
            {/* Mini sidebar */}
            <div
              className="hidden flex-col justify-between border-r landing-surface-soft p-4 lg:flex"
              style={{
                borderColor: "color-mix(in srgb, var(--card-border) 48%, transparent)",
              }}
            >
              <div className="space-y-5">
                <div className="flex items-center gap-2.5 px-1">
                  <DuitPlusMark size="sm" />
                  <span className="text-sm font-semibold tracking-tight text-foreground">
                    DuitPlus
                  </span>
                </div>
                <div className="space-y-1 text-xs font-medium text-secondary">
                  {[
                    { id: "Ringkasan", en: "Summary", active: true },
                    { id: "Riwayat", en: "History", active: false },
                    { id: "Laporan", en: "Reports", active: false },
                    { id: "Akun", en: "Accounts", active: false },
                  ].map((item) => (
                    <div
                      key={item.en}
                      className={`rounded-xl px-3 py-2 ${
                        item.active
                          ? "bg-card text-foreground shadow-sm"
                          : "text-secondary"
                      }`}
                    >
                      {pickLang(language, item)}
                    </div>
                  ))}
                </div>
              </div>
              <div className="rounded-xl border landing-border-hairline bg-card px-3 py-2 text-[11px] text-secondary">
                IDR · Asia/Jakarta
              </div>
            </div>

            {/* Dashboard body */}
            <div className="space-y-4 p-4 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs text-secondary">
                    {pickLang(language, { id: "Data fiktif · Demo", en: "Fictional data · Demo" })}
                  </p>
                  <p className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">
                    {pickLang(language, { id: "Ringkasan", en: "Summary" })}
                  </p>
                </div>
                <span className="rounded-full border landing-border-hairline landing-surface-soft px-3 py-1 text-xs font-medium text-secondary">
                  {pickLang(language, { id: "Desember 2026", en: "December 2026" })}
                </span>
              </div>

              {/* Balance + account cards */}
              <div className="grid gap-3 md:grid-cols-[1.2fr_1.8fr]">
                <div className="hero rounded-[20px] p-4 sm:p-5">
                  <p className="text-xs font-medium text-secondary">
                    {pickLang(language, { id: "Total Saldo", en: "Total Balance" })}
                  </p>
                  <p className="amount mt-1 text-2xl font-bold tracking-tight text-foreground sm:text-[26px]">
                    {formatDemoIdr(18_450_000)}
                  </p>
                  <div className="mt-4 grid grid-cols-2 gap-2">
                    <div className="rounded-2xl border landing-border-hairline landing-surface-soft px-2.5 py-2">
                      <p className="flex items-center gap-1 text-[11px] text-secondary">
                        <ArrowDownLeft size={12} className="text-income" aria-hidden="true" />
                        <span>{pickLang(language, { id: "Masuk", en: "Income" })}</span>
                      </p>
                      <p className="amount mt-0.5 text-xs font-semibold text-income sm:text-sm">
                        {formatDemoIdr(9_500_000, { signed: true })}
                      </p>
                    </div>
                    <div className="rounded-2xl border landing-border-hairline landing-surface-soft px-2.5 py-2">
                      <p className="flex items-center gap-1 text-[11px] text-secondary">
                        <ArrowUpRight size={12} className="text-expense" aria-hidden="true" />
                        <span>{pickLang(language, { id: "Keluar", en: "Expense" })}</span>
                      </p>
                      <p className="amount mt-0.5 text-xs font-semibold text-expense sm:text-sm">
                        {formatDemoIdr(-5_150_000, { signed: true })}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {HERO_PREVIEW_ACCOUNTS.map((acc, idx) => {
                    const Icon = ACCOUNT_ICONS[idx];
                    const name = typeof acc.name === "string" ? acc.name : pickLang(language, acc.name);
                    return (
                      <div
                        key={name}
                        className="flex flex-col justify-between rounded-[20px] border landing-border-hairline bg-card p-3.5"
                      >
                        <div className="flex items-center justify-between">
                          <span
                            className="grid size-8 place-items-center rounded-xl landing-surface-soft"
                            style={{ color: `var(--${acc.tone})` }}
                          >
                            <Icon size={16} aria-hidden="true" />
                          </span>
                          <span className="text-[10px] font-medium text-secondary">
                            {pickLang(language, acc.type)}
                          </span>
                        </div>
                        <div className="mt-4">
                          <p className="truncate text-xs font-medium text-secondary">{name}</p>
                          <p className="amount mt-0.5 text-sm font-semibold text-foreground">
                            {formatDemoIdr(acc.balanceMinor)}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Draft strip + Recent transactions */}
              <div className="grid gap-3 md:grid-cols-[0.95fr_1.45fr]">
                <div className="rounded-[20px] border landing-border-hairline landing-surface-soft p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                      <FileClock size={14} className="text-[var(--warning)]" aria-hidden="true" />
                      <span>
                        {pickLang(language, { id: "Tinjau Draf (2)", en: "Review Drafts (2)" })}
                      </span>
                    </p>
                    <span className="rounded-full bg-card px-2 py-0.5 text-[10px] font-medium text-[var(--warning)]">
                      {pickLang(language, { id: "Draf", en: "Draft" })}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-secondary">
                    {pickLang(language, {
                      id: "Belum memengaruhi saldo sampai Anda memposting.",
                      en: "Does not affect balances until posted.",
                    })}
                  </p>
                  <div className="mt-3 space-y-2">
                    <div className="flex items-center justify-between rounded-xl bg-card px-3 py-2 text-xs">
                      <span className="truncate font-medium text-foreground">Coffee House</span>
                      <span className="amount shrink-0 text-secondary">Rp60.000</span>
                    </div>
                    <div className="flex items-center justify-between rounded-xl bg-card px-3 py-2 text-xs">
                      <span className="truncate font-medium text-foreground">
                        {pickLang(language, { id: "Parkir kantor", en: "Office parking" })}
                      </span>
                      <span className="amount shrink-0 text-secondary">Rp15.000</span>
                    </div>
                  </div>
                </div>

                <div className="rounded-[20px] border landing-border-hairline bg-card p-3.5">
                  <p className="mb-2 text-xs font-semibold text-foreground">
                    {pickLang(language, { id: "Transaksi Terakhir", en: "Recent Transactions" })}
                  </p>
                  <ul className="divide-y">
                    {HERO_PREVIEW_TRANSACTIONS.map((tx) => {
                      const Icon =
                        tx.type === "transfer"
                          ? ArrowLeftRight
                          : tx.id === "preview-1"
                            ? Coffee
                            : ShoppingBag;
                      return (
                        <li
                          key={tx.id}
                          className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-secondary">
                              <Icon size={15} aria-hidden="true" />
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-xs font-medium text-foreground">
                                {pickLang(language, tx.title)}
                              </p>
                              <p className="truncate text-[11px] text-secondary">
                                {pickLang(language, tx.meta)}
                              </p>
                            </div>
                          </div>
                          <span
                            className={`amount shrink-0 text-xs font-semibold ${
                              tx.type === "transfer" ? "text-foreground" : "text-expense"
                            }`}
                          >
                            {tx.type === "transfer"
                              ? formatDemoIdr(tx.amountMinor)
                              : formatDemoIdr(-tx.amountMinor, { signed: true })}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </DesktopFrame>
      </m.div>

      {/* Overlapping mobile preview on desktop */}
      <m.div
        style={prefersReduced ? undefined : { y: phoneY }}
        className="pointer-events-none hidden lg:block lg:w-[212px] lg:absolute lg:-bottom-10 lg:-right-6"
        aria-hidden="true"
      >
        <PhoneFrame className="max-w-[212px] rounded-[34px] border-[5px]">
          <div className="space-y-3 p-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-foreground">DuitPlus</span>
              <span className="rounded-full bg-muted px-2 py-0.5 text-[9px] text-secondary">
                IDR
              </span>
            </div>
            <div className="rounded-2xl border landing-border-hairline bg-card p-3">
              <p className="text-[10px] text-secondary">
                {pickLang(language, { id: "Saldo", en: "Balance" })}
              </p>
              <p className="amount mt-0.5 text-sm font-bold text-foreground">
                Rp18.450.000
              </p>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between rounded-xl landing-surface-soft px-2.5 py-2 text-[10px]">
                <span className="truncate font-medium text-foreground">
                  {pickLang(language, { id: "Kopi pagi", en: "Morning coffee" })}
                </span>
                <span className="amount text-expense">-Rp28.000</span>
              </div>
              <div className="flex items-center justify-between rounded-xl landing-surface-soft px-2.5 py-2 text-[10px]">
                <span className="truncate font-medium text-foreground">Coffee House</span>
                <span className="text-[var(--warning)]">
                  {pickLang(language, { id: "Draf", en: "Draft" })}
                </span>
              </div>
            </div>
          </div>
        </PhoneFrame>
      </m.div>
    </div>
  );
}
