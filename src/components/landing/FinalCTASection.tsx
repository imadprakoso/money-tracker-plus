"use client";

import React from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useApp } from "@/components/Providers";
import { pickLang } from "@/lib/landing/demo-data";
import { SectionContainer } from "@/components/landing/shared/SectionContainer";
import { MotionReveal } from "@/components/landing/shared/MotionReveal";
import { DuitPlusMark } from "@/components/landing/LandingNavbar";

export function FinalCTASection() {
  const { language } = useApp();

  return (
    <SectionContainer
      id="mulai"
      labelledBy="final-cta-heading"
      density="compact"
      className="pb-14 sm:pb-20 lg:pb-24"
    >
      <MotionReveal>
        <div className="landing-graphite-cta relative mx-auto max-w-4xl overflow-hidden rounded-[32px] px-6 py-12 text-center sm:px-12 sm:py-16">
          {/* Restrained directional studio lighting */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-48"
            style={{
              background:
                "radial-gradient(60% 100% at 50% 0%, rgba(255, 255, 255, 0.14) 0%, transparent 100%)",
            }}
          />

          <div className="relative mx-auto flex max-w-2xl flex-col items-center">
            <DuitPlusMark size="md" />

            <h2
              id="final-cta-heading"
              className="mt-5 text-balance text-[30px] font-semibold leading-[1.08] tracking-[-0.035em] text-[#f5f5f7] sm:text-[42px] lg:text-[48px]"
            >
              {pickLang(language, {
                id: "Mulai dari satu transaksi.",
                en: "Start with one transaction.",
              })}
            </h2>

            <p className="mt-3.5 max-w-lg text-pretty text-[15px] leading-relaxed text-[#c9c9cf] sm:text-lg">
              {pickLang(language, {
                id: "Bangun kebiasaan mencatat keuangan, satu hari demi satu hari.",
                en: "Build a better habit of managing your finances, one day at a time.",
              })}
            </p>

            <div className="mt-7 flex w-full flex-col items-stretch justify-center gap-3 sm:w-auto sm:flex-row sm:items-center">
              <Link
                href="/login?mode=register"
                className="landing-cta-inverse min-h-12 px-7 text-sm sm:text-base"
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
                className="landing-cta-ghost-dark min-h-12 px-6 text-sm sm:text-base"
              >
                {pickLang(language, {
                  id: "Masuk",
                  en: "Sign In",
                })}
              </Link>
            </div>
          </div>
        </div>
      </MotionReveal>
    </SectionContainer>
  );
}
