"use client";

import React from "react";
import Link from "next/link";
import { ArrowDown, ArrowRight } from "lucide-react";
import { useApp } from "@/components/Providers";
import { pickLang } from "@/lib/landing/demo-data";
import { DashboardPreview } from "@/components/landing/DashboardPreview";

export function HeroSection() {
  const { language } = useApp();

  return (
    <section
      id="top"
      aria-labelledby="hero-heading"
      className="relative overflow-x-clip pb-16 pt-10 sm:pb-24 sm:pt-16 lg:pb-32 lg:pt-20"
    >
      {/* Subtle monochrome top wash */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[540px]"
        style={{
          background:
            "radial-gradient(60% 55% at 50% 0%, color-mix(in srgb, var(--muted) 92%, transparent) 0%, transparent 100%)",
        }}
      />

      <div className="mx-auto w-full max-w-[1160px] px-4 sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-3xl flex-col items-center text-center">
          <p className="inline-flex items-center gap-2 rounded-full border landing-border-hairline bg-card px-3.5 py-1 text-xs font-medium text-secondary">
            <span>DuitPlus</span>
            <span aria-hidden="true" className="text-secondary">·</span>
            <span>
              {pickLang(language, {
                id: "Sebelumnya Money Tracker+",
                en: "Formerly Money Tracker+",
              })}
            </span>
          </p>

          {/* LCP-safe: always opacity 1 on SSR & initial paint */}
          <h1
            id="hero-heading"
            className="mt-6 text-balance text-[34px] font-semibold leading-[1.08] tracking-[-0.035em] text-foreground sm:text-5xl lg:text-[62px]"
          >
            {pickLang(language, {
              id: "Keuangan lebih teratur.",
              en: "Less effort.",
            })}
            <br />
            <span className="text-secondary">
              {pickLang(language, {
                id: "Hidup lebih tenang.",
                en: "More financial clarity.",
              })}
            </span>
          </h1>

          <p className="mt-5 max-w-xl text-pretty text-base leading-relaxed text-secondary sm:text-lg">
            {pickLang(language, {
              id: "Catat transaksi, pindai struk, dan pahami keuanganmu. Semua dalam satu tempat.",
              en: "Track transactions, scan receipts, and understand your finances. All in one place.",
            })}
          </p>

          <div className="mt-8 flex w-full flex-col items-stretch justify-center gap-3 sm:w-auto sm:flex-row sm:items-center">
            <Link
              href="/login?mode=register"
              className="cta min-h-12 px-7 text-sm font-medium sm:text-base"
            >
              <span>
                {pickLang(language, {
                  id: "Mulai Sekarang",
                  en: "Get Started",
                })}
              </span>
              <ArrowRight size={17} aria-hidden="true" />
            </Link>
            <a
              href="#fitur"
              className="quiet min-h-12 px-6 text-sm font-medium sm:text-base"
            >
              <span>
                {pickLang(language, {
                  id: "Jelajahi Fitur",
                  en: "Explore Features",
                })}
              </span>
              <ArrowDown size={16} aria-hidden="true" />
            </a>
          </div>
        </div>

        <DashboardPreview />
      </div>
    </section>
  );
}
