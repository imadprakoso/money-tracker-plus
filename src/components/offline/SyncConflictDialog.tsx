"use client";

import React, { useEffect, useMemo, useState } from "react";
import type { Account, Category } from "@/domain/types";
import { getSyncErrorMessage } from "@/lib/offline/error-classification";
import { rekeyAndEditOutboxRecord } from "@/lib/offline/outbox";
import { reconcileOutcomeUnknown } from "@/lib/offline/sync-engine";
import { notifyOfflineStateChanged } from "@/lib/offline/trusted-device";
import type { OutboxTransactionRecord } from "@/lib/offline/types";
import { useApp } from "@/components/Providers";
import { Modal } from "@/components/ui/Modal";
import { InlineFeedback } from "@/components/ui/Feedback";
import { parseAmountInputToMinor } from "@/components/ui/formatters";

export function SyncConflictDialog({
  record,
  ownerUserId,
  accounts,
  categories,
  onClose,
  onResolved,
}: {
  record: OutboxTransactionRecord;
  ownerUserId: string;
  accounts: Account[];
  categories: Category[];
  onClose: () => void;
  onResolved: () => Promise<void> | void;
}) {
  const { formatMoney, t } = useApp();

  const [sourceAccountId, setSourceAccountId] = useState(
    record.source_account_id
  );
  const [destAccountId, setDestAccountId] = useState(
    record.destination_account_id ?? ""
  );
  const [categoryId, setCategoryId] = useState(record.category_id ?? "");
  const [amountInput, setAmountInput] = useState(
    record.currency_book_id === "USD"
      ? (record.amount_minor / 100).toFixed(2)
      : String(record.amount_minor)
  );
  const [txDate, setTxDate] = useState(record.transaction_date);
  const [note, setNote] = useState(record.note);
  const [busy, setBusy] = useState(false);
  const [absenceConfirmed, setAbsenceConfirmed] = useState(
    record.sync_status !== "outcome_unknown"
  );
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activeAccounts = useMemo(
    () =>
      accounts.filter(
        (a) => !a.is_archived && a.currency === record.currency_book_id
      ),
    [accounts, record.currency_book_id]
  );

  const activeCategories = useMemo(
    () =>
      categories.filter(
        (c) => !c.is_archived && c.kind === record.transaction_type
      ),
    [categories, record.transaction_type]
  );

  useEffect(() => {
    if (
      sourceAccountId &&
      !activeAccounts.some((a) => a.id === sourceAccountId)
    ) {
      setSourceAccountId("");
    }
    if (
      record.transaction_type === "transfer" &&
      destAccountId &&
      !activeAccounts.some((a) => a.id === destAccountId)
    ) {
      setDestAccountId("");
    }
    if (
      record.transaction_type !== "transfer" &&
      categoryId &&
      !activeCategories.some((c) => c.id === categoryId)
    ) {
      setCategoryId("");
    }
  }, [
    activeAccounts,
    activeCategories,
    categoryId,
    destAccountId,
    record.transaction_type,
    sourceAccountId,
  ]);

  const handleCheckServer = async () => {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await reconcileOutcomeUnknown(
        record.client_transaction_id,
        ownerUserId
      );
      if (res.status === "found_and_synced") {
        await onResolved();
        onClose();
        return;
      }
      if (res.status === "absent_confirmed") {
        setAbsenceConfirmed(true);
        setFeedback(
          t("Server mengonfirmasi transaksi ini belum tercatat. Anda dapat memperbarui dan mengirim ulang dengan aman.")
        );
        return;
      }
      if (res.status === "auth_required") {
        setError(t(getSyncErrorMessage("auth_required")));
        return;
      }
      if (res.status === "owner_mismatch") {
        setError(t(getSyncErrorMessage("owner_mismatch")));
        return;
      }
      setError(
        t("Tidak dapat menghubungi server saat ini. Coba periksa lagi saat online.")
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSaveFix = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!absenceConfirmed) {
      setError(
        t("Periksa status server terlebih dahulu sebelum mengubah catatan ini.")
      );
      return;
    }

    const src = activeAccounts.find((a) => a.id === sourceAccountId);
    if (!src) {
      setError(t("Pilih akun aktif terlebih dahulu."));
      return;
    }

    let dest: Account | undefined;
    if (record.transaction_type === "transfer") {
      dest = activeAccounts.find((a) => a.id === destAccountId);
      if (!dest || dest.id === src.id) {
        setError(t("Transfer wajib memilih akun tujuan yang berbeda."));
        return;
      }
    }

    const cat =
      record.transaction_type === "transfer"
        ? undefined
        : activeCategories.find((c) => c.id === categoryId);

    const parsedAmount = parseAmountInputToMinor(
      amountInput,
      record.currency_book_id
    );
    if (!parsedAmount || parsedAmount <= 0) {
      setError(t("Nominal harus lebih besar dari 0."));
      return;
    }

    setBusy(true);
    try {
      await rekeyAndEditOutboxRecord({
        clientTransactionId: record.client_transaction_id,
        ownerUserId,
        authoritativeAbsenceConfirmed: absenceConfirmed,
        patch: {
          source_account_id: src.id,
          source_account_name: src.name,
          destination_account_id: dest?.id ?? null,
          destination_account_name: dest?.name ?? null,
          category_id: cat?.id ?? null,
          category_name: cat?.name ?? null,
          amount_minor: parsedAmount,
          transaction_date: txDate,
          note,
        },
      });
      notifyOfflineStateChanged("conflict_resolved");
      await onResolved();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t("Gagal memperbarui catatan lokal.")
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={t("Koreksi Catatan Lokal")} close={onClose}>
      <div data-testid="sync-conflict-dialog" className="space-y-4">
        <div className="rounded-2xl border bg-muted/35 p-3.5 text-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate font-medium">
              {record.note || record.source_account_name}
            </span>
            <span className="amount shrink-0 font-semibold">
              {formatMoney(record.amount_minor, {
                currency: record.currency_book_id,
              })}
            </span>
          </div>
          <p className="mt-1 text-xs text-secondary">
            {t(getSyncErrorMessage(record.safe_error_code))}
          </p>
        </div>

        {feedback && <InlineFeedback kind="success">{feedback}</InlineFeedback>}
        {error && <InlineFeedback kind="error">{error}</InlineFeedback>}

        {!absenceConfirmed ? (
          <div className="space-y-3">
            <p className="text-sm text-secondary">
              {t(
                "Catatan ini mungkin sudah terkirim saat koneksi terputus. Periksa status server dulu untuk mencegah duplikasi."
              )}
            </p>
            <button
              type="button"
              data-testid="sync-reconcile-btn"
              disabled={busy}
              onClick={() => void handleCheckServer()}
              className="cta min-h-11 w-full"
            >
              {busy ? t("Memeriksa…") : t("Periksa Status Server")}
            </button>
          </div>
        ) : (
          <form onSubmit={handleSaveFix} className="space-y-3.5">
            <label className="field">
              <span>
                {record.transaction_type === "transfer"
                  ? t("Akun asal")
                  : t("Akun")}
              </span>
              <select
                data-testid="conflict-account-select"
                value={sourceAccountId}
                onChange={(e) => setSourceAccountId(e.target.value)}
                className="control"
              >
                <option value="">{t("Pilih akun…")}</option>
                {activeAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </select>
            </label>

            {record.transaction_type === "transfer" ? (
              <label className="field">
                <span>{t("Akun tujuan")}</span>
                <select
                  data-testid="conflict-dest-select"
                  value={destAccountId}
                  onChange={(e) => setDestAccountId(e.target.value)}
                  className="control"
                >
                  <option value="">{t("Pilih akun tujuan…")}</option>
                  {activeAccounts
                    .filter((a) => a.id !== sourceAccountId)
                    .map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name}
                      </option>
                    ))}
                </select>
              </label>
            ) : (
              <label className="field">
                <span>{t("Kategori")}</span>
                <select
                  data-testid="conflict-category-select"
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="control"
                >
                  <option value="">{t("Pilih kategori…")}</option>
                  {activeCategories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="field">
                <span>{t("Nominal")}</span>
                <input
                  type="text"
                  inputMode={
                    record.currency_book_id === "USD" ? "decimal" : "numeric"
                  }
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className="control tabular-nums"
                />
              </label>
              <label className="field">
                <span>{t("Tanggal")}</span>
                <input
                  type="date"
                  value={txDate}
                  onChange={(e) => setTxDate(e.target.value)}
                  className="control tabular-nums"
                />
              </label>
            </div>

            <label className="field">
              <span>{t("Catatan (Opsional)")}</span>
              <input
                type="text"
                maxLength={240}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="control"
              />
            </label>

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="quiet min-h-11 px-4 text-sm"
              >
                {t("Batal")}
              </button>
              <button
                type="submit"
                data-testid="conflict-save-btn"
                disabled={busy}
                className="cta min-h-11 px-5 text-sm"
              >
                {t("Simpan Koreksi")}
              </button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}
