"use client";

import React from "react";
import {
  ArrowLeftRight,
  ChartNoAxesCombined,
  Coffee,
  CreditCard,
  FileClock,
  History,
  Landmark,
  LayoutDashboard,
  PiggyBank,
  Plus,
  ShoppingBag,
  WalletCards,
} from "lucide-react";
import { useApp } from "@/components/Providers";
import { formatDemoIdr, pickLang } from "@/lib/landing/demo-data";
import { SectionContainer } from "@/components/landing/shared/SectionContainer";
import { SectionHeading } from "@/components/landing/shared/SectionHeading";
import { MotionReveal } from "@/components/landing/shared/MotionReveal";
import { DuitPlusMark } from "@/components/landing/LandingNavbar";
import {
  SHOWCASE_ACCOUNTS,
  SHOWCASE_MONTHLY_EXPENSE_MINOR,
  SHOWCASE_MONTHLY_INCOME_MINOR,
  SHOWCASE_NET_CASHFLOW_MINOR,
  SHOWCASE_PENDING_DRAFTS,
  SHOWCASE_PERIOD_SHORT,
  SHOWCASE_RECENT_TRANSACTIONS,
  SHOWCASE_REPORT_SERIES,
  SHOWCASE_TOP_CATEGORIES,
  SHOWCASE_TOTAL_BALANCE_MINOR,
} from "@/components/landing/showcase/showcase-data";
import {
  ShowcaseDesktopShell,
  ShowcasePhoneShell,
  ShowcaseTabletShell,
  WalletWaveMotif,
} from "@/components/landing/showcase/ShowcaseDeviceShells";

function AccountIcon({ iconKey }: { iconKey: "bank" | "savings" | "card" }) {
  if (iconKey === "savings") return <PiggyBank size={14} aria-hidden="true" />;
  if (iconKey === "card") return <CreditCard size={14} aria-hidden="true" />;
  return <Landmark size={14} aria-hidden="true" />;
}

function TxIcon({ iconKey }: { iconKey: "coffee" | "groceries" | "transfer" }) {
  if (iconKey === "transfer") return <ArrowLeftRight size={13} aria-hidden="true" />;
  if (iconKey === "groceries") return <ShoppingBag size={13} aria-hidden="true" />;
  return <Coffee size={13} aria-hidden="true" />;
}

