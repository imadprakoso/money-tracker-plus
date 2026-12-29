"use client";

import React from "react";
import {
  ArrowLeftRight,
  Camera,
  CheckCircle2,
  Coffee,
  CreditCard,
  FileClock,
  Landmark,
  PiggyBank,
  ReceiptText,
  ShoppingBag,
  Sparkles,
  WalletCards,
} from "lucide-react";
import { useApp } from "@/components/Providers";
import {
  INSIGHTS_CATEGORIES,
  formatDemoIdr,
  pickLang,
} from "@/lib/landing/demo-data";
import { SectionContainer } from "@/components/landing/shared/SectionContainer";
import { SectionHeading } from "@/components/landing/shared/SectionHeading";
import { MotionReveal } from "@/components/landing/shared/MotionReveal";
import { WalletWaveMotif } from "@/components/landing/showcase/ShowcaseDeviceShells";

export function FeatureBentoGrid() {
  const { language } = useApp();

  return (
    <SectionContainer id="fitur" labelledBy="features-heading">
      <MotionReveal>
        <SectionHeading
          id="features-heading"
          eyebrow={pickLang(language, { id: "Fitur Utama", en: "Core Features" })}
          title={pickLang(language, {
            id: "Dirancang untuk kejelasan finansial.",
            en: "Designed for financial clarity.",
          })}
          description={pickLang(language, {
            id: "Semua fitur inti yang benar-benar ada di DuitPlus — rapi, terkendali, dan mudah digunakan setiap hari.",
            en: "Every core capability built into DuitPlus — calm, controlled, and effortless to use every day.",
          })}
        />
      </MotionReveal>

      {/* Editorial asymmetric 12-column bento composition */}
      <div className="mt-8 grid grid-cols-1 gap-4 sm:mt-10 md:grid-cols-2 lg:grid-cols-12">
        {/* 1. Multi-account Management (7 cols — hero bento tile) */}
        <MotionReveal delay={0.02} className="md:col-span-2 lg:col-span-7">
          <article className="landing-card landing-card-interactive flex h-full flex-col justify-between gap-6 p-6 sm:p-7">
            <div className="space-y-1.5">
              <h3 className="text-[20px] font-semibold tracking-[-0.02em] text-foreground sm:text-[22px]">
                {pickLang(language, {
                  id: "Semua akun. Satu pandangan.",
                  en: "Every account. One view.",
                })}
              </h3>
              <p className="max-w-lg text-sm leading-relaxed text-secondary sm:text-[15px]">
                {pickLang(language, {
                  id: "Pantau rekening bank, tabungan, hingga kartu kredit secara bersamaan dalam satu buku mata uang.",
                  en: "Track bank accounts, savings, and credit cards side by side in one currency book.",
                })}
              </p>
            </div>

            <div className="rounded-[20px] landing-surface-soft p-4">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-[11px] font-medium text-secondary">
                  {pickLang(language, { id: "Total Saldo Aktif", en: "Total Active Balance" })}
                </p>
                <span className="text-[10px] font-medium text-secondary">
                  {pickLang(language, { id: "Data fiktif · IDR", en: "Fictional · IDR" })}
                </span>
              </div>
              <p className="amount mt-0.5 text-2xl font-bold tracking-tight text-foreground sm:text-[26px]">
                Rp18.450.000
              </p>
              <div className="mt-3.5 grid grid-cols-3 gap-2">
                {[
                  { icon: Landmark, label: "Bank", val: "Rp12,85 jt", tone: "azure" as const },
                  { icon: PiggyBank, label: pickLang(language, { id: "Tabungan", en: "Savings" }), val: "Rp7,4 jt", tone: "pine" as const },
                  { icon: CreditCard, label: pickLang(language, { id: "Kredit", en: "Credit" }), val: "-Rp1,8 jt", tone: "iris" as const },
                ].map(({ icon: Icon, label, val, tone }) => (
                  <div
                    key={label}
                    className="relative min-w-0 overflow-hidden rounded-2xl bg-card p-3"
                  >
                    <WalletWaveMotif tone={tone} className="w-[70px]" />
                    <Icon
                      size={14}
                      className="relative"
                      style={{ color: `var(--${tone})` }}
                      aria-hidden="true"
                    />
                    <p className="relative mt-2 truncate text-[11px] text-secondary">{label}</p>
                    <p className="amount relative truncate text-xs font-semibold text-foreground sm:text-[13px]">
                      {val}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </article>
        </MotionReveal>

        {/* 2. AI Receipt Scan (5 cols — graphite contrast accent) */}
        <MotionReveal delay={0.05} className="md:col-span-1 lg:col-span-5">
          <article className="landing-card landing-card-interactive flex h-full flex-col justify-between gap-6 p-6 sm:p-7">
            <div className="space-y-1.5">
              <h3 className="text-[20px] font-semibold tracking-[-0.02em] text-foreground sm:text-[22px]">
                {pickLang(language, {
                  id: "Foto struk. Catat lebih mudah.",
                  en: "Snap a receipt. Log faster.",
                })}
              </h3>
              <p className="text-sm leading-relaxed text-secondary sm:text-[15px]">
                {pickLang(language, {
                  id: "Ekstrak nominal dan saran kategori dari foto struk ke draf yang siap Anda periksa.",
                  en: "Extract totals and suggested categories from receipt photos into a draft ready to review.",
                })}
              </p>
            </div>

            <div className="space-y-2.5 rounded-[20px] landing-surface-soft p-4">
              <div className="flex items-center justify-between gap-3 rounded-2xl bg-card p-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-foreground">
                    <ReceiptText size={18} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-foreground">Coffee House</p>
                    <p className="truncate text-[11px] text-secondary">
                      {pickLang(language, {
                        id: "Makanan & Minuman",
                        en: "Food & Drinks",
                      })}
                    </p>
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <p className="amount text-sm font-semibold text-foreground">Rp60.000</p>
                  <span className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-[var(--warning)]">
                    <FileClock size={10} aria-hidden="true" />
                    {pickLang(language, { id: "Draf", en: "Draft" })}
                  </span>
                </div>
              </div>
              <p className="px-1 text-[11px] text-secondary">
                {pickLang(language, {
                  id: "Saran AI dapat diedit sebelum diposting ke saldo.",
                  en: "AI suggestions stay editable before posting to balances.",
                })}
              </p>
            </div>
          </article>
        </MotionReveal>

        {/* 3. Apple Shortcuts (4 cols — compact) */}
        <MotionReveal delay={0.08} className="md:col-span-1 lg:col-span-4">
          <article className="landing-card landing-card-interactive flex h-full flex-col justify-between gap-5 p-6">
            <div className="space-y-1.5">
              <h3 className="text-[20px] font-semibold tracking-[-0.02em] text-foreground">
                {pickLang(language, {
                  id: "Catat tanpa membuka aplikasi.",
                  en: "Log without opening the app.",
                })}
              </h3>
              <p className="text-sm leading-relaxed text-secondary">
                {pickLang(language, {
                  id: "Akses menu pencatatan cepat langsung lewat Apple Shortcuts.",
                  en: "Reach quick entry menus right from Apple Shortcuts.",
                })}
              </p>
            </div>
            <div className="space-y-1.5 rounded-[20px] landing-surface-soft p-3">
              {[
                { id: "Pengeluaran", en: "Expense", icon: WalletCards },
                { id: "Pemasukan", en: "Income", icon: Sparkles },
                { id: "Transfer", en: "Transfer", icon: ArrowLeftRight },
                { id: "Scan Struk", en: "Scan Receipt", icon: Camera },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.en}
                    className="flex items-center justify-between rounded-xl bg-card px-3 py-2 text-xs font-medium text-foreground"
                  >
                    <span>{pickLang(language, item)}</span>
                    <Icon size={14} className="text-secondary" aria-hidden="true" />
                  </div>
                );
              })}
            </div>
          </article>
        </MotionReveal>

        {/* 4. Financial Insights (8 cols — compact category-spending overview, no duplicate 6-month chart) */}
        <MotionReveal delay={0.1} className="md:col-span-2 lg:col-span-8">
          <article className="landing-card landing-card-interactive flex h-full flex-col justify-between gap-5 p-6 sm:p-7">
            <div className="max-w-xl space-y-1.5">
              <h3 className="text-[20px] font-semibold tracking-[-0.02em] text-foreground sm:text-[22px]">
                {pickLang(language, {
                  id: "Pahami ke mana uangmu pergi.",
                  en: "Understand where your money goes.",
                })}
              </h3>
              <p className="text-sm leading-relaxed text-secondary sm:text-[15px]">
                {pickLang(language, {
                  id: "Kenali kategori pengeluaran terbesar dalam satu pandangan.",
                  en: "Spot your top spending categories at a glance.",
                })}
              </p>
            </div>

            <div className="w-full rounded-[20px] landing-surface-soft p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-medium text-secondary">
                    {pickLang(language, {
                      id: "Pengeluaran Bulanan",
                      en: "Monthly Expense",
                    })}
                  </p>
                  <p className="amount mt-0.5 text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                    Rp5.150.000
                  </p>
                </div>
                <span className="rounded-full bg-card px-2.5 py-1 text-[11px] font-medium text-secondary">
                  {pickLang(language, {
                    id: "Desember 2026",
                    en: "December 2026",
                  })}
                </span>
              </div>

              {/* Compact proportional category composition bar */}
              <div
                aria-hidden="true"
                className="mt-3.5 flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-card"
              >
                {INSIGHTS_CATEGORIES.map((cat) => (
                  <div
                    key={cat.name.en}
                    className="h-full"
                    style={{
                      width: `${cat.share}%`,
                      backgroundColor: cat.color,
                    }}
                  />
                ))}
              </div>

              {/* Top 4 categories in a compact 2-column grid */}
              <div className="mt-4 grid grid-cols-1 gap-x-5 gap-y-2.5 sm:grid-cols-2">
                {INSIGHTS_CATEGORIES.slice(0, 4).map((cat) => (
                  <div key={cat.name.en} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium text-foreground">
                        {pickLang(language, cat.name)}
                      </span>
                      <span className="amount shrink-0 text-secondary">
                        {formatDemoIdr(cat.amountMinor)} · {cat.share}%
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-card">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${cat.share}%`, backgroundColor: cat.color }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              {/* Remaining category summary so full Rp5.150.000 / 100% is represented */}
              <div className="mt-3 flex items-center justify-between border-t landing-border-hairline pt-2.5 text-[11px] text-secondary">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="size-2 rounded-full"
                    style={{ backgroundColor: INSIGHTS_CATEGORIES[4].color }}
                    aria-hidden="true"
                  />
                  <span>{pickLang(language, INSIGHTS_CATEGORIES[4].name)}</span>
                </span>
                <span className="amount">
                  {formatDemoIdr(INSIGHTS_CATEGORIES[4].amountMinor)} ({INSIGHTS_CATEGORIES[4].share}%)
                </span>
              </div>
            </div>
          </article>
        </MotionReveal>

        {/* 5. Review & Control (5 cols) */}
        <MotionReveal delay={0.12} className="md:col-span-1 lg:col-span-5">
          <article className="landing-card landing-card-interactive flex h-full flex-col justify-between gap-6 p-6 sm:p-7">
            <div className="space-y-1.5">
              <h3 className="text-[20px] font-semibold tracking-[-0.02em] text-foreground sm:text-[22px]">
                {pickLang(language, {
                  id: "Kamu tetap memegang kendali.",
                  en: "You stay in full control.",
                })}
              </h3>
              <p className="text-sm leading-relaxed text-secondary sm:text-[15px]">
                {pickLang(language, {
                  id: "Draf menunggu tinjauan tidak pernah mengubah saldo sebelum Anda mempostingnya.",
                  en: "Pending drafts never change balances until you review and post them.",
                })}
              </p>
            </div>
            <div className="grid grid-cols-3 gap-2 rounded-[20px] landing-surface-soft p-3">
              {[
                { icon: FileClock, label: { id: "Draf", en: "Draft" }, tone: "text-[var(--warning)]" },
                { icon: Sparkles, label: { id: "Tinjau", en: "Review" }, tone: "text-foreground" },
                { icon: CheckCircle2, label: { id: "Tercatat", en: "Posted" }, tone: "text-income" },
              ].map(({ icon: Icon, label, tone }) => (
                <div
                  key={label.en}
                  className="flex flex-col items-center gap-1.5 rounded-2xl bg-card px-2 py-3 text-center"
                >
                  <Icon size={16} className={tone} aria-hidden="true" />
                  <span className="text-xs font-medium text-foreground">
                    {pickLang(language, label)}
                  </span>
                </div>
              ))}
            </div>
          </article>
        </MotionReveal>

        {/* 6. Transaction History (7 cols) */}
        <MotionReveal delay={0.14} className="md:col-span-1 lg:col-span-7">
          <article className="landing-card landing-card-interactive flex h-full flex-col justify-between gap-6 p-6 sm:p-7">
            <div className="space-y-1.5">
              <h3 className="text-[20px] font-semibold tracking-[-0.02em] text-foreground sm:text-[22px]">
                {pickLang(language, {
                  id: "Setiap transaksi, lebih mudah ditelusuri.",
                  en: "Every transaction, easy to trace.",
                })}
              </h3>
              <p className="text-sm leading-relaxed text-secondary sm:text-[15px]">
                {pickLang(language, {
                  id: "Riwayat transaksi rapi dengan info akun, kategori, koreksi, dan pemisahan entri batal.",
                  en: "Clean transaction history with account, category, edit history, and separated voided entries.",
                })}
              </p>
            </div>
            <ul className="divide-y rounded-[20px] landing-surface-soft px-4 py-1">
              {[
                {
                  icon: Coffee,
                  title: { id: "Kopi pagi", en: "Morning coffee" },
                  acc: "BCA Demo · 08.15 WIB",
                  amount: "-Rp28.000",
                  tone: "text-expense",
                },
                {
                  icon: ShoppingBag,
                  title: { id: "Belanja mingguan", en: "Weekly groceries" },
                  acc: "Kartu Kredit Demo",
                  amount: "-Rp425.000",
                  tone: "text-expense",
                },
                {
                  icon: ArrowLeftRight,
                  title: { id: "Transfer tabungan", en: "Savings transfer" },
                  acc: "BCA Demo → Tabungan Demo",
                  amount: "Rp1.500.000",
                  tone: "text-foreground",
                },
              ].map(({ icon: Icon, title, acc, amount, tone }) => (
                <li key={title.en} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-card text-secondary">
                      <Icon size={14} aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-medium text-foreground">
                        {pickLang(language, title)}
                      </p>
                      <p className="truncate text-[11px] text-secondary">{acc}</p>
                    </div>
                  </div>
                  <span className={`amount shrink-0 text-[13px] font-semibold ${tone}`}>
                    {amount}
                  </span>
                </li>
              ))}
            </ul>
          </article>
        </MotionReveal>
      </div>
    </SectionContainer>
  );
}
