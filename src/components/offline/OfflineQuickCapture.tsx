"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Camera,
  CheckCircle2,
  ChevronRight,
  CloudOff,
  Lock,
} from "lucide-react";
import {
  localDateAndTimeToJakartaIso,
  toJakartaTimeInput,
  toLocalDate,
} from "@/domain/dates";
import {
  createOutboxRecord,
  enqueueOutboxTransaction,
} from "@/lib/offline/outbox";
import { notifyOfflineStateChanged } from "@/lib/offline/trusted-device";
import {
  OfflineStorageQuotaError,
  type OfflineTransactionType,
  type OutboxTransactionRecord,
  type ReferenceSnapshot,
} from "@/lib/offline/types";
import { useApp } from "@/components/Providers";
import { InlineFeedback } from "@/components/ui/Feedback";
import {
  formatCurrencyMinor,
  parseAmountInputToMinor,
} from "@/components/ui/formatters";

const TYPE_META: Record<
  OfflineTransactionType,
  {
    label: string;
    icon: typeof ArrowUpRight;
    toneClass: string;
    sign: string;
  }
> = {
  expense: {
    label: "Pengeluaran",
    icon: ArrowUpRight,
    toneClass: "bg-[var(--expense)]/12 text-[var(--expense-text)]",
    sign: "-",
  },
  income: {
    label: "Pemasukan",
    icon: ArrowDownLeft,
    toneClass: "bg-[var(--income)]/15 text-[var(--income-text)]",
    sign: "+",
  },
  transfer: {
    label: "Transfer",
    icon: ArrowLeftRight,
    toneClass: "bg-active text-primary",
    sign: "",
  },
};

