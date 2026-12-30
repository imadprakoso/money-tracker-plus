"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CloudOff, Lock, RefreshCw, WifiOff } from "lucide-react";
import {
  evaluateDeviceTrust,
  readDeviceOfflineState,
} from "@/lib/offline/device-preferences";
import { listOwnerOutbox } from "@/lib/offline/outbox";
import { getReferenceSnapshot } from "@/lib/offline/reference-snapshot";
import type {
  DeviceTrustEvaluation,
  OfflineTransactionType,
  OutboxTransactionRecord,
  ReferenceSnapshot,
} from "@/lib/offline/types";
import { resolveEffectiveLaunchPreference } from "@/lib/pwa/launch-preference";
import { parseQuickCaptureType } from "@/lib/quick-capture/validation";
import { useApp } from "@/components/Providers";
import { BrandMark, CompactThemeSwitch } from "@/components/Navigation";
import { OfflineQuickCapture } from "./OfflineQuickCapture";
import { PendingSyncPanel } from "./PendingSyncPanel";

export function OfflineCaptureShell() {
  const { t } = useApp();
  const [loading, setLoading] = useState(true);
  const [trust, setTrust] = useState<DeviceTrustEvaluation["status"]>("disabled");
  const [snapshot, setSnapshot] = useState<ReferenceSnapshot | null>(null);
  const [pendingItems, setPendingItems] = useState<OutboxTransactionRecord[]>(
    []
  );
  const [initialType, setInitialType] =
    useState<OfflineTransactionType | null>(null);
  const [showSummaryOfflineNotice, setShowSummaryOfflineNotice] =
    useState(false);
  const [queueOpen, setQueueOpen] = useState(false);

  const loadLocal = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const state = await readDeviceOfflineState();
      const evalRes = evaluateDeviceTrust(state);
      setTrust(evalRes.status);

      if (evalRes.status === "allowed" && state?.owner_user_id) {
        const [snap, items] = await Promise.all([
          getReferenceSnapshot(state.owner_user_id),
          listOwnerOutbox(state.owner_user_id),
        ]);
        setSnapshot(snap);
        setPendingItems(items);
      } else {
        // NEVER expose private reference data or queue items when locked/expired/disabled
        setSnapshot(null);
        setPendingItems([]);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      setInitialType(parseQuickCaptureType(url.searchParams.get("type")));
      if (url.pathname === "/launch") {
        const { preference } = resolveEffectiveLaunchPreference();
        setShowSummaryOfflineNotice(preference === "summary");
      }
    }
    void loadLocal();
  }, [loadLocal]);

  const handleRetryOnline = () => {
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  return (
    <div className="min-h-dvh bg-background">
      <header className="sticky top-0 z-20 border-b bg-card/90 pt-[env(safe-area-inset-top)] backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-lg items-center justify-between px-4">
          <div className="flex items-center gap-2.5">
            <BrandMark />
            <span className="text-sm font-semibold tracking-tight">
              DuitPlus
            </span>
          </div>
          <div className="flex items-center gap-2">
            {trust === "allowed" && pendingItems.length > 0 && (
              <button
                type="button"
                data-testid="offline-shell-queue-pill"
                onClick={() => setQueueOpen(true)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/12 px-3 text-xs font-medium text-amber-800 dark:text-amber-200"
              >
                <CloudOff size={13} aria-hidden="true" />
                <span>
                  {pendingItems.length} {t("menunggu sinkronisasi")}
                </span>
              </button>
            )}
            <CompactThemeSwitch />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-lg px-4 pb-[calc(32px+env(safe-area-inset-bottom))] pt-6">
        {loading ? (
          <div className="panel space-y-3 p-6">
            <div className="skeleton h-6 w-40 rounded-full" />
            <div className="skeleton h-16 rounded-2xl" />
            <div className="skeleton h-16 rounded-2xl" />
          </div>
        ) : trust === "trust_expired" || trust === "locked" ? (
          <section
            data-testid="offline-trust-expired-view"
            className="panel space-y-4 p-6 text-center"
          >
            <span className="mx-auto grid size-12 place-items-center rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-200">
              <Lock size={22} aria-hidden="true" />
            </span>
            <div className="space-y-1.5">
              <h1 className="text-lg font-semibold tracking-tight">
                {trust === "trust_expired"
                  ? t("Kepercayaan perangkat berakhir")
                  : t("Perlu verifikasi akun")}
              </h1>
              <p className="text-sm text-secondary">
                {t(
                  "Masuk kembali saat koneksi tersedia untuk melanjutkan Pencatatan Offline. Catatan yang belum tersinkronisasi tetap tersimpan aman di perangkat ini."
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={handleRetryOnline}
              className="cta min-h-11 w-full gap-2"
            >
              <RefreshCw size={15} aria-hidden="true" />
              <span>{t("Coba Hubungkan Ulang")}</span>
            </button>
          </section>
        ) : trust !== "allowed" || !snapshot ? (
          <section
            data-testid="offline-unavailable-view"
            className="panel space-y-4 p-6 text-center"
          >
            <span className="mx-auto grid size-12 place-items-center rounded-full bg-muted text-secondary">
              <WifiOff size={22} aria-hidden="true" />
            </span>
            <div className="space-y-1.5">
              <h1 className="text-lg font-semibold tracking-tight">
                {t("Koneksi diperlukan")}
              </h1>
              <p className="text-sm text-secondary">
                {t(
                  "Pencatatan Offline belum diaktifkan atau belum siap pada perangkat ini. Hubungkan ke internet untuk masuk dan mengaktifkannya di Pengaturan."
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={handleRetryOnline}
              className="cta min-h-11 w-full gap-2"
            >
              <RefreshCw size={15} aria-hidden="true" />
              <span>{t("Coba Lagi")}</span>
            </button>
          </section>
        ) : showSummaryOfflineNotice ? (
          <section
            data-testid="offline-summary-unavailable-view"
            className="panel space-y-4 p-6 text-center"
          >
            <span className="mx-auto grid size-12 place-items-center rounded-full bg-muted text-secondary">
              <CloudOff size={22} aria-hidden="true" />
            </span>
            <div className="space-y-1.5">
              <h1 className="text-lg font-semibold tracking-tight">
                {t("Ringkasan memerlukan koneksi internet")}
              </h1>
              <p className="text-sm text-secondary">
                {t(
                  "Ringkasan tidak tersedia saat offline. Anda tetap dapat mencatat transaksi manual secara offline."
                )}
              </p>
            </div>
            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                data-testid="offline-open-capture-from-summary"
                onClick={() => setShowSummaryOfflineNotice(false)}
                className="cta min-h-11 w-full"
              >
                {t("Buka Catat Cepat Offline")}
              </button>
              <button
                type="button"
                onClick={handleRetryOnline}
                className="quiet min-h-11 w-full justify-center text-sm"
              >
                {t("Coba Hubungkan Ulang")}
              </button>
            </div>
          </section>
        ) : (
          <OfflineQuickCapture
            snapshot={snapshot}
            initialType={initialType}
            pendingCount={pendingItems.length}
            onSaved={async () => {
              await loadLocal(true);
            }}
            onOpenQueue={() => setQueueOpen(true)}
          />
        )}
      </main>

      {queueOpen && snapshot && (
        <PendingSyncPanel
          ownerUserId={snapshot.owner_user_id}
          items={pendingItems}
          syncing={false}
          onSyncNow={async () => {
            handleRetryOnline();
          }}
          onRefresh={loadLocal}
          onClose={() => setQueueOpen(false)}
        />
      )}
    </div>
  );
}
