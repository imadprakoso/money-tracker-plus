"use client";

import React from "react";
import Link from "next/link";
import { useApp } from "@/components/Providers";
import { pickLang } from "@/lib/landing/demo-data";
import { DuitPlusMark } from "@/components/landing/LandingNavbar";

export function LandingFooter() {
  const { language } = useApp();
  const year = new Date().getFullYear();

  return (
    <footer
      className="border-t bg-background py-10 sm:py-12"
      style={{
        borderColor: "color-mix(in srgb, var(--card-border) 50%, transparent)",
      }}
    >
      <div className="mx-auto flex w-full max-w-[1160px] flex-col gap-8 px-4 sm:px-6 md:flex-row md:items-start md:justify-between lg:px-8">
        <div className="max-w-sm space-y-2.5">
          <a href="#top" className="inline-flex items-center gap-2.5">
            <DuitPlusMark size="sm" />
            <span className="text-[15px] font-semibold tracking-[-0.02em] text-foreground">
              DuitPlus
            </span>
          </a>
          <p className="text-sm leading-relaxed text-secondary">
            {pickLang(language, {
              id: "Pencatatan keuangan pribadi yang rapi dengan tinjauan draf, pemindaian struk, dan integrasi Apple Shortcuts.",
              en: "Calm personal finance tracking with draft review, receipt scanning, and Apple Shortcuts integration.",
            })}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-8 text-sm sm:gap-14">
          <div className="space-y-2.5">
            <p className="text-xs font-semibold uppercase tracking-[0.04em] text-foreground">
              {pickLang(language, { id: "Produk", en: "Product" })}
            </p>
            <ul className="space-y-2 text-secondary">
              <li>
                <a href="#demo" className="transition-colors hover:text-foreground">
                  {pickLang(language, { id: "Demo Interaktif", en: "Interactive Demo" })}
                </a>
              </li>
              <li>
                <a href="#fitur" className="transition-colors hover:text-foreground">
                  {pickLang(language, { id: "Fitur", en: "Features" })}
                </a>
              </li>
              <li>
                <a href="#cara-kerja" className="transition-colors hover:text-foreground">
                  {pickLang(language, { id: "Cara Kerja", en: "How It Works" })}
                </a>
              </li>
              <li>
                <a href="#faq" className="transition-colors hover:text-foreground">
                  FAQ
                </a>
              </li>
            </ul>
          </div>

          <div className="space-y-2.5">
            <p className="text-xs font-semibold uppercase tracking-[0.04em] text-foreground">
              {pickLang(language, { id: "Akun", en: "Account" })}
            </p>
            <ul className="space-y-2 text-secondary">
              <li>
                <Link href="/login" className="transition-colors hover:text-foreground">
                  {pickLang(language, { id: "Masuk", en: "Sign In" })}
                </Link>
              </li>
              <li>
                <Link
                  href="/login?mode=register"
                  className="transition-colors hover:text-foreground"
                >
                  {pickLang(language, { id: "Daftar", en: "Register" })}
                </Link>
              </li>
            </ul>
          </div>
        </div>
      </div>

      <div className="mx-auto mt-8 flex w-full max-w-[1160px] flex-col items-start justify-between gap-2 border-t landing-border-hairline px-4 pt-5 text-xs text-secondary sm:flex-row sm:items-center sm:px-6 lg:px-8">
        <p>
          © {year} DuitPlus.{" "}
          {pickLang(language, {
            id: "Seluruh hak cipta dilindungi.",
            en: "All rights reserved.",
          })}
        </p>
        <p>duitplus.my.id</p>
      </div>
    </footer>
  );
}
