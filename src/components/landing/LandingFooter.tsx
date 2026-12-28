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
      className="border-t bg-background py-12"
      style={{
        borderColor: "color-mix(in srgb, var(--card-border) 55%, transparent)",
      }}
    >
      <div className="mx-auto flex w-full max-w-[1160px] flex-col gap-8 px-4 sm:px-6 md:flex-row md:items-start md:justify-between lg:px-8">
        <div className="max-w-sm space-y-3">
          <a href="#top" className="inline-flex items-center gap-2.5">
            <DuitPlusMark size="sm" />
            <span className="text-base font-semibold tracking-tight text-foreground">
              DuitPlus
            </span>
          </a>
          <p className="text-sm leading-relaxed text-secondary">
            {pickLang(language, {
              id: "Pencatatan keuangan pribadi berbasis buku kas dengan tinjauan draf, pemindaian struk, dan integrasi Apple Shortcuts.",
              en: "Ledger-based personal finance tracking with draft review, receipt scanning, and Apple Shortcuts integration.",
            })}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-8 text-sm sm:gap-14">
          <div className="space-y-2.5">
            <p className="font-semibold text-foreground">
              {pickLang(language, { id: "Produk", en: "Product" })}
            </p>
            <ul className="space-y-2 text-secondary">
              <li>
                <a href="#demo" className="hover:text-foreground">
                  {pickLang(language, { id: "Demo Interaktif", en: "Interactive Demo" })}
                </a>
              </li>
              <li>
                <a href="#fitur" className="hover:text-foreground">
                  {pickLang(language, { id: "Fitur", en: "Features" })}
                </a>
              </li>
              <li>
                <a href="#cara-kerja" className="hover:text-foreground">
                  {pickLang(language, { id: "Cara Kerja", en: "How It Works" })}
                </a>
              </li>
              <li>
                <a href="#faq" className="hover:text-foreground">
                  FAQ
                </a>
              </li>
            </ul>
          </div>

          <div className="space-y-2.5">
            <p className="font-semibold text-foreground">
              {pickLang(language, { id: "Akun", en: "Account" })}
            </p>
            <ul className="space-y-2 text-secondary">
              <li>
                <Link href="/login" className="hover:text-foreground">
                  {pickLang(language, { id: "Masuk", en: "Sign In" })}
                </Link>
              </li>
              <li>
                <Link href="/login?mode=register" className="hover:text-foreground">
                  {pickLang(language, { id: "Daftar", en: "Register" })}
                </Link>
              </li>
            </ul>
          </div>
        </div>
      </div>

      <div className="mx-auto mt-10 flex w-full max-w-[1160px] flex-col items-start justify-between gap-2 border-t landing-border-hairline px-4 pt-6 text-xs text-secondary sm:flex-row sm:items-center sm:px-6 lg:px-8">
        <p>© {year} DuitPlus. {pickLang(language, { id: "Seluruh hak cipta dilindungi.", en: "All rights reserved." })}</p>
        <p>duitplus.my.id</p>
      </div>
    </footer>
  );
}
