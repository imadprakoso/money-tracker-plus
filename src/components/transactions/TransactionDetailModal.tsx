"use client";

import React, { useState } from "react";
import { ArrowLeftRight, FileClock, RotateCcw } from "lucide-react";
import type { Account, Category, Transaction } from "@/domain/types";
import {
  localDateAndTimeToJakartaIso,
  toJakartaTimeInput,
} from "@/domain/dates";
import { useApp } from "@/components/Providers";
import { Modal } from "@/components/ui/Modal";
import {
  getTransactionDisplayTitle,
  getTransactionEditableDescription,
} from "@/components/transactions/transaction-display";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { StatusChip } from "@/components/ui/StatusChip";
import { Tile } from "@/components/ui/Tile";
import { InlineFeedback } from "@/components/ui/Feedback";
import { PrivateMoney } from "@/components/ui/VisibilityButton";
import { resolveCategoryVisual } from "@/components/categories/category-icons";
import {
  formatDateShort,
  formatInputSourceLabel,
  formatTimeJakarta,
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

  const [editAmount, setEditAmount] = useState(() =>
    minorToInputString(tx.amount_minor, tx.currency)
  );
  const getInitialEditTime = (occurredAt: string) => {
    try {
      return toJakartaTimeInput(occurredAt);
    } catch {
      return "12:00";
    }
  };
  const [editDate, setEditDate] = useState(tx.local_date);
  const [editTime, setEditTime] = useState(() => getInitialEditTime(tx.occurred_at));
  const [editAccountId, setEditAccountId] = useState(tx.account_id);
  const [editCategoryId, setEditCategoryId] = useState(tx.category_id ?? "");
  const [editDesc, setEditDesc] = useState(() =>
    getTransactionEditableDescription(tx)
  );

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
  const visual = resolveCategoryVisual(
    cat?.icon,
    cat?.color,
    cat?.name ?? tx.category_name_snapshot
  );

  const relatedReversal = tx.reversal_transaction_id
    ? allTransactions.find((item) => item.id === tx.reversal_transaction_id)
    : undefined;
  const relatedOriginal = tx.reverses_transaction_id
    ? allTransactions.find((item) => item.id === tx.reverses_transaction_id)
    : undefined;

  const baseSigned =
    tx.type === "income"
      ? tx.amount_minor
      : tx.type === "expense"
        ? -tx.amount_minor
        : tx.amount_minor;
  const displaySigned = isReversal ? -baseSigned : baseSigned;

  const typeLabel = isTransfer
    ? "Transfer"
    : isReversal
      ? tx.type === "income"
        ? "Pembalik pemasukan"
        : "Pembalik pengeluaran"
      : tx.type === "income"
        ? "Pemasukan"
        : tx.type === "expense"
          ? "Pengeluaran"
          : "Penyesuaian";

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsedAmt = parseAmountInputToMinor(editAmount, tx.currency);
    if (!parsedAmt) {
      setError("Nominal tidak valid.");
      return;
    }
    let nextOccurredAt: string;
    try {
      nextOccurredAt = localDateAndTimeToJakartaIso(editDate, editTime);
    } catch {
      setError("Tanggal atau waktu transaksi tidak valid.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/transactions/${tx.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          local_date: editDate,
          occurred_at: nextOccurredAt,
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
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
              <span>{t("Waktu")}</span>
              <input
                type="time"
                value={editTime}
                onChange={(e) => setEditTime(e.target.value)}
                className="control tabular-nums"
                required
              />
            </label>
          </div>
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
                  .filter(
                    (c) => c.kind === (tx.type === "income" ? "income" : "expense")
                  )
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
        <div>
          <div className="flex flex-col items-center gap-3 pb-6">
            <Tile
              circle
              icon={
                isTransfer
                  ? ArrowLeftRight
                  : isReversal
                    ? RotateCcw
                    : visual.icon
              }
              color={
                isTransfer || isReversal ? "muted-foreground" : visual.color
              }
            />
            <p className="break-words text-center font-medium">
              {getTransactionDisplayTitle(tx, {
                categoryName: cat?.name,
                fallback: tx.type,
              })}
            </p>
            {(isDraft || isVoided || isReversal || isTransfer) && (
              <div className="flex flex-wrap justify-center gap-2">
                {isDraft && <StatusChip status="draft" />}
                {isVoided && <StatusChip status="voided" />}
                {isReversal && <StatusChip status="reversal" />}
                {isTransfer && !isDraft && <StatusChip status="transfer" />}
              </div>
            )}
            <div className="max-w-full text-2xl font-bold">
              <PrivateMoney
                minor={isTransfer ? tx.amount_minor : displaySigned}
                currency={tx.currency}
                signed={!isTransfer}
                className={
                  isVoided || isReversal || isTransfer
                    ? "text-foreground"
                    : tx.type === "income"
                      ? "text-income"
                      : "text-expense"
                }
              />
            </div>
          </div>

          <dl className="space-y-4 border-y py-5 text-sm">
            <div className="flex justify-between gap-5">
              <dt className="shrink-0 text-secondary">{t("Tanggal")}</dt>
              <dd className="min-w-0 break-words text-right">
                {formatDateShort(tx.local_date, language)}
              </dd>
            </div>
            <div className="flex justify-between gap-5">
              <dt className="shrink-0 text-secondary">{t("Waktu")}</dt>
              <dd className="min-w-0 break-words text-right tabular-nums">
                {formatTimeJakarta(tx.occurred_at, language)}
              </dd>
            </div>
            <div className="flex justify-between gap-5">
              <dt className="shrink-0 text-secondary">{t("Jenis")}</dt>
              <dd className="min-w-0 break-words text-right">{t(typeLabel)}</dd>
            </div>
            {!isTransfer && (
              <div className="flex justify-between gap-5">
                <dt className="shrink-0 text-secondary">{t("Kategori")}</dt>
                <dd className="min-w-0 break-words text-right">
                  {t(cat?.name ?? tx.category_name_snapshot ?? "Lainnya")}
                </dd>
              </div>
            )}
            <div className="flex justify-between gap-5">
              <dt className="shrink-0 text-secondary">
                {isTransfer ? t("Akun asal") : t("Akun")}
              </dt>
              <dd className="min-w-0 break-words text-right">{fromAcc}</dd>
            </div>
            {toAcc && (
              <div className="flex justify-between gap-5">
                <dt className="shrink-0 text-secondary">{t("Akun tujuan")}</dt>
                <dd className="min-w-0 break-words text-right">{toAcc}</dd>
              </div>
            )}
            <div className="flex justify-between gap-5">
              <dt className="shrink-0 text-secondary">{t("Sumber")}</dt>
              <dd className="min-w-0 break-words text-right">
                {t(formatInputSourceLabel(tx.input_source))}
              </dd>
            </div>
            {isVoided && tx.void_reason && (
              <div className="flex justify-between gap-5">
                <dt className="shrink-0 text-secondary">{t("Alasan pembatalan")}</dt>
                <dd className="min-w-0 break-words text-right">{tx.void_reason}</dd>
              </div>
            )}
            {isVoided && tx.voided_at && (
              <div className="flex justify-between gap-5">
                <dt className="shrink-0 text-secondary">{t("Tanggal pembatalan")}</dt>
                <dd className="min-w-0 break-words text-right tabular-nums">
                  {formatDateShort(tx.voided_at.slice(0, 10), language)}
                </dd>
              </div>
            )}
          </dl>

          {readOnly ? (
            <button type="button" className="quiet mt-5 w-full" onClick={onClose}>
              {t("Tutup")}
            </button>
          ) : isDraft ? (
            <div className="mt-5 space-y-3">
              <p className="flex items-center gap-2 text-sm text-secondary">
                <FileClock size={16} aria-hidden="true" />
                <span>{t("Draf menunggu tinjauan, belum memengaruhi saldo.")}</span>
              </p>
              <button
                type="button"
                className="cta w-full"
                onClick={() => setMode("post")}
              >
                {t("Posting")}
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className="quiet"
                  onClick={() => {
                    setEditDate(tx.local_date);
                    setEditTime(getInitialEditTime(tx.occurred_at));
                    setError(null);
                    setMode("edit");
                  }}
                >
                  {t("Edit")}
                </button>
                <button
                  type="button"
                  className="quiet text-expense"
                  onClick={() => setMode("delete")}
                >
                  {t("Hapus")}
                </button>
              </div>
            </div>
          ) : canVoid ? (
            <div className="mt-5 space-y-3">
              <p className="text-sm leading-6 text-secondary">
                {isTransfer ? `${t("Transfer tidak dihitung sebagai pemasukan atau pengeluaran.")} ` : ""}
                {t(
                  "Transaksi tercatat tidak dapat dihapus. Pembatalan membuat transaksi pembalik."
                )}
              </p>
              <button
                type="button"
                className="quiet w-full text-expense"
                onClick={() => setMode("void")}
              >
                {t("Batalkan transaksi")}
              </button>
            </div>
          ) : (
            <div className="mt-5 space-y-3">
              <p className="text-sm leading-6 text-secondary">
                {isVoided
                  ? t(
                      "Transaksi asli dipertahankan. Saldo telah dikoreksi melalui pembalik."
                    )
                  : t(
                      "Transaksi pembalik mengoreksi transaksi asli dan tidak dapat dibatalkan lagi."
                    )}
              </p>
              {isVoided && tx.reversal_transaction_id && (
                <button
                  type="button"
                  className="quiet w-full"
                  onClick={() => onSelectTransaction(tx.reversal_transaction_id!)}
                >
                  {t("Lihat Transaksi Pembalik")}
                  {relatedReversal ? ` (#${relatedReversal.id.slice(0, 8)})` : ""}
                </button>
              )}
              {isReversal && tx.reverses_transaction_id && (
                <button
                  type="button"
                  className="quiet w-full"
                  onClick={() => onSelectTransaction(tx.reverses_transaction_id!)}
                >
                  {t("Lihat Transaksi Asli")}
                  {relatedOriginal ? ` (#${relatedOriginal.id.slice(0, 8)})` : ""}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
