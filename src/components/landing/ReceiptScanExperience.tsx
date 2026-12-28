"use client";

import React, { useEffect, useReducer, useRef } from "react";
import { AnimatePresence, m } from "motion/react";
import {
  ArrowDown,
  ArrowRight,
  Check,
  CheckCircle2,
  FileClock,
  FlaskConical,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  ScanLine,
  Sparkles,
  UserCheck,
  Utensils,
} from "lucide-react";
import { useApp } from "@/components/Providers";
import { formatDemoIdr, pickLang } from "@/lib/landing/demo-data";
import type { ReceiptDemoAccount } from "@/lib/landing/demo-types";
import {
  RECEIPT_ACCOUNT_LABELS,
  RECEIPT_SCAN_ACCOUNTS,
  RECEIPT_SCAN_CONTENT,
  createInitialReceiptScanState,
  isReceiptSequenceRunning,
  receiptScanReducer,
} from "@/components/landing/receipt/receipt-storyboard";
import { PhysicalReceiptPaper } from "@/components/landing/receipt/PhysicalReceiptPaper";
import { SectionContainer } from "@/components/landing/shared/SectionContainer";
import { SectionHeading } from "@/components/landing/shared/SectionHeading";
import { MotionReveal } from "@/components/landing/shared/MotionReveal";
import { AnimatedNumber } from "@/components/landing/shared/AnimatedNumber";

const TICK_INTERVAL_MS = 100;

