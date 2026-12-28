"use client";

import React from "react";
import { AnimatePresence, m } from "motion/react";
import {
  ArrowLeftRight,
  ArrowUpRight,
  Bell,
  Camera,
  ChartNoAxesCombined,
  Check,
  FileClock,
  History,
  Landmark,
  LayoutDashboard,
  Pencil,
  Plus,
  ShoppingBag,
  Sparkles,
  TrainFront,
  Utensils,
  Wallet,
  WalletCards,
} from "lucide-react";
import { useApp } from "@/components/Providers";
import { pickLang } from "@/lib/landing/demo-data";
import type { ShortcutStageId } from "@/lib/landing/demo-types";
import {
  SHORTCUT_DEMO_ACCOUNTS,
  SHORTCUT_DEMO_CATEGORIES,
  SHORTCUT_DEMO_TRANSACTION,
  SHORTCUT_MENU_OPTIONS,
} from "@/components/landing/shortcuts/shortcuts-storyboard";

const MENU_ICONS = {
  expense: Wallet,
  income: ArrowUpRight,
  transfer: ArrowLeftRight,
  scan: Camera,
} as const;

const CATEGORY_ICONS = {
  food: Utensils,
  transport: TrainFront,
  shopping: ShoppingBag,
} as const;

const KEYPAD_KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "000", "0", "⌫"] as const;

interface ShortcutsPhoneStageProps {
  stage: ShortcutStageId;
  beat: number;
  stageElapsedMs: number;
  prefersReduced: boolean;
}

function TapIndicator({ className = "" }: { className?: string }) {
  return (
    <m.span
      aria-hidden="true"
      initial={{ opacity: 0, scale: 0.72 }}
      animate={{ opacity: [0, 0.95, 0.55], scale: [0.72, 1.08, 0.94] }}
      transition={{ duration: 0.48, ease: [0.22, 1, 0.36, 1] }}
      className={`pointer-events-none absolute z-20 grid size-9 place-items-center rounded-full ${className}`}
      style={{
        backgroundColor: "color-mix(in srgb, var(--foreground) 14%, transparent)",
        border: "1.5px solid color-mix(in srgb, var(--foreground) 45%, transparent)",
        boxShadow: "0 4px 14px color-mix(in srgb, var(--foreground) 18%, transparent)",
      }}
    >
      <span className="size-2.5 rounded-full bg-foreground" />
    </m.span>
  );
}

