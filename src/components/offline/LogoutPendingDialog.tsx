"use client";

import React, { useState } from "react";
import { useApp } from "@/components/Providers";
import { useOfflineSync } from "@/components/offline/OfflineSyncProvider";
import { clearOwnerOutbox } from "@/lib/offline/outbox";
import { lockOfflineStateOnLogout } from "@/lib/offline/trusted-device";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Modal } from "@/components/ui/Modal";
import { InlineFeedback } from "@/components/ui/Feedback";

export function LogoutPendingDialog({
  onPerformLogout,
  onCancel,
}: {
  onPerformLogout: () => Promise<void>;
  onCancel: () => void;
}) {
  const { session, t } = useApp();
  const {
    pendingCount,
    onlineHint,
    triggerSyncNow,
    refreshOfflineState,
  } = useOfflineSync();

  const [busy, setBusy] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const ownerUserId = session?.authenticated ? session.user?.id ?? null : null;

  if (pendingCount === 0 && !busy && !confirmDiscard) {
    return (
      <ConfirmDialog
        title="Keluar dari akun?"
        message="Anda dapat masuk kembali kapan saja dengan akun Anda."
        confirmLabel="Keluar"
        destructive
        busy={busy}
        onConfirm={() => {
          setBusy(true);
          void onPerformLogout();
        }}
        onCancel={onCancel}
      />
    );
  }

  const handleSyncAndLogout = async () => {
    setBusy(true);
    setErrMsg(null);
    try {
      const summary = await triggerSyncNow(true);
      if (
        summary &&
        summary.failedCount === 0 &&
        summary.conflictCount === 0 &&
        !summary.authRequired &&
        !summary.unreachable
      ) {
        await lockOfflineStateOnLogout({ ownerUserId });
        await onPerformLogout();
        return;
      }
      setErrMsg(
        t(
          "Sebagian catatan belum tersinkronisasi. Anda tetap dapat keluar dan mengunci antrean."
        )
      );
      setBusy(false);
    } catch {
      setErrMsg(t("Gagal menyinkronkan catatan sebelum keluar."));
      setBusy(false);
    }
  };

  const handleLockAndLogout = async () => {
    setBusy(true);
    await lockOfflineStateOnLogout({ ownerUserId });
    await onPerformLogout();
  };

  const handleDiscardAndLogout = async () => {
    setBusy(true);
    if (ownerUserId) {
      await clearOwnerOutbox(ownerUserId);
    }
    await lockOfflineStateOnLogout({ ownerUserId });
    await refreshOfflineState();
    await onPerformLogout();
  };

  if (confirmDiscard) {
    return (
      <ConfirmDialog
        title={t("Hapus catatan lokal & keluar?")}
        message={t(
          "Semua catatan yang belum tersinkronisasi pada perangkat ini akan dihapus permanen sebelum Anda keluar."
        )}
        confirmLabel={t("Hapus & Keluar")}
        destructive
        busy={busy}
        onConfirm={() => void handleDiscardAndLogout()}
        onCancel={() => setConfirmDiscard(false)}
      />
    );
  }

  return (
    <Modal
      title={t("Ada catatan belum tersinkronisasi")}
      close={() => !busy && onCancel()}
    >
      <div data-testid="logout-pending-dialog" className="space-y-4">
        <p className="text-sm text-secondary">
          {pendingCount}{" "}
          {t(
            "catatan masih menunggu sinkronisasi pada perangkat ini. Pilih tindakan sebelum keluar."
          )}
        </p>

        {errMsg && <InlineFeedback kind="error">{errMsg}</InlineFeedback>}

        <div className="flex flex-col gap-2">
          {onlineHint && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSyncAndLogout()}
              className="cta min-h-11 w-full text-sm"
            >
              {busy ? t("Menyinkronkan…") : t("Sinkronkan & Keluar")}
            </button>
          )}
          <button
            type="button"
            data-testid="logout-lock-queue-btn"
            disabled={busy}
            onClick={() => void handleLockAndLogout()}
            className="quiet min-h-11 w-full justify-center text-sm"
          >
            {t("Keluar & Kunci Antrean")}
          </button>
          <button
            type="button"
            data-testid="logout-discard-queue-btn"
            disabled={busy}
            onClick={() => setConfirmDiscard(true)}
            className="quiet min-h-11 w-full justify-center text-sm text-[var(--expense-text)]"
          >
            {t("Hapus Catatan Lokal & Keluar")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="quiet min-h-11 w-full justify-center text-sm text-secondary"
          >
            {t("Batal")}
          </button>
        </div>
      </div>
    </Modal>
  );
}
