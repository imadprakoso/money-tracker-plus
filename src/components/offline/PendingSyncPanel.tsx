"use client";

import React, { useEffect, useState } from "react";
import { RefreshCw, Trash2, Wrench } from "lucide-react";
import type { Account, Category } from "@/domain/types";
import {
  getSyncErrorMessage,
  getSyncStatusLabel,
} from "@/lib/offline/error-classification";
import { deleteOutboxRecordForOwner } from "@/lib/offline/outbox";
import { getReferenceSnapshot } from "@/lib/offline/reference-snapshot";
import { notifyOfflineStateChanged } from "@/lib/offline/trusted-device";
import type { OutboxTransactionRecord } from "@/lib/offline/types";
import { useApp } from "@/components/Providers";
import { Modal } from "@/components/ui/Modal";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { InlineFeedback } from "@/components/ui/Feedback";
import { SyncConflictDialog } from "./SyncConflictDialog";

const TYPE_LABELS = {
  expense: "Pengeluaran",
  income: "Pemasukan",
  transfer: "Transfer",
} as const;

export function PendingSyncPanel({
  ownerUserId,
  items,
  syncing,
  onSyncNow,
  onRefresh,
  onClose,
}: {
  ownerUserId: string;
  items: OutboxTransactionRecord[];
  syncing: boolean;
  onSyncNow: () => Promise<void>;
  onRefresh: () => Promise<void>;
  onClose: () => void;
}) {
  const { formatMoney, t } = useApp();
  const [discardTarget, setDiscardTarget] =
    useState<OutboxTransactionRecord | null>(null);
  const [conflictTarget, setConflictTarget] =
    useState<OutboxTransactionRecord | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [accRes, catRes] = await Promise.all([
          fetch("/api/accounts", { cache: "no-store" }),
          fetch("/api/categories", { cache: "no-store" }),
        ]);
        if (accRes.ok && catRes.ok) {
          const [accJ, catJ] = (await Promise.all([
            accRes.json(),
            catRes.json(),
          ])) as [{ accounts?: Account[] }, { categories?: Category[] }];
          if (!cancelled) {
            setAccounts(accJ.accounts ?? []);
            setCategories(catJ.categories ?? []);
          }
          return;
        }
      } catch {
        // Fallback to minimal local snapshot when offline
      }
      const snap = await getReferenceSnapshot(ownerUserId);
      if (!cancelled && snap) {
        setAccounts(
          snap.accounts.map((a) => ({
            id: a.id,
            owner_id: ownerUserId,
            name: a.name,
            type: a.type as Account["type"],
            currency: a.currency as Account["currency"],
            institution: null,
            icon: "",
            color: "",
            opening_balance_minor: 0,
            is_archived: false,
            created_at: "",
            updated_at: "",
          }))
        );
        setCategories(
          snap.categories.map((c) => ({
            id: c.id,
            owner_id: ownerUserId,
            parent_id: null,
            name: c.name,
            kind: c.kind,
            icon: c.icon ?? "",
            color: c.color ?? "",
            is_archived: false,
            created_at: "",
            updated_at: "",
          }))
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ownerUserId]);

  const handleConfirmDiscard = async () => {
    if (!discardTarget) return;
    await deleteOutboxRecordForOwner(
      discardTarget.client_transaction_id,
      ownerUserId
    );
    setDiscardTarget(null);
    setFeedback(t("Catatan lokal telah dihapus."));
    notifyOfflineStateChanged("record_discarded");
    await onRefresh();
  };

  return (
    <>
      <Modal drawer title={t("Antrean Sinkronisasi")} close={onClose}>
        <div data-testid="pending-sync-panel" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-secondary">
              {t(
                "Catatan ini hanya tersimpan di perangkat sampai berhasil dikirim menjadi draf di server. Saldo belum berubah."
              )}
            </p>
            <button
              type="button"
              data-testid="sync-now-btn"
              disabled={syncing || items.length === 0}
              onClick={() => void onSyncNow()}
              className="cta min-h-10 gap-1.5 px-4 text-xs"
            >
              <RefreshCw
                size={14}
                className={syncing ? "animate-spin" : ""}
                aria-hidden="true"
              />
              <span>
                {syncing ? t("Menyinkronkan…") : t("Sinkronkan Sekarang")}
              </span>
            </button>
          </div>

          {feedback && (
            <InlineFeedback kind="success">{feedback}</InlineFeedback>
          )}

          {items.length === 0 ? (
            <div className="rounded-2xl border bg-muted/30 px-4 py-8 text-center text-sm text-secondary">
              {t("Tidak ada catatan yang menunggu sinkronisasi.")}
            </div>
          ) : (
            <ul className="divide-y rounded-2xl border bg-card">
              {items.map((item) => {
                const isConflict = item.sync_status === "needs_review";
                const isUnknown = item.sync_status === "outcome_unknown";
                const statusTone =
                  isConflict || item.sync_status === "auth_required"
                    ? "bg-[var(--expense)]/12 text-[var(--expense-text)]"
                    : isUnknown || item.sync_status === "retryable_error"
                      ? "bg-amber-500/15 text-amber-800 dark:text-amber-200"
                      : "bg-muted text-secondary";
                return (
                  <li
                    key={item.client_transaction_id}
                    data-testid="pending-sync-item"
                    className="space-y-2.5 p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">
                          {item.note || t(TYPE_LABELS[item.transaction_type])}
                        </p>
                        <p className="mt-0.5 text-xs text-secondary">
                          {t(TYPE_LABELS[item.transaction_type])} ·{" "}
                          {item.source_account_name}
                          {item.destination_account_name
                            ? ` → ${item.destination_account_name}`
                            : ""}{" "}
                          · <span className="tabular-nums">{item.transaction_date}</span>
                        </p>
                      </div>
                      <span className="amount shrink-0 text-sm font-semibold">
                        {formatMoney(item.amount_minor, {
                          currency: item.currency_book_id,
                        })}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-medium ${statusTone}`}
                      >
                        {t(getSyncStatusLabel(item.sync_status))}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {(isConflict || isUnknown || !item.ever_submitted) && (
                          <button
                            type="button"
                            data-testid="pending-resolve-btn"
                            onClick={() => setConflictTarget(item)}
                            className="quiet min-h-9 gap-1 px-2.5 text-xs"
                          >
                            <Wrench size={13} aria-hidden="true" />
                            <span>{t("Koreksi")}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          data-testid="pending-discard-btn"
                          onClick={() => setDiscardTarget(item)}
                          className="quiet min-h-9 gap-1 px-2.5 text-xs text-[var(--expense-text)]"
                        >
                          <Trash2 size={13} aria-hidden="true" />
                          <span>{t("Hapus Catatan Lokal")}</span>
                        </button>
                      </div>
                    </div>

                    {item.safe_error_code && (
                      <p className="text-xs text-secondary">
                        {t(getSyncErrorMessage(item.safe_error_code))}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </Modal>

      {conflictTarget && (
        <SyncConflictDialog
          record={conflictTarget}
          ownerUserId={ownerUserId}
          accounts={accounts}
          categories={categories}
          onClose={() => setConflictTarget(null)}
          onResolved={onRefresh}
        />
      )}

      {discardTarget && (
        <ConfirmDialog
          title={t("Hapus catatan lokal?")}
          message={
            discardTarget.sync_status === "outcome_unknown"
              ? t(
                  "Status pengiriman belum pasti. Menghapus catatan lokal tidak menghapus draf yang mungkin sudah masuk ke server."
                )
              : t(
                  "Catatan yang belum tersinkronisasi ini akan dihapus permanen dari perangkat ini."
                )
          }
          confirmLabel={t("Hapus Catatan Lokal")}
          destructive
          onConfirm={() => void handleConfirmDiscard()}
          onCancel={() => setDiscardTarget(null)}
        />
      )}
    </>
  );
}
