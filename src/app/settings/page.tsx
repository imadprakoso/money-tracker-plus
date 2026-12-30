"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ChevronRight,
  FileUp,
  Image as ImageIcon,
  KeyRound,
  Shield,
} from "lucide-react";
import type { Profile } from "@/domain/types";
import type { GuideTopicId } from "@/lib/onboarding/guide-config";
import { useApp } from "@/components/Providers";
import { PageHeader } from "@/components/ui/PageHeader";
import { InlineFeedback } from "@/components/ui/Feedback";
import { VisibilityButton } from "@/components/ui/VisibilityButton";
import { ThemeSwitch } from "@/components/Navigation";
import { ProfilePreferencesSection } from "@/components/settings/ProfilePreferencesSection";
import { AISettingsPanel } from "@/components/settings/AISettingsPanel";
import {
  PersonalTokenManagementModal,
  splitPersonalTokens,
  type ShortcutTokenItem,
} from "@/components/settings/PersonalTokenManagementModal";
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
  const { currency, hidden, refreshSession, session, t } = useApp();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [tokens, setTokens] = useState<ShortcutTokenItem[]>([]);
  const [displayName, setDisplayName] = useState("");
  const [cycleType, setCycleType] = useState<"calendar" | "payday">("calendar");
  const [paydayDay, setPaydayDay] = useState(25);
  const [savingProfile, setSavingProfile] = useState(false);
  const [receipts, setReceipts] = useState<ReceiptListItem[]>([]);
  const [receiptsLoading, setReceiptsLoading] = useState(true);
  const [receiptsModalOpen, setReceiptsModalOpen] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [activeGuideTopic, setActiveGuideTopic] = useState<GuideTopicId | null>(
    null
  );
  const [tokenModalOpen, setTokenModalOpen] = useState(false);
  const [tokenModalReturnToGuide, setTokenModalReturnToGuide] = useState(false);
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

  const saveProfile = async (): Promise<boolean> => {
    setErr(null);
    setMsg(null);
    setSavingProfile(true);
    try {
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
        setMsg(t("Profil & siklus anggaran tersimpan."));
        await refreshSession();
        await loadSettings();
        return true;
      }
      setErr(t("Gagal menyimpan profil."));
      return false;
    } catch {
      setErr(t("Gagal menyimpan profil."));
      return false;
    } finally {
      setSavingProfile(false);
    }
  };

  const activeTokenCount = useMemo(
    () => splitPersonalTokens(tokens).active.length,
    [tokens]
  );

  const openTokenModalFromGuide = () => {
    setActiveGuideTopic(null);
    setTokenModalReturnToGuide(true);
    setTokenModalOpen(true);
  };

  const openTokenModalDirect = () => {
    setTokenModalReturnToGuide(false);
    setTokenModalOpen(true);
  };

  const closeTokenModal = () => {
    setTokenModalOpen(false);
    setTokenModalReturnToGuide(false);
  };

  const returnFromTokenModalToGuide = () => {
    setTokenModalOpen(false);
    setTokenModalReturnToGuide(false);
    setActiveGuideTopic("apple-shortcuts");
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Pengaturan" />

      {session?.must_change_password && (
        <div
          data-testid="must-change-password-banner"
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-sm"
        >
          <span className="text-foreground">
            {t(
              "Anda menggunakan kata sandi awal. Sebaiknya perbarui kata sandi Anda."
            )}
          </span>
          <button
            type="button"
            onClick={() => setPasswordModalOpen(true)}
            className="quiet min-h-10 shrink-0 px-3.5 text-xs font-medium"
          >
            {t("Ganti Kata Sandi")}
          </button>
        </div>
      )}

      {err && <InlineFeedback kind="error">{err}</InlineFeedback>}
      {msg && <InlineFeedback kind="success">{msg}</InlineFeedback>}

      {/* 1. Profil & Preferensi */}
      <ProfilePreferencesSection
        profile={profile}
        email={session?.authenticated ? session.user?.email ?? null : null}
        displayName={displayName}
        setDisplayName={setDisplayName}
        cycleType={cycleType}
        setCycleType={setCycleType}
        paydayDay={paydayDay}
        setPaydayDay={setPaydayDay}
        hasActiveBookData={hasActiveBookData}
        savingProfile={savingProfile}
        onSaveProfile={saveProfile}
        onOpenChangePassword={() => setPasswordModalOpen(true)}
      />

      {/* 2. Tampilan & Perangkat */}
      <section
        aria-labelledby="appearance-device-heading"
        data-testid="settings-section-appearance"
        className="space-y-3"
      >
        <h2 id="appearance-device-heading" className="px-1 text-lg font-medium">
          {t("Tampilan & Perangkat")}
        </h2>
        <div className="panel divide-y px-5 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
            <span className="text-sm font-medium">{t("Tema tampilan")}</span>
            <div className="w-full sm:w-56">
              <ThemeSwitch />
            </div>
          </div>
          <div className="flex items-center justify-between py-3.5">
            <span className="text-sm font-medium">
              {t(hidden ? "Nominal disembunyikan" : "Nominal ditampilkan")}
            </span>
            <VisibilityButton />
          </div>
          <LaunchPreferenceRow />
          <OfflineSettingsPanel />
        </div>
      </section>

      {/* 3. Panduan DuitPlus */}
      <DuitPlusGuideHub
        activeTopic={activeGuideTopic}
        onSelectTopic={setActiveGuideTopic}
        onOpenTokenManagerFromGuide={openTokenModalFromGuide}
      />

      {/* 4. Integrasi & AI */}
      <section
        aria-labelledby="integrations-heading"
        data-testid="settings-section-integrations"
        className="space-y-3"
      >
        <h2 id="integrations-heading" className="px-1 text-lg font-medium">
          {t("Integrasi & AI")}
        </h2>
        <div className="panel divide-y px-5 sm:px-6">
          <AISettingsPanel />

          <button
            type="button"
            data-testid="personal-tokens-trigger"
            onClick={openTokenModalDirect}
            className="flex min-h-14 w-full items-center justify-between gap-3 py-3.5 text-left transition-colors hover:text-primary focus-visible:outline-offset-2"
          >
            <div className="flex min-w-0 items-center gap-3">
              <KeyRound
                size={19}
                className="shrink-0 text-secondary"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-foreground">
                    {t("Token Personal")}
                  </span>
                  {activeTokenCount > 0 && (
                    <span
                      data-testid="personal-tokens-count"
                      className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium tabular-nums text-secondary"
                    >
                      {activeTokenCount}
                    </span>
                  )}
                </div>
                <p className="truncate text-xs text-secondary">
                  {t("Kelola token untuk Apple Shortcuts")}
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
      </section>

      {/* 5. Data & Privasi */}
      <section
        aria-labelledby="data-privacy-heading"
        data-testid="settings-section-data"
        className="space-y-3"
      >
        <h2 id="data-privacy-heading" className="px-1 text-lg font-medium">
          {t("Data & Privasi")}
        </h2>
        <div className="panel divide-y px-5 sm:px-6">
          <Link
            href="/import"
            data-testid="settings-import-csv-link"
            className="flex min-h-12 items-center gap-3 py-3.5 text-sm font-medium transition-colors hover:text-primary"
          >
            <FileUp size={19} className="shrink-0 text-secondary" aria-hidden="true" />
            <span>{t("Impor CSV")}</span>
            <ChevronRight
              size={18}
              className="ml-auto shrink-0 text-secondary"
              aria-hidden="true"
            />
          </Link>

          <button
            type="button"
            data-testid="manage-receipts-trigger"
            onClick={() => setReceiptsModalOpen(true)}
            className="flex min-h-14 w-full items-center justify-between gap-3 py-3.5 text-left transition-colors hover:text-primary focus-visible:outline-offset-2"
          >
            <div className="flex min-w-0 items-center gap-3">
              <ImageIcon
                size={19}
                className="shrink-0 text-secondary"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-medium text-foreground">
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
                <p className="truncate text-xs text-secondary">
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

          <AuditLogAccordion />
        </div>
      </section>

      {session?.role === "admin" && (
        <div data-testid="settings-admin-entry" className="panel px-5 sm:px-6">
          <Link
            href="/admin"
            className="flex min-h-14 items-center justify-between gap-3 py-3.5 transition-colors hover:text-primary"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-foreground">
                <Shield size={17} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-foreground">
                  {t("Administrasi")}
                </p>
                <p className="truncate text-xs text-secondary">
                  {t("Kelola pengguna, akses fitur, dan analitik dasar")}
                </p>
              </div>
            </div>
            <ChevronRight
              size={18}
              className="shrink-0 text-secondary"
              aria-hidden="true"
            />
          </Link>
        </div>
      )}

      {tokenModalOpen && (
        <PersonalTokenManagementModal
          tokens={tokens}
          onTokensChanged={loadSettings}
          onError={setErr}
          onClose={closeTokenModal}
          onBackToGuide={
            tokenModalReturnToGuide ? returnFromTokenModalToGuide : undefined
          }
        />
      )}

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
