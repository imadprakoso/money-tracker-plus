"use client";

import React, { useRef } from "react";
import { m, useReducedMotion, useScroll, useTransform } from "motion/react";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Calendar,
  ChartNoAxesCombined,
  Coffee,
  CreditCard,
  FileClock,
  History,
  Landmark,
  LayoutDashboard,
  PiggyBank,
  Plus,
  Settings,
  ShoppingBag,
  WalletCards,
} from "lucide-react";
import { useApp } from "@/components/Providers";
import { formatDemoIdr, pickLang } from "@/lib/landing/demo-data";
import { DuitPlusMark } from "@/components/landing/LandingNavbar";
import {
  SHOWCASE_ACCOUNTS,
  SHOWCASE_MONTHLY_EXPENSE_MINOR,
  SHOWCASE_MONTHLY_INCOME_MINOR,
  SHOWCASE_PENDING_DRAFTS,
  SHOWCASE_PERIOD,
  SHOWCASE_PERIOD_SHORT,
  SHOWCASE_RECENT_TRANSACTIONS,
  SHOWCASE_TOTAL_BALANCE_MINOR,
  type ShowcaseAccount,
  type ShowcaseTransaction,
} from "@/components/landing/showcase/showcase-data";
import {
  ShowcaseDesktopShell,
  ShowcasePhoneShell,
  WalletWaveMotif,
} from "@/components/landing/showcase/ShowcaseDeviceShells";

function AccountGlyph({ iconKey, size = 15 }: { iconKey: ShowcaseAccount["iconKey"]; size?: number }) {
  if (iconKey === "savings") return <PiggyBank size={size} aria-hidden="true" />;
  if (iconKey === "card") return <CreditCard size={size} aria-hidden="true" />;
  return <Landmark size={size} aria-hidden="true" />;
}

function TransactionGlyph({
  iconKey,
  size = 14,
}: {
  iconKey: ShowcaseTransaction["iconKey"];
  size?: number;
}) {
  if (iconKey === "transfer") return <ArrowLeftRight size={size} aria-hidden="true" />;
  if (iconKey === "groceries") return <ShoppingBag size={size} aria-hidden="true" />;
  return <Coffee size={size} aria-hidden="true" />;
}

