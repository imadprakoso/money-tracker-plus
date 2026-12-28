"use client";

import React from "react";
import {
  FileClock,
  History,
  KeyRound,
  Lock,
  ShieldCheck,
} from "lucide-react";
import { useApp } from "@/components/Providers";
import { pickLang } from "@/lib/landing/demo-data";
import { SectionContainer } from "@/components/landing/shared/SectionContainer";
import { SectionHeading } from "@/components/landing/shared/SectionHeading";
import { MotionReveal } from "@/components/landing/shared/MotionReveal";

const PRIVACY_ITEMS = [
  {
    icon: Lock,
    title: {
      id: "Data pengguna terisolasi",
      en: "Isolated user data",
    },
    desc: {
      id: "Setiap pengguna masuk dengan akun terverifikasi dan hanya dapat melihat serta mengelola catatan keuangannya sendiri.",
      en: "Every user signs in with a verified account and can only view and manage their own financial records.",
    },
  },
  {
    icon: ShieldCheck,
    title: {
      id: "Kamu menentukan akun dan kategori",
      en: "You choose your accounts and categories",
    },
    desc: {
      id: "Akun, kategori, dan waktu transaksi selalu berada di tanganmu — tanpa sinkronisasi bank otomatis.",
      en: "Accounts, categories, and entry times stay in your hands — with no automatic bank syncing.",
    },
  },
  {
    icon: FileClock,
    title: {
      id: "Draf ditinjau sebelum saldo berubah",
      en: "Drafts are reviewed before balances change",
    },
    desc: {
      id: "Catatan dari foto struk atau Apple Shortcuts disimpan sebagai draf dan tidak memengaruhi saldo sebelum disetujui.",
      en: "Entries from receipt photos or Apple Shortcuts arrive as drafts and never change balances until approved.",
    },
  },
  {
    icon: History,
    title: {
      id: "Koreksi dan pembatalan dapat ditelusuri",
      en: "Edits and voids stay traceable",
    },
    desc: {
      id: "Perubahan transaksi tercatat dalam riwayat edit, dan pembatalan memisahkan catatan asli beserta pembaliknya.",
      en: "Transaction corrections are kept in edit history, and voids preserve both original and reversal records.",
    },
  },
  {
    icon: KeyRound,
    title: {
      id: "Akses integrasi dapat dikelola dan dicabut",
      en: "Integration access can be managed or revoked",
    },
    desc: {
      id: "Apple Shortcuts menggunakan token akses pribadi yang dapat dibuat ulang atau dicabut kapan saja melalui Pengaturan.",
      en: "Apple Shortcuts uses personal access tokens that you can rotate or revoke anytime from Settings.",
    },
  },
] as const;

export function PrivacyControlSection() {
  const { language } = useApp();

  return (
    <SectionContainer
      id="privasi"
      labelledBy="privacy-heading"
      surface="tinted"
      density="compact"
    >
      <MotionReveal>
        <SectionHeading
          id="privacy-heading"
          eyebrow={pickLang(language, { id: "Privasi & Kendali", en: "Privacy & Control" })}
          title={pickLang(language, {
            id: "Dirancang agar tetap transparan.",
            en: "Built for transparency and control.",
          })}
          description={pickLang(language, {
            id: "Lima prinsip nyata yang menjaga kendali penuh atas catatan keuanganmu di DuitPlus.",
            en: "Five verified principles that keep your financial records firmly under your control.",
          })}
        />
      </MotionReveal>

      {/* Balanced 6-column desktop grid: 3 cards on row 1, 2 wider cards on row 2 */}
      <div className="mt-8 grid gap-4 sm:mt-10 sm:grid-cols-2 lg:grid-cols-6">
        {PRIVACY_ITEMS.map(({ icon: Icon, title, desc }, idx) => (
          <MotionReveal
            key={title.en}
            delay={idx * 0.04}
            className={
              idx < 3
                ? "lg:col-span-2"
                : idx === 4
                  ? "sm:col-span-2 lg:col-span-3"
                  : "lg:col-span-3"
            }
          >
            <article className="landing-card flex h-full flex-col gap-3 p-5 sm:p-6">
              <span className="grid size-10 place-items-center rounded-2xl bg-muted text-foreground">
                <Icon size={18} aria-hidden="true" />
              </span>
              <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-foreground">
                {pickLang(language, title)}
              </h3>
              <p className="text-sm leading-relaxed text-secondary">
                {pickLang(language, desc)}
              </p>
            </article>
          </MotionReveal>
        ))}
      </div>
    </SectionContainer>
  );
}
