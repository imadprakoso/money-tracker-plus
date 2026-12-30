"use client";

import React from "react";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CloudOff,
  Share2,
  Smartphone,
  WalletCards,
  Zap,
} from "lucide-react";
import { useApp } from "@/components/Providers";
import { pickLang } from "@/lib/landing/demo-data";
import { SectionContainer } from "@/components/landing/shared/SectionContainer";
import { SectionHeading } from "@/components/landing/shared/SectionHeading";
import { MotionReveal } from "@/components/landing/shared/MotionReveal";

export function MobilePlatformsSection() {
  const { language } = useApp();

  const androidFeatures = [
    {
      icon: Zap,
      title: pickLang(language, {
        id: "Pintasan layar utama",
        en: "Home Screen Shortcuts",
      }),
      desc: pickLang(language, {
        id: "Pengeluaran, Pemasukan, Transfer.",
        en: "Expense, Income, Transfer.",
      }),
    },
    {
      icon: Share2,
      title: pickLang(language, {
        id: "Bagikan Struk*",
        en: "Native Share Target*",
      }),
      desc: pickLang(language, {
        id: "Kirim foto langsung dari galeri.",
        en: "Share receipt photos straight from gallery.",
      }),
    },
    {
      icon: CloudOff,
      title: pickLang(language, {
        id: "Pencatatan Offline",
        en: "Offline Quick Capture",
      }),
      desc: pickLang(language, {
        id: "Tersimpan lokal, sinkron saat online.",
        en: "Saved locally, syncs when online.",
      }),
    },
    {
      icon: Smartphone,
      title: pickLang(language, {
        id: "Pintasan tombol perangkat",
        en: "Device shortcut integration",
      }),
      desc: pickLang(language, {
        id: "Opsional, mis. tombol samping Samsung.",
        en: "Optional, e.g. Samsung Side Key.",
      }),
    },
  ];

  const iphoneFeatures = [
    {
      icon: Zap,
      title: pickLang(language, {
        id: "Apple Shortcuts v1.1",
        en: "Apple Shortcuts v1.1",
      }),
      desc: pickLang(language, {
        id: "Catat manual & transfer dalam hitungan detik.",
        en: "Log manual entries & transfers in seconds.",
      }),
    },
    {
      icon: ArrowLeftRight,
      title: pickLang(language, {
        id: "Sinkronisasi otomatis",
        en: "Automatic sync",
      }),
      desc: pickLang(language, {
        id: "Akun & kategori selalu mengikuti data terbaru.",
        en: "Accounts & categories stay up to date.",
      }),
    },
    {
      icon: Share2,
      title: pickLang(language, {
        id: "Share Sheet struk*",
        en: "Share Sheet receipts*",
      }),
      desc: pickLang(language, {
        id: "Kirim tangkapan layar ke antrean draf.",
        en: "Send payment screenshots to draft review.",
      }),
    },
    {
      icon: WalletCards,
      title: pickLang(language, {
        id: "Aplikasi web Safari",
        en: "Safari Home Screen app",
      }),
      desc: pickLang(language, {
        id: "Tambah ke Layar Utama tanpa App Store.",
        en: "Add to Home Screen without the App Store.",
      }),
    },
  ];

  return (
    <SectionContainer
      id="platform-mobile"
      labelledBy="mobile-platforms-heading"
      density="compact"
    >
      <MotionReveal>
        <SectionHeading
          id="mobile-platforms-heading"
          eyebrow={pickLang(language, {
            id: "Android & iPhone",
            en: "Android & iPhone",
          })}
          title={pickLang(language, {
            id: "Catat cepat dari ponselmu.",
            en: "Fast capture on your phone.",
          })}
          description={pickLang(language, {
            id: "Alur pencatatan ringkas yang menyesuaikan kemampuan masing-masing perangkat.",
            en: "Streamlined capture workflows tailored to what each platform supports.",
          })}
        />
      </MotionReveal>

      <div className="mt-8 grid gap-4 sm:mt-10 md:grid-cols-2">
        {/* Android panel */}
        <MotionReveal delay={0.04}>
          <article
            data-testid="platform-panel-android"
            className="landing-card flex h-full flex-col gap-5 p-6 sm:p-7"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-[20px] font-semibold tracking-[-0.02em] text-foreground">
                  Android
                </h3>
                <p className="text-xs text-secondary">
                  {pickLang(language, {
                    id: "Aplikasi web terpasang (PWA)",
                    en: "Installed web app (PWA)",
                  })}
                </p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full border landing-border-hairline landing-surface-soft px-2.5 py-1 text-[11px] font-medium text-secondary">
                <Smartphone size={13} aria-hidden="true" />
                <span>PWA</span>
              </span>
            </div>

            {/* Minimal shortcut preview */}
            <div
              aria-hidden="true"
              className="flex flex-wrap items-center gap-2 rounded-2xl landing-surface-soft p-3.5"
            >
              {[
                {
                  icon: ArrowUpRight,
                  label: pickLang(language, { id: "Pengeluaran", en: "Expense" }),
                  tone: "text-expense",
                },
                {
                  icon: ArrowDownLeft,
                  label: pickLang(language, { id: "Pemasukan", en: "Income" }),
                  tone: "text-income",
                },
                {
                  icon: ArrowLeftRight,
                  label: "Transfer",
                  tone: "text-foreground",
                },
              ].map(({ icon: Icon, label, tone }) => (
                <span
                  key={label}
                  className="inline-flex items-center gap-1.5 rounded-full border landing-border-hairline bg-card px-3 py-1.5 text-xs font-medium text-foreground shadow-sm"
                >
                  <Icon size={13} className={tone} />
                  <span>{label}</span>
                </span>
              ))}
            </div>

            <ul className="space-y-3">
              {androidFeatures.map(({ icon: Icon, title, desc }) => (
                <li key={title} className="flex items-start gap-3">
                  <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl bg-muted text-foreground">
                    <Icon size={15} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground">{title}</p>
                    <p className="text-xs text-secondary">{desc}</p>
                  </div>
                </li>
              ))}
            </ul>
          </article>
        </MotionReveal>

        {/* iPhone panel */}
        <MotionReveal delay={0.08}>
          <article
            data-testid="platform-panel-iphone"
            className="landing-card flex h-full flex-col gap-5 p-6 sm:p-7"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-[20px] font-semibold tracking-[-0.02em] text-foreground">
                  iPhone
                </h3>
                <p className="text-xs text-secondary">
                  {pickLang(language, {
                    id: "Safari & Apple Shortcuts",
                    en: "Safari & Apple Shortcuts",
                  })}
                </p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full border landing-border-hairline landing-surface-soft px-2.5 py-1 text-[11px] font-medium tabular-nums text-secondary">
                <Zap size={13} aria-hidden="true" />
                <span>v1.1</span>
              </span>
            </div>

            {/* Minimal iPhone shortcut preview (zero tokens) */}
            <div
              aria-hidden="true"
              className="flex items-center justify-between gap-3 rounded-2xl landing-surface-soft p-3.5"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="grid size-8 shrink-0 place-items-center rounded-[10px] brand-mark">
                  <WalletCards size={15} />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-foreground">
                    DuitPlus Shortcut
                  </p>
                  <p className="truncate text-[11px] text-secondary">
                    {pickLang(language, {
                      id: "Kopi pagi · Rp28.000",
                      en: "Morning coffee · Rp28.000",
                    })}
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-full border landing-border-hairline bg-card px-2.5 py-1 text-[10px] font-medium text-[var(--warning)]">
                {pickLang(language, { id: "Draf", en: "Draft" })}
              </span>
            </div>

            <ul className="space-y-3">
              {iphoneFeatures.map(({ icon: Icon, title, desc }) => (
                <li key={title} className="flex items-start gap-3">
                  <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl bg-muted text-foreground">
                    <Icon size={15} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground">{title}</p>
                    <p className="text-xs text-secondary">{desc}</p>
                  </div>
                </li>
              ))}
            </ul>
          </article>
        </MotionReveal>
      </div>

      <p className="mt-4 text-center text-xs text-secondary">
        {pickLang(language, {
          id: "*Pindai Struk AI memerlukan koneksi internet dan tersedia untuk akun yang telah diaktifkan.",
          en: "*AI Receipt Scan requires an internet connection and is available for enabled accounts.",
        })}
      </p>
    </SectionContainer>
  );
}
