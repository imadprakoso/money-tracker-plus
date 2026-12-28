"use client";

import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, m } from "motion/react";
import {
  CheckCircle2,
  FileClock,
  FlaskConical,
  RotateCcw,
  ScanLine,
} from "lucide-react";
import { useApp } from "@/components/Providers";
import {
  RECEIPT_DEMO_ACCOUNTS,
  RECEIPT_DEMO_DATA,
  formatDemoIdr,
  pickLang,
} from "@/lib/landing/demo-data";
import type { ReceiptDemoAccount } from "@/lib/landing/demo-types";
import { SectionContainer } from "@/components/landing/shared/SectionContainer";
import { SectionHeading } from "@/components/landing/shared/SectionHeading";
import { MotionReveal } from "@/components/landing/shared/MotionReveal";
import { AnimatedNumber } from "@/components/landing/shared/AnimatedNumber";

type ScanPhase = "idle" | "scanning" | "merchant" | "amount" | "done";

export function ReceiptScanExperience() {
  const { language } = useApp();
  const [selectedAccount, setSelectedAccount] =
    useState<ReceiptDemoAccount>("BCA Demo");
  const [phase, setPhase] = useState<ScanPhase>("idle");
  const timersRef = useRef<number[]>([]);

  const clearTimers = () => {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
  };

  useEffect(() => {
    return () => clearTimers();
  }, []);

  const runSimulation = () => {
    clearTimers();
    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    if (prefersReduced) {
      setPhase("done");
      return;
    }

    setPhase("scanning");
    timersRef.current.push(
      window.setTimeout(() => setPhase("merchant"), 900),
      window.setTimeout(() => setPhase("amount"), 1350),
      window.setTimeout(() => setPhase("done"), 1950)
    );
  };

  const resetSimulation = () => {
    clearTimers();
    setPhase("idle");
  };

  const showMerchant =
    phase === "merchant" || phase === "amount" || phase === "done";
  const showAmount = phase === "amount" || phase === "done";
  const showDraft = phase === "done";

  return (
    <SectionContainer id="scan-struk" labelledBy="receipt-heading">
      <MotionReveal>
        <SectionHeading
          id="receipt-heading"
          eyebrow={pickLang(language, { id: "AI Receipt Scan", en: "AI Receipt Scan" })}
          title={pickLang(language, {
            id: "Dari struk menjadi transaksi.",
            en: "From receipt to transaction.",
          })}
          description={pickLang(language, {
            id: "Pindai struk belanja, periksa hasilnya, dan simpan transaksi dengan lebih mudah.",
            en: "Scan a shopping receipt, review the extracted details, and save your draft effortlessly.",
          })}
        />
      </MotionReveal>

      <MotionReveal delay={0.08} className="mt-10 sm:mt-12">
        <div className="mb-5 flex justify-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border landing-border-hairline landing-surface-soft px-3 py-1 text-xs font-medium text-foreground">
            <FlaskConical size={13} aria-hidden="true" />
            <span>
              {pickLang(language, {
                id: "Simulasi — tidak mengunggah gambar atau memanggil AI.",
                en: "Simulation — no image upload or AI API call.",
              })}
            </span>
          </span>
        </div>

        <div className="grid items-stretch gap-5 lg:grid-cols-[0.9fr_1.1fr]">
          {/* Fictional thermal receipt */}
          <div className="panel flex flex-col justify-between gap-5 p-5 sm:p-7">
            <div className="relative overflow-hidden rounded-[22px] border border-dashed border-line landing-surface-soft p-5 font-mono text-xs text-foreground sm:p-6">
              {phase === "scanning" && (
                <div
                  aria-hidden="true"
                  className="receipt-scan-beam pointer-events-none absolute inset-x-0 top-0 h-16"
                  style={{
                    background:
                      "linear-gradient(180deg, transparent 0%, color-mix(in srgb, var(--foreground) 14%, transparent) 55%, var(--foreground) 100%)",
                  }}
                />
              )}
              <div className="text-center">
                <p className="text-sm font-bold tracking-wider uppercase">
                  {RECEIPT_DEMO_DATA.merchant}
                </p>
                <p className="mt-1 text-[11px] text-secondary">
                  {pickLang(language, RECEIPT_DEMO_DATA.date)}
                </p>
              </div>
              <div className="my-4 border-t border-dashed border-line" />
              <div className="space-y-2">
                {RECEIPT_DEMO_DATA.items.map((item) => (
                  <div key={item.name} className="flex justify-between gap-3">
                    <span>{item.name}</span>
                    <span className="tabular-nums">
                      {formatDemoIdr(item.amountMinor)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="my-4 border-t border-dashed border-line" />
              <div className="flex justify-between text-sm font-bold">
                <span>TOTAL</span>
                <span className="tabular-nums">
                  {formatDemoIdr(RECEIPT_DEMO_DATA.totalMinor)}
                </span>
              </div>
            </div>

            <div className="space-y-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="receipt-demo-account"
                  className="text-xs font-medium text-secondary"
                >
                  {pickLang(language, {
                    id: "Pilih akun demo (pilihan pengguna diprioritaskan)",
                    en: "Select demo account (user choice takes precedence)",
                  })}
                </label>
                <select
                  id="receipt-demo-account"
                  value={selectedAccount}
                  onChange={(e) =>
                    setSelectedAccount(e.target.value as ReceiptDemoAccount)
                  }
                  className="control h-11 text-sm"
                >
                  {RECEIPT_DEMO_ACCOUNTS.map((acc) => (
                    <option key={acc} value={acc}>
                      {acc}
                    </option>
                  ))}
                </select>
              </div>

              {phase === "idle" ? (
                <button
                  type="button"
                  onClick={runSimulation}
                  className="cta min-h-12 w-full text-sm font-medium sm:text-base"
                >
                  <ScanLine size={17} aria-hidden="true" />
                  <span>
                    {pickLang(language, {
                      id: "Simulasikan Scan",
                      en: "Simulate Scan",
                    })}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={resetSimulation}
                  className="quiet min-h-12 w-full gap-2 text-sm font-medium"
                >
                  <RotateCcw size={15} aria-hidden="true" />
                  <span>
                    {pickLang(language, {
                      id: "Ulangi Simulasi",
                      en: "Replay Simulation",
                    })}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Extracted draft result */}
          <div className="panel flex flex-col justify-between gap-5 p-5 sm:p-7">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 border-b landing-border-hairline pb-3">
                <h3 className="text-base font-semibold text-foreground">
                  {pickLang(language, {
                    id: "Hasil Ekstraksi & Pratinjau Draf",
                    en: "Extraction Result & Draft Preview",
                  })}
                </h3>
                {phase === "done" && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-[var(--warning)]">
                    <FileClock size={12} aria-hidden="true" />
                    {pickLang(language, { id: "Draf", en: "Draft" })}
                  </span>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border landing-border-hairline landing-surface-soft p-3.5">
                  <p className="text-xs text-secondary">Merchant</p>
                  <p
                    data-testid="receipt-merchant"
                    className="mt-1 text-sm font-semibold text-foreground"
                  >
                    {showMerchant ? RECEIPT_DEMO_DATA.merchant : "—"}
                  </p>
                </div>
                <div className="rounded-2xl border landing-border-hairline landing-surface-soft p-3.5">
                  <p className="text-xs text-secondary">
                    {pickLang(language, { id: "Nominal Total", en: "Total Amount" })}
                  </p>
                  <p
                    data-testid="receipt-amount"
                    className="amount mt-1 text-sm font-semibold text-foreground"
                  >
                    {showAmount ? (
                      <AnimatedNumber
                        value={RECEIPT_DEMO_DATA.totalMinor}
                        durationMs={550}
                      />
                    ) : (
                      "—"
                    )}
                  </p>
                </div>
                <div className="rounded-2xl border landing-border-hairline landing-surface-soft p-3.5">
                  <p className="text-xs text-secondary">
                    {pickLang(language, {
                      id: "Saran Kategori AI",
                      en: "AI Suggested Category",
                    })}
                  </p>
                  <p
                    data-testid="receipt-category"
                    className="mt-1 text-sm font-semibold text-foreground"
                  >
                    {showDraft
                      ? pickLang(language, RECEIPT_DEMO_DATA.suggestedCategory)
                      : "—"}
                  </p>
                </div>
                <div className="rounded-2xl border landing-border-hairline landing-surface-soft p-3.5">
                  <p className="text-xs text-secondary">
                    {pickLang(language, {
                      id: "Akun Pilihan Pengguna",
                      en: "User-Selected Account",
                    })}
                  </p>
                  <p
                    data-testid="receipt-account"
                    className="mt-1 text-sm font-semibold text-foreground"
                  >
                    {showDraft ? selectedAccount : "—"}
                  </p>
                </div>
              </div>

              <AnimatePresence mode="wait">
                {phase === "idle" && (
                  <m.p
                    key="idle"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="rounded-2xl border border-dashed landing-border-hairline py-6 text-center text-sm text-secondary"
                  >
                    {pickLang(language, {
                      id: "Klik Simulasikan Scan untuk melihat bagaimana struk diubah menjadi draf.",
                      en: "Click Simulate Scan to see how a receipt turns into a reviewable draft.",
                    })}
                  </m.p>
                )}

                {phase === "scanning" && (
                  <m.p
                    key="scanning"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="rounded-2xl border landing-border-hairline landing-surface-soft py-6 text-center text-sm font-medium text-foreground"
                  >
                    {pickLang(language, {
                      id: "Membaca informasi struk simulasi…",
                      en: "Reading simulated receipt details…",
                    })}
                  </m.p>
                )}

                {showDraft && (
                  <m.div
                    key="draft"
                    data-testid="receipt-draft-preview"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.3 }}
                    className="rounded-2xl border border-primary bg-card p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground">
                          {RECEIPT_DEMO_DATA.merchant}
                        </p>
                        <p className="mt-0.5 text-xs text-secondary">
                          {selectedAccount} ·{" "}
                          {pickLang(language, RECEIPT_DEMO_DATA.suggestedCategory)}
                        </p>
                      </div>
                      <span className="amount shrink-0 text-base font-bold text-expense">
                        {formatDemoIdr(-RECEIPT_DEMO_DATA.totalMinor, { signed: true })}
                      </span>
                    </div>
                    <p className="mt-3 flex items-start gap-2 border-t landing-border-hairline pt-3 text-xs leading-relaxed text-secondary">
                      <CheckCircle2
                        size={14}
                        className="mt-0.5 shrink-0 text-income"
                        aria-hidden="true"
                      />
                      <span>
                        {pickLang(language, {
                          id: "Disimpan sebagai draf terlebih dahulu. AI tidak memposting otomatis atau mengubah saldo tanpa tinjauan Anda.",
                          en: "Saved as a draft first. AI never auto-posts or alters account balances without your review.",
                        })}
                      </span>
                    </p>
                  </m.div>
                )}
              </AnimatePresence>
            </div>

            <p className="text-xs leading-relaxed text-secondary">
              {pickLang(language, {
                id: "Pilihan akun eksplisit oleh pengguna selalu mengesampingkan tebakan akun dari AI.",
                en: "Explicit user account selection always takes precedence over AI account inference.",
              })}
            </p>
          </div>
        </div>
      </MotionReveal>
    </SectionContainer>
  );
}
