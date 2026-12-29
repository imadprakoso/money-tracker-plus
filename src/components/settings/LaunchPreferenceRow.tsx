"use client";

import React, { useEffect, useState } from "react";
import { useApp } from "@/components/Providers";
import {
  DEFAULT_PWA_LAUNCH_SCREEN,
  readLaunchPreference,
  writeLaunchPreference,
  type PwaLaunchScreen,
} from "@/lib/pwa/launch-preference";

export function LaunchPreferenceRow() {
  const { t } = useApp();
  const [launchScreen, setLaunchScreen] = useState<PwaLaunchScreen>(
    DEFAULT_PWA_LAUNCH_SCREEN
  );
  const [storageError, setStorageError] = useState(false);

  useEffect(() => {
    setLaunchScreen(readLaunchPreference());
  }, []);

  const handleSelect = (next: PwaLaunchScreen) => {
    const ok = writeLaunchPreference(next);
    if (ok) {
      setLaunchScreen(next);
      setStorageError(false);
    } else {
      setLaunchScreen(DEFAULT_PWA_LAUNCH_SCREEN);
      setStorageError(true);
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
