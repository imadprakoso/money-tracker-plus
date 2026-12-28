"use client";

import React, { useEffect, useReducer, useRef } from "react";
import Link from "next/link";
import { AnimatePresence, m } from "motion/react";
import {
  ArrowRight,
  ExternalLink,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react";
import { useApp } from "@/components/Providers";
import { pickLang } from "@/lib/landing/demo-data";
import {
  OFFICIAL_APPLE_SHORTCUT_URL,
  OFFICIAL_APPLE_SHORTCUT_VERSION,
} from "@/lib/shortcuts/official-shortcut";
import type { ShortcutStageId } from "@/lib/landing/demo-types";
import {
  SHORTCUT_WALKTHROUGH_STAGES,
  createInitialWalkthroughState,
  shortcutsWalkthroughReducer,
} from "@/components/landing/shortcuts/shortcuts-storyboard";
import { ShortcutsPhoneStage } from "@/components/landing/shortcuts/ShortcutsPhoneStage";
import { SectionContainer } from "@/components/landing/shared/SectionContainer";
import { MotionReveal } from "@/components/landing/shared/MotionReveal";

const TICK_INTERVAL_MS = 100;

export function AppleShortcutsExperience() {
  const { language } = useApp();
  const sectionRef = useRef<HTMLDivElement>(null);
  const [state, dispatch] = useReducer(
    shortcutsWalkthroughReducer,
    false,
    createInitialWalkthroughState
  );

  // Respect prefers-reduced-motion live updates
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

  // Autoplay only when section is sufficiently visible; pause offscreen
  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) =>
        dispatch({
          type: "SET_IN_VIEWPORT",
          inViewport: Boolean(entry?.isIntersecting),
        }),
      { threshold: 0.25 }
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
      state.completed
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      dispatch({ type: "TICK", deltaMs: TICK_INTERVAL_MS });
    }, TICK_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [state.completed, state.inViewport, state.playing, state.prefersReduced]);

  const activeStage = SHORTCUT_WALKTHROUGH_STAGES[state.stage];
  const stageProgressPct = Math.min(
    100,
    Math.round((state.stageElapsedMs / activeStage.durationMs) * 100)
  );

  const selectStage = (stage: ShortcutStageId) =>
    dispatch({ type: "SELECT_STAGE", stage });

  const isPlayButtonActive = state.playing && !state.completed;

  return (
    <SectionContainer id="cara-kerja" labelledBy="shortcuts-heading">
      <div
        ref={sectionRef}
        className="grid grid-cols-1 gap-8 lg:grid-cols-[1.02fr_0.98fr] lg:items-center lg:gap-x-12 lg:gap-y-6"
      >
        {/* 1. Compact eyebrow, headline, short description (desktop col 1 row 1, mobile order 1) */}
        <MotionReveal className="order-1 space-y-4 text-center lg:col-start-1 lg:row-start-1 lg:self-end lg:text-left">
          <div className="flex justify-center lg:justify-start">
            <span className="inline-flex items-center gap-2 rounded-full border landing-border-hairline landing-surface-soft px-3 py-1 text-xs font-medium text-secondary">
              <span>Apple Shortcuts</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums text-foreground">
                {OFFICIAL_APPLE_SHORTCUT_VERSION}
              </span>
            </span>
          </div>

          <h2
            id="shortcuts-heading"
            className="text-balance text-[30px] font-semibold leading-[1.1] tracking-[-0.03em] text-foreground sm:text-4xl lg:text-[46px]"
          >
            {pickLang(language, {
              id: "Catat tanpa membuka aplikasi.",
              en: "Log without opening the app.",
            })}
          </h2>

          <p className="mx-auto max-w-xl text-pretty text-base leading-relaxed text-secondary lg:mx-0 lg:text-lg">
            {pickLang(language, {
              id: "Catat pengeluaran, pemasukan, dan transfer melalui Apple Shortcuts. Tinjau hasilnya di DuitPlus sebelum memposting.",
              en: "Record expenses, income, and transfers through Apple Shortcuts. Review your transactions in DuitPlus before posting.",
            })}
          </p>
        </MotionReveal>

        {/* 2. Bespoke smartphone showcase (desktop col 2 spanning rows 1-2, mobile order 2) */}
        <MotionReveal
          delay={0.08}
          className="order-2 flex w-full justify-center lg:col-start-2 lg:row-span-2 lg:row-start-1"
        >
          <ShortcutsPhoneStage
            stage={state.stage}
            beat={state.beat}
            stageElapsedMs={state.stageElapsedMs}
            prefersReduced={state.prefersReduced}
          />
        </MotionReveal>

        {/* 3. Stage rail + synchronized explanation + playback + CTAs (desktop col 1 row 2, mobile order 3) */}
        <MotionReveal
          delay={0.12}
          className="order-3 space-y-5 lg:col-start-1 lg:row-start-2 lg:self-start"
        >
          {/* Compact 5-stage progress selector */}
          <div
            role="group"
            aria-label={pickLang(language, {
              id: "Tahapan simulasi Apple Shortcuts",
              en: "Apple Shortcuts walkthrough stages",
            })}
            className="grid grid-cols-5 gap-1.5 sm:gap-2"
          >
            {SHORTCUT_WALKTHROUGH_STAGES.map((stageItem) => {
              const active = state.stage === stageItem.id;
              const passed = state.stage > stageItem.id || state.completed;
              const fillPct = passed ? 100 : active ? stageProgressPct : 0;

              return (
                <button
                  key={stageItem.id}
                  type="button"
                  aria-pressed={active}
                  data-testid={`shortcut-stage-${stageItem.id}`}
                  onClick={() => selectStage(stageItem.id)}
                  className={`flex min-h-11 flex-col items-start justify-center gap-1.5 rounded-2xl border px-2 py-2 text-left transition-colors sm:px-3 ${
                    active
                      ? "border-primary bg-card"
                      : "landing-border-hairline landing-surface-soft hover:bg-muted"
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-1 text-[10px] font-semibold tabular-nums sm:text-[11px]">
                    <span className={active ? "text-foreground" : "text-secondary"}>
                      0{stageItem.id + 1}
                    </span>
                  </div>
                  <span className="w-full truncate text-[10px] font-medium text-foreground sm:text-xs">
                    {pickLang(language, stageItem.shortLabel)}
                  </span>
                  <span className="block h-[2px] w-full overflow-hidden rounded-full bg-muted">
                    <span
                      className="block h-full rounded-full bg-primary transition-[width] duration-100"
                      style={{ width: `${fillPct}%` }}
                    />
                  </span>
                </button>
              );
            })}
          </div>

          {/* Synchronized contextual explanation */}
          <div
            className="min-h-[96px] rounded-[22px] border landing-border-hairline bg-card p-4 sm:p-5"
            style={{ boxShadow: "var(--shadow)" }}
          >
            <AnimatePresence mode="wait">
              <m.div
                key={`${state.stage}-${language}`}
                initial={state.prefersReduced ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.22 }}
                className="space-y-1.5"
              >
                <p className="text-[11px] font-semibold uppercase tracking-wider text-secondary">
                  {pickLang(language, {
                    id: `Langkah ${state.stage + 1} dari 5`,
                    en: `Step ${state.stage + 1} of 5`,
                  })}
                </p>
                <p
                  data-testid="shortcuts-active-title"
                  className="text-base font-semibold tracking-tight text-foreground sm:text-lg"
                >
                  {pickLang(language, activeStage.title)}
                </p>
                <p className="text-sm leading-relaxed text-secondary">
                  {pickLang(language, activeStage.description)}
                </p>
              </m.div>
            </AnimatePresence>
          </div>

          {/* Playback controls */}
          <div className="flex flex-wrap items-center justify-center gap-2.5 lg:justify-start">
            <button
              type="button"
              data-testid="shortcuts-play-toggle"
              aria-pressed={isPlayButtonActive}
              disabled={state.prefersReduced}
              onClick={() => dispatch({ type: "TOGGLE_PLAY" })}
              className="quiet min-h-11 min-w-[116px] gap-2 px-4 py-2 text-sm font-medium"
            >
              {isPlayButtonActive ? (
                <>
                  <Pause size={15} aria-hidden="true" />
                  <span>{pickLang(language, { id: "Jeda", en: "Pause" })}</span>
                </>
              ) : (
                <>
                  <Play size={15} aria-hidden="true" />
                  <span>{pickLang(language, { id: "Putar", en: "Play" })}</span>
                </>
              )}
            </button>

            <button
              type="button"
              data-testid="shortcuts-replay"
              onClick={() => dispatch({ type: "REPLAY" })}
              className="quiet min-h-11 gap-2 px-4 py-2 text-sm font-medium"
            >
              <RotateCcw size={15} aria-hidden="true" />
              <span>{pickLang(language, { id: "Putar Ulang", en: "Replay" })}</span>
            </button>
          </div>

          {/* Accurate CTA hierarchy */}
          <div className="flex flex-col items-stretch gap-2.5 pt-1 sm:flex-row sm:items-center sm:justify-center lg:justify-start">
            <a
              href={OFFICIAL_APPLE_SHORTCUT_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="cta min-h-12 px-6 text-sm font-medium sm:text-base"
            >
              <span>
                {pickLang(language, {
                  id: "Unduh Apple Shortcut",
                  en: "Download Apple Shortcut",
                })}
              </span>
              <span className="text-xs opacity-80">
                {OFFICIAL_APPLE_SHORTCUT_VERSION}
              </span>
              <ExternalLink size={15} aria-hidden="true" />
            </a>

            <Link
              href="/login?mode=register"
              className="quiet min-h-12 gap-2 px-5 text-sm font-medium"
            >
              <span>
                {pickLang(language, {
                  id: "Mulai menggunakan DuitPlus",
                  en: "Get started with DuitPlus",
                })}
              </span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </MotionReveal>
      </div>
    </SectionContainer>
  );
}
