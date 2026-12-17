"use client";

import React, { useState } from "react";
import { Ban, Check, FileClock, Pencil, RotateCcw, Trash2 } from "lucide-react";
import type { Account, Category, Transaction } from "@/domain/types";
import { useApp } from "@/components/Providers";
import { Modal } from "@/components/ui/Modal";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { StatusChip } from "@/components/ui/StatusChip";
import { InlineFeedback } from "@/components/ui/Feedback";
import { PrivateMoney } from "@/components/ui/VisibilityButton";
import {
  formatDateShort,
  minorToInputString,
  parseAmountInputToMinor,
} from "@/components/ui/formatters";

export function TransactionDetailModal({
  tx,
  allTransactions,
  accounts,
  categories,
  readOnly = false,
  onSelectTransaction,
  onMutated,
  onClose,
}: {
  tx: Transaction;
  allTransactions: Transaction[];
  accounts: Account[];
  categories: Category[];
  readOnly?: boolean;
  onSelectTransaction: (id: string) => void;
  onMutated: (message: string) => Promise<void>;
  onClose: () => void;
}) {
  const { language, t } = useApp();
  const [mode, setMode] = useState<"view" | "edit" | "void" | "delete" | "post">("view");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Edit draft fields
  const [editAmount, setEditAmount] = useState(() =>
    minorToInputString(tx.amount_minor, tx.currency)
  );
  const [editDate, setEditDate] = useState(tx.local_date);
  const [editAccountId, setEditAccountId] = useState(tx.account_id);
  const [editCategoryId, setEditCategoryId] = useState(tx.category_id ?? "");
  const [editDesc, setEditDesc] = useState(tx.description);

  // Void reason
  const [voidReason, setVoidReason] = useState("");

  const isDraft = tx.status === "draft";
  const isVoided = Boolean(tx.voided_at);
  const isReversal = Boolean(tx.reverses_transaction_id);
  const isTransfer = tx.type === "transfer";
  const canVoid = tx.status === "posted" && !isVoided && !isReversal && !readOnly;

  const accMap = new Map(accounts.map((a) => [a.id, a.name]));
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const fromAcc = accMap.get(tx.account_id) ?? "—";
  const toAcc = tx.destination_account_id
    ? accMap.get(tx.destination_account_id) ?? "—"
    : null;
  const cat = tx.category_id ? catMap.get(tx.category_id) : undefined;

  const relatedReversal = tx.reversal_transaction_id
    ? allTransactions.find((item) => item.id === tx.reversal_transaction_id)
    : undefined;
  const relatedOriginal = tx.reverses_transaction_id
    ? allTransactions.find((item) => item.id === tx.reverses_transaction_id)
    : undefined;

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsedAmt = parseAmountInputToMinor(editAmount, tx.currency);
    if (!parsedAmt) {
      setError("Nominal tidak valid.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/transactions/${tx.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          local_date: editDate,
          amount_minor: parsedAmt,
          description: editDesc,
          account_id: editAccountId,
          category_id: isTransfer ? null : editCategoryId || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          typeof json.error === "string"
            ? json.error
            : "Gagal menyimpan perubahan draft."
        );
        return;
      }
      await onMutated("Draf diperbarui.");
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const handlePostDraft = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/transactions/${tx.id}/post`, {
        method: "POST",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          typeof json.error === "string" ? json.error : "Gagal memposting draft."
        );
        return;
      }
      await onMutated("Draf berhasil diposting.");
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteDraft = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/transactions/${tx.id}`, {
        method: "DELETE",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          typeof json.error === "string" ? json.error : "Gagal menghapus draft."
        );
        return;
      }
      await onMutated("Draf dihapus.");
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const handleVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!voidReason.trim()) {
      setError("Alasan pembatalan wajib diisi.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/transactions/${tx.id}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: voidReason.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          typeof json.error === "string"
            ? json.error
            : "Gagal membatalkan transaksi."
        );
        return;
      }
      await onMutated("Transaksi dibatalkan dan pembalik dibuat.");
      onClose();
    } finally {
      setBusy(false);
    }
  };

  if (mode === "delete") {
    return (
      <ConfirmDialog
        title="Hapus Draf?"
        message="Draf yang belum diposting akan dihapus. Saldo akun tidak berubah."
        confirmLabel="Hapus Draf"
        destructive
        busy={busy}
        onConfirm={handleDeleteDraft}
        onCancel={() => setMode("view")}
      >
        {error && <InlineFeedback kind="error">{error}</InlineFeedback>}
      </ConfirmDialog>
    );
  }

  if (mode === "post") {
    return (
      <ConfirmDialog
        title="Posting Draf"
        message="Posting akan mencatat transaksi ke buku kas dan memperbarui saldo akun."
        confirmLabel="Posting"
        busy={busy}
        onConfirm={handlePostDraft}
        onCancel={() => setMode("view")}
      >
        {error && <InlineFeedback kind="error">{error}</InlineFeedback>}
      </ConfirmDialog>
    );
  }

  const title =
    mode === "edit"
      ? "Edit Draf"
      : mode === "void"
        ? "Batalkan transaksi"
        : isDraft
          ? "Detail Draf"
          : "Detail Transaksi";

  return (
    <Modal title={title} close={onClose}>
      {error && (
        <div className="mb-4">
          <InlineFeedback kind="error">{error}</InlineFeedback>
        </div>
      )}

      {mode === "edit" ? (
        <form onSubmit={handleSaveEdit} className="space-y-4">
          <label className="field">
            <span>{t("Tanggal")}</span>
            <input
              type="date"
              value={editDate}
              onChange={(e) => setEditDate(e.target.value)}
              className="control"
              required
            />
          </label>
          <label className="field">
            <span>
              {t("Nominal")} ({tx.currency})
            </span>
            <input
              type="text"
              inputMode="decimal"
              value={editAmount}
              onChange={(e) => setEditAmount(e.target.value)}
              className="control tabular-nums"
              required
            />
          </label>
          <label className="field">
            <span>{t("Akun")}</span>
            <select
              value={editAccountId}
              onChange={(e) => setEditAccountId(e.target.value)}
              className="control"
            >
              {accounts
                .filter(
                  (a) =>
                    a.currency === tx.currency &&
                    (!a.is_archived || a.id === editAccountId)
                )
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </select>
          </label>
          {!isTransfer && (
            <label className="field">
              <span>{t("Kategori")}</span>
              <select
                value={editCategoryId}
                onChange={(e) => setEditCategoryId(e.target.value)}
                className="control"
              >
                <option value="">{t("Lainnya")}</option>
                {categories
                  .filter((c) => c.kind === (tx.type === "income" ? "income" : "expense"))
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {t(c.name)}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <label className="field">
            <span>{t("Catatan")}</span>
            <input
              type="text"
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              className="control"
            />
          </label>
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="button"
              className="quiet"
              onClick={() => setMode("view")}
              disabled={busy}
            >
              {t("Batal")}
            </button>
            <button type="submit" className="cta" disabled={busy}>
              {t("Simpan")}
            </button>
          </div>
        </form>
      ) : mode === "void" ? (
        <form onSubmit={handleVoid} className="space-y-4">
          <p className="text-sm leading-6 text-secondary">
            {t(
              "Transaksi tidak akan dihapus. Money Tracker+ akan membuat pembalik agar saldo dan riwayat tetap akurat."
            )}
          </p>
          <label className="field">
            <span>{t("Alasan pembatalan")}</span>
            <textarea
              rows={3}
              required
              maxLength={300}
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder={t("Contoh: transaksi tercatat dua kali")}
              className="control h-auto py-3"
            />
          </label>
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="button"
              className="quiet"
              onClick={() => setMode("view")}
              disabled={busy}
            >
              {t("Batal")}
            </button>
            <button type="submit" className="cta cta-danger" disabled={busy}>
              {t("Batalkan dan buat pembalik")}
            </button>
          </div>
        </form>
      ) : (
        <div className="space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p
                className={`text-lg font-medium break-words ${
                  isVoided ? "line-through text-secondary" : ""
                }`}
              >
                {tx.description ||
                  tx.merchant ||
                  cat?.name ||
                  tx.category_name_snapshot ||
                  tx.type}
              </p>
              <p className="mt-1 text-xs text-secondary">
                {formatDateShort(tx.local_date, language)} · {tx.input_source}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <PrivateMoney
                minor={
                  (isReversal ? -1 : 1) *
                  (tx.type === "income"
                    ? tx.amount_minor
                    : tx.type === "expense"
                      ? -tx.amount_minor
                      : tx.amount_minor)
                }
                currency={tx.currency}
                signed={!isTransfer && !isVoided}
                className="text-lg font-bold"
              />
              {(isDraft || isVoided || isReversal || isTransfer) && (
                <div className="mt-1.5 flex flex-wrap justify-end gap-1">
                  {isDraft && <StatusChip status="draft" />}
                  {isVoided && <StatusChip status="voided" />}
                  {isReversal && <StatusChip status="reversal" />}
                  {isTransfer && !isDraft && <StatusChip status="transfer" />}
                </div>
              )}
            </div>
          </div>

          <dl className="divide-y rounded-2xl border px-4 text-sm">
            <div className="flex justify-between gap-2 py-2.5">
              <dt className="text-secondary">{isTransfer ? t("Akun asal") : t("Akun")}</dt>
              <dd className="font-medium">{fromAcc}</dd>
            </div>
            {toAcc && (
              <div className="flex justify-between gap-2 py-2.5">
                <dt className="text-secondary">{t("Akun tujuan")}</dt>
                <dd className="font-medium">{toAcc}</dd>
              </div>
            )}
            {!isTransfer && (
              <div className="flex justify-between gap-2 py-2.5">
                <dt className="text-secondary">{t("Kategori")}</dt>
                <dd className="font-medium">
                  {t(cat?.name ?? tx.category_name_snapshot ?? "Lainnya")}
                </dd>
              </div>
            )}
            {tx.merchant && (
              <div className="flex justify-between gap-2 py-2.5">
                <dt className="text-secondary">{t("Merchant")}</dt>
                <dd className="font-medium">{tx.merchant}</dd>
              </div>
            )}
            {isVoided && tx.voided_at && (
              <>
                <div className="flex justify-between gap-2 py-2.5">
                  <dt className="text-secondary">{t("Tanggal void")}</dt>
                  <dd className="font-medium tabular-nums">
                    {formatDateShort(tx.voided_at.slice(0, 10), language)}
                  </dd>
                </div>
                {tx.void_reason && (
                  <div className="flex justify-between gap-2 py-2.5">
                    <dt className="text-secondary">{t("Alasan void")}</dt>
                    <dd className="max-w-[65%] break-words text-right font-medium">
                      {tx.void_reason}
                    </dd>
                  </div>
                )}
              </>
            )}
          </dl>

          {isDraft && (
            <p className="flex items-center gap-2 text-xs text-secondary">
              <FileClock size={15} aria-hidden="true" />
              <span>{t("Draf menunggu tinjauan, belum memengaruhi saldo.")}</span>
            </p>
          )}

          {isVoided && (
            <div className="space-y-3 rounded-2xl bg-muted p-3.5 text-xs text-secondary">
              <p>
                {t(
                  "Transaksi asli dipertahankan. Saldo telah dikoreksi melalui pembalik."
                )}
              </p>
              {tx.reversal_transaction_id && (
                <button
                  type="button"
                  className="quiet text-xs"
                  onClick={() => onSelectTransaction(tx.reversal_transaction_id!)}
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  <span>
                    {t("Lihat Transaksi Pembalik")}
                    {relatedReversal ? ` (#${relatedReversal.id.slice(0, 8)})` : ""}
                  </span>
                </button>
              )}
            </div>
          )}

          {isReversal && (
            <div className="space-y-3 rounded-2xl bg-muted p-3.5 text-xs text-secondary">
              <p>
                {t(
                  "Transaksi pembalik mengoreksi transaksi asli dan tidak dapat dibatalkan lagi."
                )}
              </p>
              {tx.reverses_transaction_id && (
                <button
                  type="button"
                  className="quiet text-xs"
                  onClick={() => onSelectTransaction(tx.reverses_transaction_id!)}
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  <span>
                    {t("Lihat Transaksi Asli")}
                    {relatedOriginal ? ` (#${relatedOriginal.id.slice(0, 8)})` : ""}
                  </span>
                </button>
              )}
            </div>
          )}

          {!isDraft && !isVoided && !isReversal && (
            <p className="text-xs leading-5 text-secondary">
              {t(
                "Transaksi tercatat tidak dapat dihapus. Pembatalan membuat transaksi pembalik."
              )}
            </p>
          )}

          {!readOnly && (
            <div className="flex flex-wrap justify-end gap-2 border-t pt-4">
              {isDraft && (
                <>
                  <button
                    type="button"
                    className="quiet text-expense"
                    onClick={() => setMode("delete")}
                  >
                    <Trash2 size={15} aria-hidden="true" />
                    <span>{t("Hapus")}</span>
                  </button>
                  <button
                    type="button"
                    className="quiet"
                    onClick={() => setMode("edit")}
                  >
                    <Pencil size={15} aria-hidden="true" />
                    <span>{t("Edit")}</span>
                  </button>
                  <button
                    type="button"
                    className="cta"
                    onClick={() => setMode("post")}
                  >
                    <Check size={15} aria-hidden="true" />
                    <span>{t("Posting")}</span>
                  </button>
                </>
              )}

              {canVoid && (
                <button
                  type="button"
                  className="quiet text-expense"
                  onClick={() => setMode("void")}
                >
                  <Ban size={15} aria-hidden="true" />
                  <span>{t("Batalkan transaksi")}</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
