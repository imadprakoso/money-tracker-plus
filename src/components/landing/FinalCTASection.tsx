"use client";

import React from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useApp } from "@/components/Providers";
import { pickLang } from "@/lib/landing/demo-data";
import { SectionContainer } from "@/components/landing/shared/SectionContainer";
import { MotionReveal } from "@/components/landing/shared/MotionReveal";

export function FinalCTASection() {
  const { language } = useApp();

  return (
    <SectionContainer labelledBy="final-cta-heading" className="pb-20 sm:pb-28">
      <MotionReveal>
        <div
          className="panel mx-auto max-w-4xl px-6 py-14 text-center sm:px-12 sm:py-20"
          style={{
            background:
              "linear-gradient(180deg, var(--card) 0%, color-mix(in srgb, var(--muted) 70%, var(--card)) 100%)",
          }}
        >
          <h2
            id="final-cta-heading"
            className="mx-auto max-w-2xl text-balance text-3xl font-semibold leading-[1.1] tracking-[-0.03em] text-foreground sm:text-4xl lg:text-[46px]"
          >
            {pickLang(language, {
              id: "Mulai kebiasaan finansial yang lebih baik.",
              en: "Start a calmer financial habit.",
            })}
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-pretty text-base leading-relaxed text-secondary sm:text-lg">
            {pickLang(language, {
              id: "Satu transaksi hari ini, untuk pemahaman keuangan yang lebih baik esok hari.",
              en: "One transaction today, for clearer financial decisions tomorrow.",
            })}
          </p>
          <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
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
            <Link
              href="/login"
              className="quiet min-h-12 px-6 text-sm font-medium sm:text-base"
            >
              {pickLang(language, {
                id: "Masuk ke Akun",
                en: "Sign In",
              })}
            </Link>
          </div>
        </div>
      </MotionReveal>
    </SectionContainer>
  );
}