export function ShortcutsPhoneStage({
  stage,
  beat,
  stageElapsedMs,
  prefersReduced,
}: ShortcutsPhoneStageProps) {
  const { language } = useApp();

  // Smooth typed amount animation during Stage 2 Beat 0
  const amountStep =
    stage === 2 && beat === 0 && !prefersReduced
      ? Math.min(3, Math.floor(stageElapsedMs / 360))
      : 3;
  const displayedAmount =
    stage > 2 || (stage === 2 && beat >= 1) || amountStep >= 3
      ? "Rp35.000"
      : amountStep === 2
        ? "Rp35.000"
        : amountStep === 1
          ? "Rp3.500"
          : "Rp3";
  const activeKey =
    stage === 2 && beat === 0 && !prefersReduced
      ? amountStep === 0
        ? "3"
        : amountStep === 1
          ? "5"
          : "000"
      : null;

  // Smooth description reveal during Stage 2 Beat 1
  const fullDesc = pickLang(language, SHORTCUT_DEMO_TRANSACTION.description);
  const typedDesc =
    stage === 2 && beat === 1 && !prefersReduced
      ? fullDesc.slice(
          0,
          Math.max(
            2,
            Math.min(
              fullDesc.length,
              Math.ceil(((stageElapsedMs - 1650) / 1100) * fullDesc.length)
            )
          )
        )
      : fullDesc;

  const isSheetVisible = stage === 0 && beat >= 1 || stage === 1 || stage === 2;
  const islandExpanded = stage === 3 && beat >= 0;

  return (
    <div
      data-testid="shortcuts-phone-frame"
      aria-label={pickLang(language, {
        id: "Pratinjau visual alur Apple Shortcuts di ponsel",
        en: "Visual preview of the Apple Shortcuts workflow on a phone",
      })}
      role="img"
      className="relative mx-auto w-[272px] max-w-full shrink-0 select-none"
    >
      {/* Subtle ambient glow grounded beneath device */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-x-6 -bottom-6 h-24 rounded-full blur-2xl"
        style={{
          background:
            "radial-gradient(closest-side, color-mix(in srgb, var(--foreground) 14%, transparent), transparent)",
        }}
      />

      {/* Hardware side buttons */}
      <span
        aria-hidden="true"
        className="absolute -left-[3px] top-[98px] h-8 w-[3px] rounded-l-full"
        style={{
          background:
            "linear-gradient(180deg, color-mix(in srgb, var(--card-border) 95%, #fff), var(--primary))",
        }}
      />
      <span
        aria-hidden="true"
        className="absolute -left-[3px] top-[142px] h-11 w-[3px] rounded-l-full"
        style={{
          background:
            "linear-gradient(180deg, color-mix(in srgb, var(--card-border) 95%, #fff), var(--primary))",
        }}
      />
      <span
        aria-hidden="true"
        className="absolute -right-[3px] top-[128px] h-14 w-[3px] rounded-r-full"
        style={{
          background:
            "linear-gradient(180deg, color-mix(in srgb, var(--card-border) 95%, #fff), var(--primary))",
        }}
      />

      {/* Outer precision metallic chassis */}
      <div
        className="relative rounded-[48px] p-[3px]"
        style={{
          background:
            "linear-gradient(145deg, color-mix(in srgb, var(--foreground) 22%, #e5e5e7) 0%, color-mix(in srgb, var(--card-border) 88%, #757575) 38%, color-mix(in srgb, var(--foreground) 16%, #a8a9ad) 72%, color-mix(in srgb, var(--card-border) 92%, #ffffff) 100%)",
          boxShadow:
            "0 34px 80px -24px rgba(0, 0, 0, 0.28), 0 10px 26px -10px rgba(0, 0, 0, 0.14), inset 0 1px 1px rgba(255, 255, 255, 0.45)",
        }}
      >
        {/* Thin dark inner bezel */}
        <div
          className="overflow-hidden rounded-[45px] p-[7px]"
          style={{ backgroundColor: "#141416" }}
        >
          {/* Persistent live screen canvas (never flashes blank between stages) */}
          <div
            data-testid="shortcuts-phone-screen"
            data-stage={stage}
            data-beat={beat}
            aria-live="off"
            className="relative flex h-[504px] w-full flex-col overflow-hidden rounded-[38px] bg-background sm:h-[528px]"
          >
            {/* Calm monochrome wallpaper backdrop for Stages 0–3 */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  "radial-gradient(120% 75% at 50% 0%, color-mix(in srgb, var(--muted) 92%, var(--card)) 0%, var(--background) 68%, color-mix(in srgb, var(--muted) 68%, var(--background)) 100%)",
              }}
            />

            {/* Persistent top status bar + Dynamic Island */}
            <div className="relative z-30 flex h-11 shrink-0 items-center justify-between px-5 pt-1 text-[11px] font-semibold text-foreground">
              <span className="tabular-nums">09:41</span>
              <m.div
                animate={{
                  width: islandExpanded ? 116 : 86,
                  height: islandExpanded ? 24 : 22,
                }}
                transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
                className="flex items-center justify-center rounded-full"
                style={{ backgroundColor: "#0d0d0f" }}
              >
                {islandExpanded && (
                  <m.span
                    initial={{ opacity: 0, scale: 0.85 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="flex items-center gap-1.5 text-[9px] font-medium"
                    style={{ color: "#e5e5e7" }}
                  >
                    <span
                      className="size-1.5 rounded-full"
                      style={{ backgroundColor: "#4ade80" }}
                    />
                    DuitPlus
                  </m.span>
                )}
              </m.div>
              <div className="flex items-center gap-1" aria-hidden="true">
                <span className="h-1.5 w-[2px] rounded-full bg-foreground" />
                <span className="h-2 w-[2px] rounded-full bg-foreground" />
                <span className="h-2.5 w-[2px] rounded-full bg-foreground" />
                <span className="ml-1 h-2.5 w-4 rounded-[3px] border border-foreground p-[1px]">
                  <span className="block h-full w-3 rounded-[1px] bg-foreground" />
                </span>
              </div>
            </div>

            {/* Main interactive canvas area */}
            <div className="relative z-10 flex min-w-0 flex-1 flex-col overflow-hidden px-3 pb-2 pt-1">
              {/* Background Home-screen Shortcuts grid (always present under Stages 0–3 sheets) */}
              {stage <= 3 && (
                <div
                  className="flex flex-1 flex-col gap-3 pt-2 transition-transform duration-300"
                  style={{
                    transform: isSheetVisible ? "scale(0.955) translateY(-6px)" : "scale(1)",
                    opacity: isSheetVisible ? 0.45 : stage === 3 ? 0.3 : 1,
                  }}
                >
                  {/* Mini balance widget */}
                  <div
                    className="rounded-[24px] border landing-border-hairline bg-card p-3.5"
                    style={{ boxShadow: "var(--shadow)" }}
                  >
                    <div className="flex items-center justify-between text-[10px] font-medium text-secondary">
                      <span>DuitPlus · Demo</span>
                      <span>IDR</span>
                    </div>
                    <p className="amount mt-1 text-lg font-bold tracking-tight text-foreground">
                      Rp18.450.000
                    </p>
                    <p className="mt-0.5 text-[10px] text-secondary">
                      {stage === 3
                        ? pickLang(language, {
                            id: "Saldo belum berubah (draf menunggu tinjauan)",
                            en: "Balance unchanged (draft pending review)",
                          })
                        : pickLang(language, {
                            id: "BRI Demo · BCA Demo · Tunai",
                            en: "BRI Demo · BCA Demo · Cash",
                          })}
                    </p>
                  </div>

                  {/* Quick Shortcut tiles */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div
                      className="relative overflow-hidden rounded-[22px] p-3.5 text-onprimary transition-transform duration-200"
                      style={{
                        background: "var(--metal-gradient)",
                        transform:
                          stage === 0 && beat === 0 ? "scale(0.96)" : "scale(1)",
                        boxShadow:
                          "0 10px 24px -10px color-mix(in srgb, var(--primary) 55%, transparent)",
                      }}
                    >
                      <div className="flex items-center justify-between">
                        <WalletCards size={18} aria-hidden="true" />
                        <Sparkles size={13} aria-hidden="true" />
                      </div>
                      <p className="mt-5 text-xs font-semibold leading-tight">
                        DuitPlus
                      </p>
                      <p className="mt-0.5 text-[10px]" style={{ opacity: 0.85 }}>
                        {pickLang(language, { id: "Catat Cepat", en: "Quick Log" })}
                      </p>
                      {stage === 0 && beat === 0 && (
                        <TapIndicator className="right-3 top-3" />
                      )}
                    </div>

                    <div className="rounded-[22px] border landing-border-hairline bg-card p-3.5">
                      <Camera size={18} className="text-secondary" aria-hidden="true" />
                      <p className="mt-5 text-xs font-semibold text-foreground">
                        {pickLang(language, { id: "Scan Struk", en: "Scan Receipt" })}
                      </p>
                      <p className="mt-0.5 text-[10px] text-secondary">
                        {pickLang(language, { id: "Kamera / Galeri", en: "Camera / Gallery" })}
                      </p>
                    </div>
                  </div>

                  {/* Subtle placeholder rows echoing real home layout */}
                  <div className="grid grid-cols-4 gap-2 pt-1" aria-hidden="true">
                    {[0, 1, 2, 3].map((i) => (
                      <div key={i} className="flex flex-col items-center gap-1.5">
                        <span className="size-11 rounded-[15px] border landing-border-hairline bg-card" />
                        <span className="h-1.5 w-8 rounded-full bg-muted" />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Rising translucent Shortcut Sheet for Stages 0, 1, 2 */}
              <AnimatePresence>
                {isSheetVisible && (
                  <m.div
                    key="shortcut-sheet"
                    initial={prefersReduced ? false : { y: "100%", opacity: 0.6 }}
                    animate={{ y: 0, opacity: 1 }}
                    exit={prefersReduced ? { opacity: 0 } : { y: "100%", opacity: 0 }}
                    transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
                    className="absolute inset-x-2.5 bottom-1.5 z-20 flex max-h-[88%] flex-col overflow-hidden rounded-[28px] border landing-border-hairline p-3.5 backdrop-blur-xl"
                    style={{
                      backgroundColor:
                        "color-mix(in srgb, var(--card) 94%, transparent)",
                      boxShadow: "0 -12px 36px -14px rgba(0, 0, 0, 0.22)",
                    }}
                  >
                    <div className="mx-auto mb-2.5 h-1 w-9 rounded-full bg-line" />

                    <AnimatePresence mode="wait">
                      {/* STAGE 0 — Menu */}
                      {stage === 0 && (
                        <m.div
                          key="sheet-s0"
                          initial={prefersReduced ? false : { opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -8 }}
                          transition={{ duration: 0.24 }}
                          className="space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2 px-0.5">
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="brand-mark grid size-6 shrink-0 place-items-center rounded-[8px]">
                                <WalletCards size={12} aria-hidden="true" />
                              </span>
                              <p className="truncate whitespace-nowrap text-xs font-semibold text-foreground">
                                DuitPlus
                              </p>
                            </div>
                            <span className="shrink-0 whitespace-nowrap rounded-full bg-muted px-2.5 py-0.5 text-[10px] font-medium text-secondary">
                              {pickLang(language, { id: "Pilih jenis", en: "Choose type" })}
                            </span>
                          </div>

                          <div className="space-y-1.5">
                            {SHORTCUT_MENU_OPTIONS.map((opt) => {
                              const Icon = MENU_ICONS[opt.id];
                              const selected = opt.id === "expense" && beat >= 2;
                              return (
                                <div
                                  key={opt.id}
                                  className={`relative flex items-center justify-between rounded-2xl border px-3 py-2.5 text-xs font-medium transition-colors duration-200 sm:text-[13px] ${
                                    selected
                                      ? "border-primary bg-muted text-foreground"
                                      : "landing-border-hairline bg-card text-foreground"
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5">
                                    <span className="grid size-7 place-items-center rounded-xl bg-muted text-foreground">
                                      <Icon size={14} aria-hidden="true" />
                                    </span>
                                    <span>{pickLang(language, opt.label)}</span>
                                  </div>
                                  {selected ? (
                                    <span className="grid size-5 place-items-center rounded-full bg-primary text-onprimary">
                                      <Check size={11} aria-hidden="true" />
                                    </span>
                                  ) : (
                                    <span className="size-4 rounded-full border landing-border-hairline" />
                                  )}
                                  {opt.id === "expense" && beat === 2 && (
                                    <TapIndicator className="right-6 top-1" />
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </m.div>
                      )}

                      {/* STAGE 1 — Select Account & Category */}
                      {stage === 1 && (
                        <m.div
                          key="sheet-s1"
                          initial={prefersReduced ? false : { opacity: 0, x: 16 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: -16 }}
                          transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
                          className="space-y-3"
                        >
                          <div className="flex items-center justify-between gap-2 px-0.5">
                            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-[10px] font-semibold text-foreground">
                              <Wallet size={11} aria-hidden="true" />
                              {pickLang(language, SHORTCUT_DEMO_TRANSACTION.type)}
                            </span>
                            {beat >= 1 && (
                              <m.span
                                initial={prefersReduced ? false : { opacity: 0, scale: 0.9 }}
                                animate={{ opacity: 1, scale: 1 }}
                                className="rounded-full border border-primary bg-card px-2.5 py-0.5 text-[10px] font-semibold text-foreground"
                              >
                                {SHORTCUT_DEMO_TRANSACTION.account}
                              </m.span>
                            )}
                          </div>

                          {/* Account selector */}
                          <div className="space-y-1.5">
                            <p className="px-0.5 text-[10px] font-semibold uppercase tracking-wide text-secondary">
                              {pickLang(language, { id: "Akun", en: "Account" })}
                            </p>
                            <div className="space-y-1.5">
                              {SHORTCUT_DEMO_ACCOUNTS.map((acc) => {
                                const isBri = acc === SHORTCUT_DEMO_TRANSACTION.account;
                                const selected = isBri && beat >= 1;
                                const compactHide = beat >= 2 && !isBri;
                                if (compactHide) return null;
                                return (
                                  <div
                                    key={acc}
                                    className={`relative flex items-center justify-between rounded-2xl border px-3 py-2 text-xs font-medium ${
                                      selected
                                        ? "border-primary bg-muted text-foreground"
                                        : "landing-border-hairline bg-card text-foreground"
                                    }`}
                                  >
                                    <span className="flex items-center gap-2">
                                      <Landmark size={13} className="text-secondary" aria-hidden="true" />
                                      <span>{acc}</span>
                                    </span>
                                    {selected && (
                                      <span className="grid size-4 place-items-center rounded-full bg-primary text-onprimary">
                                        <Check size={10} aria-hidden="true" />
                                      </span>
                                    )}
                                    {isBri && beat === 1 && (
                                      <TapIndicator className="right-6 top-0.5" />
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>

                          {/* Category selector */}
                          <m.div
                            animate={{ opacity: beat >= 1 ? 1 : 0.42 }}
                            className="space-y-1.5"
                          >
                            <p className="px-0.5 text-[10px] font-semibold uppercase tracking-wide text-secondary">
                              {pickLang(language, { id: "Kategori", en: "Category" })}
                            </p>
                            <div className="space-y-1.5">
                              {SHORTCUT_DEMO_CATEGORIES.map((cat) => {
                                const Icon = CATEGORY_ICONS[cat.id as keyof typeof CATEGORY_ICONS];
                                const isFood = cat.id === "food";
                                const selected = isFood && beat >= 2;
                                return (
                                  <div
                                    key={cat.id}
                                    className={`relative flex items-center justify-between rounded-2xl border px-3 py-2 text-xs font-medium transition-colors duration-200 ${
                                      selected
                                        ? "border-primary bg-muted text-foreground"
                                        : "landing-border-hairline bg-card text-foreground"
                                    }`}
                                  >
                                    <span className="flex items-center gap-2">
                                      <Icon size={13} className="text-secondary" aria-hidden="true" />
                                      <span>{pickLang(language, cat.label)}</span>
                                    </span>
                                    {selected && (
                                      <span className="grid size-4 place-items-center rounded-full bg-primary text-onprimary">
                                        <Check size={10} aria-hidden="true" />
                                      </span>
                                    )}
                                    {isFood && beat === 2 && (
                                      <TapIndicator className="right-6 top-0.5" />
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </m.div>
                        </m.div>
                      )}

                      {/* STAGE 2 — Enter Transaction Details */}
                      {stage === 2 && (
                        <m.div
                          key="sheet-s2"
                          initial={prefersReduced ? false : { opacity: 0, x: 16 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, y: 12 }}
                          transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
                          className="space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center gap-1 text-[10px] font-medium text-secondary">
                            <span className="rounded-full bg-muted px-2 py-0.5 text-foreground">
                              {SHORTCUT_DEMO_TRANSACTION.account}
                            </span>
                            <span>·</span>
                            <span className="truncate">
                              {pickLang(language, SHORTCUT_DEMO_TRANSACTION.category)}
                            </span>
                          </div>

                          {/* Amount display */}
                          <div
                            className={`rounded-2xl border px-3.5 py-2.5 ${
                              beat === 0
                                ? "border-primary bg-card"
                                : "landing-border-hairline landing-surface-soft"
                            }`}
                          >
                            <p className="text-[10px] text-secondary">
                              {pickLang(language, { id: "Nominal", en: "Amount" })}
                            </p>
                            <p className="amount mt-0.5 text-2xl font-bold tracking-tight text-foreground">
                              {displayedAmount}
                              {beat === 0 && !prefersReduced && (
                                <span
                                  aria-hidden="true"
                                  className="ml-0.5 inline-block h-5 w-[1.5px] animate-pulse bg-primary align-middle"
                                />
                              )}
                            </p>
                          </div>

                          {/* Description field */}
                          <div
                            className={`rounded-2xl border px-3.5 py-2 ${
                              beat === 1
                                ? "border-primary bg-card"
                                : "landing-border-hairline landing-surface-soft"
                            }`}
                          >
                            <p className="text-[10px] text-secondary">
                              {pickLang(language, { id: "Deskripsi", en: "Description" })}
                            </p>
                            <p className="mt-0.5 min-h-[20px] text-sm font-medium text-foreground">
                              {beat >= 1 ? typedDesc : "—"}
                              {beat === 1 && !prefersReduced && (
                                <span
                                  aria-hidden="true"
                                  className="ml-0.5 inline-block h-3.5 w-[1.5px] animate-pulse bg-primary align-middle"
                                />
                              )}
                            </p>
                          </div>

                          {/* Compact numeric keypad */}
                          <div className="grid grid-cols-3 gap-1.5 pt-0.5" aria-hidden="true">
                            {KEYPAD_KEYS.map((key) => {
                              const pressed = activeKey === key;
                              return (
                                <div
                                  key={key}
                                  className={`grid h-7 place-items-center rounded-xl text-[11px] font-semibold tabular-nums transition-all duration-150 ${
                                    pressed
                                      ? "scale-95 bg-primary text-onprimary"
                                      : "bg-muted text-foreground"
                                  }`}
                                >
                                  {key}
                                </div>
                              );
                            })}
                          </div>

                          <div
                            className={`relative flex items-center justify-center gap-1.5 rounded-full py-2 text-xs font-semibold transition-transform duration-150 ${
                              beat >= 2
                                ? "scale-[0.98] bg-primary text-onprimary"
                                : "landing-surface-soft text-foreground"
                            }`}
                          >
                            <Check size={13} aria-hidden="true" />
                            <span>{pickLang(language, { id: "Selesai", en: "Done" })}</span>
                            {beat === 2 && <TapIndicator className="right-8 -top-1" />}
                          </div>
                        </m.div>
                      )}
                    </AnimatePresence>
                  </m.div>
                )}
              </AnimatePresence>

              {/* STAGE 3 — Draft Created Notification Banner */}
              <AnimatePresence>
                {stage === 3 && (
                  <m.div
                    key="draft-notification"
                    initial={prefersReduced ? false : { y: -90, opacity: 0, scale: 0.96 }}
                    animate={{ y: 0, opacity: 1, scale: 1 }}
                    exit={prefersReduced ? { opacity: 0 } : { y: -20, opacity: 0 }}
                    transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                    className="absolute inset-x-2 top-2 z-30 min-w-0 space-y-2.5"
                  >
                    <div
                      className="min-w-0 rounded-[22px] border landing-border-hairline p-3 backdrop-blur-xl"
                      style={{
                        backgroundColor:
                          "color-mix(in srgb, var(--card) 96%, transparent)",
                        boxShadow:
                          "0 18px 42px -14px rgba(0, 0, 0, 0.28), 0 2px 8px rgba(0, 0, 0, 0.08)",
                      }}
                    >
                      <div className="flex min-w-0 items-start gap-2.5">
                        <span className="brand-mark grid size-8 shrink-0 place-items-center rounded-[10px]">
                          <Bell size={15} aria-hidden="true" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 items-center justify-between gap-2">
                            <p className="truncate text-[11px] font-semibold text-foreground">
                              DuitPlus
                            </p>
                            <span className="shrink-0 whitespace-nowrap text-[9.5px] text-secondary">
                              {pickLang(language, { id: "Baru saja", en: "Now" })}
                            </span>
                          </div>
                          <p className="mt-0.5 break-words text-[11.5px] font-medium leading-snug text-foreground">
                            {pickLang(language, {
                              id: "Transaksi berhasil dicatat",
                              en: "Transaction recorded",
                            })}
                          </p>
                          <p className="amount mt-0.5 break-words text-[11px] leading-snug text-secondary">
                            {pickLang(language, SHORTCUT_DEMO_TRANSACTION.description)} ·{" "}
                            {SHORTCUT_DEMO_TRANSACTION.amountFormatted}
                          </p>
                          <div className="mt-2 inline-flex max-w-full items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[9.5px] font-semibold text-[var(--warning)]">
                            <FileClock size={10} className="shrink-0" aria-hidden="true" />
                            <span className="truncate">
                              {pickLang(language, {
                                id: "Draf siap ditinjau",
                                en: "Draft ready to review",
                              })}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {beat >= 1 && (
                      <m.div
                        initial={prefersReduced ? false : { opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.28 }}
                        className="break-words rounded-2xl border landing-border-hairline bg-card px-3 py-2 text-center text-[10.5px] font-medium leading-snug text-secondary"
                        style={{ boxShadow: "var(--shadow)" }}
                      >
                        {SHORTCUT_DEMO_TRANSACTION.account} ·{" "}
                        {pickLang(language, SHORTCUT_DEMO_TRANSACTION.category)} ·{" "}
                        <span className="text-foreground">
                          {pickLang(language, {
                            id: "Saldo belum berubah",
                            en: "Balance unchanged",
                          })}
                        </span>
                      </m.div>
                    )}
                  </m.div>
                )}
              </AnimatePresence>

              {/* STAGE 4 — DuitPlus Mobile Web Drafts Review */}
              <AnimatePresence>
                {stage === 4 && (
                  <m.div
                    key="duitplus-drafts-view"
                    initial={prefersReduced ? false : { opacity: 0, scale: 0.96, y: 14 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
                    className="relative z-20 flex min-w-0 flex-1 flex-col justify-between pt-1"
                  >
                    <div className="min-w-0 space-y-2.5">
                      {/* Authentic DuitPlus mobile top header */}
                      <div className="flex min-w-0 items-center justify-between gap-2 px-0.5">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="brand-mark grid size-6 shrink-0 place-items-center rounded-[8px]">
                            <WalletCards size={12} aria-hidden="true" />
                          </span>
                          <p className="truncate text-[13px] font-semibold tracking-tight text-foreground">
                            {pickLang(language, { id: "Riwayat", en: "History" })}
                          </p>
                        </div>
                        <span className="shrink-0 rounded-full border landing-border-hairline bg-card px-2 py-0.5 text-[9px] font-medium text-secondary">
                          duitplus.my.id
                        </span>
                      </div>

                      {/* Segmented navigation matching actual app */}
                      <div className="grid min-w-0 grid-cols-3 gap-0.5 rounded-full bg-muted p-0.5 text-[9.5px] font-medium">
                        <span className="min-w-0 truncate px-1 py-1.5 text-center text-secondary">
                          {pickLang(language, { id: "Transaksi", en: "Posted" })}
                        </span>
                        <span className="min-w-0 truncate rounded-full bg-card px-1 py-1.5 text-center font-semibold text-foreground shadow-sm">
                          {pickLang(language, { id: "Draf (1)", en: "Drafts (1)" })}
                        </span>
                        <span className="min-w-0 truncate px-1 py-1.5 text-center text-secondary">
                          {pickLang(language, { id: "Audit", en: "Audit" })}
                        </span>
                      </div>

                      <p className="flex items-start gap-1.5 px-0.5 text-[10px] leading-snug text-secondary">
                        <FileClock
                          size={12}
                          className="mt-0.5 shrink-0 text-[var(--warning)]"
                          aria-hidden="true"
                        />
                        <span className="min-w-0 break-words">
                          {pickLang(language, {
                            id: "Draf menunggu tinjauan, belum memengaruhi saldo.",
                            en: "Pending drafts do not affect balances.",
                          })}
                        </span>
                      </p>

                      {/* Draft transaction card */}
                      <div
                        className="min-w-0 rounded-[20px] border border-primary bg-card p-3"
                        style={{ boxShadow: "var(--shadow)" }}
                      >
                        <div className="flex min-w-0 items-start justify-between gap-2">
                          <div className="flex min-w-0 flex-1 items-start gap-2">
                            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-foreground">
                              <Utensils size={14} aria-hidden="true" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="break-words text-[12.5px] font-semibold leading-tight text-foreground">
                                {pickLang(language, SHORTCUT_DEMO_TRANSACTION.description)}
                              </p>
                              <p className="mt-0.5 text-[10px] text-secondary">
                                {SHORTCUT_DEMO_TRANSACTION.account}
                              </p>
                            </div>
                          </div>

                          <div className="shrink-0 text-right">
                            <p className="amount whitespace-nowrap text-[12.5px] font-bold leading-tight text-expense">
                              {SHORTCUT_DEMO_TRANSACTION.amountNegativeFormatted}
                            </p>
                            <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-muted px-1.5 py-0.5 text-[9.5px] font-semibold text-[var(--warning)]">
                              <FileClock size={9.5} aria-hidden="true" />
                              {pickLang(language, SHORTCUT_DEMO_TRANSACTION.status)}
                            </span>
                          </div>
                        </div>

                        <p className="mt-2 break-words text-[10px] leading-snug text-secondary">
                          {pickLang(language, SHORTCUT_DEMO_TRANSACTION.category)} ·{" "}
                          {SHORTCUT_DEMO_TRANSACTION.source}
                        </p>

                        <div className="mt-2.5 flex items-center justify-end gap-1.5 border-t landing-border-hairline pt-2.5">
                          <span className="inline-flex items-center gap-1 rounded-full border landing-border-hairline bg-card px-2.5 py-1 text-[10.5px] font-medium text-foreground">
                            <Pencil size={10} aria-hidden="true" />
                            Edit
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-full bg-primary px-3 py-1 text-[10.5px] font-semibold text-onprimary">
                            <Check size={11} aria-hidden="true" />
                            {pickLang(language, { id: "Posting", en: "Post" })}
                          </span>
                        </div>
                      </div>

                      <p className="px-1 text-center text-[10px] leading-snug text-secondary">
                        {pickLang(language, {
                          id: "Siap ditinjau — saldo tetap akurat sampai Anda memposting.",
                          en: "Ready to review — balances stay accurate until posted.",
                        })}
                      </p>
                    </div>

                    {/* Authentic DuitPlus mobile bottom nav */}
                    <div
                      aria-hidden="true"
                      className="flex items-center justify-around rounded-2xl border landing-border-hairline bg-card py-2 text-secondary"
                    >
                      <LayoutDashboard size={13} />
                      <History size={13} className="text-foreground" />
                      <span className="grid size-6 place-items-center rounded-full bg-primary text-onprimary">
                        <Plus size={12} />
                      </span>
                      <ChartNoAxesCombined size={13} />
                      <WalletCards size={13} />
                    </div>
                  </m.div>
                )}
              </AnimatePresence>
            </div>

            {/* Persistent home indicator */}
            <div className="relative z-30 flex h-5 shrink-0 items-center justify-center">
              <span
                aria-hidden="true"
                className="h-1 w-24 rounded-full bg-foreground"
                style={{ opacity: 0.24 }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
