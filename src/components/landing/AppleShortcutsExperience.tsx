"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, m } from "motion/react";
import {
  ArrowLeftRight,
  ArrowUpRight,
  Bell,
  Camera,
  Check,
  ExternalLink,
  FileClock,
  RotateCcw,
  Wallet,
} from "lucide-react";
import { useApp } from "@/components/Providers";
import { pickLang } from "@/lib/landing/demo-data";
import {
  OFFICIAL_APPLE_SHORTCUT_URL,
  OFFICIAL_APPLE_SHORTCUT_VERSION,
} from "@/lib/shortcuts/official-shortcut";
import type { ShortcutStageId } from "@/lib/landing/demo-types";
import { SectionContainer } from "@/components/landing/shared/SectionContainer";
import { SectionHeading } from "@/components/landing/shared/SectionHeading";
import { MotionReveal } from "@/components/landing/shared/MotionReveal";
import { PhoneFrame } from "@/components/landing/shared/DeviceFrame";

const SHORTCUT_STAGES = [
  {
    id: 0 as ShortcutStageId,
    title: { id: "Pilih jenis transaksi", en: "Choose transaction type" },
    desc: {
      id: "Jalankan shortcut untuk memilih Pengeluaran, Pemasukan, Transfer, atau Scan Struk.",
      en: "Run the Shortcut to choose Expense, Income, Transfer, or Scan Receipt.",
    },
  },
  {
    id: 1 as ShortcutStageId,
    title: { id: "Masukkan detail transaksi", en: "Enter transaction details" },
    desc: {
      id: "Akun dan kategori Anda tampil dinamis tanpa perlu mengedit shortcut.",
      en: "Your accounts and categories load dynamically without editing the Shortcut.",
    },
  },
  {
    id: 2 as ShortcutStageId,
    title: { id: "Draf berhasil dibuat", en: "Draft created" },
    desc: {
      id: "Notifikasi menampilkan nominal dan konfirmasi bahwa transaksi tersimpan sebagai draf.",
      en: "A confirmation shows the amount and that the transaction was saved as a draft.",
    },
  },
  {
    id: 3 as ShortcutStageId,
    title: { id: "Tinjau di DuitPlus", en: "Review in DuitPlus" },
    desc: {
      id: "Periksa kembali detail draf sebelum mempostingnya ke buku kas Anda.",
      en: "Review every draft detail before posting it to your ledger.",
    },
  },
] as const;

