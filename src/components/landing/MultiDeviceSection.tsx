"use client";

import React from "react";
import {
  ChartNoAxesCombined,
  History,
  LayoutDashboard,
  Plus,
  WalletCards,
} from "lucide-react";
import { useApp } from "@/components/Providers";
import { pickLang } from "@/lib/landing/demo-data";
import { SectionContainer } from "@/components/landing/shared/SectionContainer";
import { SectionHeading } from "@/components/landing/shared/SectionHeading";
import { MotionReveal } from "@/components/landing/shared/MotionReveal";
import {
  DesktopFrame,
  PhoneFrame,
  TabletFrame,
} from "@/components/landing/shared/DeviceFrame";

export function MultiDeviceSection() {
  const { language } = useApp();

  return (
    <SectionContainer id="perangkat" labelledBy="multidevice-heading">
      <MotionReveal>
        <SectionHeading
          id="multidevice-heading"
          eyebrow={pickLang(language, { id: "Aplikasi Web Responsif", en: "Responsive Web App" })}
          title={pickLang(language, {
            id: "Keuanganmu, di mana pun kamu berada.",
            en: "Your finances, wherever you are.",
          })}
          description={pickLang(language, {
            id: "Akses DuitPlus dengan nyaman dari browser desktop, tablet, maupun ponsel. Tambahkan integrasi Apple Shortcuts pada perangkat Apple untuk pencatatan yang lebih ringkas.",
            en: "Access DuitPlus comfortably from desktop, tablet, or mobile browsers. Pair with Apple Shortcuts on Apple devices for even faster entry.",
          })}
        />
      </MotionReveal>

      <MotionReveal delay={0.1} className="mt-12">
        <div className="grid items-end gap-5 lg:grid-cols-[1.35fr_0.75fr_0.65fr]">
          {/* Desktop preview */}
          <DesktopFrame url="duitplus.my.id">
            <div className="space-y-3 p-4 sm:p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground">
                  {pickLang(language, { id: "Ringkasan", en: "Summary" })}
                </span>
                <span className="text-[11px] text-secondary">Desktop</span>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-2xl border landing-border-hairline bg-card p-3">
                  <p className="text-[10px] text-secondary">
                    {pickLang(language, { id: "Total Saldo", en: "Total Balance" })}
                  </p>
                  <p className="amount mt-0.5 text-base font-bold text-foreground">
                    Rp18.450.000
                  </p>
                </div>
                <div className="rounded-2xl border landing-border-hairline landing-surface-soft p-3">
                  <p className="text-[10px] text-secondary">
                    {pickLang(language, { id: "Arus Kas", en: "Cash Flow" })}
                  </p>
                  <p className="amount mt-0.5 text-base font-bold text-income">
                    +Rp4.350.000
                  </p>
                </div>
              </div>
              <div className="space-y-1.5 rounded-2xl border landing-border-hairline bg-card p-3">
                {[
                  { id: "Kopi pagi", en: "Morning coffee", amt: "-Rp28.000" },
                  { id: "Belanja bulanan", en: "Monthly groceries", amt: "-Rp425.000" },
                ].map((row) => (
                  <div
                    key={row.en}
                    className="flex items-center justify-between text-xs"
                  >
                    <span className="text-foreground">{pickLang(language, row)}</span>
                    <span className="amount text-expense">{row.amt}</span>
                  </div>
                ))}
              </div>
            </div>
          </DesktopFrame>

          {/* Tablet preview */}
          <TabletFrame className="hidden sm:block">
            <div className="space-y-3 p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground">
                  {pickLang(language, { id: "Laporan", en: "Reports" })}
                </span>
                <span className="text-[10px] text-secondary">Tablet</span>
              </div>
              <div className="flex h-20 items-end gap-1.5 rounded-xl landing-surface-soft p-2.5">
                {[48, 72, 60, 88, 55].map((h, i) => (
                  <div
                    key={i}
                    className="flex-1 rounded-t bg-foreground"
                    style={{ height: `${h}%` }}
                  />
                ))}
              </div>
              <div className="rounded-xl border landing-border-hairline bg-card p-2.5">
                <p className="text-[10px] text-secondary">
                  {pickLang(language, { id: "Pengeluaran", en: "Expenses" })}
                </p>
                <p className="amount text-sm font-semibold text-expense">
                  Rp5.150.000
                </p>
              </div>
            </div>
          </TabletFrame>

          {/* Mobile preview with bottom nav */}
          <PhoneFrame className="max-w-[260px]">
            <div className="flex h-[260px] flex-col justify-between p-3.5">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-foreground">DuitPlus</span>
                  <span className="text-[10px] text-secondary">Mobile Web</span>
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
                  <div className="flex justify-between rounded-xl landing-surface-soft px-2.5 py-2 text-[11px]">
                    <span>{pickLang(language, { id: "Kopi pagi", en: "Morning coffee" })}</span>
                    <span className="amount text-expense">-Rp28.000</span>
                  </div>
                  <div className="flex justify-between rounded-xl landing-surface-soft px-2.5 py-2 text-[11px]">
                    <span>Coffee House</span>
                    <span className="text-[var(--warning)]">
                      {pickLang(language, { id: "Draf", en: "Draft" })}
                    </span>
                  </div>
                </div>
              </div>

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
          </PhoneFrame>
        </div>
      </MotionReveal>
    </SectionContainer>
  );
}
