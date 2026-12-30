"use client";

import React, { useState } from "react";
import { Calendar, ChevronRight, KeyRound, User } from "lucide-react";
import type { Profile } from "@/domain/types";
import { useApp } from "@/components/Providers";
import type { CurrencyBook } from "@/components/i18n/translations";
import { Modal } from "@/components/ui/Modal";
import { InlineFeedback } from "@/components/ui/Feedback";

interface ProfilePreferencesSectionProps {
  profile: Profile | null;
  email: string | null;
  displayName: string;
  setDisplayName: (value: string) => void;
  cycleType: "calendar" | "payday";
  setCycleType: (value: "calendar" | "payday") => void;
  paydayDay: number;
  setPaydayDay: (value: number) => void;
  hasActiveBookData: boolean;
  savingProfile: boolean;
  onSaveProfile: () => Promise<boolean>;
  onOpenChangePassword: () => void;
}

export function ProfilePreferencesSection({
  profile,
  email,
  displayName,
  setDisplayName,
  cycleType,
  setCycleType,
  paydayDay,
  setPaydayDay,
  hasActiveBookData,
  savingProfile,
  onSaveProfile,
  onOpenChangePassword,
}: ProfilePreferencesSectionProps) {
  const { currency, setCurrencyBook, language, setLanguage, t } = useApp();
  const [pendingCurrency, setPendingCurrency] = useState<CurrencyBook | null>(
    null
  );
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [cycleModalOpen, setCycleModalOpen] = useState(false);

  async function applyCurrency(next: CurrencyBook) {
    setSwitching(true);
    setError(null);
    setNotice(null);
    const ok = await setCurrencyBook(next);
    setSwitching(false);
    setPendingCurrency(null);
    if (!ok) {
      setError("Gagal mengubah buku mata uang.");
      return;
    }
    setNotice(`Buku aktif beralih ke ${next}.`);
  }

  function handleCurrencyClick(next: CurrencyBook) {
    if (next === currency) return;
    if (!hasActiveBookData) {
      void applyCurrency(next);
      return;
    }
    setPendingCurrency(next);
  }

  const cycleLabel =
    cycleType === "payday"
      ? `${t("Tgl")} ${paydayDay}`
      : t("Awal Bulan");

  const resolvedName =
    displayName.trim() || profile?.display_name || t("Profil");
  const timezone = profile?.timezone ?? "Asia/Jakarta";

  const handleProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await onSaveProfile();
    if (ok) {
      setProfileModalOpen(false);
    }
  };

  const handleCycleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await onSaveProfile();
    if (ok) {
      setCycleModalOpen(false);
    }
  };

  return (
    <section
      aria-labelledby="profile-preferences-heading"
      data-testid="settings-section-profile"
      className="space-y-3"
    >
      <h2 id="profile-preferences-heading" className="px-1 text-lg font-medium">
        {t("Profil & Preferensi")}
      </h2>

      <div className="panel divide-y px-5 sm:px-6">
        {/* Profile identity */}
        <button
          type="button"
          data-testid="profile-identity-trigger"
          onClick={() => setProfileModalOpen(true)}
          className="flex min-h-14 w-full items-center justify-between gap-3 py-3.5 text-left transition-colors hover:text-primary focus-visible:outline-offset-2"
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-foreground">
              <User size={17} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground">
                {resolvedName}
              </p>
              {email && (
                <p className="truncate text-xs text-secondary">{email}</p>
              )}
            </div>
          </div>
          <ChevronRight
            size={18}
            className="shrink-0 text-secondary"
            aria-hidden="true"
          />
        </button>

        {/* Currency */}
        <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
          <span className="text-sm font-medium">{t("Mata Uang")}</span>
          <div
            className="segment w-full sm:w-56"
            role="group"
            aria-label={t("Mata Uang")}
          >
            {(["IDR", "USD"] as const).map((c) => (
              <button
                key={c}
                type="button"
                className="option"
                aria-pressed={currency === c}
                disabled={switching}
                onClick={() => handleCurrencyClick(c)}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        {/* Language */}
        <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
          <span className="text-sm font-medium">{t("Bahasa")}</span>
          <div
            className="segment w-full sm:w-56"
            role="group"
            aria-label={t("Bahasa")}
          >
            {(["id", "en"] as const).map((langCode) => (
              <button
                key={langCode}
                type="button"
                lang={langCode}
                className="option"
                aria-pressed={language === langCode}
                onClick={() => setLanguage(langCode)}
              >
                {langCode === "id" ? "Indonesia" : "English"}
              </button>
            ))}
          </div>
        </div>

        {/* Monthly Cycle */}
        <button
          type="button"
          data-testid="monthly-cycle-trigger"
          onClick={() => setCycleModalOpen(true)}
          className="flex min-h-12 w-full items-center justify-between gap-3 py-3.5 text-left transition-colors hover:text-primary focus-visible:outline-offset-2"
        >
          <div className="flex min-w-0 items-center gap-3">
            <Calendar
              size={18}
              className="shrink-0 text-secondary"
              aria-hidden="true"
            />
            <span className="text-sm font-medium text-foreground">
              {t("Siklus Bulanan")}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-secondary">
            <span data-testid="monthly-cycle-value">{cycleLabel}</span>
            <ChevronRight size={18} aria-hidden="true" />
          </div>
        </button>

        {/* Change Password */}
        <button
          type="button"
          data-testid="change-password-trigger"
          onClick={onOpenChangePassword}
          className="flex min-h-12 w-full items-center justify-between gap-3 py-3.5 text-left transition-colors hover:text-primary focus-visible:outline-offset-2"
        >
          <div className="flex min-w-0 items-center gap-3">
            <KeyRound
              size={18}
              className="shrink-0 text-secondary"
              aria-hidden="true"
            />
            <span className="text-sm font-medium text-foreground">
              {t("Ganti Kata Sandi")}
            </span>
          </div>
          <ChevronRight
            size={18}
            className="shrink-0 text-secondary"
            aria-hidden="true"
          />
        </button>
      </div>

      <p className="px-1 text-xs text-secondary" role="status">
        {currency} · {timezone} (WIB) · {t("Tanpa konversi kurs")}
      </p>

      {error && <InlineFeedback kind="error">{error}</InlineFeedback>}
      {notice && <InlineFeedback kind="success">{notice}</InlineFeedback>}

      {pendingCurrency && (
        <Modal
          title={t("Buka buku lain?")}
          close={() => !switching && setPendingCurrency(null)}
        >
          <div className="space-y-4">
            <p className="font-medium">
              {currency} → {pendingCurrency}
            </p>
            <p className="text-sm leading-6 text-secondary">
              {t(
                "Buku ini sudah berisi data. Riwayat dan nominal lama tetap utuh. Anda akan beralih ke buku mata uang terpisah tanpa konversi kurs. Anda bisa kembali kapan saja."
              )}
            </p>
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                type="button"
                className="quiet"
                disabled={switching}
                onClick={() => setPendingCurrency(null)}
              >
                {t("Batal")}
              </button>
              <button
                type="button"
                className="cta"
                disabled={switching}
                onClick={() => applyCurrency(pendingCurrency)}
              >
                {t("Buka buku")} {pendingCurrency}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {profileModalOpen && (
        <Modal
          title="Edit Profil"
          drawer
          close={() => !savingProfile && setProfileModalOpen(false)}
          maxWidthClass="max-w-md"
        >
          <form
            data-testid="profile-edit-modal"
            onSubmit={handleProfileSubmit}
            className="space-y-4"
          >
            {email && (
              <div className="rounded-xl border border-line bg-muted/40 px-3.5 py-2.5 text-xs text-secondary">
                {email}
              </div>
            )}
            <label className="field">
              <span>{t("Nama tampilan")}</span>
              <input
                type="text"
                data-testid="profile-display-name-input"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="control"
                required
              />
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={savingProfile}
                onClick={() => setProfileModalOpen(false)}
                className="quiet min-h-11 px-4 text-sm"
              >
                {t("Batal")}
              </button>
              <button
                type="submit"
                disabled={savingProfile}
                data-testid="profile-save-btn"
                className="cta min-h-11 px-5 text-sm"
              >
                {t("Simpan")}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {cycleModalOpen && (
        <Modal
          title="Siklus Bulanan"
          drawer
          close={() => !savingProfile && setCycleModalOpen(false)}
          maxWidthClass="max-w-md"
        >
          <form
            data-testid="monthly-cycle-modal"
            onSubmit={handleCycleSubmit}
            className="space-y-4"
          >
            <label className="field">
              <span>{t("Siklus Bulanan")}</span>
              <select
                data-testid="monthly-cycle-select"
                value={cycleType}
                onChange={(e) =>
                  setCycleType(e.target.value as "calendar" | "payday")
                }
                className="control"
              >
                <option value="calendar">{t("Awal Bulan (Kalender)")}</option>
                <option value="payday">{t("Tanggal Gajian (Payday)")}</option>
              </select>
            </label>

            {cycleType === "payday" && (
              <label className="field">
                <span>{t("Tanggal Gajian")}</span>
                <input
                  type="number"
                  data-testid="monthly-cycle-payday-input"
                  min={1}
                  max={31}
                  value={paydayDay}
                  onChange={(e) => setPaydayDay(Number(e.target.value))}
                  className="control tabular-nums"
                />
              </label>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={savingProfile}
                onClick={() => setCycleModalOpen(false)}
                className="quiet min-h-11 px-4 text-sm"
              >
                {t("Batal")}
              </button>
              <button
                type="submit"
                disabled={savingProfile}
                data-testid="monthly-cycle-save-btn"
                className="cta min-h-11 px-5 text-sm"
              >
                {t("Simpan Preferensi")}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