export function OfflineQuickCapture({
  snapshot,
  initialType,
  pendingCount,
  onSaved,
  onOpenQueue,
}: {
  snapshot: ReferenceSnapshot;
  initialType: OfflineTransactionType | null;
  pendingCount: number;
  onSaved: (record: OutboxTransactionRecord) => Promise<void> | void;
  onOpenQueue: () => void;
}) {
  const { language, t } = useApp();

  const [activeType, setActiveType] = useState<OfflineTransactionType | null>(
    initialType
  );
  const [amountInput, setAmountInput] = useState("");
  const [accountId, setAccountId] = useState("");
  const [destAccountId, setDestAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [localDate, setLocalDate] = useState(() => toLocalDate(new Date()));
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedRecord, setSavedRecord] =
    useState<OutboxTransactionRecord | null>(null);

  const currency = snapshot.default_currency;
  const currencyPrefix = currency === "USD" ? "$" : "Rp";

  const eligibleAccounts = useMemo(
    () => snapshot.accounts.filter((a) => a.currency === currency),
    [currency, snapshot.accounts]
  );

  const eligibleCategories = useMemo(
    () =>
      activeType && activeType !== "transfer"
        ? snapshot.categories.filter((c) => c.kind === activeType)
        : [],
    [activeType, snapshot.categories]
  );

  const resetForm = (nextType: OfflineTransactionType | null) => {
    setActiveType(nextType);
    setAmountInput("");
    setAccountId("");
    setDestAccountId("");
    setCategoryId("");
    setNote("");
    setLocalDate(toLocalDate(new Date()));
    setError(null);
    setSavedRecord(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeType || saving) return;
    setError(null);

    const amountMinor = parseAmountInputToMinor(amountInput, currency);
    if (!amountMinor || amountMinor <= 0) {
      setError(t("Nominal harus lebih besar dari 0."));
      return;
    }

    const src = eligibleAccounts.find((a) => a.id === accountId);
    if (!src) {
      setError(t("Pilih akun terlebih dahulu."));
      return;
    }

    let dest: (typeof eligibleAccounts)[number] | undefined;
    if (activeType === "transfer") {
      dest = eligibleAccounts.find((a) => a.id === destAccountId);
      if (!dest) {
        setError(t("Transfer wajib memilih akun tujuan."));
        return;
      }
      if (dest.id === src.id) {
        setError(t("Akun tujuan harus berbeda dari akun asal."));
        return;
      }
    }

    const cat =
      activeType === "transfer"
        ? undefined
        : eligibleCategories.find((c) => c.id === categoryId);
    if (activeType !== "transfer" && eligibleCategories.length > 0 && !cat) {
      setError(t("Pilih kategori terlebih dahulu."));
      return;
    }

    let occurredAt: string;
    try {
      occurredAt = localDateAndTimeToJakartaIso(
        localDate,
        toJakartaTimeInput(new Date())
      );
    } catch {
      setError(t("Tanggal transaksi tidak valid."));
      return;
    }

    setSaving(true);
    try {
      const record = createOutboxRecord({
        ownerUserId: snapshot.owner_user_id,
        currencyBookId: currency,
        type: activeType,
        sourceAccountId: src.id,
        sourceAccountName: src.name,
        destinationAccountId: dest?.id ?? null,
        destinationAccountName: dest?.name ?? null,
        categoryId: cat?.id ?? null,
        categoryName: cat?.name ?? null,
        amountMinor,
        transactionDate: localDate,
        occurredAt,
        note,
      });
      await enqueueOutboxTransaction(record);
      notifyOfflineStateChanged("enqueued");
      setSavedRecord(record);
      await onSaved(record);
    } catch (err) {
      if (err instanceof OfflineStorageQuotaError) {
        setError(err.message);
      } else {
        setError(
          t("Gagal menyimpan catatan lokal pada perangkat ini. Pastikan penyimpanan browser tersedia.")
        );
      }
    } finally {
      setSaving(false);
    }
  };

  if (savedRecord) {
    return (
      <section
        data-testid="offline-save-success"
        aria-live="polite"
        className="panel space-y-5 p-6"
      >
        <div className="flex items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-200">
            <CheckCircle2 size={22} aria-hidden="true" />
          </span>
          <div className="min-w-0 space-y-1">
            <h1 className="text-xl font-semibold tracking-tight">
              {t("Tersimpan di perangkat")}
            </h1>
            <p className="text-sm text-secondary">
              {t("Menunggu sinkronisasi")}
            </p>
          </div>
        </div>

        <div className="divide-y rounded-2xl border bg-muted/35 px-4 text-sm">
          <div className="flex items-center justify-between gap-2 py-3">
            <span className="text-secondary">{t("Status")}</span>
            <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-800 dark:text-amber-200">
              {t("Menunggu sinkronisasi")}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 py-3">
            <span className="text-secondary">{t("Jenis")}</span>
            <span className="font-medium">
              {t(TYPE_META[savedRecord.transaction_type].label)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 py-3">
            <span className="text-secondary">{t("Nominal")}</span>
            <span className="amount font-semibold">
              {formatCurrencyMinor(
                savedRecord.amount_minor,
                savedRecord.currency_book_id,
                language
              )}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 py-3">
            <span className="text-secondary">
              {savedRecord.transaction_type === "transfer"
                ? t("Akun asal")
                : t("Akun")}
            </span>
            <span className="truncate font-medium">
              {savedRecord.source_account_name}
            </span>
          </div>
          {savedRecord.destination_account_name && (
            <div className="flex items-center justify-between gap-2 py-3">
              <span className="text-secondary">{t("Akun tujuan")}</span>
              <span className="truncate font-medium">
                {savedRecord.destination_account_name}
              </span>
            </div>
          )}
        </div>

        <p className="text-xs text-secondary">
          {t(
            "Saldo server belum berubah. Catatan akan dikirim sebagai draf saat koneksi tersedia dan sesi Anda terverifikasi."
          )}
        </p>

        <div className="flex flex-col gap-2.5 pt-1">
          <button
            type="button"
            data-testid="offline-capture-again-btn"
            onClick={() => resetForm(null)}
            className="cta min-h-12 w-full"
          >
            {t("Catat Lagi")}
          </button>
          <button
            type="button"
            data-testid="offline-view-pending-btn"
            onClick={onOpenQueue}
            className="quiet min-h-12 w-full justify-center text-sm font-medium"
          >
            {t("Lihat Antrean")} ({pendingCount})
          </button>
        </div>
      </section>
    );
  }

  if (!activeType) {
    return (
      <section
        data-testid="offline-quick-capture-menu"
        aria-labelledby="offline-menu-heading"
        className="space-y-4"
      >
        <div className="px-1">
          <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/12 px-2.5 py-1 text-xs font-medium text-amber-800 dark:text-amber-200">
            <CloudOff size={13} aria-hidden="true" />
            <span>{t("Mode offline")}</span>
          </div>
          <h1
            id="offline-menu-heading"
            className="text-2xl font-semibold tracking-tight"
          >
            {t("Catat Cepat")}
          </h1>
          <p className="mt-1 text-sm text-secondary">
            {t(
              "Catatan disimpan sementara di perangkat ini dan dikirim sebagai draf saat online."
            )}
          </p>
        </div>

        <div className="space-y-2.5">
          {(["expense", "income", "transfer"] as const).map((typeKey) => {
            const meta = TYPE_META[typeKey];
            const Icon = meta.icon;
            return (
              <button
                key={typeKey}
                type="button"
                data-testid={`offline-option-${typeKey}`}
                onClick={() => resetForm(typeKey)}
                className="panel pressable flex min-h-[72px] w-full items-center gap-4 px-5 py-4 text-left hover:bg-muted/40"
              >
                <span
                  className={`grid size-11 shrink-0 place-items-center rounded-2xl ${meta.toneClass}`}
                >
                  <Icon size={21} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1 text-base font-medium">
                  {t(meta.label)}
                </span>
                <ChevronRight
                  size={18}
                  className="shrink-0 text-secondary"
                  aria-hidden="true"
                />
              </button>
            );
          })}

          <div
            data-testid="offline-option-receipt-unavailable"
            className="panel flex min-h-[68px] w-full items-center gap-4 px-5 py-3.5 opacity-65"
          >
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-muted text-secondary">
              <Camera size={20} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{t("Scan Struk")}</p>
              <p className="text-xs text-secondary">
                {t("Memerlukan koneksi internet")}
              </p>
            </div>
            <Lock size={16} className="shrink-0 text-secondary" aria-hidden="true" />
          </div>
        </div>
      </section>
    );
  }

  const meta = TYPE_META[activeType];

  return (
    <section data-testid={`offline-form-${activeType}`} className="space-y-4">
      <div className="flex items-center justify-between gap-2 px-1">
        <button
          type="button"
          onClick={() => resetForm(null)}
          className="quiet min-h-10 gap-1.5 px-3 text-xs"
        >
          <ArrowLeft size={14} aria-hidden="true" />
          <span>{t("Kembali")}</span>
        </button>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/12 px-2.5 py-1 text-xs font-medium text-amber-800 dark:text-amber-200">
          <CloudOff size={12} aria-hidden="true" />
          <span>{t("Mode offline")}</span>
        </span>
      </div>

      <form
        onSubmit={handleSubmit}
        noValidate
        className="panel space-y-4 p-5"
      >
        <h1 className="text-lg font-semibold tracking-tight">
          {t(meta.label)}
        </h1>

        {error && <InlineFeedback kind="error">{error}</InlineFeedback>}

        <label className="field" htmlFor="offline-amount">
          <span>
            {t("Nominal")} ({currency})
          </span>
          <div className="flex items-baseline gap-2 rounded-2xl border bg-muted/25 px-4 py-3 focus-within:border-primary">
            <span
              aria-hidden="true"
              className="shrink-0 text-xl font-medium text-secondary"
            >
              {meta.sign}
              {currencyPrefix}
            </span>
            <input
              id="offline-amount"
              data-testid="offline-amount-input"
              type="text"
              inputMode={currency === "USD" ? "decimal" : "numeric"}
              placeholder={currency === "USD" ? "0.00" : "0"}
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              className="w-full min-w-0 bg-transparent text-3xl font-semibold tabular-nums outline-none"
            />
          </div>
        </label>

        <label className="field" htmlFor="offline-account">
          <span>
            {activeType === "transfer" ? t("Akun asal") : t("Akun")}
          </span>
          <select
            id="offline-account"
            data-testid="offline-account-select"
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            className="control"
          >
            <option value="">{t("Pilih akun…")}</option>
            {eligibleAccounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.name}
              </option>
            ))}
          </select>
        </label>

        {activeType === "transfer" ? (
          <label className="field" htmlFor="offline-dest">
            <span>{t("Akun tujuan")}</span>
            <select
              id="offline-dest"
              data-testid="offline-dest-select"
              value={destAccountId}
              onChange={(e) => setDestAccountId(e.target.value)}
              className="control"
            >
              <option value="">{t("Pilih akun tujuan…")}</option>
              {eligibleAccounts
                .filter((a) => a.id !== accountId)
                .map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
            </select>
          </label>
        ) : (
          <label className="field" htmlFor="offline-category">
            <span>{t("Kategori")}</span>
            <select
              id="offline-category"
              data-testid="offline-category-select"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="control"
            >
              <option value="">{t("Pilih kategori…")}</option>
              {eligibleCategories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="field" htmlFor="offline-date">
          <span>{t("Tanggal")}</span>
          <input
            id="offline-date"
            type="date"
            value={localDate}
            onChange={(e) => setLocalDate(e.target.value)}
            className="control tabular-nums"
          />
        </label>

        <label className="field" htmlFor="offline-note">
          <span>{t("Catatan (Opsional)")}</span>
          <input
            id="offline-note"
            data-testid="offline-note-input"
            type="text"
            maxLength={240}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t("Contoh: Makan siang")}
            className="control"
          />
        </label>

        <p className="text-xs text-secondary">
          {t(
            "Menghapus data browser dapat menghapus catatan yang belum tersinkronisasi."
          )}
        </p>

        <button
          type="submit"
          data-testid="offline-save-btn"
          disabled={saving}
          className="cta min-h-12 w-full"
        >
          {saving ? t("Menyimpan…") : t("Simpan Offline")}
        </button>
      </form>
    </section>
  );
}
