"use client";

import React, { useState } from "react";
import { CloudOff, ShieldCheck } from "lucide-react";
import {
  disableOfflineCapture,
  enableOfflineCapture,
} from "@/lib/offline/trusted-device";
import { clearOwnerOutbox } from "@/lib/offline/outbox";
import { useApp } from "@/components/Providers";
import { useOfflineSync } from "@/components/offline/OfflineSyncProvider";
import { Modal } from "@/components/ui/Modal";
import { InlineFeedback } from "@/components/ui/Feedback";

export function OfflineSettingsPanel() {
  const { session, currency, t } = useApp();
  const {
    deviceState,
    trustStatus,
    pendingCount,
    syncing,
    refreshOfflineState,
    triggerSyncNow,
    openPendingPanel,
  } = useOfflineSync();

  const [enableModalOpen, setEnableModalOpen] = useState(false);
  const [disableModalOpen, setDisableModalOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  const isEnabled = Boolean(deviceState?.enabled);
  const isReady = trustStatus === "allowed";
  const userId = session?.authenticated ? session.user?.id ?? null : null;

  const handleConfirmEnable = async () => {
    if (!userId) {
      setFeedback({
        kind: "error",
        text: t("Masuk terlebih dahulu saat online untuk mengaktifkan Pencatatan Offline."),
      });
      setEnableModalOpen(false);
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await enableOfflineCapture({
        ownerUserId: userId,
        defaultCurrency: currency,
      });
      await refreshOfflineState();
      setEnableModalOpen(false);
      if (res.ok) {
        setFeedback({
          kind: "success",
          text: t("Pencatatan Offline aktif dan siap digunakan pada perangkat ini."),
        });
      } else if (res.code === "shell_prepare_failed") {
        setFeedback({
          kind: "error",
          text: t(
            "Gagal menyiapkan aset offline. Pastikan Anda sedang online lalu coba lagi."
          ),
        });
      } else if (res.code === "snapshot_failed") {
        setFeedback({
          kind: "error",
          text: t(
            "Gagal menyimpan daftar akun dan kategori. Coba lagi saat koneksi stabil."
          ),
        });
      } else {
        setFeedback({
          kind: "error",
          text: t("Penyimpanan lokal browser tidak tersedia di perangkat ini."),
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleToggle = () => {
    setFeedback(null);
    if (isEnabled && !deviceState?.locked) {
      setDisableModalOpen(true);
    } else {
      setEnableModalOpen(true);
    }
  };

  const handleDisableKeepLocked = async () => {
    setBusy(true);
    try {
      await disableOfflineCapture({ ownerUserId: userId });
      await refreshOfflineState();
      setDisableModalOpen(false);
      setFeedback({
        kind: "success",
        text: t("Pencatatan Offline dinonaktifkan."),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDisableDiscard = async () => {
    if (!userId) return;
    setBusy(true);
    try {
      await clearOwnerOutbox(userId);
      await disableOfflineCapture({ ownerUserId: userId });
      await refreshOfflineState();
      setDisableModalOpen(false);
      setFeedback({
        kind: "success",
        text: t(
          "Catatan lokal dihapus dan Pencatatan Offline dinonaktifkan."
        ),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSyncThenDisable = async () => {
    setBusy(true);
    try {
      const summary = await triggerSyncNow(true);
      await refreshOfflineState();
      if (
        summary &&
        summary.failedCount === 0 &&
        summary.conflictCount === 0 &&
        !summary.authRequired &&
        !summary.unreachable
      ) {
        await disableOfflineCapture({ ownerUserId: userId });
        await refreshOfflineState();
        setDisableModalOpen(false);
        setFeedback({
          kind: "success",
          text: t("Antrean tersinkronisasi dan Pencatatan Offline dinonaktifkan."),
        });
      } else {
        setFeedback({
          kind: "error",
          text: t(
            "Sebagian catatan belum dapat disinkronkan. Periksa antrean sebelum menonaktifkan."
          ),
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const statusBadge = isReady
    ? t("Siap offline")
    : trustStatus === "trust_expired"
      ? t("Perlu verifikasi ulang")
      : trustStatus === "locked" && isEnabled
        ? t("Terkunci")
        : t("Nonaktif");

  return (
    <div data-testid="offline-settings-panel" className="space-y-3 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <CloudOff
            size={20}
            className="mt-0.5 shrink-0 text-secondary"
            aria-hidden="true"
          />
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-foreground">
                {t("Pencatatan Offline")}
              </span>
              <span
                data-testid="offline-settings-status"
                className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                  isReady
                    ? "bg-[var(--income)]/15 text-[var(--income-text)]"
                    : "bg-muted text-secondary"
                }`}
              >
                {statusBadge}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-secondary">
              {t(
                "Simpan pencatatan sementara pada perangkat ini saat koneksi internet tidak tersedia."
              )}
            </p>
            {pendingCount > 0 && (
              <button
                type="button"
                onClick={openPendingPanel}
                className="text-xs font-medium text-amber-800 underline underline-offset-2 dark:text-amber-200"
              >
                {pendingCount} {t("menunggu sinkronisasi")}
              </button>
            )}
          </div>
        </div>

        <button
          type="button"
          data-testid="offline-settings-toggle"
          disabled={busy || syncing}
          onClick={handleToggle}
          className={
            isEnabled && !deviceState?.locked
              ? "quiet min-h-10 shrink-0 px-4 text-xs font-medium"
              : "cta min-h-10 shrink-0 px-4 text-xs font-medium"
          }
        >
          {isEnabled && !deviceState?.locked ? t("Nonaktifkan") : t("Aktifkan")}
        </button>
      </div>

      {feedback && (
        <InlineFeedback kind={feedback.kind}>{feedback.text}</InlineFeedback>
      )}

      {enableModalOpen && (
        <Modal
          title={t("Aktifkan Pencatatan Offline?")}
          close={() => !busy && setEnableModalOpen(false)}
        >
          <div data-testid="offline-enable-modal" className="space-y-4">
            <div className="flex items-start gap-3 rounded-2xl border bg-muted/35 p-4 text-xs leading-relaxed text-secondary">
              <ShieldCheck
                size={18}
                className="mt-0.5 shrink-0 text-primary"
                aria-hidden="true"
              />
              <div className="space-y-1.5">
                <p>
                  {t(
                    "Nama akun, kategori aktif, dan transaksi yang belum tersinkronisasi akan disimpan sementara pada browser perangkat ini (tanpa saldo, riwayat, atau kredensial)."
                  )}
                </p>
                <p>
                  {t(
                    "Gunakan hanya pada perangkat pribadi dengan kunci layar aktif. Masa percaya lokal berlaku 24 jam sejak verifikasi online terakhir — bukan pengganti PIN, biometrik, atau enkripsi perangkat."
                  )}
                </p>
                <p>
                  {t(
                    "Menghapus data browser dapat menghapus catatan yang belum tersinkronisasi."
                  )}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setEnableModalOpen(false)}
                className="quiet min-h-11 px-4 text-sm"
              >
                {t("Batal")}
              </button>
              <button
                type="button"
                data-testid="offline-enable-confirm"
                disabled={busy}
                onClick={() => void handleConfirmEnable()}
                className="cta min-h-11 px-5 text-sm"
              >
                {busy ? t("Menyiapkan…") : t("Aktifkan & Siapkan")}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {disableModalOpen && (
        <Modal
          title={t("Nonaktifkan Pencatatan Offline?")}
          close={() => !busy && setDisableModalOpen(false)}
        >
          <div data-testid="offline-disable-modal" className="space-y-4">
            <p className="text-sm text-secondary">
              {pendingCount > 0
                ? `${pendingCount} ${t("catatan belum tersinkronisasi pada perangkat ini. Pilih tindakan sebelum menonaktifkan.")}`
                : t(
                    "Daftar akun dan kategori offline akan dihapus dari perangkat ini."
                  )}
            </p>
            <div className="flex flex-col gap-2">
              {pendingCount > 0 && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSyncThenDisable()}
                    className="cta min-h-11 w-full text-sm"
                  >
                    {t("Sinkronkan Lalu Nonaktifkan")}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDisableKeepLocked()}
                    className="quiet min-h-11 w-full justify-center text-sm"
                  >
                    {t("Nonaktifkan & Kunci Antrean")}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDisableDiscard()}
                    className="quiet min-h-11 w-full justify-center text-sm text-[var(--expense-text)]"
                  >
                    {t("Hapus Catatan Lokal & Nonaktifkan")}
                  </button>
                </>
              )}
              {pendingCount === 0 && (
                <button
                  type="button"
                  data-testid="offline-disable-confirm"
                  disabled={busy}
                  onClick={() => void handleDisableKeepLocked()}
                  className="cta min-h-11 w-full text-sm"
                >
                  {t("Nonaktifkan")}
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => setDisableModalOpen(false)}
                className="quiet min-h-11 w-full justify-center text-sm"
              >
                {t("Batal")}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
