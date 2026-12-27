"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  ChevronDown,
  FileClock,
  History,
  Pencil,
  RotateCcw,
} from "lucide-react";
import type { Category, Transaction } from "@/domain/types";
import {
  localDateAndTimeToJakartaIso,
  toJakartaTimeInput,
} from "@/domain/dates";
import {
  computeCorrectionFinancialImpact,
  isCorrectablePostedTransaction,
  type AccountBalanceCandidate,
  type EditableTransactionField,
  type TransactionCorrectionHistoryItem,
} from "@/domain/transaction-correction";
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

function getInitialEditTime(occurredAt: string): string {
  try {
    return toJakartaTimeInput(occurredAt);
  } catch {
    return "12:00";
  }
}

function makeCorrectionKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `tx-edit-${crypto.randomUUID()}`;
  }
  return `tx-edit-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

const FIELD_LABELS: Record<EditableTransactionField, string> = {
  amount_minor: "Nominal",
  account_id: "Akun",
  destination_account_id: "Akun tujuan",
  category_id: "Kategori",
  description: "Deskripsi",
  local_date: "Tanggal",
  occurred_at: "Waktu",
};

export function TransactionDetailModal({
  tx,
  allTransactions,
  accounts,
  categories,
  readOnly = false,
  initialMode = "view",
  onSelectTransaction,
  onMutated,
  onClose,
}: {
  tx: Transaction;
  allTransactions: Transaction[];
  accounts: AccountBalanceCandidate[];
  categories: Category[];
  readOnly?: boolean;
  initialMode?: "view" | "edit";
  onSelectTransaction: (id: string) => void;
  onMutated: (message: string) => Promise<void>;
  onClose: () => void;
}) {
  const { language, t } = useApp();
  const isDraftInit = tx.status === "draft";
  const [mode, setMode] = useState<"view" | "edit" | "correct" | "void" | "delete" | "post">(
    initialMode === "edit" && isDraftInit && !readOnly ? "edit" : "view"
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const initialDesc = useMemo(() => getTransactionEditableDescription(tx), [tx]);
  const initialTime = useMemo(() => getInitialEditTime(tx.occurred_at), [tx.occurred_at]);
  const initialAmountStr = useMemo(
    () => minorToInputString(tx.amount_minor, tx.currency),
    [tx.amount_minor, tx.currency]
  );

  // Draft & Posted edit form fields
  const [editType, setEditType] = useState<Transaction["type"]>(tx.type);
  const [editAmount, setEditAmount] = useState(initialAmountStr);
  const [editDate, setEditDate] = useState(tx.local_date);
  const [editTime, setEditTime] = useState(initialTime);
  const [editAccountId, setEditAccountId] = useState(tx.account_id);
  const [editDestAccountId, setEditDestAccountId] = useState(
    tx.destination_account_id ?? ""
  );
  const [editCategoryId, setEditCategoryId] = useState(tx.category_id ?? "");
  const [editDesc, setEditDesc] = useState(initialDesc);
  const [editNotes, setEditNotes] = useState(tx.notes ?? "");
  const [editReason, setEditReason] = useState("");

  // Stable idempotency key per distinct correction payload so retries never double-apply
  const correctionKeyRef = useRef<{ signature: string; key: string } | null>(null);

  // Void form state
  const [voidReason, setVoidReason] = useState("");

  // Edit history disclosure state (lazy-loaded on expand)
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyItems, setHistoryItems] = useState<TransactionCorrectionHistoryItem[] | null>(null);

  const isDraft = tx.status === "draft";
  const isVoided = Boolean(tx.voided_at);
  const isReversal = Boolean(tx.reverses_transaction_id);
  const isTransfer = tx.type === "transfer";
  const isEdited = (tx.edit_count ?? 0) > 0 || Boolean(tx.edited_at);
  const hasSplits = Array.isArray(tx.splits) && tx.splits.length > 0;
  const canCorrect = isCorrectablePostedTransaction(tx) && !readOnly;
  const canVoid = tx.status === "posted" && !isVoided && !isReversal && !readOnly;

  const accMap = useMemo(
    () => new Map(accounts.map((a) => [a.id, a.name])),
    [accounts]
  );
  const catMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );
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

  const eligibleAccounts = useMemo(
    () =>
      accounts.filter(
        (a) =>
          a.currency === tx.currency &&
          (!a.is_archived ||
            a.id === tx.account_id ||
            a.id === tx.destination_account_id)
      ),
    [accounts, tx.account_id, tx.currency, tx.destination_account_id]
  );

  const eligibleCategories = useMemo(
    () =>
      categories.filter(
        (c) =>
          c.kind === (tx.type === "income" ? "income" : "expense") &&
          (!c.is_archived || c.id === tx.category_id)
      ),
    [categories, tx.category_id, tx.type]
  );

  // Compute live validation, dirty detection, and financial impact preview for posted correction
  const correctionEval = useMemo(() => {
    const parsedAmt = parseAmountInputToMinor(editAmount, tx.currency);
    let nextOccurredAt: string | null = null;
    try {
      nextOccurredAt = localDateAndTimeToJakartaIso(editDate, editTime);
    } catch {
      nextOccurredAt = null;
    }

    const sameAccountTransfer =
      isTransfer && (!editDestAccountId || editDestAccountId === editAccountId);
    const amountChanged = parsedAmt !== null && parsedAmt !== tx.amount_minor;
    const accountChanged = editAccountId !== tx.account_id;
    const destChanged =
      isTransfer && (editDestAccountId || null) !== (tx.destination_account_id ?? null);
    const categoryChanged =
      !isTransfer && (editCategoryId || null) !== (tx.category_id ?? null);
    const descChanged = editDesc !== initialDesc;
    const dateChanged = editDate !== tx.local_date;
    const timeChanged = editTime !== initialTime;

    const hasChanges =
      amountChanged ||
      accountChanged ||
      destChanged ||
      categoryChanged ||
      descChanged ||
      dateChanged ||
      timeChanged;

    let validationError: string | null = null;
    if (!parsedAmt || parsedAmt <= 0) {
      validationError = "Nominal tidak valid.";
    } else if (!nextOccurredAt) {
      validationError = "Tanggal atau waktu transaksi tidak valid.";
    } else if (sameAccountTransfer) {
      validationError = "Akun asal dan akun tujuan harus berbeda.";
    } else if (hasSplits && (amountChanged || categoryChanged)) {
      validationError =
        "Transaksi dengan split tidak dapat mengubah nominal atau kategori secara langsung.";
    }

    const preview =
      parsedAmt && nextOccurredAt && !sameAccountTransfer
        ? computeCorrectionFinancialImpact(
            tx,
            {
              amount_minor: parsedAmt,
              account_id: editAccountId,
              destination_account_id: isTransfer ? editDestAccountId : null,
              local_date: editDate,
            },
            accounts
          )
        : null;

    return {
      parsedAmt,
      nextOccurredAt,
      amountChanged,
      accountChanged,
      destChanged,
      categoryChanged,
      descChanged,
      dateChanged,
      timeChanged,
      hasChanges,
      validationError,
      isValid: validationError === null,
      preview,
    };
  }, [
    accounts,
    editAccountId,
    editAmount,
    editCategoryId,
    editDate,
    editDesc,
    editDestAccountId,
    editTime,
    hasSplits,
    initialDesc,
    initialTime,
    isTransfer,
    tx,
  ]);

  const resetEditFields = () => {
    setEditType(tx.type);
    setEditAmount(initialAmountStr);
    setEditDate(tx.local_date);
    setEditTime(initialTime);
    setEditAccountId(tx.account_id);
    setEditDestAccountId(tx.destination_account_id ?? "");
    setEditCategoryId(tx.category_id ?? "");
    setEditDesc(initialDesc);
    setEditNotes(tx.notes ?? "");
    setEditReason("");
    setError(null);
    setConfirmDiscard(false);
    correctionKeyRef.current = null;
  };

  const handleToggleHistory = async () => {
    if (historyOpen) {
      setHistoryOpen(false);
      return;
    }
    setHistoryOpen(true);
    if (historyItems !== null || historyLoading) return;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const res = await fetch(`/api/transactions/${tx.id}/history`, {
        cache: "no-store",
      });
      if (!res.ok) {
        setHistoryError("Gagal memuat riwayat perubahan.");
        return;
      }
      const json = (await res.json().catch(() => ({}))) as {
        history?: TransactionCorrectionHistoryItem[];
      };
      setHistoryItems(Array.isArray(json.history) ? json.history : []);
    } catch {
      setHistoryError("Gagal memuat riwayat perubahan.");
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleAttemptClose = () => {
    if (busy) return;
    if (mode === "correct" && correctionEval.hasChanges) {
      setConfirmDiscard(true);
      return;
    }
    onClose();
  };

  const handleAttemptCancelCorrect = () => {
    if (busy) return;
    if (correctionEval.hasChanges) {
      setConfirmDiscard(true);
      return;
    }
    resetEditFields();
    setMode("view");
  };

  const buildDraftPatch = (): { error: string } | { patch: Record<string, unknown> } => {
    const parsedAmt = parseAmountInputToMinor(editAmount, tx.currency);
    if (!parsedAmt || parsedAmt <= 0) {
      return { error: "Nominal tidak valid." };
    }
    let nextOccurredAt: string;
    try {
      nextOccurredAt = localDateAndTimeToJakartaIso(editDate, editTime);
    } catch {
      return { error: "Tanggal atau waktu transaksi tidak valid." };
    }
    const nextIsTransfer = editType === "transfer";
    if (nextIsTransfer && (!editDestAccountId || editDestAccountId === editAccountId)) {
      return { error: "Akun asal dan akun tujuan harus berbeda." };
    }
    if (editType === "adjustment" && !editDesc.trim() && !editNotes.trim()) {
      return { error: "Alasan penyesuaian wajib diisi pada deskripsi atau catatan." };
    }
    return {
      patch: {
        type: editType,
        local_date: editDate,
        occurred_at: nextOccurredAt,
        amount_minor: parsedAmt,
        description: editDesc,
        notes: editNotes,
        account_id: editAccountId,
        destination_account_id: nextIsTransfer ? editDestAccountId : null,
        category_id: nextIsTransfer ? null : editCategoryId || null,
      },
    };
  };

  const handleSaveDraftEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    const built = buildDraftPatch();
    if ("error" in built) {
      setError(built.error);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/transactions/${tx.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(built.patch),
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

  const handleSaveAndPostDraft = async () => {
    if (busy) return;
    setError(null);
    const built = buildDraftPatch();
    if ("error" in built) {
      setError(built.error);
      return;
    }
    setBusy(true);
    try {
      const saveRes = await fetch(`/api/transactions/${tx.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(built.patch),
      });
      const saveJson = await saveRes.json().catch(() => ({}));
      if (!saveRes.ok) {
        setError(
          typeof saveJson.error === "string"
            ? saveJson.error
            : "Gagal menyimpan perubahan draft."
        );
        return;
      }
      const postRes = await fetch(`/api/transactions/${tx.id}/post`, {
        method: "POST",
      });
      const postJson = await postRes.json().catch(() => ({}));
      if (!postRes.ok) {
        setError(
          typeof postJson.error === "string"
            ? postJson.error
            : "Gagal memposting draft."
        );
        return;
      }
      await onMutated("Draf berhasil diposting.");
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const handleSavePostedCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setConfirmDiscard(false);

    if (!correctionEval.hasChanges) return;
    if (!correctionEval.isValid || !correctionEval.parsedAmt || !correctionEval.nextOccurredAt) {
      setError(correctionEval.validationError ?? "Data koreksi transaksi tidak valid.");
      return;
    }

    const payload: Record<string, unknown> = {
      expected_edit_count: tx.edit_count ?? 0,
    };
    if (correctionEval.amountChanged) {
      payload.amount_minor = correctionEval.parsedAmt;
    }
    if (correctionEval.accountChanged) {
      payload.account_id = editAccountId;
    }
    if (isTransfer && correctionEval.destChanged) {
      payload.destination_account_id = editDestAccountId;
    }
    if (!isTransfer && correctionEval.categoryChanged) {
      payload.category_id = editCategoryId || null;
    }
    if (correctionEval.descChanged) {
      payload.description = editDesc;
    }
    if (correctionEval.dateChanged || correctionEval.timeChanged) {
      payload.local_date = editDate;
      payload.occurred_at = correctionEval.nextOccurredAt;
    }
    const cleanReason = editReason.trim();
    if (cleanReason) {
      payload.reason = cleanReason;
    }

    const signature = JSON.stringify(payload);
    if (!correctionKeyRef.current || correctionKeyRef.current.signature !== signature) {
      correctionKeyRef.current = { signature, key: makeCorrectionKey() };
    }

    setBusy(true);
    try {
      const res = await fetch(`/api/transactions/${tx.id}/correct`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": correctionKeyRef.current.key,
        },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          typeof json.error === "string"
            ? json.error
            : "Gagal menyimpan perubahan transaksi."
        );
        return;
      }
      correctionKeyRef.current = null;
      await onMutated("Transaksi berhasil diperbarui.");
      onClose();
    } catch {
      setError("Gagal menyimpan perubahan transaksi.");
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

  const formatHistoryValue = (
    field: EditableTransactionField,
    value: unknown
  ): React.ReactNode => {
    if (value === null || value === undefined || value === "") {
      return field === "category_id" ? t("Lainnya") : "—";
    }
    if (field === "amount_minor" && typeof value === "number") {
      return <PrivateMoney minor={value} currency={tx.currency} />;
    }
    if (field === "account_id" || field === "destination_account_id") {
      return accMap.get(String(value)) ?? String(value);
    }
    if (field === "category_id") {
      return t(catMap.get(String(value))?.name ?? "Lainnya");
    }
    if (field === "local_date") {
      return formatDateShort(String(value), language);
    }
    if (field === "occurred_at") {
      return formatTimeJakarta(String(value), language);
    }
    return String(value);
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
      : mode === "correct"
        ? "Edit Transaksi"
        : mode === "void"
          ? "Batalkan transaksi"
          : isDraft
            ? "Detail Draf"
            : "Detail Transaksi";

  return (
    <Modal title={title} close={handleAttemptClose} dismissDisabled={busy}>
      {error && (
        <div className="mb-4">
          <InlineFeedback kind="error">{error}</InlineFeedback>
        </div>
      )}

      {mode === "correct" ? (
        <form onSubmit={handleSavePostedCorrection} className="space-y-4">
          {confirmDiscard && (
            <div
              role="alert"
              data-testid="unsaved-changes-banner"
              className="space-y-2.5 rounded-2xl border border-line bg-muted/60 p-3.5 text-sm"
            >
              <p className="font-medium text-foreground">
                {t("Perubahan belum disimpan")}
              </p>
              <p className="text-xs text-secondary">
                {t("Anda memiliki perubahan yang belum disimpan. Yakin ingin membuangnya?")}
              </p>
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  className="quiet min-h-9 px-3 text-xs"
                  onClick={() => setConfirmDiscard(false)}
                >
                  {t("Tetap edit")}
                </button>
                <button
                  type="button"
                  className="quiet min-h-9 px-3 text-xs text-expense"
                  onClick={() => {
                    resetEditFields();
                    setMode("view");
                  }}
                >
                  {t("Buang perubahan")}
                </button>
              </div>
            </div>
          )}

          {/* Read-only identity metadata strip */}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-2xl border border-line bg-muted/40 p-3.5 text-xs">
            <div>
              <dt className="text-secondary">{t("Jenis")}</dt>
              <dd className="font-medium text-foreground">{t(typeLabel)}</dd>
            </div>
            <div>
              <dt className="text-secondary">{t("Mata Uang")}</dt>
              <dd className="font-medium text-foreground tabular-nums">{tx.currency}</dd>
            </div>
            <div>
              <dt className="text-secondary">{t("Sumber")}</dt>
              <dd className="font-medium text-foreground">
                {t(formatInputSourceLabel(tx.input_source))}
              </dd>
            </div>
            <div>
              <dt className="text-secondary">{t("ID transaksi")}</dt>
              <dd className="font-mono font-medium text-foreground">
                #{tx.id.slice(0, 8)}
              </dd>
            </div>
            <div className="col-span-2">
              <dt className="text-secondary">{t("Dibuat pada")}</dt>
              <dd className="font-medium text-foreground tabular-nums">
                {formatDateShort(tx.created_at.slice(0, 10), language)} ·{" "}
                {formatTimeJakarta(tx.created_at, language)}
              </dd>
            </div>
          </dl>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="field">
              <span>{t("Tanggal")}</span>
              <input
                type="date"
                value={editDate}
                onChange={(e) => {
                  setEditDate(e.target.value);
                  setConfirmDiscard(false);
                }}
                className="control"
                required
              />
            </label>
            <label className="field">
              <span>{t("Waktu")}</span>
              <input
                type="time"
                value={editTime}
                onChange={(e) => {
                  setEditTime(e.target.value);
                  setConfirmDiscard(false);
                }}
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
              onChange={(e) => {
                setEditAmount(e.target.value);
                setConfirmDiscard(false);
              }}
              className="control tabular-nums"
              disabled={hasSplits}
              required
            />
          </label>

          {isTransfer ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="field">
                <span>{t("Akun asal")}</span>
                <select
                  value={editAccountId}
                  onChange={(e) => {
                    setEditAccountId(e.target.value);
                    setConfirmDiscard(false);
                  }}
                  className="control"
                >
                  {eligibleAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{t("Akun tujuan")}</span>
                <select
                  value={editDestAccountId}
                  onChange={(e) => {
                    setEditDestAccountId(e.target.value);
                    setConfirmDiscard(false);
                  }}
                  className="control"
                >
                  <option value="">{t("Pilih akun tujuan")}</option>
                  {eligibleAccounts.map((a) => (
                    <option
                      key={a.id}
                      value={a.id}
                      disabled={a.id === editAccountId}
                    >
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ) : (
            <>
              <label className="field">
                <span>{t("Akun")}</span>
                <select
                  value={editAccountId}
                  onChange={(e) => {
                    setEditAccountId(e.target.value);
                    setConfirmDiscard(false);
                  }}
                  className="control"
                >
                  {eligibleAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{t("Kategori")}</span>
                <select
                  value={editCategoryId}
                  onChange={(e) => {
                    setEditCategoryId(e.target.value);
                    setConfirmDiscard(false);
                  }}
                  className="control"
                  disabled={hasSplits}
                >
                  <option value="">{t("Lainnya")}</option>
                  {eligibleCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {t(c.name)}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}

          {hasSplits && (
            <p className="text-xs text-secondary">
              {t(
                "Transaksi dengan split tidak dapat mengubah nominal atau kategori secara langsung."
              )}
            </p>
          )}

          <label className="field">
            <span>{t("Deskripsi")}</span>
            <input
              type="text"
              maxLength={240}
              value={editDesc}
              placeholder={tx.merchant ?? undefined}
              onChange={(e) => {
                setEditDesc(e.target.value);
                setConfirmDiscard(false);
              }}
              className="control"
            />
          </label>

          <label className="field">
            <span>{t("Alasan perubahan (opsional)")}</span>
            <input
              type="text"
              maxLength={300}
              value={editReason}
              placeholder={t("Contoh: salah pilih akun atau nominal")}
              onChange={(e) => setEditReason(e.target.value)}
              className="control"
            />
          </label>

          {correctionEval.validationError && (
            <InlineFeedback kind="error">
              {t(correctionEval.validationError)}
            </InlineFeedback>
          )}

          {/* Live Financial Impact Preview */}
          {correctionEval.hasChanges &&
            correctionEval.isValid &&
            correctionEval.preview && (
              <div
                data-testid="correction-impact-preview"
                className="space-y-2.5 rounded-2xl border border-line bg-muted/40 p-3.5 text-xs"
              >
                <p className="font-medium text-foreground">
                  {t("Pratinjau dampak saldo")}
                </p>
                {correctionEval.preview.has_financial_impact ? (
                  <>
                    <p className="text-secondary">
                      {t(
                        "Dampak transaksi lama dihapus dari akun asal dan dampak transaksi baru diterapkan."
                      )}
                    </p>
                    <ul className="space-y-2">
                      {correctionEval.preview.accounts.map((acc) => (
                        <li
                          key={acc.account_id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card px-3 py-2"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate font-medium text-foreground">
                                {acc.account_name}
                              </span>
                              {acc.is_liability && (
                                <span className="rounded-full border border-line bg-muted px-1.5 py-0.5 text-[10px] text-secondary">
                                  {t("Kartu Kredit")}
                                </span>
                              )}
                            </div>
                            {acc.current_balance_minor !== null &&
                              acc.projected_balance_minor !== null && (
                                <p className="mt-0.5 text-[11px] text-secondary tabular-nums">
                                  <PrivateMoney
                                    minor={acc.current_balance_minor}
                                    currency={acc.currency}
                                  />{" "}
                                  →{" "}
                                  <PrivateMoney
                                    minor={acc.projected_balance_minor}
                                    currency={acc.currency}
                                  />
                                </p>
                              )}
                          </div>
                          <PrivateMoney
                            minor={acc.delta_minor}
                            currency={acc.currency}
                            signed
                            className={
                              acc.delta_minor > 0
                                ? "font-semibold text-income"
                                : "font-semibold text-expense"
                            }
                          />
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p className="text-secondary">
                    {t("Perubahan metadata saja — saldo akun tidak berubah.")}
                  </p>
                )}
                {correctionEval.preview.period_changed && (
                  <p className="text-secondary tabular-nums">
                    {t("Periode pelaporan berubah")}:{" "}
                    {formatDateShort(correctionEval.preview.old_local_date, language)} →{" "}
                    {formatDateShort(correctionEval.preview.new_local_date, language)}
                  </p>
                )}
              </div>
            )}

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="button"
              className="quiet"
              onClick={handleAttemptCancelCorrect}
              disabled={busy}
            >
              {t("Batal")}
            </button>
            <button
              type="submit"
              className="cta"
              disabled={!correctionEval.hasChanges || !correctionEval.isValid || busy}
            >
              {busy ? t("Menyimpan…") : t("Simpan Perubahan")}
            </button>
          </div>
        </form>
      ) : mode === "edit" ? (
        <form onSubmit={handleSaveDraftEdit} className="space-y-4">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-2xl border border-line bg-muted/40 p-3.5 text-xs">
            <div>
              <dt className="text-secondary">{t("Sumber")}</dt>
              <dd className="font-medium text-foreground">
                {t(formatInputSourceLabel(tx.input_source))}
              </dd>
            </div>
            <div>
              <dt className="text-secondary">{t("Mata Uang")}</dt>
              <dd className="font-medium text-foreground tabular-nums">{tx.currency}</dd>
            </div>
            {tx.receipt_id && (
              <div className="col-span-2">
                <dt className="text-secondary">{t("Lampiran struk")}</dt>
                <dd className="font-medium text-foreground">{t("Terlampir")}</dd>
              </div>
            )}
          </dl>

          <label className="field">
            <span>{t("Jenis transaksi")}</span>
            <select
              value={editType}
              onChange={(e) => {
                const nextType = e.target.value as Transaction["type"];
                setEditType(nextType);
                if (nextType === "transfer") {
                  setEditCategoryId("");
                  if (!editDestAccountId || editDestAccountId === editAccountId) {
                    const alt = eligibleAccounts.find((a) => a.id !== editAccountId);
                    setEditDestAccountId(alt?.id ?? "");
                  }
                } else {
                  setEditDestAccountId("");
                  const currentCat = categories.find((c) => c.id === editCategoryId);
                  if (currentCat && nextType !== "adjustment" && currentCat.kind !== nextType) {
                    setEditCategoryId("");
                  }
                }
              }}
              className="control"
            >
              <option value="expense">{t("Pengeluaran")}</option>
              <option value="income">{t("Pemasukan")}</option>
              <option value="transfer">{t("Transfer")}</option>
              {tx.type === "adjustment" && (
                <option value="adjustment">{t("Penyesuaian")}</option>
              )}
            </select>
          </label>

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

          {editType === "transfer" ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="field">
                <span>{t("Akun asal")}</span>
                <select
                  value={editAccountId}
                  onChange={(e) => setEditAccountId(e.target.value)}
                  className="control"
                >
                  {eligibleAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{t("Akun tujuan")}</span>
                <select
                  value={editDestAccountId}
                  onChange={(e) => setEditDestAccountId(e.target.value)}
                  className="control"
                >
                  <option value="">{t("Pilih akun tujuan")}</option>
                  {eligibleAccounts.map((a) => (
                    <option
                      key={a.id}
                      value={a.id}
                      disabled={a.id === editAccountId}
                    >
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ) : (
            <>
              <label className="field">
                <span>{t("Akun")}</span>
                <select
                  value={editAccountId}
                  onChange={(e) => setEditAccountId(e.target.value)}
                  className="control"
                >
                  {eligibleAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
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
                      (c) =>
                        c.kind === (editType === "income" ? "income" : "expense") &&
                        (!c.is_archived || c.id === editCategoryId)
                    )
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {t(c.name)}
                      </option>
                    ))}
                </select>
              </label>
            </>
          )}

          <label className="field">
            <span>{t("Deskripsi")}</span>
            <input
              type="text"
              maxLength={240}
              value={editDesc}
              placeholder={tx.merchant ?? undefined}
              onChange={(e) => setEditDesc(e.target.value)}
              className="control"
            />
          </label>

          <label className="field">
            <span>{t("Catatan tambahan")}</span>
            <textarea
              rows={2}
              maxLength={1000}
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              className="control h-auto py-2.5"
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
            <button type="submit" className="quiet" disabled={busy}>
              {busy ? t("Menyimpan…") : t("Simpan Draf")}
            </button>
            <button
              type="button"
              className="cta"
              onClick={() => void handleSaveAndPostDraft()}
              disabled={busy}
            >
              {t("Posting Transaksi")}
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
            {(isDraft || isVoided || isReversal || isTransfer || isEdited) && (
              <div className="flex flex-wrap justify-center gap-2">
                {isDraft && <StatusChip status="draft" />}
                {isVoided && <StatusChip status="voided" />}
                {isReversal && <StatusChip status="reversal" />}
                {isTransfer && !isDraft && <StatusChip status="transfer" />}
                {isEdited && <StatusChip status="edited" />}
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
            {isEdited && tx.edited_at && (
              <div className="flex justify-between gap-5">
                <dt className="shrink-0 text-secondary">{t("Terakhir diedit")}</dt>
                <dd className="min-w-0 break-words text-right tabular-nums">
                  {formatDateShort(tx.edited_at.slice(0, 10), language)} ·{" "}
                  {formatTimeJakarta(tx.edited_at, language)}
                </dd>
              </div>
            )}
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

          {/* Expandable Edit History */}
          {isEdited && (
            <div className="mt-4 rounded-2xl border border-line bg-muted/30">
              <button
                type="button"
                aria-expanded={historyOpen}
                onClick={() => void handleToggleHistory()}
                className="flex min-h-11 w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-sm font-medium"
              >
                <span className="inline-flex items-center gap-2">
                  <History size={15} className="text-secondary" aria-hidden="true" />
                  <span>
                    {t("Riwayat perubahan")}
                    {(tx.edit_count ?? 0) > 0 ? ` (${tx.edit_count})` : ""}
                  </span>
                </span>
                <ChevronDown
                  size={16}
                  aria-hidden="true"
                  className={`shrink-0 text-secondary transition-transform ${
                    historyOpen ? "rotate-180" : ""
                  }`}
                />
              </button>
              {historyOpen && (
                <div
                  data-testid="transaction-edit-history"
                  className="space-y-3 border-t border-line px-3.5 py-3 text-xs"
                >
                  {historyLoading ? (
                    <p className="text-secondary">{t("Memuat riwayat perubahan…")}</p>
                  ) : historyError ? (
                    <p className="text-expense">{t(historyError)}</p>
                  ) : !historyItems || historyItems.length === 0 ? (
                    <p className="text-secondary">{t("Belum ada riwayat perubahan.")}</p>
                  ) : (
                    historyItems.map((entry) => (
                      <div
                        key={entry.id}
                        className="space-y-1.5 rounded-xl border border-line bg-card p-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-foreground tabular-nums">
                            {formatDateShort(entry.edited_at.slice(0, 10), language)} ·{" "}
                            {formatTimeJakarta(entry.edited_at, language)}
                          </span>
                          <span className="rounded-full border border-line bg-muted px-2 py-0.5 text-[10px] text-secondary">
                            {entry.strategy === "in_place_financial_correction"
                              ? t("Koreksi saldo")
                              : t("Metadata")}
                          </span>
                        </div>
                        <ul className="space-y-1 text-secondary">
                          {entry.changed_fields.map((field) => (
                            <li
                              key={field}
                              className="flex flex-wrap items-baseline justify-between gap-x-2"
                            >
                              <span>{t(FIELD_LABELS[field] ?? field)}:</span>
                              <span className="min-w-0 break-words text-right text-foreground">
                                {formatHistoryValue(field, entry.before_values[field])} →{" "}
                                {formatHistoryValue(field, entry.after_values[field])}
                              </span>
                            </li>
                          ))}
                        </ul>
                        {entry.reason && (
                          <p className="border-t border-line pt-1.5 text-secondary">
                            {entry.reason}
                          </p>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}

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
                    resetEditFields();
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
                {isTransfer
                  ? `${t("Transfer tidak dihitung sebagai pemasukan atau pengeluaran.")} `
                  : ""}
                {t(
                  "Transaksi tercatat tidak dapat dihapus. Pembatalan membuat transaksi pembalik."
                )}
              </p>
              {canCorrect && (
                <button
                  type="button"
                  className="quiet w-full"
                  onClick={() => {
                    resetEditFields();
                    setMode("correct");
                  }}
                >
                  <Pencil size={15} aria-hidden="true" />
                  <span>{t("Edit transaksi")}</span>
                </button>
              )}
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