export function AppleShortcutsExperience() {
  const { language } = useApp();
  const containerRef = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<ShortcutStageId>(0);
  const [inViewport, setInViewport] = useState(false);
  const [autoPlay, setAutoPlay] = useState(true);
  const [prefersReduced, setPrefersReduced] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setPrefersReduced(mq.matches);
    const handler = (e: MediaQueryListEvent) => setPrefersReduced(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => setInViewport(Boolean(entry?.isIntersecting)),
      { threshold: 0.35 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!inViewport || !autoPlay || prefersReduced || stage >= 3) return;
    const timer = window.setTimeout(() => {
      setStage((prev) => (prev < 3 ? ((prev + 1) as ShortcutStageId) : prev));
    }, 2600);
    return () => window.clearTimeout(timer);
  }, [autoPlay, inViewport, prefersReduced, stage]);

  const selectStage = (next: ShortcutStageId) => {
    setAutoPlay(false);
    setStage(next);
  };

  const replay = () => {
    setStage(0);
    setAutoPlay(!prefersReduced);
  };

  return (
    <SectionContainer id="cara-kerja" labelledBy="shortcuts-heading">
      <MotionReveal>
        <SectionHeading
          id="shortcuts-heading"
          eyebrow={`Apple Shortcuts · ${OFFICIAL_APPLE_SHORTCUT_VERSION}`}
          title={pickLang(language, {
            id: "Catat dalam beberapa langkah.",
            en: "Log in just a few taps.",
          })}
          description={pickLang(language, {
            id: "Dengan Apple Shortcuts, pencatatan keuangan menjadi bagian dari aktivitas sehari-hari.",
            en: "With Apple Shortcuts, logging your finances becomes part of your daily routine.",
          })}
        />
      </MotionReveal>

      <div
        ref={containerRef}
        className="mt-12 grid items-center gap-10 lg:grid-cols-[1.05fr_0.95fr]"
      >
        {/* Interactive steps list */}
        <MotionReveal className="space-y-3">
          {SHORTCUT_STAGES.map((item) => {
            const active = stage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                data-testid={`shortcut-stage-${item.id}`}
                onClick={() => selectStage(item.id)}
                className={`flex w-full items-start gap-4 rounded-[22px] border p-4 text-left transition-all sm:p-5 ${
                  active
                    ? "border-primary bg-card shadow-sm"
                    : "landing-border-hairline landing-surface-soft hover:bg-muted"
                }`}
              >
                <span
                  className={`grid size-8 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums ${
                    active
                      ? "bg-primary text-onprimary"
                      : "bg-muted text-secondary"
                  }`}
                >
                  {item.id + 1}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground sm:text-base">
                    {pickLang(language, item.title)}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-secondary sm:text-sm">
                    {pickLang(language, item.desc)}
                  </p>
                </div>
              </button>
            );
          })}

          <div className="flex flex-wrap items-center gap-2.5 pt-3">
            <button
              type="button"
              onClick={replay}
              className="quiet min-h-10 gap-2 px-4 py-2 text-xs font-medium sm:text-sm"
            >
              <RotateCcw size={14} aria-hidden="true" />
              <span>{pickLang(language, { id: "Putar Ulang", en: "Replay" })}</span>
            </button>

            <a
              href={OFFICIAL_APPLE_SHORTCUT_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="quiet min-h-10 gap-2 px-4 py-2 text-xs font-medium sm:text-sm"
            >
              <span>
                {pickLang(language, {
                  id: `Shortcut Resmi ${OFFICIAL_APPLE_SHORTCUT_VERSION}`,
                  en: `Official Shortcut ${OFFICIAL_APPLE_SHORTCUT_VERSION}`,
                })}
              </span>
              <ExternalLink size={14} aria-hidden="true" />
            </a>

            <Link
              href="/login?mode=register"
              className="inline-flex min-h-10 items-center gap-1.5 px-2 text-xs font-medium text-secondary hover:text-foreground sm:text-sm"
            >
              <span>
                {pickLang(language, {
                  id: "Atur Token Personal",
                  en: "Set up Personal Token",
                })}
              </span>
              <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
          </div>
        </MotionReveal>

        {/* Animated iPhone-style workflow preview */}
        <MotionReveal delay={0.1}>
          <PhoneFrame>
            <div className="flex h-[390px] flex-col justify-between p-4">
              <div className="flex items-center justify-between text-[11px] font-medium text-secondary">
                <span>09:41</span>
                <span>DuitPlus · Demo</span>
              </div>

              <div className="flex flex-1 items-center">
                <AnimatePresence mode="wait">
                  {stage === 0 && (
                    <m.div
                      key="s0"
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -10 }}
                      transition={{ duration: 0.25 }}
                      className="w-full space-y-2.5"
                    >
                      <p className="text-center text-xs font-semibold text-foreground">
                        {pickLang(language, {
                          id: "Pilih jenis transaksi",
                          en: "Choose transaction type",
                        })}
                      </p>
                      {[
                        { label: { id: "Pengeluaran", en: "Expense" }, icon: Wallet },
                        { label: { id: "Pemasukan", en: "Income" }, icon: ArrowUpRight },
                        { label: { id: "Transfer", en: "Transfer" }, icon: ArrowLeftRight },
                        { label: { id: "Scan Struk", en: "Scan Receipt" }, icon: Camera },
                      ].map(({ label, icon: Icon }, i) => (
                        <div
                          key={label.en}
                          className={`flex items-center justify-between rounded-2xl border px-3.5 py-2.5 text-sm font-medium ${
                            i === 0
                              ? "border-primary bg-muted text-foreground"
                              : "landing-border-hairline bg-card text-foreground"
                          }`}
                        >
                          <span>{pickLang(language, label)}</span>
                          <Icon size={15} className="text-secondary" aria-hidden="true" />
                        </div>
                      ))}
                    </m.div>
                  )}

                  {stage === 1 && (
                    <m.div
                      key="s1"
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -10 }}
                      transition={{ duration: 0.25 }}
                      className="w-full space-y-2.5"
                    >
                      <p className="text-center text-xs font-semibold text-foreground">
                        {pickLang(language, {
                          id: "Detail transaksi",
                          en: "Transaction details",
                        })}
                      </p>
                      {[
                        { k: { id: "Akun", en: "Account" }, v: "BCA Demo" },
                        {
                          k: { id: "Kategori", en: "Category" },
                          v: pickLang(language, {
                            id: "Makanan & Minuman",
                            en: "Food & Drinks",
                          }),
                        },
                        { k: { id: "Nominal", en: "Amount" }, v: "Rp35.000" },
                        {
                          k: { id: "Deskripsi", en: "Description" },
                          v: pickLang(language, { id: "Kopi sore", en: "Afternoon coffee" }),
                        },
                      ].map((row) => (
                        <div
                          key={row.k.en}
                          className="rounded-2xl border landing-border-hairline bg-card px-3.5 py-2.5"
                        >
                          <p className="text-[10px] text-secondary">
                            {pickLang(language, row.k)}
                          </p>
                          <p className="mt-0.5 text-sm font-medium text-foreground">
                            {row.v}
                          </p>
                        </div>
                      ))}
                    </m.div>
                  )}

                  {stage === 2 && (
                    <m.div
                      key="s2"
                      initial={{ opacity: 0, scale: 0.96 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, y: -10 }}
                      transition={{ duration: 0.28 }}
                      className="w-full space-y-4"
                    >
                      <div className="rounded-[24px] border landing-border-hairline bg-card p-4 shadow-md">
                        <div className="flex items-start gap-3">
                          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-foreground">
                            <Bell size={16} aria-hidden="true" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-foreground">
                              DuitPlus
                            </p>
                            <p className="mt-0.5 text-xs text-secondary">
                              {pickLang(language, {
                                id: "Draf berhasil dibuat — siap ditinjau.",
                                en: "Draft created — ready for review.",
                              })}
                            </p>
                            <p className="amount mt-2 text-lg font-bold text-foreground">
                              Rp35.000
                            </p>
                          </div>
                        </div>
                      </div>
                      <p className="text-center text-[11px] text-secondary">
                        {pickLang(language, {
                          id: "Saldo belum berubah sampai Anda memposting.",
                          en: "Balances stay unchanged until posted.",
                        })}
                      </p>
                    </m.div>
                  )}

                  {stage === 3 && (
                    <m.div
                      key="s3"
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -10 }}
                      transition={{ duration: 0.25 }}
                      className="w-full space-y-3"
                    >
                      <p className="text-xs font-semibold text-foreground">
                        {pickLang(language, { id: "Tinjau Draf", en: "Review Draft" })}
                      </p>
                      <div className="rounded-[22px] border landing-border-hairline bg-card p-4">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-semibold text-foreground">
                              {pickLang(language, { id: "Kopi sore", en: "Afternoon coffee" })}
                            </p>
                            <p className="mt-0.5 text-[11px] text-secondary">
                              BCA Demo · Apple Shortcut
                            </p>
                          </div>
                          <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-[var(--warning)]">
                            <FileClock size={11} aria-hidden="true" />
                            {pickLang(language, { id: "Draf", en: "Draft" })}
                          </span>
                        </div>
                        <p className="amount mt-3 text-xl font-bold text-expense">
                          -Rp35.000
                        </p>
                        <div className="mt-3 flex items-center justify-center gap-1.5 rounded-full bg-primary py-2 text-xs font-medium text-onprimary">
                          <Check size={14} aria-hidden="true" />
                          <span>
                            {pickLang(language, { id: "Posting Draf", en: "Post Draft" })}
                          </span>
                        </div>
                      </div>
                    </m.div>
                  )}
                </AnimatePresence>
              </div>

              <div className="flex items-center justify-center gap-1.5" aria-hidden="true">
                {SHORTCUT_STAGES.map((s) => (
                  <span
                    key={s.id}
                    className={`h-1.5 rounded-full transition-all duration-300 ${
                      stage === s.id ? "w-6 bg-primary" : "w-1.5 bg-[var(--card-border)]"
                    }`}
                  />
                ))}
              </div>
            </div>
          </PhoneFrame>
        </MotionReveal>
      </div>
    </SectionContainer>
  );
}