function ShowcaseNavList({ language }: { language: "id" | "en" }) {
  const navItems = [
    { id: "Ringkasan", en: "Summary", icon: LayoutDashboard, active: true, badge: null },
    {
      id: "Riwayat",
      en: "History",
      icon: History,
      active: false,
      badge: String(SHOWCASE_PENDING_DRAFTS.length),
    },
    { id: "Laporan", en: "Reports", icon: ChartNoAxesCombined, active: false, badge: null },
    { id: "Akun", en: "Accounts", icon: WalletCards, active: false, badge: null },
    { id: "Pengaturan", en: "Settings", icon: Settings, active: false, badge: null },
  ] as const;

  return (
    <div className="space-y-1">
      {navItems.map((item) => {
        const Icon = item.icon;
        return (
          <div
            key={item.en}
            className={`flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs font-medium ${
              item.active ? "bg-card text-foreground shadow-sm" : "text-secondary"
            }`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <Icon size={14} className="shrink-0" aria-hidden="true" />
              <span className="truncate">{pickLang(language, item)}</span>
            </span>
            {item.badge ? (
              <span
                className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[var(--warning)]"
                style={{ backgroundColor: "color-mix(in srgb, var(--warning) 14%, transparent)" }}
              >
                {item.badge}
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export function DashboardPreview() {
  const { language } = useApp();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const prefersReduced = useReducedMotion();

  const { scrollYProgress } = useScroll({
    target: wrapperRef,
    offset: ["start start", "end start"],
  });

  const desktopY = useTransform(scrollYProgress, [0, 1], [0, -14]);
  const phoneY = useTransform(scrollYProgress, [0, 1], [0, -24]);

  const draftHighlightAnimate = prefersReduced
    ? undefined
    : {
        boxShadow: [
          "0 0 0 0px color-mix(in srgb, var(--warning) 0%, transparent)",
          "0 0 0 2px color-mix(in srgb, var(--warning) 36%, transparent)",
          "0 0 0 0px color-mix(in srgb, var(--warning) 0%, transparent)",
        ],
      };

  return (
    <div ref={wrapperRef} className="relative mx-auto mt-9 w-full max-w-[1060px] sm:mt-11">
      {/* Desktop & Tablet Primary Product Showcase */}
      <div
        data-testid="hero-desktop-showcase"
        className="relative hidden md:block lg:pb-14"
      >
        <m.div
          initial={prefersReduced ? false : { opacity: 0.92, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          style={prefersReduced ? undefined : { y: desktopY }}
          className="w-full lg:w-[92%]"
        >
          <ShowcaseDesktopShell
            url="duitplus.my.id"
            badgeLabel={pickLang(language, {
              id: "Pratinjau produk · Data fiktif",
              en: "Product preview · Fictional data",
            })}
          >
            <div className="grid grid-cols-1 lg:grid-cols-[176px_1fr]">
              {/* Authentic DuitPlus Sidebar */}
              <div
                className="hidden flex-col justify-between border-r landing-surface-soft p-3.5 lg:flex"
                style={{
                  borderColor: "color-mix(in srgb, var(--card-border) 50%, transparent)",
                }}
              >
                <div className="space-y-5">
                  <div className="flex items-center gap-2.5 px-1.5 pt-0.5">
                    <DuitPlusMark size="sm" />
                    <span className="text-sm font-semibold tracking-tight text-foreground">
                      DuitPlus
                    </span>
                  </div>
                  <ShowcaseNavList language={language} />
                </div>

                <div className="rounded-xl border landing-border-hairline bg-card px-2.5 py-2 text-[11px] font-medium text-secondary">
                  IDR · Asia/Jakarta
                </div>
              </div>

              {/* Authentic Summary Workspace */}
              <div className="min-w-0 space-y-4 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-lg font-semibold tracking-tight text-foreground sm:text-[21px]">
                      {pickLang(language, { id: "Ringkasan", en: "Summary" })}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full border landing-border-hairline bg-card px-3 py-1.5 text-xs font-medium text-secondary">
                      <Calendar size={12} aria-hidden="true" />
                      <span>{pickLang(language, SHOWCASE_PERIOD)}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3 py-1.5 text-xs font-medium text-onprimary">
                      <Plus size={13} aria-hidden="true" />
                      <span>{pickLang(language, { id: "Catat", en: "Add" })}</span>
                    </span>
                  </div>
                </div>

                {/* Top Financial KPI Row: Hero Total Balance + 3 Wave-Motif Account Cards */}
                <div className="grid gap-3 md:grid-cols-[1.15fr_1.85fr]">
                  <div className="hero relative flex min-w-0 flex-col justify-between overflow-hidden rounded-[22px] p-4 sm:p-5">
                    <div>
                      <p className="text-xs font-medium text-secondary">
                        {pickLang(language, { id: "Total Saldo", en: "Total Balance" })}
                      </p>
                      <p
                        data-testid="hero-showcase-total-balance"
                        className="amount mt-1 truncate text-[25px] font-bold tracking-tight text-foreground sm:text-[28px]"
                      >
                        {formatDemoIdr(SHOWCASE_TOTAL_BALANCE_MINOR)}
                      </p>
                    </div>
                    <div className="mt-4 grid grid-cols-2 gap-2">
                      <div className="min-w-0 rounded-2xl border landing-border-hairline bg-card px-2.5 py-2">
                        <p className="flex items-center gap-1 text-[11px] font-medium text-secondary">
                          <ArrowDownLeft size={12} className="text-income" aria-hidden="true" />
                          <span>{pickLang(language, { id: "Masuk", en: "Income" })}</span>
                        </p>
                        <p className="amount mt-0.5 truncate text-xs font-semibold text-income sm:text-[13px]">
                          {formatDemoIdr(SHOWCASE_MONTHLY_INCOME_MINOR, { signed: true })}
                        </p>
                      </div>
                      <div className="min-w-0 rounded-2xl border landing-border-hairline bg-card px-2.5 py-2">
                        <p className="flex items-center gap-1 text-[11px] font-medium text-secondary">
                          <ArrowUpRight size={12} className="text-expense" aria-hidden="true" />
                          <span>{pickLang(language, { id: "Keluar", en: "Expense" })}</span>
                        </p>
                        <p className="amount mt-0.5 truncate text-xs font-semibold text-expense sm:text-[13px]">
                          {formatDemoIdr(-SHOWCASE_MONTHLY_EXPENSE_MINOR, { signed: true })}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2.5">
                    {SHOWCASE_ACCOUNTS.map((acc) => (
                      <div
                        key={acc.id}
                        className="relative flex min-w-0 flex-col justify-between overflow-hidden rounded-[22px] border landing-border-hairline bg-card p-3.5"
                      >
                        <WalletWaveMotif tone={acc.tone} className="w-[96px]" />
                        <div className="relative flex items-center justify-between gap-1">
                          <span
                            className="grid size-8 shrink-0 place-items-center rounded-xl landing-surface-soft"
                            style={{ color: `var(--${acc.tone})` }}
                          >
                            <AccountGlyph iconKey={acc.iconKey} size={15} />
                          </span>
                        </div>
                        <div className="relative mt-5 min-w-0">
                          <p className="truncate text-xs font-medium text-foreground">
                            {pickLang(language, acc.name)}
                          </p>
                          <p className="amount mt-0.5 truncate text-[14px] font-bold tracking-tight text-foreground sm:text-[15px]">
                            {formatDemoIdr(acc.balanceMinor)}
                          </p>
                          <p className="mt-0.5 truncate text-[10px] text-secondary">
                            {pickLang(language, acc.type)} · {pickLang(language, acc.status)}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Operational Row: Recent Transactions + Pending Drafts (right-padded on lg to clear companion phone) */}
                <div className="grid gap-3 md:grid-cols-[1.3fr_1fr] lg:pr-[168px]">
                  <div className="min-w-0 rounded-[22px] border landing-border-hairline bg-card p-4">
                    <div className="mb-2.5 flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-foreground">
                        {pickLang(language, {
                          id: "Transaksi Terakhir",
                          en: "Recent Transactions",
                        })}
                      </p>
                      <span className="text-[10px] font-medium text-secondary">
                        {pickLang(language, { id: "Tercatat", en: "Posted" })}
                      </span>
                    </div>
                    <ul className="divide-y">
                      {SHOWCASE_RECENT_TRANSACTIONS.map((tx) => (
                        <li
                          key={tx.id}
                          className="flex items-center justify-between gap-2.5 py-2.5 first:pt-0 last:pb-0"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-secondary">
                              <TransactionGlyph iconKey={tx.iconKey} size={14} />
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-xs font-medium text-foreground">
                                {pickLang(language, tx.title)}
                              </p>
                              <p className="truncate text-[10px] text-secondary">
                                {pickLang(language, tx.account)} · {pickLang(language, tx.time)}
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
                      ))}
                    </ul>
                  </div>

                  <div className="min-w-0 rounded-[22px] border landing-border-hairline landing-surface-soft p-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-foreground">
                        <FileClock
                          size={14}
                          className="shrink-0 text-[var(--warning)]"
                          aria-hidden="true"
                        />
                        <span className="truncate">
                          {pickLang(language, {
                            id: "Tinjau Draf (2)",
                            en: "Review Drafts (2)",
                          })}
                        </span>
                      </p>
                      <span className="shrink-0 rounded-full bg-card px-2 py-0.5 text-[10px] font-medium text-[var(--warning)]">
                        {pickLang(language, { id: "Draf", en: "Draft" })}
                      </span>
                    </div>
                    <p className="mt-1 text-[10px] leading-relaxed text-secondary">
                      {pickLang(language, {
                        id: "Belum memengaruhi saldo tercatat.",
                        en: "Not included in posted balance yet.",
                      })}
                    </p>
                    <div className="mt-2.5 space-y-2">
                      {SHOWCASE_PENDING_DRAFTS.map((draft, idx) => (
                        <m.div
                          key={draft.id}
                          animate={idx === 0 ? draftHighlightAnimate : undefined}
                          transition={
                            idx === 0 ? { duration: 1.8, delay: 0.55, ease: "easeInOut" } : undefined
                          }
                          className="flex items-center justify-between gap-2 rounded-xl border landing-border-hairline bg-card px-2.5 py-2"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-foreground">
                              {pickLang(language, draft.title)}
                            </p>
                            <p className="truncate text-[10px] text-secondary">
                              {pickLang(language, draft.source)}
                            </p>
                          </div>
                          <span className="amount shrink-0 text-[11px] font-semibold text-foreground">
                            {formatDemoIdr(draft.amountMinor)}
                          </span>
                        </m.div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </ShowcaseDesktopShell>
        </m.div>

        {/* Deliberate Overlapping Companion Mobile Preview (right bottom corner, clears account cards & all desktop metrics) */}
        <m.div
          initial={prefersReduced ? false : { opacity: 0.9, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.14, ease: [0.22, 1, 0.36, 1] }}
          style={prefersReduced ? undefined : { y: phoneY }}
          className="pointer-events-none hidden lg:block lg:absolute lg:bottom-0 lg:right-0 lg:z-20"
          aria-hidden="true"
        >
          <ShowcasePhoneShell widthClass="w-[206px] max-w-full shrink-0" compact>
            <div className="flex flex-col gap-2 p-2.5">
              <div className="flex items-center justify-between gap-1.5">
                <span className="flex items-center gap-1.5">
                  <DuitPlusMark size="sm" />
                  <span className="text-[10px] font-semibold text-foreground">DuitPlus</span>
                </span>
                <span className="rounded-full bg-muted px-1.5 py-0.5 text-[8px] font-medium text-secondary">
                  {pickLang(language, SHOWCASE_PERIOD_SHORT)}
                </span>
              </div>

              <div className="hero rounded-xl p-2">
                <p className="text-[8px] font-medium text-secondary">
                  {pickLang(language, { id: "Total Saldo", en: "Total Balance" })}
                </p>
                <p className="amount mt-0.5 text-[14px] font-bold tracking-tight text-foreground">
                  {formatDemoIdr(SHOWCASE_TOTAL_BALANCE_MINOR)}
                </p>
                <div className="mt-1.5 flex items-center justify-between text-[8px] font-semibold">
                  <span className="amount text-income">+9,5 jt</span>
                  <span className="amount text-expense">-5,15 jt</span>
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between rounded-lg border landing-border-hairline bg-card px-2 py-1 text-[9px]">
                  <span className="truncate font-medium text-foreground">
                    {pickLang(language, SHOWCASE_RECENT_TRANSACTIONS[0].title)}
                  </span>
                  <span className="amount shrink-0 font-semibold text-expense">-Rp28.000</span>
                </div>
                <div className="flex items-center justify-between rounded-lg border landing-border-hairline landing-surface-soft px-2 py-1 text-[9px]">
                  <span className="truncate font-medium text-foreground">Coffee House</span>
                  <span className="shrink-0 font-medium text-[var(--warning)]">
                    {pickLang(language, { id: "Draf", en: "Draft" })}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-around rounded-lg border landing-border-hairline bg-card py-1 text-secondary">
                <LayoutDashboard size={10} className="text-foreground" />
                <History size={10} />
                <span className="grid size-4 place-items-center rounded-full bg-primary text-onprimary">
                  <Plus size={9} />
                </span>
                <ChartNoAxesCombined size={10} />
                <WalletCards size={10} />
              </div>
            </div>
          </ShowcasePhoneShell>
        </m.div>
      </div>

      {/* Purpose-Built Mobile Hero Product Showcase (NOT a shrunken desktop dashboard) */}
      <div
        data-testid="hero-mobile-showcase"
        className="mt-8 flex w-full justify-center md:hidden"
      >
        <m.div
          initial={prefersReduced ? false : { opacity: 0.94, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        >
          <ShowcasePhoneShell widthClass="w-[288px] max-w-full shrink-0 min-[390px]:w-[304px]">
            <div className="flex flex-col gap-3 p-3.5">
              {/* Mobile app bar */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <DuitPlusMark size="sm" />
                  <span className="text-xs font-semibold tracking-tight text-foreground">
                    DuitPlus
                  </span>
                </div>
                <span className="rounded-full border landing-border-hairline landing-surface-soft px-2 py-0.5 text-[10px] font-medium text-secondary">
                  {pickLang(language, SHOWCASE_PERIOD_SHORT)}
                </span>
              </div>

              {/* Balance card */}
              <div className="hero rounded-[20px] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-medium text-secondary">
                    {pickLang(language, { id: "Total Saldo", en: "Total Balance" })}
                  </p>
                  <span className="text-[9px] font-medium text-secondary">
                    {pickLang(language, { id: "Data fiktif", en: "Fictional" })}
                  </span>
                </div>
                <p className="amount mt-0.5 text-[22px] font-bold tracking-tight text-foreground">
                  {formatDemoIdr(SHOWCASE_TOTAL_BALANCE_MINOR)}
                </p>
                <div className="mt-3 grid grid-cols-2 gap-1.5">
                  <div className="rounded-xl border landing-border-hairline bg-card px-2 py-1.5">
                    <p className="text-[9px] text-secondary">
                      {pickLang(language, { id: "Masuk", en: "Income" })}
                    </p>
                    <p className="amount text-[11px] font-semibold text-income">
                      {formatDemoIdr(SHOWCASE_MONTHLY_INCOME_MINOR, { signed: true })}
                    </p>
                  </div>
                  <div className="rounded-xl border landing-border-hairline bg-card px-2 py-1.5">
                    <p className="text-[9px] text-secondary">
                      {pickLang(language, { id: "Keluar", en: "Expense" })}
                    </p>
                    <p className="amount text-[11px] font-semibold text-expense">
                      {formatDemoIdr(-SHOWCASE_MONTHLY_EXPENSE_MINOR, { signed: true })}
                    </p>
                  </div>
                </div>
              </div>

              {/* Compact Account strip */}
              <div className="grid grid-cols-2 gap-2">
                {SHOWCASE_ACCOUNTS.slice(0, 2).map((acc) => (
                  <div
                    key={acc.id}
                    className="relative min-w-0 overflow-hidden rounded-2xl border landing-border-hairline bg-card p-2.5"
                  >
                    <WalletWaveMotif tone={acc.tone} className="w-[68px]" />
                    <p className="relative truncate text-[10px] font-medium text-secondary">
                      {pickLang(language, acc.name)}
                    </p>
                    <p className="amount relative mt-0.5 truncate text-xs font-bold text-foreground">
                      {formatDemoIdr(acc.balanceMinor)}
                    </p>
                  </div>
                ))}
              </div>

              {/* Pending draft pill */}
              <div className="flex items-center justify-between gap-2 rounded-2xl border landing-border-hairline landing-surface-soft px-3 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  <FileClock
                    size={14}
                    className="shrink-0 text-[var(--warning)]"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-[11px] font-semibold text-foreground">
                      {pickLang(language, { id: "Tinjau Draf (2)", en: "Review Drafts (2)" })}
                    </p>
                    <p className="truncate text-[9px] text-secondary">
                      Coffee House · Rp60.000
                    </p>
                  </div>
                </div>
                <span className="shrink-0 rounded-full bg-card px-2 py-0.5 text-[9px] font-semibold text-[var(--warning)]">
                  {pickLang(language, { id: "Draf", en: "Draft" })}
                </span>
              </div>

              {/* Recent transactions */}
              <div className="rounded-2xl border landing-border-hairline bg-card px-3 py-2">
                <p className="mb-1.5 text-[10px] font-semibold text-foreground">
                  {pickLang(language, { id: "Transaksi Terakhir", en: "Recent Transactions" })}
                </p>
                <div className="divide-y">
                  {SHOWCASE_RECENT_TRANSACTIONS.slice(0, 2).map((tx) => (
                    <div
                      key={tx.id}
                      className="flex items-center justify-between gap-2 py-1.5 first:pt-0 last:pb-0"
                    >
                      <span className="truncate text-[11px] font-medium text-foreground">
                        {pickLang(language, tx.title)}
                      </span>
                      <span className="amount shrink-0 text-[11px] font-semibold text-expense">
                        {formatDemoIdr(-tx.amountMinor, { signed: true })}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Mobile bottom navigation bar */}
              <div
                className="flex items-center justify-around rounded-2xl border landing-border-hairline bg-card py-2 text-secondary"
                aria-hidden="true"
              >
                <LayoutDashboard size={14} className="text-foreground" />
                <History size={14} />
                <span className="grid size-6 place-items-center rounded-full bg-primary text-onprimary">
                  <Plus size={12} />
                </span>
                <ChartNoAxesCombined size={14} />
                <WalletCards size={14} />
              </div>
            </div>
          </ShowcasePhoneShell>
        </m.div>
      </div>
    </div>
  );
}
