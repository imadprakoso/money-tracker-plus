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
      className="relative overflow-x-clip pb-16 pt-8 sm:pb-24 sm:pt-12 lg:pb-28 lg:pt-12"
    >
      {/* Subtle monochrome porcelain-to-background studio wash */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[580px]"
        style={{
          background:
            "radial-gradient(65% 58% at 50% 0%, color-mix(in srgb, var(--muted) 88%, transparent) 0%, transparent 100%)",
        }}
      />

      <div className="mx-auto w-full max-w-[1160px] px-4 sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-4xl flex-col items-center text-center">
          {/* LCP-safe: always opacity 1 on SSR & initial paint */}
          <h1
            id="hero-heading"
            className="text-balance text-[36px] font-semibold leading-[1.05] tracking-[-0.04em] text-foreground min-[390px]:text-[40px] sm:text-[56px] lg:text-[72px] xl:text-[76px]"
          >
            <span className="block">
              {pickLang(language, {
                id: "Keuangan lebih teratur.",
                en: "Less effort.",
              })}
            </span>
            <span
              className="mt-1 block"
              style={{
                color: "color-mix(in srgb, var(--foreground) 58%, var(--background))",
              }}
            >
              {pickLang(language, {
                id: "Hidup lebih tenang.",
                en: "More financial clarity.",
              })}
            </span>
          </h1>

          <p className="mt-4 max-w-[560px] text-pretty text-[15px] leading-relaxed text-secondary sm:mt-5 sm:text-lg">
            {pickLang(language, {
              id: "Catat transaksi, pindai struk, dan pahami keuanganmu. Semua dalam satu tempat.",
              en: "Track transactions, scan receipts, and understand your finances. All in one place.",
            })}
          </p>

          <div className="mt-6 flex w-full flex-col items-stretch justify-center gap-3 sm:mt-7 sm:w-auto sm:flex-row sm:items-center">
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
              href="#demo"
              className="quiet min-h-12 px-6 text-sm font-medium sm:text-base"
            >
              <span>
                {pickLang(language, {
                  id: "Coba Demo",
                  en: "Try Demo",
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