function TabletReportsContent({ language }: { language: "id" | "en" }) {
  const maxVal = Math.max(
    ...SHOWCASE_REPORT_SERIES.map((p) => Math.max(p.incomeMinor, p.expenseMinor))
  );

  return (
    <div className="space-y-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10px] font-medium text-secondary">
            {pickLang(language, { id: "Laporan · Tablet", en: "Reports · Tablet" })}
          </p>
          <p className="truncate text-sm font-semibold tracking-tight text-foreground">
            {pickLang(language, { id: "Arus Kas 6 Bulan", en: "6-Month Cash Flow" })}
          </p>
        </div>
        <span className="shrink-0 rounded-full border landing-border-hairline landing-surface-soft px-2 py-0.5 text-[10px] font-medium text-secondary">
          {pickLang(language, SHOWCASE_PERIOD_SHORT)}
        </span>
      </div>

      {/* 6-month dual bar chart */}
      <div className="rounded-2xl border landing-border-hairline landing-surface-soft p-3">
        <div className="flex h-[104px] items-end justify-between gap-2">
          {SHOWCASE_REPORT_SERIES.map((point) => {
            const incPct = Math.max(14, Math.round((point.incomeMinor / maxVal) * 100));
            const expPct = Math.max(12, Math.round((point.expenseMinor / maxVal) * 100));
            return (
              <div key={point.month.en} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                <div className="flex h-full w-full items-end justify-center gap-1">
                  <span
                    className="w-2 rounded-t-[4px] bg-foreground"
                    style={{ height: `${incPct}%` }}
                  />
                  <span
                    className="w-2 rounded-t-[4px]"
                    style={{
                      height: `${expPct}%`,
                      backgroundColor: "color-mix(in srgb, var(--foreground) 34%, var(--background))",
                    }}
                  />
                </div>
                <span className="text-[9px] font-medium text-secondary">
                  {pickLang(language, point.month)}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Top expense categories */}
      <div className="space-y-2 rounded-2xl border landing-border-hairline bg-card p-3">
        <div className="flex items-center justify-between text-[10px]">
          <span className="font-semibold text-foreground">
            {pickLang(language, { id: "Kategori Teratas", en: "Top Categories" })}
          </span>
          <span className="amount font-semibold text-expense">
            {formatDemoIdr(SHOWCASE_MONTHLY_EXPENSE_MINOR)}
          </span>
        </div>
        <div className="space-y-1.5">
          {SHOWCASE_TOP_CATEGORIES.slice(0, 3).map((cat) => (
            <div key={cat.id} className="space-y-1">
              <div className="flex items-center justify-between text-[10px]">
                <span className="truncate text-foreground">{pickLang(language, cat.name)}</span>
                <span className="amount shrink-0 text-secondary">{cat.share}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${cat.share}%`, backgroundColor: cat.color }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function PhoneHistoryDraftsContent({ language }: { language: "id" | "en" }) {
  return (
    <div className="flex flex-col gap-2.5 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5">
          <DuitPlusMark size="sm" />
          <span className="text-[11px] font-semibold text-foreground">
            {pickLang(language, { id: "Riwayat & Draf", en: "History & Drafts" })}
          </span>
        </span>
        <span className="text-[9px] font-medium text-secondary">Mobile</span>
      </div>

      {/* Pending drafts block */}
      <div className="rounded-2xl border landing-border-hairline landing-surface-soft p-2.5">
        <div className="mb-1.5 flex items-center justify-between gap-1.5">
          <span className="flex items-center gap-1 text-[10px] font-semibold text-foreground">
            <FileClock size={12} className="text-[var(--warning)]" aria-hidden="true" />
            <span>
              {pickLang(language, { id: "Draf Menunggu (2)", en: "Pending Drafts (2)" })}
            </span>
          </span>
        </div>
        <div className="space-y-1.5">
          {SHOWCASE_PENDING_DRAFTS.map((draft) => (
            <div
              key={draft.id}
              className="flex items-center justify-between gap-2 rounded-xl border landing-border-hairline bg-card px-2 py-1.5"
            >
              <div className="min-w-0">
                <p className="truncate text-[10px] font-medium text-foreground">
                  {pickLang(language, draft.title)}
                </p>
                <p className="truncate text-[9px] text-secondary">
                  {pickLang(language, draft.source)}
                </p>
              </div>
              <span className="amount shrink-0 text-[10px] font-semibold text-[var(--warning)]">
                {formatDemoIdr(draft.amountMinor)}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Recent posted rows */}
      <div className="rounded-2xl border landing-border-hairline bg-card p-2.5">
        <p className="mb-1.5 text-[10px] font-semibold text-foreground">
          {pickLang(language, { id: "Tercatat", en: "Posted" })}
        </p>
        <div className="divide-y">
          {[SHOWCASE_RECENT_TRANSACTIONS[0], SHOWCASE_RECENT_TRANSACTIONS[2]].map((tx) => (
            <div
              key={tx.id}
              className="flex items-center justify-between gap-2 py-1.5 first:pt-0 last:pb-0"
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-muted text-secondary">
                  <TxIcon iconKey={tx.iconKey} />
                </span>
                <p className="truncate text-[10px] font-medium text-foreground">
                  {pickLang(language, tx.title)}
                </p>
              </div>
              <span
                className={`amount shrink-0 text-[10px] font-semibold ${
                  tx.type === "transfer" ? "text-foreground" : "text-expense"
                }`}
              >
                {tx.type === "transfer"
                  ? formatDemoIdr(tx.amountMinor)
                  : formatDemoIdr(-tx.amountMinor, { signed: true })}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Mobile Bottom Nav */}
      <div
        className="flex items-center justify-around rounded-2xl border landing-border-hairline bg-card py-2 text-secondary"
        aria-hidden="true"
      >
        <LayoutDashboard size={13} />
        <History size={13} className="text-foreground" />
        <span className="grid size-5 place-items-center rounded-full bg-primary text-onprimary">
          <Plus size={11} />
        </span>
        <ChartNoAxesCombined size={13} />
        <WalletCards size={13} />
      </div>
    </div>
  );
}

export function MultiDeviceSection() {
  const { language } = useApp();

  return (
    <SectionContainer id="perangkat" labelledBy="multidevice-heading">
      <MotionReveal>
        <SectionHeading
          id="multidevice-heading"
          eyebrow={pickLang(language, {
            id: "Aplikasi Web Responsif",
            en: "Responsive Web App",
          })}
          title={pickLang(language, {
            id: "Keuanganmu, di mana pun kamu berada.",
            en: "Your finances, wherever you are.",
          })}
          description={pickLang(language, {
            id: "Catat dari ponsel, tinjau transaksi, dan pahami keuanganmu melalui desktop atau tablet.",
            en: "Record from your phone, review transactions, and understand your finances on desktop or tablet.",
          })}
        />
      </MotionReveal>

      {/* Desktop Layered 3-Device Ecosystem Stage — every device's headline KPIs & charts stay 100% readable */}
      <div
        data-testid="multidevice-desktop-stage"
        className="relative mx-auto mt-12 hidden min-h-[668px] w-full max-w-[1080px] lg:block"
      >
        {/* Background Layer: Desktop Accounts & Cash Flow */}
        <MotionReveal delay={0.05} className="relative z-10 w-[82%]">
          <ShowcaseDesktopShell
            url="duitplus.my.id/accounts"
            badgeLabel={pickLang(language, { id: "Akun & Arus Kas", en: "Accounts & Cash Flow" })}
          >
            <div className="space-y-3.5 p-5 pb-16">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <DuitPlusMark size="sm" />
                  <div>
                    <p className="text-sm font-semibold tracking-tight text-foreground">
                      {pickLang(language, { id: "Akun & Arus Kas", en: "Accounts & Cash Flow" })}
                    </p>
                    <p className="text-[11px] text-secondary">
                      {pickLang(language, SHOWCASE_PERIOD_SHORT)} · IDR
                    </p>
                  </div>
                </div>
                <span className="rounded-full border landing-border-hairline landing-surface-soft px-2.5 py-1 text-[10px] font-medium text-secondary">
                  {pickLang(language, { id: "3 Akun Aktif", en: "3 Active Accounts" })}
                </span>
              </div>

              {/* KPI Pair */}
              <div className="grid grid-cols-2 gap-3">
                <div className="hero rounded-[20px] p-4">
                  <p className="text-[11px] font-medium text-secondary">
                    {pickLang(language, { id: "Total Saldo", en: "Total Balance" })}
                  </p>
                  <p className="amount mt-0.5 text-2xl font-bold tracking-tight text-foreground">
                    {formatDemoIdr(SHOWCASE_TOTAL_BALANCE_MINOR)}
                  </p>
                  <p className="mt-1 text-[10px] text-secondary">
                    {pickLang(language, {
                      id: "Draf belum dihitung",
                      en: "Drafts excluded",
                    })}
                  </p>
                </div>
                <div className="rounded-[20px] border landing-border-hairline landing-surface-soft p-4">
                  <p className="text-[11px] font-medium text-secondary">
                    {pickLang(language, { id: "Arus Kas Bersih", en: "Net Cash Flow" })}
                  </p>
                  <p className="amount mt-0.5 text-2xl font-bold tracking-tight text-income">
                    {formatDemoIdr(SHOWCASE_NET_CASHFLOW_MINOR, { signed: true })}
                  </p>
                  <p className="mt-1 text-[10px] text-secondary">
                    {formatDemoIdr(SHOWCASE_MONTHLY_INCOME_MINOR)} −{" "}
                    {formatDemoIdr(SHOWCASE_MONTHLY_EXPENSE_MINOR)}
                  </p>
                </div>
              </div>

              {/* Account Cards */}
              <div className="grid grid-cols-3 gap-2.5">
                {SHOWCASE_ACCOUNTS.map((acc) => (
                  <div
                    key={acc.id}
                    className="relative min-w-0 overflow-hidden rounded-[18px] border landing-border-hairline bg-card p-3"
                  >
                    <WalletWaveMotif tone={acc.tone} className="w-[84px]" />
                    <span
                      className="relative grid size-7 place-items-center rounded-lg landing-surface-soft"
                      style={{ color: `var(--${acc.tone})` }}
                    >
                      <AccountIcon iconKey={acc.iconKey} />
                    </span>
                    <p className="relative mt-2.5 truncate text-[11px] font-medium text-foreground">
                      {pickLang(language, acc.name)}
                    </p>
                    <p className="amount relative mt-0.5 truncate text-sm font-bold text-foreground">
                      {formatDemoIdr(acc.balanceMinor)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </ShowcaseDesktopShell>
        </MotionReveal>

        {/* Middle Layer: Tablet Financial Insights / Reports — positioned clearly below Desktop accounts & left of Phone */}
        <MotionReveal
          delay={0.14}
          className="absolute bottom-0 right-[254px] z-20"
        >
          <ShowcaseTabletShell widthClass="w-[344px] xl:w-[356px] max-w-full shrink-0">
            <TabletReportsContent language={language} />
          </ShowcaseTabletShell>
        </MotionReveal>

        {/* Foreground Layer: Smartphone History & Drafts — clear of Tablet chart & Desktop KPIs */}
        <MotionReveal
          delay={0.22}
          className="absolute bottom-0 right-0 z-30"
        >
          <ShowcasePhoneShell widthClass="w-[234px] max-w-full shrink-0">
            <PhoneHistoryDraftsContent language={language} />
          </ShowcasePhoneShell>
        </MotionReveal>
      </div>

      {/* Mobile & Tablet Purpose-Built Responsive Stage */}
      <div
        data-testid="multidevice-mobile-stage"
        className="mt-10 lg:hidden"
      >
        <div className="grid gap-7 sm:grid-cols-2 sm:items-start">
          <MotionReveal delay={0.05} className="flex w-full justify-center">
            <ShowcasePhoneShell widthClass="w-[288px] max-w-full shrink-0 min-[390px]:w-[304px]">
              <PhoneHistoryDraftsContent language={language} />
            </ShowcasePhoneShell>
          </MotionReveal>

          <MotionReveal delay={0.12} className="flex w-full justify-center">
            <ShowcaseTabletShell widthClass="w-full max-w-[348px] shrink-0">
              <TabletReportsContent language={language} />
            </ShowcaseTabletShell>
          </MotionReveal>
        </div>

        <p className="mt-6 text-center text-xs font-medium text-secondary">
          {pickLang(language, {
            id: "Tampilan Desktop, Tablet, dan Mobile Web terhubung dalam satu buku kas.",
            en: "Desktop, Tablet, and Mobile Web views synced to one ledger.",
          })}
        </p>
      </div>
    </SectionContainer>
  );
}
