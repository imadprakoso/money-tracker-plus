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
import { pickLang } from "@/lib/landing/demo-data";
import { SectionContainer } from "@/components/landing/shared/SectionContainer";
import { SectionHeading } from "@/components/landing/shared/SectionHeading";
import { MotionReveal } from "@/components/landing/shared/MotionReveal";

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
            id: "Semua fitur inti yang benar-benar ada di DuitPlus — rapi, terkendali, dan bebas kerumitan.",
            en: "Every core capability built into DuitPlus — calm, controlled, and effortless to navigate.",
          })}
        />
      </MotionReveal>

      <div className="mt-12 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-6">
        {/* 1. Multi-account Management */}
        <MotionReveal delay={0.02} className="md:col-span-1 lg:col-span-3">
          <article className="panel flex h-full flex-col justify-between gap-6 p-6 sm:p-7">
            <div className="space-y-2">
              <h3 className="text-xl font-semibold tracking-tight text-foreground">
                {pickLang(language, {
                  id: "Semua akun. Satu pandangan.",
                  en: "Every account. One view.",
                })}
              </h3>
              <p className="text-sm leading-relaxed text-secondary">
                {pickLang(language, {
                  id: "Pantau rekening bank, tabungan, hingga kartu kredit secara bersamaan dalam satu buku mata uang.",
                  en: "Track bank accounts, savings, and credit cards side by side in a unified currency book.",
                })}
              </p>
            </div>
            <div className="rounded-[20px] border landing-border-hairline landing-surface-soft p-4">
              <p className="text-[11px] font-medium text-secondary">
                {pickLang(language, { id: "Total Saldo Aktif", en: "Total Active Balance" })}
              </p>
              <p className="amount mt-0.5 text-2xl font-bold text-foreground">Rp18.450.000</p>
              <div className="mt-3.5 grid grid-cols-3 gap-2">
                {[
                  { icon: Landmark, label: "Bank", val: "Rp12,8 jt" },
                  { icon: PiggyBank, label: pickLang(language, { id: "Tabungan", en: "Savings" }), val: "Rp7,4 jt" },
                  { icon: CreditCard, label: pickLang(language, { id: "Kredit", en: "Credit" }), val: "-Rp1,8 jt" },
                ].map(({ icon: Icon, label, val }) => (
                  <div key={label} className="rounded-xl border landing-border-hairline bg-card p-2.5">
                    <Icon size={14} className="text-secondary" aria-hidden="true" />
                    <p className="mt-1.5 truncate text-[11px] text-secondary">{label}</p>
                    <p className="amount truncate text-xs font-semibold text-foreground">{val}</p>
                  </div>
                ))}
              </div>
            </div>
          </article>
        </MotionReveal>

        {/* 2. AI Receipt Scan */}
        <MotionReveal delay={0.06} className="md:col-span-1 lg:col-span-3">
          <article className="panel flex h-full flex-col justify-between gap-6 p-6 sm:p-7">
            <div className="space-y-2">
              <h3 className="text-xl font-semibold tracking-tight text-foreground">
                {pickLang(language, {
                  id: "Foto struk. Catat lebih mudah.",
                  en: "Snap a receipt. Log faster.",
                })}
              </h3>
              <p className="text-sm leading-relaxed text-secondary">
                {pickLang(language, {
                  id: "Ekstrak nominal dan saran kategori dari struk belanja sebagai draf yang siap ditinjau.",
                  en: "Extract totals and suggested categories from receipts into a draft ready for review.",
                })}
              </p>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-[20px] border landing-border-hairline landing-surface-soft p-4">
              <div className="flex min-w-0 items-center gap-3">
                <span className="grid size-11 shrink-0 place-items-center rounded-2xl border landing-border-hairline bg-card text-foreground">
                  <ReceiptText size={20} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground">Coffee House</p>
                  <p className="truncate text-xs text-secondary">
                    {pickLang(language, {
                      id: "Makanan & Minuman · Saran AI",
                      en: "Food & Drinks · AI suggestion",
                    })}
                  </p>
                </div>
              </div>
              <div className="shrink-0 text-right">
                <p className="amount text-sm font-semibold text-foreground">Rp60.000</p>
                <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-card px-2 py-0.5 text-[10px] font-medium text-[var(--warning)]">
                  <FileClock size={11} aria-hidden="true" />
                  {pickLang(language, { id: "Draf", en: "Draft" })}
                </span>
              </div>
            </div>
          </article>
        </MotionReveal>

        {/* 3. Apple Shortcuts */}
        <MotionReveal delay={0.1} className="md:col-span-1 lg:col-span-2">
          <article className="panel flex h-full flex-col justify-between gap-5 p-6">
            <div className="space-y-2">
              <h3 className="text-xl font-semibold tracking-tight text-foreground">
                {pickLang(language, {
                  id: "Catat tanpa membuka aplikasi.",
                  en: "Log without opening the app.",
                })}
              </h3>
              <p className="text-sm leading-relaxed text-secondary">
                {pickLang(language, {
                  id: "Menu cepat langsung dari Apple Shortcuts di perangkat Apple.",
                  en: "Quick entry menus right inside Apple Shortcuts on Apple devices.",
                })}
              </p>
            </div>
            <div className="space-y-1.5 rounded-[20px] border landing-border-hairline landing-surface-soft p-3">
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
                    className="flex items-center justify-between rounded-xl border landing-border-hairline bg-card px-3 py-2 text-xs font-medium text-foreground"
                  >
                    <span>{pickLang(language, item)}</span>
                    <Icon size={14} className="text-secondary" aria-hidden="true" />
                  </div>
                );
              })}
            </div>
          </article>
        </MotionReveal>

        {/* 4. Financial Insights */}
        <MotionReveal delay={0.14} className="md:col-span-1 lg:col-span-4">
          <article className="panel flex h-full flex-col justify-between gap-6 p-6 sm:p-7">
            <div className="space-y-2">
              <h3 className="text-xl font-semibold tracking-tight text-foreground">
                {pickLang(language, {
                  id: "Pahami ke mana uangmu pergi.",
                  en: "Understand where your money goes.",
                })}
              </h3>
              <p className="text-sm leading-relaxed text-secondary">
                {pickLang(language, {
                  id: "Ringkasan arus kas masuk dan keluar lengkap dengan distribusi kategori setiap bulan.",
                  en: "Monthly income and expense overview paired with clear category distribution.",
                })}
              </p>
            </div>
            <div className="grid gap-4 rounded-[20px] border landing-border-hairline landing-surface-soft p-4 sm:grid-cols-2 sm:items-end">
              <div className="flex h-28 items-end gap-2" aria-hidden="true">
                {[58, 74, 46, 82, 63, 70].map((h, i) => (
                  <div key={i} className="flex flex-1 flex-col items-center gap-1">
                    <div
                      className="w-full rounded-t-md bg-foreground"
                      style={{ height: `${h}%` }}
                    />
                    <div
                      className="w-full rounded-t-md bg-[var(--card-border)]"
                      style={{ height: `${Math.max(22, h - 26)}%` }}
                    />
                  </div>
                ))}
              </div>
              <div className="space-y-2.5">
                {[
                  { id: "Makanan", en: "Food", pct: 38 },
                  { id: "Tagihan", en: "Bills", pct: 25 },
                  { id: "Transportasi", en: "Transport", pct: 17 },
                ].map((cat) => (
                  <div key={cat.en} className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="font-medium text-foreground">{pickLang(language, cat)}</span>
                      <span className="tabular-nums text-secondary">{cat.pct}%</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-card">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: `${cat.pct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </article>
        </MotionReveal>

        {/* 5. Review & Control */}
        <MotionReveal delay={0.18} className="md:col-span-1 lg:col-span-3">
          <article className="panel flex h-full flex-col justify-between gap-6 p-6 sm:p-7">
            <div className="space-y-2">
              <h3 className="text-xl font-semibold tracking-tight text-foreground">
                {pickLang(language, {
                  id: "Kamu tetap memegang kendali.",
                  en: "You stay in full control.",
                })}
              </h3>
              <p className="text-sm leading-relaxed text-secondary">
                {pickLang(language, {
                  id: "Draf yang menunggu tinjauan tidak memengaruhi saldo sampai Anda mempostingnya.",
                  en: "Pending drafts never affect your balances until you review and post them.",
                })}
              </p>
            </div>
            <div className="grid grid-cols-3 gap-2 rounded-[20px] border landing-border-hairline landing-surface-soft p-3">
              {[
                { icon: FileClock, label: { id: "Draf", en: "Draft" }, tone: "text-[var(--warning)]" },
                { icon: Sparkles, label: { id: "Tinjau", en: "Review" }, tone: "text-foreground" },
                { icon: CheckCircle2, label: { id: "Tercatat", en: "Posted" }, tone: "text-income" },
              ].map(({ icon: Icon, label, tone }) => (
                <div
                  key={label.en}
                  className="flex flex-col items-center gap-1.5 rounded-xl border landing-border-hairline bg-card px-2 py-3 text-center"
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

        {/* 6. Transaction History */}
        <MotionReveal delay={0.22} className="md:col-span-1 lg:col-span-3">
          <article className="panel flex h-full flex-col justify-between gap-6 p-6 sm:p-7">
            <div className="space-y-2">
              <h3 className="text-xl font-semibold tracking-tight text-foreground">
                {pickLang(language, {
                  id: "Setiap transaksi, lebih mudah ditelusuri.",
                  en: "Every transaction, easy to trace.",
                })}
              </h3>
              <p className="text-sm leading-relaxed text-secondary">
                {pickLang(language, {
                  id: "Riwayat transaksi rapi dengan info akun, kategori, koreksi, dan pemisahan entri batal.",
                  en: "Clean ledger history with account, category, edits, and separated voided entries.",
                })}
              </p>
            </div>
            <ul className="divide-y rounded-[20px] border landing-border-hairline landing-surface-soft px-4 py-1">
              {[
                { icon: Coffee, title: { id: "Kopi pagi", en: "Morning coffee" }, acc: "BCA Demo", amount: "-Rp28.000" },
                { icon: ShoppingBag, title: { id: "Belanja mingguan", en: "Weekly groceries" }, acc: "Kartu Kredit Demo", amount: "-Rp425.000" },
              ].map(({ icon: Icon, title, acc, amount }) => (
                <li key={title.en} className="flex items-center justify-between gap-3 py-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-card text-secondary">
                      <Icon size={14} aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-foreground">
                        {pickLang(language, title)}
                      </p>
                      <p className="truncate text-[11px] text-secondary">{acc}</p>
                    </div>
                  </div>
                  <span className="amount shrink-0 text-xs font-semibold text-expense">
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
