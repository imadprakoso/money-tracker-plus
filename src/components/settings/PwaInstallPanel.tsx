"use client";

import React, { useState } from "react";
import { Download } from "lucide-react";
import { useApp } from "@/components/Providers";
import { usePwaInstall } from "@/hooks/usePwaInstall";
import type { PwaInstallPlatform } from "@/lib/pwa/install";

function getManualInstallTip(platform: PwaInstallPlatform): string {
  switch (platform) {
    case "android-samsung":
      return "Di Samsung Internet, buka menu (≡) lalu pilih Tambahkan halaman ke → Layar depan.";
    case "android-chrome":
      return "Di Chrome Android, buka menu (⋮) lalu pilih Instal aplikasi atau Tambahkan ke layar utama.";
    case "ios-safari":
      return "Di Safari iOS, ketuk tombol Bagikan lalu pilih Tambahkan ke Layar Utama.";
    case "desktop":
      return "Di browser desktop yang mendukung, gunakan ikon instal pada bilah alamat atau menu browser.";
    default:
      return "Gunakan menu browser Anda dan pilih Tambahkan ke layar utama bila tersedia.";
  }
}

export function PwaInstallPanel() {
  const { t } = useApp();
  const { isStandalone, isInstalled, canPrompt, platform, lastOutcome, promptInstall } =
    usePwaInstall();
  const [busy, setBusy] = useState(false);

  // Never show an install CTA inside an already installed / standalone PWA.
  if (isStandalone || isInstalled) {
    return null;
  }

  const handleInstall = async () => {
    setBusy(true);
    try {
      await promptInstall();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-testid="pwa-install-panel"
      className="flex flex-wrap items-start justify-between gap-4 py-5"
    >
      <div className="flex min-w-0 items-start gap-3">
        <Download
          size={20}
          className="mt-0.5 shrink-0 text-secondary"
          aria-hidden="true"
        />
        <div className="min-w-0 space-y-1">
          <h3 className="font-medium">{t("Instal DuitPlus")}</h3>
          <p className="text-sm text-secondary">
            {t("Tambahkan DuitPlus ke layar utama untuk akses yang lebih cepat.")}
          </p>
          {!canPrompt && (
            <p className="text-xs leading-relaxed text-secondary">
              {t(getManualInstallTip(platform))}
            </p>
          )}
          {lastOutcome === "dismissed" && (
            <p className="text-xs text-secondary">
              {t("Pemasangan dibatalkan. Anda tetap bisa menginstal DuitPlus kapan saja.")}
            </p>
          )}
        </div>
      </div>

      {canPrompt && (
        <button
          type="button"
          onClick={() => void handleInstall()}
          disabled={busy}
          className="quiet shrink-0 whitespace-nowrap"
        >
          <Download size={16} aria-hidden="true" />
          <span>{t("Instal DuitPlus")}</span>
        </button>
      )}
    </div>
  );
}
