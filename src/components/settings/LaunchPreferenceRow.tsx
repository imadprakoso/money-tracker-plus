"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useApp } from "@/components/Providers";
import {
  DEFAULT_PWA_LAUNCH_SCREEN,
  PWA_LAUNCH_PREFERENCE_KEY,
  resolveEffectiveLaunchPreference,
  writeLaunchPreference,
  writeLaunchPreferenceCookie,
  type PwaLaunchScreen,
} from "@/lib/pwa/launch-preference";
import { LAUNCH_PREFERENCE_CHANGED_EVENT } from "@/lib/onboarding/guide-config";

export function LaunchPreferenceRow() {
  const { t } = useApp();
  const [launchScreen, setLaunchScreen] = useState<PwaLaunchScreen>(
    DEFAULT_PWA_LAUNCH_SCREEN
  );
  const [storageError, setStorageError] = useState(false);
  const [savedNotice, setSavedNotice] = useState<PwaLaunchScreen | null>(null);

  const syncFromDevice = useCallback(() => {
    const { preference, source } = resolveEffectiveLaunchPreference();
    setLaunchScreen(preference);
    if (source === "local_storage") {
      writeLaunchPreferenceCookie(preference);
    }
  }, []);

  useEffect(() => {
    syncFromDevice();

    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === PWA_LAUNCH_PREFERENCE_KEY) {
        syncFromDevice();
      }
    };
    const handlePageShow = () => {
      syncFromDevice();
    };
    const handlePrefChanged = () => {
      syncFromDevice();
    };

    window.addEventListener("storage", handleStorage);
    window.addEventListener("pageshow", handlePageShow);
    window.addEventListener(LAUNCH_PREFERENCE_CHANGED_EVENT, handlePrefChanged);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("pageshow", handlePageShow);
      window.removeEventListener(LAUNCH_PREFERENCE_CHANGED_EVENT, handlePrefChanged);
    };
  }, [syncFromDevice]);

  const handleSelect = (next: PwaLaunchScreen) => {
    const ok = writeLaunchPreference(next);
    if (ok) {
      setLaunchScreen(next);
      setStorageError(false);
      setSavedNotice(next);
      window.dispatchEvent(new Event(LAUNCH_PREFERENCE_CHANGED_EVENT));
    } else {
      setLaunchScreen(DEFAULT_PWA_LAUNCH_SCREEN);
      setStorageError(true);
      setSavedNotice(null);
    }
  };

  return (
    <div
      data-testid="launch-preference-row"
      className="flex flex-wrap items-center justify-between gap-3 py-4"
    >
      <div className="min-w-0 flex-1 space-y-1">
        <span id="launch-preference-label" className="block">
          {t("Halaman awal aplikasi")}
        </span>
        <p className="text-xs leading-relaxed text-secondary">
          {t(
            "Pilih halaman yang dibuka saat menjalankan aplikasi DuitPlus pada perangkat ini."
          )}
        </p>
        {savedNotice && !storageError && (
          <p
            role="status"
            data-testid="launch-preference-saved"
            className="text-xs text-[var(--income-text)]"
          >
            {savedNotice === "quick_capture"
              ? t("Tersimpan di perangkat ini: Catat Cepat.")
              : t("Tersimpan di perangkat ini: Ringkasan.")}
          </p>
        )}
        {storageError && (
          <p role="alert" className="text-xs text-[var(--expense-text)]">
            {t(
              "Penyimpanan browser tidak tersedia di perangkat ini. Preferensi menggunakan Ringkasan secara bawaan."
            )}
          </p>
        )}
      </div>

      <div
        className="segment w-full shrink-0 sm:w-64"
        role="group"
        aria-labelledby="launch-preference-label"
      >
        <button
          type="button"
          data-testid="launch-option-summary"
          className="option"
          aria-pressed={launchScreen === "summary"}
          onClick={() => handleSelect("summary")}
        >
          {t("Ringkasan")}
        </button>
        <button
          type="button"
          data-testid="launch-option-quick-capture"
          className="option"
          aria-pressed={launchScreen === "quick_capture"}
          onClick={() => handleSelect("quick_capture")}
        >
          {t("Catat Cepat")}
        </button>
      </div>
    </div>
  );
}
