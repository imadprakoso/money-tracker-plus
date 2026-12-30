"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ChevronRight,
  FileUp,
  Image as ImageIcon,
  KeyRound,
} from "lucide-react";
import type { Profile } from "@/domain/types";
import { useApp } from "@/components/Providers";
import { PageHeader } from "@/components/ui/PageHeader";
import { InlineFeedback } from "@/components/ui/Feedback";
import { VisibilityButton } from "@/components/ui/VisibilityButton";
import { ThemeSwitch } from "@/components/Navigation";
import { RegionalPreferences } from "@/components/settings/RegionalPreferences";
import { AISettingsPanel } from "@/components/settings/AISettingsPanel";
import {
  AppleShortcutsPanel,
  type ShortcutTokenItem,
} from "@/components/settings/AppleShortcutsPanel";
import { PwaInstallPanel } from "@/components/settings/PwaInstallPanel";
import { LaunchPreferenceRow } from "@/components/settings/LaunchPreferenceRow";
import { OfflineSettingsPanel } from "@/components/settings/OfflineSettingsPanel";
import { DuitPlusGuideHub } from "@/components/settings/DuitPlusGuideHub";
import {
  ManageReceiptsModal,
  type ReceiptListItem,
} from "@/components/settings/ManageReceiptsModal";
import { AuditLogAccordion } from "@/components/settings/AuditLogAccordion";
import { ChangePasswordModal } from "@/components/settings/ChangePasswordModal";

