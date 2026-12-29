"use client";

import React, { useState } from "react";
import { ShieldCheck, Trash2 } from "lucide-react";
import type { ReceiptUpload, TransactionStatus } from "@/domain/types";
import { useApp } from "@/components/Providers";
import { Modal } from "@/components/ui/Modal";
import { InlineFeedback } from "@/components/ui/Feedback";

export interface ReceiptListItem extends ReceiptUpload {
  linked_transaction_id: string | null;
  linked_transaction_status: TransactionStatus | null;
}

export function ManageReceiptsModal({
  receipts,
  loading,
  onClose,
  onReceiptsChanged,
}: {
  receipts: ReceiptListItem[];
  loading: boolean;
  onClose: () => void;
  onReceiptsChanged: () => Promise<void>;
}) {
  const { t } = useApp();
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [localMsg, setLocalMsg] = useState<string | null>(null);
  const [localErr, setLocalErr] = useState<string | null>(null);

  const handleDelete = async (id: string) => {
    setLocalErr(null);
    setLocalMsg(null);
    setDeletingId(id);
    try {
      const res = await fetch(`/api/receipts/${id}`, { method: "DELETE" });
      const json = (await res.json().catch(() => ({}))) as { error?: unknown };
      setConfirmId(null);
      if (!res.ok) {
        setLocalErr(
          typeof json.error === "string"
            ? json.error
            : t("Struk tidak dapat dihapus.")
        );
        return;
      }
      setLocalMsg(t("Struk dihapus dengan aman."));
      await onReceiptsChanged();
    } catch {
      setConfirmId(null);
      setLocalErr(t("Koneksi gagal. Struk belum dihapus."));
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <Modal
      title="Kelola Struk"
      close={onClose}
      maxWidthClass="max-w-2xl"
      dismissDisabled={deletingId !== null}
    >
      <div
        data-testid="manage-receipts-modal"
        className="space-y-4 pb-[env(safe-area-inset-bottom)]"
      >
        <p className="text-sm text-secondary">
          {t(
            "Struk yang tertaut ke transaksi posted terlindungi; hanya struk tanpa link atau milik draf yang dapat dihapus."
          )}
        </p>

        {localErr && <InlineFeedback kind="error">{localErr}</InlineFeedback>}
        {localMsg && <InlineFeedback kind="success">{localMsg}</InlineFeedback>}

        <div className="max-h-[55dvh] divide-y overflow-y-auto pr-1 text-sm">
          {loading ? (
            <p className="py-6 text-center text-secondary">{t("Memuat data")}</p>
          ) : receipts.length === 0 ? (
            <p className="py-6 text-center text-secondary">
              {t("Belum ada struk tersimpan.")}
            </p>
          ) : (
            receipts.map((r) => {
              const isProtectedPosted =
                Boolean(r.linked_transaction_id) &&
                r.linked_transaction_status === "posted";
              const isConfirming = confirmId === r.id;
              const isBusy = deletingId === r.id;

              return (
                <div key={r.id} className="space-y-2.5 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p
                        title={r.original_filename}
                        className="break-words font-medium leading-snug text-foreground"
                      >
                        {r.original_filename}
                      </p>
                      <p className="text-xs text-secondary">
                        {r.status} ·{" "}
                        {r.linked_transaction_id
                          ? `${t("Tertaut")} #${r.linked_transaction_id.slice(0, 8)} (${r.linked_transaction_status})`
                          : t("Belum tertaut")}
                      </p>
                      {isProtectedPosted && (
                        <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-secondary">
                          <ShieldCheck size={12} aria-hidden="true" />
                          <span>{t("Dilindungi (transaksi posted)")}</span>
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setLocalErr(null);
                        setLocalMsg(null);
                        setConfirmId(isConfirming ? null : r.id);
                      }}
                      disabled={isProtectedPosted || deletingId !== null}
                      aria-label={
                        isProtectedPosted
                          ? `${t("Struk dilindungi")}: ${r.original_filename}`
                          : `${t("Hapus struk")} ${r.original_filename}`
                      }
                      title={
                        isProtectedPosted
                          ? t("Struk yang tertaut ke transaksi posted tidak dapat dihapus.")
                          : t("Hapus struk")
                      }
                      className="round border shrink-0"
                    >
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                  </div>

                  {isConfirming && (
                    <div
                      role="group"
                      aria-label={t("Konfirmasi hapus struk")}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border bg-muted/40 px-3.5 py-2.5 text-xs"
                    >
                      <span className="text-foreground">
                        {t("Hapus lampiran struk dari penyimpanan privat?")}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmId(null)}
                          disabled={isBusy}
                          className="quiet min-h-9 px-3 py-1 text-xs"
                        >
                          {t("Batal")}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(r.id)}
                          disabled={isBusy}
                          className="cta cta-danger min-h-9 px-3 py-1 text-xs"
                        >
                          {isBusy ? t("Menghapus…") : t("Hapus")}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </Modal>
  );
}
