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
    title: { id: "Akses akun terisolasi", en: "Isolated account access" },
    desc: {
      id: "Setiap pengguna masuk dengan akun terverifikasi dan hanya dapat mengakses buku kas miliknya sendiri.",
      en: "Each user signs in with a verified account and can only access their own financial ledger.",
    },
  },
  {
    icon: ShieldCheck,
    title: { id: "Kendali penuh pengguna", en: "User-controlled records" },
    desc: {
      id: "Anda menentukan akun, kategori, dan waktu pencatatan — tanpa sinkronisasi bank otomatis.",
      en: "You decide the account, category, and entry time — no automatic bank syncing required.",
    },
  },
  {
    icon: FileClock,
    title: { id: "Tinjau draf sebelum posting", en: "Draft review before posting" },
    desc: {
      id: "Transaksi dari struk atau Apple Shortcuts masuk sebagai draf dan tidak memengaruhi saldo sebelum Anda setujui.",
      en: "Receipt and Apple Shortcut entries land as drafts and never alter balances until approved.",
    },
  },
  {
    icon: History,
    title: { id: "Koreksi & riwayat audit", en: "Corrections & audit history" },
    desc: {
      id: "Perubahan transaksi tercatat dalam riwayat edit, dan pembatalan memisahkan entri asli beserta pembaliknya.",
      en: "Transaction edits are logged in edit history, and voids preserve both original and reversal records.",
    },
  },
  {
    icon: KeyRound,
    title: { id: "Token API personal", en: "Personal API tokens" },
    desc: {
      id: "Integrasi Apple Shortcuts memakai token khusus yang hanya disimpan sebagai hash SHA-256 dan dapat dicabut kapan saja.",
      en: "Apple Shortcuts uses personal tokens stored only as SHA-256 hashes that you can rotate or revoke anytime.",
    },
  },
] as const;

export function PrivacyControlSection() {
  const { language } = useApp();

  return (
    <SectionContainer id="privasi" labelledBy="privacy-heading">
      <MotionReveal>
        <SectionHeading
          id="privacy-heading"
          eyebrow={pickLang(language, { id: "Privasi & Kendali", en: "Privacy & Control" })}
          title={pickLang(language, {
            id: "Dirancang agar tetap transparan.",
            en: "Built for transparency and control.",
          })}
          description={pickLang(language, {
            id: "Setiap prinsip di bawah ini mencerminkan perilaku nyata yang aktif di DuitPlus saat ini.",
            en: "Every point below reflects verified capabilities active in DuitPlus today.",
          })}
        />
      </MotionReveal>

      <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {PRIVACY_ITEMS.map(({ icon: Icon, title, desc }, idx) => (
          <MotionReveal
            key={title.en}
            delay={idx * 0.05}
            className={idx === 4 ? "sm:col-span-2 lg:col-span-2" : ""}
          >
            <article className="panel flex h-full flex-col gap-3 p-6">
              <span className="grid size-10 place-items-center rounded-2xl bg-muted text-foreground">
                <Icon size={18} aria-hidden="true" />
              </span>
              <h3 className="text-base font-semibold tracking-tight text-foreground">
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
