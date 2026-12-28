"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Menu, Moon, Sun, WalletCards, X } from "lucide-react";
import { useApp, useTheme } from "@/components/Providers";
import { pickLang } from "@/lib/landing/demo-data";

export function DuitPlusMark({ size = "md" }: { size?: "sm" | "md" }) {
  const dim = size === "sm" ? "size-8 rounded-[11px]" : "size-9 rounded-[12px]";
  const iconSize = size === "sm" ? 17 : 19;
  return (
    <span
      aria-hidden="true"
      className={`brand-mark grid shrink-0 place-items-center ${dim}`}
    >
      <WalletCards size={iconSize} />
    </span>
  );
}

export function LandingNavbar() {
  const { language, setLanguage } = useApp();
  const { theme, toggleTheme } = useTheme();
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const navItems = [
    { href: "#fitur", label: { id: "Fitur", en: "Features" } },
    { href: "#cara-kerja", label: { id: "Cara Kerja", en: "How It Works" } },
    { href: "#faq", label: { id: "FAQ", en: "FAQ" } },
  ];

  const ThemeIcon = theme === "dark" ? Sun : Moon;

  return (
    <header
      className={`sticky top-0 z-40 transition-[background-color,border-color,backdrop-filter,box-shadow] duration-200 ${
        scrolled || menuOpen ? "border-b backdrop-blur-xl" : "border-b border-transparent"
      }`}
      style={{
        backgroundColor:
          scrolled || menuOpen
            ? "color-mix(in srgb, var(--background) 88%, transparent)"
            : "color-mix(in srgb, var(--background) 72%, transparent)",
        borderColor:
          scrolled || menuOpen
            ? "color-mix(in srgb, var(--card-border) 55%, transparent)"
            : "transparent",
        boxShadow: scrolled
          ? "0 6px 24px -18px rgba(0, 0, 0, 0.22)"
          : "none",
      }}
    >
      <div className="mx-auto flex h-16 w-full max-w-[1160px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <a
          href="#top"
          className="inline-flex shrink-0 items-center gap-2.5 rounded-xl focus-visible:outline-offset-4"
        >
          <DuitPlusMark />
          <span className="text-[16px] font-semibold tracking-[-0.025em] text-foreground">
            DuitPlus
          </span>
        </a>

        <nav
          aria-label={pickLang(language, { id: "Navigasi utama", en: "Primary navigation" })}
          className="hidden items-center gap-0.5 md:flex"
        >
          {navItems.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="rounded-full px-3.5 py-2 text-[13px] font-medium text-secondary transition-colors hover:bg-muted hover:text-foreground"
            >
              {pickLang(language, item.label)}
            </a>
          ))}
        </nav>

        <div className="hidden items-center gap-2 md:flex">
          <div
            role="group"
            aria-label={pickLang(language, { id: "Bahasa", en: "Language" })}
            className="inline-flex items-center rounded-full border landing-border-hairline landing-surface-soft p-0.5 text-[11px] font-medium"
          >
            <button
              type="button"
              onClick={() => setLanguage("id")}
              aria-pressed={language === "id"}
              className={`min-h-7 min-w-8 rounded-full px-2.5 transition-colors ${
                language === "id"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-secondary hover:text-foreground"
              }`}
            >
              ID
            </button>
            <button
              type="button"
              onClick={() => setLanguage("en")}
              aria-pressed={language === "en"}
              className={`min-h-7 min-w-8 rounded-full px-2.5 transition-colors ${
                language === "en"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-secondary hover:text-foreground"
              }`}
            >
              EN
            </button>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={pickLang(language, {
              id: theme === "dark" ? "Gunakan tema terang" : "Gunakan tema gelap",
              en: theme === "dark" ? "Switch to light theme" : "Switch to dark theme",
            })}
            className="inline-grid size-8 place-items-center rounded-full border landing-border-hairline bg-card text-secondary hover:bg-muted hover:text-foreground"
          >
            <ThemeIcon size={15} aria-hidden="true" />
          </button>

          <Link
            href="/login"
            className="rounded-full px-3 py-2 text-[13px] font-medium text-secondary hover:bg-muted hover:text-foreground"
          >
            {pickLang(language, { id: "Masuk", en: "Sign In" })}
          </Link>
          <Link
            href="/login?mode=register"
            className="cta min-h-9 px-4 py-1.5 text-[13px] font-medium"
          >
            {pickLang(language, { id: "Mulai Sekarang", en: "Get Started" })}
          </Link>
        </div>

        <div className="flex items-center gap-2 md:hidden">
          <Link
            href="/login?mode=register"
            className="cta min-h-10 px-4 py-1.5 text-xs font-medium sm:text-sm"
          >
            {pickLang(language, { id: "Mulai", en: "Start" })}
          </Link>
          <button
            type="button"
            aria-expanded={menuOpen}
            aria-controls="landing-mobile-menu"
            aria-label={pickLang(language, {
              id: menuOpen ? "Tutup menu navigasi" : "Buka menu navigasi",
              en: menuOpen ? "Close navigation menu" : "Open navigation menu",
            })}
            onClick={() => setMenuOpen((prev) => !prev)}
            className="inline-grid size-11 shrink-0 place-items-center rounded-full border landing-border-hairline bg-card text-foreground"
          >
            {menuOpen ? <X size={19} aria-hidden="true" /> : <Menu size={19} aria-hidden="true" />}
          </button>
        </div>
      </div>

      {menuOpen && (
        <div
          id="landing-mobile-menu"
          className="border-t bg-background px-4 pb-5 pt-3 backdrop-blur-xl md:hidden"
          style={{ borderColor: "color-mix(in srgb, var(--card-border) 50%, transparent)" }}
        >
          <nav
            aria-label={pickLang(language, { id: "Navigasi mobile", en: "Mobile navigation" })}
            className="flex flex-col gap-1"
          >
            {navItems.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setMenuOpen(false)}
                className="flex min-h-11 items-center rounded-2xl px-3 text-sm font-medium text-foreground hover:bg-muted"
              >
                {pickLang(language, item.label)}
              </a>
            ))}
          </nav>

          <div className="mt-3 flex items-center justify-between gap-3 border-t landing-border-hairline pt-3">
            <div
              role="group"
              aria-label={pickLang(language, { id: "Bahasa", en: "Language" })}
              className="inline-flex items-center rounded-full border landing-border-hairline landing-surface-soft p-0.5 text-xs font-medium"
            >
              <button
                type="button"
                onClick={() => setLanguage("id")}
                aria-pressed={language === "id"}
                className={`min-h-9 min-w-10 rounded-full px-3 ${
                  language === "id" ? "bg-card text-foreground shadow-sm" : "text-secondary"
                }`}
              >
                ID
              </button>
              <button
                type="button"
                onClick={() => setLanguage("en")}
                aria-pressed={language === "en"}
                className={`min-h-9 min-w-10 rounded-full px-3 ${
                  language === "en" ? "bg-card text-foreground shadow-sm" : "text-secondary"
                }`}
              >
                EN
              </button>
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              className="quiet min-h-10 gap-2 px-3.5 py-2 text-xs font-medium"
            >
              <ThemeIcon size={16} aria-hidden="true" />
              <span>
                {pickLang(language, {
                  id: theme === "dark" ? "Tema Terang" : "Tema Gelap",
                  en: theme === "dark" ? "Light Theme" : "Dark Theme",
                })}
              </span>
            </button>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2">
            <Link
              href="/login"
              onClick={() => setMenuOpen(false)}
              className="quiet min-h-11 justify-center text-sm font-medium"
            >
              {pickLang(language, { id: "Masuk", en: "Sign In" })}
            </Link>
            <Link
              href="/login?mode=register"
              onClick={() => setMenuOpen(false)}
              className="cta min-h-11 justify-center text-sm"
            >
              {pickLang(language, { id: "Mulai Sekarang", en: "Get Started" })}
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