export function ReceiptScanExperience() {
  const { language } = useApp();
  const showcaseRef = useRef<HTMLDivElement>(null);
  const [state, dispatch] = useReducer(
    receiptScanReducer,
    false,
    createInitialReceiptScanState
  );

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (mq.matches) {
      dispatch({ type: "SET_REDUCED_MOTION", reduced: true });
    }
    const onChange = (e: MediaQueryListEvent) =>
      dispatch({ type: "SET_REDUCED_MOTION", reduced: e.matches });
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    const el = showcaseRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) =>
        dispatch({
          type: "SET_IN_VIEWPORT",
          inViewport: Boolean(entry?.isIntersecting),
        }),
      { threshold: 0.2 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Single timer independent of language/theme (zero duplicate timers)
  useEffect(() => {
    if (
      !state.playing ||
      !state.inViewport ||
      state.prefersReduced ||
      state.completed ||
      state.stage === "ready"
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      dispatch({ type: "TICK", deltaMs: TICK_INTERVAL_MS });
    }, TICK_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [
    state.completed,
    state.inViewport,
    state.playing,
    state.prefersReduced,
    state.stage,
  ]);

  const isRunning = isReceiptSequenceRunning(state.stage);
  const selectedAccountLabel = pickLang(
    language,
    RECEIPT_ACCOUNT_LABELS[state.selectedAccount]
  );

  const stageStatusLabel =
    state.stage === "ready"
      ? pickLang(language, { id: "Struk siap dipindai", en: "Receipt ready to scan" })
      : state.stage === "scanning"
        ? pickLang(language, { id: "Memindai struk simulasi…", en: "Scanning simulated receipt…" })
        : state.stage === "extracting"
          ? pickLang(language, {
              id: `Membaca detail (${state.extractStep}/5)…`,
              en: `Extracting details (${state.extractStep}/5)…`,
            })
          : state.stage === "account_confirm"
            ? pickLang(language, {
                id: "Mengonfirmasi akun pilihanmu",
                en: "Confirming your selected account",
              })
            : pickLang(language, { id: "Draf siap ditinjau", en: "Draft ready for review" });

  const selectAccount = (account: ReceiptDemoAccount) =>
    dispatch({ type: "SELECT_ACCOUNT", account });

  return (
    <SectionContainer id="scan-struk" labelledBy="receipt-heading">
      <MotionReveal>
        <SectionHeading
          id="receipt-heading"
          eyebrow="AI Receipt Scan"
          title={pickLang(language, {
            id: "Dari struk menjadi transaksi.",
            en: "From receipt to transaction.",
          })}
          description={pickLang(language, {
            id: "Foto struk belanja, pilih akun, dan biarkan AI membaca detailnya. Kamu tetap memegang kendali sebelum transaksi diposting.",
            en: "Capture a receipt, choose an account, and let AI read the details. You stay in control before posting.",
          })}
        />
      </MotionReveal>

      <MotionReveal delay={0.08} className="mt-8 sm:mt-10">
        <div className="mb-5 flex justify-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border landing-border-hairline landing-surface-soft px-3.5 py-1 text-xs font-medium text-foreground">
            <FlaskConical size={13} aria-hidden="true" />
            <span>
              {pickLang(language, {
                id: "Simulasi — tidak mengunggah gambar atau menyimpan transaksi.",
                en: "Simulation — no images uploaded or transactions saved.",
              })}
            </span>
          </span>
        </div>

        {/* Unified studio showcase with stable responsive geometry */}
        <div
          ref={showcaseRef}
          data-testid="receipt-showcase"
          data-stage={state.stage}
          className="mx-auto w-full rounded-[32px] border landing-border-hairline p-4 sm:p-7 lg:p-10"
          style={{
            background:
              "linear-gradient(180deg, color-mix(in srgb, var(--muted) 72%, var(--background)) 0%, color-mix(in srgb, var(--muted) 42%, var(--background)) 100%)",
            boxShadow: "var(--shadow)",
          }}
        >
          <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-[316px_40px_1fr] lg:gap-4">
            {/* LEFT: Physical thermal paper receipt + explicit account selector + primary scan CTA */}
            <div className="flex min-w-0 flex-col items-center gap-5">
              <PhysicalReceiptPaper
                stage={state.stage}
                extractStep={state.extractStep}
                stageElapsedMs={state.stageElapsedMs}
                prefersReduced={state.prefersReduced}
              />

              {/* Account selection (locked while actively scanning to prevent contradictory states) */}
              <div className="w-full max-w-[316px] space-y-2">
                <p
                  id="receipt-account-group-label"
                  className="text-center text-xs font-medium text-secondary"
                >
                  {pickLang(language, {
                    id: "Pilih akun untuk pengeluaran ini",
                    en: "Choose account for this expense",
                  })}
                </p>
                <div
                  role="radiogroup"
                  aria-labelledby="receipt-account-group-label"
                  className="grid grid-cols-3 gap-1.5"
                >
                  {RECEIPT_SCAN_ACCOUNTS.map((acc) => {
                    const selected = state.selectedAccount === acc;
                    return (
                      <button
                        key={acc}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        disabled={isRunning}
                        data-testid={`receipt-account-option-${acc}`}
                        onClick={() => selectAccount(acc)}
                        className={`min-h-11 rounded-2xl border px-2 py-2 text-center text-[11px] font-medium leading-tight transition-colors ${
                          selected
                            ? "border-primary bg-card text-foreground shadow-sm"
                            : "landing-border-hairline bg-background text-secondary hover:bg-card hover:text-foreground"
                        }`}
                      >
                        {pickLang(language, RECEIPT_ACCOUNT_LABELS[acc])}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Primary scan action + secondary playback controls */}
              <div className="flex w-full max-w-[316px] flex-col gap-2">
                {state.stage === "ready" && (
                  <button
                    type="button"
                    data-testid="receipt-scan-start"
                    onClick={() => dispatch({ type: "START_SCAN" })}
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
                )}

                {isRunning && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      data-testid="receipt-play-toggle"
                      aria-pressed={!state.playing}
                      disabled={state.prefersReduced}
                      onClick={() => dispatch({ type: "TOGGLE_PAUSE" })}
                      className="quiet min-h-11 gap-1.5 text-sm font-medium"
                    >
                      {state.playing ? (
                        <>
                          <Pause size={15} aria-hidden="true" />
                          <span>{pickLang(language, { id: "Jeda", en: "Pause" })}</span>
                        </>
                      ) : (
                        <>
                          <Play size={15} aria-hidden="true" />
                          <span>{pickLang(language, { id: "Lanjutkan", en: "Resume" })}</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      data-testid="receipt-reset"
                      onClick={() => dispatch({ type: "RESET" })}
                      className="quiet min-h-11 gap-1.5 text-sm font-medium"
                    >
                      <RotateCcw size={15} aria-hidden="true" />
                      <span>Reset</span>
                    </button>
                  </div>
                )}

                {state.stage === "draft_ready" && (
                  <div className="grid grid-cols-[1fr_auto] gap-2">
                    <button
                      type="button"
                      data-testid="receipt-replay"
                      onClick={() => dispatch({ type: "REPLAY" })}
                      className="cta min-h-12 gap-2 px-4 text-sm font-medium"
                    >
                      <RotateCcw size={15} aria-hidden="true" />
                      <span>
                        {pickLang(language, {
                          id: "Ulangi Simulasi",
                          en: "Replay Simulation",
                        })}
                      </span>
                    </button>
                    <button
                      type="button"
                      data-testid="receipt-reset"
                      onClick={() => dispatch({ type: "RESET" })}
                      className="quiet min-h-12 px-4 text-sm font-medium"
                    >
                      Reset
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* CENTER: Subtle information-transfer cue */}
            <div
              aria-hidden="true"
              className="flex items-center justify-center"
            >
              <span
                className="grid size-9 place-items-center rounded-full border landing-border-hairline bg-card transition-colors duration-300"
                style={{
                  color:
                    state.stage === "ready"
                      ? "var(--muted-foreground)"
                      : "var(--foreground)",
                }}
              >
                <ArrowDown size={16} className="lg:hidden" />
                <ArrowRight size={16} className="hidden lg:block" />
              </span>
            </div>

            {/* RIGHT: Stable-geometry structured extraction & final DuitPlus draft card */}
            <div
              data-testid="receipt-result-panel"
              className="flex min-h-[452px] min-w-0 flex-col justify-between gap-4 rounded-[26px] border landing-border-hairline bg-card p-5 sm:p-6 lg:min-h-[504px] lg:p-7"
              style={{ boxShadow: "var(--shadow)" }}
            >
              {/* Status header */}
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b landing-border-hairline pb-3.5">
                <div className="flex min-w-0 items-center gap-2">
                  {state.stage === "draft_ready" ? (
                    <CheckCircle2
                      size={16}
                      className="shrink-0 text-income"
                      aria-hidden="true"
                    />
                  ) : state.stage === "account_confirm" ? (
                    <UserCheck
                      size={16}
                      className="shrink-0 text-foreground"
                      aria-hidden="true"
                    />
                  ) : (
                    <Sparkles
                      size={16}
                      className="shrink-0 text-secondary"
                      aria-hidden="true"
                    />
                  )}
                  <span
                    role="status"
                    aria-live="polite"
                    className="truncate text-sm font-semibold text-foreground"
                  >
                    {stageStatusLabel}
                  </span>
                </div>

                <span className="shrink-0 rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-medium text-secondary">
                  {state.stage === "draft_ready"
                    ? pickLang(language, { id: "Langkah 5/5", en: "Step 5/5" })
                    : state.stage === "account_confirm"
                      ? pickLang(language, { id: "Langkah 4/5", en: "Step 4/5" })
                      : state.stage === "extracting"
                        ? pickLang(language, { id: "Langkah 3/5", en: "Step 3/5" })
                        : state.stage === "scanning"
                          ? pickLang(language, { id: "Langkah 2/5", en: "Step 2/5" })
                          : pickLang(language, { id: "Langkah 1/5", en: "Step 1/5" })}
                </span>
              </div>

              {/* Body area swapping cleanly inside stable height */}
              <div className="flex flex-1 flex-col justify-center">
                <AnimatePresence mode="wait">
                  {/* STAGE 1 — Meaningful ready overview */}
                  {state.stage === "ready" && (
                    <m.div
                      key="ready"
                      initial={state.prefersReduced ? false : { opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.25 }}
                      className="space-y-4"
                    >
                      <div className="space-y-1.5">
                        <p className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">
                          {pickLang(language, {
                            id: "Ubah struk kertas menjadi draf rapi.",
                            en: "Turn a paper receipt into a clean draft.",
                          })}
                        </p>
                        <p className="text-sm leading-relaxed text-secondary">
                          {pickLang(language, {
                            id: "Pilih akun demo di samping, lalu klik Simulasikan Scan untuk melihat prosesnya.",
                            en: "Pick a demo account, then click Simulate Scan to watch the transformation.",
                          })}
                        </p>
                      </div>

                      <div className="divide-y rounded-2xl border landing-border-hairline landing-surface-soft px-4 py-1 text-sm">
                        <div className="flex items-start gap-3 py-3">
                          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-card text-xs font-semibold text-foreground">
                            1
                          </span>
                          <p className="text-secondary">
                            {pickLang(language, {
                              id: "AI membaca merchant, nominal, dan saran kategori dari struk.",
                              en: "AI reads the merchant, total, and suggested category from the receipt.",
                            })}
                          </p>
                        </div>
                        <div className="flex items-start gap-3 py-3">
                          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-card text-xs font-semibold text-foreground">
                            2
                          </span>
                          <p className="text-secondary">
                            {pickLang(language, {
                              id: "Akun pilihanmu diprioritaskan: ",
                              en: "Your selected account takes precedence: ",
                            })}
                            <strong
                              data-testid="receipt-ready-account"
                              className="font-semibold text-foreground"
                            >
                              {selectedAccountLabel}
                            </strong>
                            .
                          </p>
                        </div>
                        <div className="flex items-start gap-3 py-3">
                          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-card text-xs font-semibold text-foreground">
                            3
                          </span>
                          <p className="text-secondary">
                            {pickLang(language, {
                              id: "Tersimpan sebagai draf — saldo belum berubah sebelum diposting.",
                              en: "Saved as a draft — balances stay unchanged until posted.",
                            })}
                          </p>
                        </div>
                      </div>
                    </m.div>
                  )}

                  {/* STAGES 2–4 — Extraction & User Account Confirmation */}
                  {(state.stage === "scanning" ||
                    state.stage === "extracting" ||
                    state.stage === "account_confirm") && (
                    <m.div
                      key="extracting-panel"
                      initial={state.prefersReduced ? false : { opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.25 }}
                      className="space-y-3"
                    >
                      <div className="flex items-center justify-between text-xs font-medium text-secondary">
                        <span>
                          {pickLang(language, {
                            id: "Informasi dari Struk (Simulasi AI)",
                            en: "Extracted from Receipt (Simulated AI)",
                          })}
                        </span>
                        <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-foreground">
                          {pickLang(language, { id: "Saran AI", en: "AI Suggestion" })}
                        </span>
                      </div>

                      <div className="grid gap-2.5 sm:grid-cols-2">
                        {/* Merchant */}
                        <div
                          className={`rounded-2xl border p-3.5 transition-colors duration-200 ${
                            state.extractStep >= 1
                              ? "border-primary bg-card"
                              : "landing-border-hairline landing-surface-soft"
                          }`}
                        >
                          <p className="text-[11px] text-secondary">Merchant</p>
                          <p
                            data-testid="receipt-merchant"
                            className="mt-1 truncate text-sm font-semibold text-foreground"
                          >
                            {state.extractStep >= 1
                              ? RECEIPT_SCAN_CONTENT.merchantUpper
                              : pickLang(language, { id: "Menunggu…", en: "Waiting…" })}
                          </p>
                        </div>

                        {/* Total */}
                        <div
                          className={`rounded-2xl border p-3.5 transition-colors duration-200 ${
                            state.extractStep >= 4
                              ? "border-primary bg-card"
                              : "landing-border-hairline landing-surface-soft"
                          }`}
                        >
                          <p className="text-[11px] text-secondary">
                            {pickLang(language, { id: "Total Pengeluaran", en: "Total Expense" })}
                          </p>
                          <p
                            data-testid="receipt-amount"
                            className="amount mt-1 text-sm font-bold text-foreground"
                          >
                            {state.extractStep >= 4 ? (
                              <AnimatedNumber
                                value={RECEIPT_SCAN_CONTENT.totalMinor}
                                durationMs={520}
                              />
                            ) : (
                              pickLang(language, { id: "Menunggu…", en: "Waiting…" })
                            )}
                          </p>
                        </div>

                        {/* Detected items (context only — single Rp60.000 expense draft) */}
                        <div
                          className={`rounded-2xl border p-3.5 transition-colors duration-200 sm:col-span-2 ${
                            state.extractStep >= 2
                              ? "landing-border-hairline bg-card"
                              : "landing-border-hairline landing-surface-soft"
                          }`}
                        >
                          <p className="text-[11px] text-secondary">
                            {pickLang(language, {
                              id: "Detail Item Terbaca (digabung jadi 1 transaksi)",
                              en: "Detected Items (combined into 1 transaction)",
                            })}
                          </p>
                          <div className="mt-1.5 flex flex-wrap gap-2 text-xs font-medium text-foreground">
                            {state.extractStep >= 2 ? (
                              <span className="rounded-full bg-muted px-2.5 py-1">
                                Matcha Latte · Rp35.000
                              </span>
                            ) : (
                              <span className="text-secondary">
                                {pickLang(language, { id: "Menunggu…", en: "Waiting…" })}
                              </span>
                            )}
                            {state.extractStep >= 3 && (
                              <span className="rounded-full bg-muted px-2.5 py-1">
                                Croissant · Rp25.000
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Suggested category */}
                        <div
                          className={`rounded-2xl border p-3.5 transition-colors duration-200 sm:col-span-2 ${
                            state.extractStep >= 5
                              ? "border-primary bg-card"
                              : "landing-border-hairline landing-surface-soft"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-[11px] text-secondary">
                              {pickLang(language, {
                                id: "Saran Kategori",
                                en: "Suggested Category",
                              })}
                            </p>
                            {state.extractStep >= 5 && (
                              <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-secondary">
                                {pickLang(language, { id: "Dapat diubah", en: "Editable" })}
                              </span>
                            )}
                          </div>
                          <p
                            data-testid="receipt-category"
                            className="mt-1 text-sm font-semibold text-foreground"
                          >
                            {state.extractStep >= 5
                              ? pickLang(language, RECEIPT_SCAN_CONTENT.suggestedCategory)
                              : pickLang(language, { id: "Menunggu…", en: "Waiting…" })}
                          </p>
                        </div>
                      </div>

                      {/* Stage 4 — Explicit User Account Confirmation */}
                      <m.div
                        data-testid="receipt-account-confirm"
                        animate={{
                          opacity: state.stage === "account_confirm" ? 1 : 0.72,
                        }}
                        className={`rounded-2xl border p-3.5 transition-colors duration-200 ${
                          state.stage === "account_confirm"
                            ? "border-primary bg-card shadow-sm"
                            : "landing-border-hairline landing-surface-soft"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                            <UserCheck size={14} aria-hidden="true" />
                            <span>
                              {pickLang(language, {
                                id: "Akun Pilihanmu",
                                en: "Your Selected Account",
                              })}
                            </span>
                          </span>
                          <span
                            data-testid="receipt-account"
                            className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-semibold text-onprimary"
                          >
                            {selectedAccountLabel}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-secondary">
                          {pickLang(language, {
                            id: "AI membaca struk. Kamu menentukan akunnya.",
                            en: "AI reads the receipt. You choose the account.",
                          })}
                        </p>
                      </m.div>
                    </m.div>
                  )}

                  {/* STAGE 5 — Authentic DuitPlus Final Draft Card (NO smartphone frame) */}
                  {state.stage === "draft_ready" && (
                    <m.div
                      key="draft-ready"
                      initial={state.prefersReduced ? false : { opacity: 0, y: 12, scale: 0.985 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
                      className="space-y-4"
                    >
                      {/* Concise extracted summary strip */}
                      <div className="grid grid-cols-2 gap-2.5 text-xs">
                        <div className="rounded-2xl border landing-border-hairline landing-surface-soft px-3.5 py-2.5">
                          <p className="text-[10.5px] text-secondary">Merchant</p>
                          <p
                            data-testid="receipt-merchant"
                            className="mt-0.5 truncate font-semibold text-foreground"
                          >
                            {RECEIPT_SCAN_CONTENT.merchantTitle}
                          </p>
                        </div>
                        <div className="rounded-2xl border landing-border-hairline landing-surface-soft px-3.5 py-2.5">
                          <p className="text-[10.5px] text-secondary">
                            {pickLang(language, { id: "Total", en: "Total" })}
                          </p>
                          <p
                            data-testid="receipt-amount"
                            className="amount mt-0.5 font-semibold text-foreground"
                          >
                            {RECEIPT_SCAN_CONTENT.totalFormatted}
                          </p>
                        </div>
                        <div className="rounded-2xl border landing-border-hairline landing-surface-soft px-3.5 py-2.5">
                          <p className="text-[10.5px] text-secondary">
                            {pickLang(language, { id: "Saran Kategori", en: "Suggested Category" })}
                          </p>
                          <p
                            data-testid="receipt-category"
                            className="mt-0.5 truncate font-semibold text-foreground"
                          >
                            {pickLang(language, RECEIPT_SCAN_CONTENT.suggestedCategory)}
                          </p>
                        </div>
                        <div className="rounded-2xl border landing-border-hairline landing-surface-soft px-3.5 py-2.5">
                          <p className="text-[10.5px] text-secondary">
                            {pickLang(language, { id: "Akun Pilihanmu", en: "Selected Account" })}
                          </p>
                          <p
                            data-testid="receipt-account"
                            className="mt-0.5 truncate font-semibold text-foreground"
                          >
                            {selectedAccountLabel}
                          </p>
                        </div>
                      </div>

                      {/* Authentic DuitPlus Transaction Draft Card */}
                      <div
                        data-testid="receipt-draft-preview"
                        className="rounded-[24px] border border-primary bg-background p-4 sm:p-5"
                        style={{ boxShadow: "var(--shadow)" }}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="flex min-w-0 flex-1 items-start gap-3">
                            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-muted text-foreground">
                              <Utensils size={17} aria-hidden="true" />
                            </span>
                            <div className="min-w-0">
                              <p className="text-base font-semibold text-foreground">
                                {RECEIPT_SCAN_CONTENT.merchantTitle}
                              </p>
                              <p className="mt-0.5 break-words text-xs text-secondary">
                                {selectedAccountLabel} ·{" "}
                                {pickLang(language, RECEIPT_SCAN_CONTENT.suggestedCategory)} ·{" "}
                                {pickLang(language, RECEIPT_SCAN_CONTENT.txType)}
                              </p>
                            </div>
                          </div>

                          <div className="shrink-0 text-right">
                            <p className="amount text-lg font-bold text-expense">
                              {formatDemoIdr(-RECEIPT_SCAN_CONTENT.totalMinor, {
                                signed: true,
                              })}
                            </p>
                            <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-semibold text-[var(--warning)]">
                              <FileClock size={11} aria-hidden="true" />
                              {pickLang(language, RECEIPT_SCAN_CONTENT.status)}
                            </span>
                          </div>
                        </div>

                        <div
                          aria-hidden="true"
                          className="mt-4 flex items-center justify-end gap-2 border-t landing-border-hairline pt-3.5"
                        >
                          <span className="inline-flex items-center gap-1.5 rounded-full border landing-border-hairline bg-card px-3.5 py-1.5 text-xs font-medium text-foreground">
                            <Pencil size={12} />
                            Edit
                          </span>
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-1.5 text-xs font-semibold text-onprimary">
                            <Check size={13} />
                            {pickLang(language, { id: "Posting", en: "Post" })}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-start gap-2 rounded-2xl border landing-border-hairline landing-surface-soft px-4 py-3 text-xs leading-relaxed text-secondary">
                        <CheckCircle2
                          size={15}
                          className="mt-0.5 shrink-0 text-income"
                          aria-hidden="true"
                        />
                        <span>
                          <strong className="font-semibold text-foreground">
                            {pickLang(language, {
                              id: "Draf siap ditinjau.",
                              en: "Draft ready for review.",
                            })}
                          </strong>{" "}
                          {pickLang(language, {
                            id: "Saldo belum berubah.",
                            en: "Your balance has not changed.",
                          })}
                        </span>
                      </div>
                    </m.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Footer principle note */}
              <p className="border-t landing-border-hairline pt-3.5 text-xs leading-relaxed text-secondary">
                {pickLang(language, {
                  id: "Pilihan akun eksplisit oleh pengguna selalu diprioritaskan di atas saran otomatis AI.",
                  en: "Explicit user account selection always takes precedence over AI inference.",
                })}
              </p>
            </div>
          </div>
        </div>
      </MotionReveal>
    </SectionContainer>
  );
}