export default function SettingsPage() {
  const { currency, hidden, refreshSession, t } = useApp();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [tokens, setTokens] = useState<ShortcutTokenItem[]>([]);
  const [displayName, setDisplayName] = useState("");
  const [cycleType, setCycleType] = useState<"calendar" | "payday">("calendar");
  const [paydayDay, setPaydayDay] = useState(25);
  const [receipts, setReceipts] = useState<ReceiptListItem[]>([]);
  const [receiptsLoading, setReceiptsLoading] = useState(true);
  const [receiptsModalOpen, setReceiptsModalOpen] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [hasActiveBookData, setHasActiveBookData] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    setReceiptsLoading(true);
    try {
      const [sessRes, tokRes, recRes, accRes, txRes] = await Promise.all([
        fetch("/api/auth/session", { cache: "no-store" }).then((r) => r.json()),
        fetch("/api/tokens", { cache: "no-store" }).then((r) => r.json()),
        fetch("/api/receipts", { cache: "no-store" }).then((r) => r.json()),
        fetch("/api/accounts?includeArchived=true", { cache: "no-store" }).then((r) =>
          r.json()
        ),
        fetch("/api/transactions", { cache: "no-store" }).then((r) => r.json()),
      ]);
      if (sessRes.profile) {
        setProfile(sessRes.profile);
        setDisplayName(sessRes.profile.display_name);
        setCycleType(sessRes.profile.monthly_cycle_type);
        setPaydayDay(sessRes.profile.payday_day);
      }
      setTokens(tokRes.tokens ?? []);
      setReceipts(recRes.receipts ?? []);

      const accs = (accRes.accounts ?? []) as Array<{ currency: string }>;
      const txs = (txRes.transactions ?? []) as Array<{ currency: string }>;
      setHasActiveBookData(
        accs.some((a) => a.currency === currency) ||
          txs.some((x) => x.currency === currency)
      );
    } finally {
      setReceiptsLoading(false);
    }
  }, [currency]);

  const reloadReceipts = useCallback(async () => {
    const recRes = await fetch("/api/receipts", { cache: "no-store" }).then((r) =>
      r.json()
    );
    setReceipts(recRes.receipts ?? []);
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    const res = await fetch("/api/auth/session", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        display_name: displayName,
        monthly_cycle_type: cycleType,
        payday_day: Number(paydayDay),
      }),
    });
    if (res.ok) {
      setMsg("Profil & siklus anggaran tersimpan.");
      await refreshSession();
      await loadSettings();
    } else {
      setErr("Gagal menyimpan profil.");
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Pengaturan"
        subtitle="Preferensi regional, tampilan, profil, Apple Shortcut, dan jejak audit"
      />

      {err && <InlineFeedback kind="error">{err}</InlineFeedback>}
      {msg && <InlineFeedback kind="success">{msg}</InlineFeedback>}

      <RegionalPreferences hasActiveBookData={hasActiveBookData} />

      <section aria-labelledby="appearance-heading" className="space-y-3">
        <h2 id="appearance-heading" className="px-1 text-lg font-medium">
          {t("Tema tampilan")}
        </h2>
        <div className="panel divide-y px-5 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3 py-4">
            <span>{t("Tema tampilan")}</span>
            <div className="w-full sm:w-60">
              <ThemeSwitch />
            </div>
          </div>
          <div className="flex items-center justify-between py-4">
            <span>
              {t(hidden ? "Nominal disembunyikan" : "Nominal ditampilkan")}
            </span>
            <VisibilityButton />
          </div>
          <LaunchPreferenceRow />
          <OfflineSettingsPanel />
          <Link
            href="/import"
            className="flex min-h-12 items-center gap-3 py-4 hover:text-primary"
          >
            <FileUp size={19} aria-hidden="true" />
            <span>{t("Impor CSV")}</span>
            <ChevronRight size={18} className="ml-auto text-secondary" aria-hidden="true" />
          </Link>
        </div>
      </section>

      <DuitPlusGuideHub />

      <section aria-labelledby="profile-heading" className="space-y-3">
        <h2 id="profile-heading" className="px-1 text-lg font-medium">
          {t("Profil")}
        </h2>
        <form onSubmit={saveProfile} className="panel space-y-4 p-5 sm:p-6">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="field">
              <span>{t("Nama tampilan")}</span>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="control"
              />
            </label>
            <label className="field">
              <span>Siklus Bulanan</span>
              <select
                value={cycleType}
                onChange={(e) =>
                  setCycleType(e.target.value as "calendar" | "payday")
                }
                className="control"
              >
                <option value="calendar">Awal Bulan (Kalender)</option>
                <option value="payday">Tanggal Gajian (Payday)</option>
              </select>
            </label>
            <label className="field">
              <span>Tanggal Gajian</span>
              <input
                type="number"
                min={1}
                max={31}
                value={paydayDay}
                onChange={(e) => setPaydayDay(Number(e.target.value))}
                className="control tabular-nums"
              />
            </label>
          </div>
          <div className="text-xs text-secondary">
            Buku aktif: <strong>{profile?.default_currency ?? currency}</strong> ·{" "}
            Zona waktu: <strong>{profile?.timezone ?? "Asia/Jakarta"}</strong>
          </div>
          <button type="submit" className="cta">
            Simpan Preferensi
          </button>

          <div className="border-t pt-4">
            <button
              type="button"
              data-testid="change-password-trigger"
              onClick={() => setPasswordModalOpen(true)}
              className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl text-left focus-visible:outline-offset-4"
            >
              <div className="flex min-w-0 items-start gap-3">
                <KeyRound
                  size={20}
                  className="mt-0.5 shrink-0 text-secondary"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="font-medium text-foreground">
                    {t("Ganti Kata Sandi")}
                  </p>
                  <p className="mt-0.5 text-sm text-secondary">
                    {t("Perbarui kata sandi akun Anda secara mandiri.")}
                  </p>
                </div>
              </div>
              <ChevronRight
                size={18}
                className="shrink-0 text-secondary"
                aria-hidden="true"
              />
            </button>
          </div>
        </form>
      </section>

      <section aria-labelledby="integrations-heading" className="space-y-3">
        <h2 id="integrations-heading" className="px-1 text-lg font-medium">
          {t("Integrasi & AI")}
        </h2>

        <div className="panel divide-y px-5 sm:px-6">
          <AISettingsPanel />

          <PwaInstallPanel />

          <AppleShortcutsPanel
            tokens={tokens}
            onTokensChanged={loadSettings}
            onError={setErr}
          />

          <div className="py-5">
            <button
              type="button"
              data-testid="manage-receipts-trigger"
              onClick={() => setReceiptsModalOpen(true)}
              className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl text-left focus-visible:outline-offset-4"
            >
              <div className="flex min-w-0 items-start gap-3">
                <ImageIcon
                  size={20}
                  className="mt-0.5 shrink-0 text-secondary"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-medium text-foreground">
                      {t("Kelola Struk")}
                    </h3>
                    {!receiptsLoading && (
                      <span
                        data-testid="manage-receipts-count"
                        className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium tabular-nums text-secondary"
                      >
                        {receipts.length}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-sm text-secondary">
                    {t("Kelola struk yang tersimpan.")}
                  </p>
                </div>
              </div>
              <ChevronRight
                size={18}
                className="shrink-0 text-secondary"
                aria-hidden="true"
              />
            </button>
          </div>

          <AuditLogAccordion />
        </div>
      </section>

      {receiptsModalOpen && (
        <ManageReceiptsModal
          receipts={receipts}
          loading={receiptsLoading}
          onClose={() => setReceiptsModalOpen(false)}
          onReceiptsChanged={reloadReceipts}
        />
      )}

      {passwordModalOpen && (
        <ChangePasswordModal
          onClose={() => setPasswordModalOpen(false)}
          onSuccess={(otherSessionsRevoked) => {
            setPasswordModalOpen(false);
            setErr(null);
            setMsg(
              otherSessionsRevoked
                ? t("Kata sandi berhasil diperbarui. Sesi di perangkat lain telah dicabut.")
                : t("Kata sandi berhasil diperbarui.")
            );
            void refreshSession();
          }}
        />
      )}
    </div>
  );
}
