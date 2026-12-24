"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  RotateCcw,
  Scale,
} from "lucide-react";
import type {
  AccountReconciliationWithWarning,
  ReconciliationPreview,
  ReconciliationReasonCode,
} from "@/domain/types";
import type { AccountWithBalance } from "@/domain/ledger";
import {
  DEFAULT_BUSINESS_TIMEZONE,
  formatCutoffDisplay,
  formatCutoffForBusinessInput,
  getSignConventionNote,
  isLiabilityAccount,
} from "@/domain/reconciliation";
import { useApp } from "@/components/Providers";
import { Modal } from "@/components/ui/Modal";
import { InlineFeedback } from "@/components/ui/Feedback";
import { PrivateMoney } from "@/components/ui/VisibilityButton";
import { parseAmountInputToMinor } from "@/components/ui/formatters";
import {
  createRequestGuard,
  formatAccountTypeLabel,
  isSchemaNotReadyError,
  resolveNextSelectedAccountId,
} from "./reconciliation-ui-helpers";

const REASON_LABELS: Record<ReconciliationReasonCode, string> = {
  statement_sync: "Sinkronisasi mutasi bank / dompet",
  liability_statement_sync: "Sinkronisasi tagihan kartu / paylater",
  missing_transactions: "Transaksi belum sempat tercatat",
  bank_fee_or_interest: "Biaya admin / bunga belum tercatat",
  opening_gap: "Selisih saldo awal historis",
  other: "Lainnya",
  reversal: "Pembalikan rekonsiliasi",
};

const SELECTABLE_REASONS: Array<Exclude<ReconciliationReasonCode, "reversal">> = [
  "statement_sync",
  "liability_statement_sync",
  "missing_transactions",
  "bank_fee_or_interest",
  "opening_gap",
  "other",
];

interface AccountReconciliationPanelProps {
  accounts: AccountWithBalance[];
  initialAccountId?: string;
  onChanged: () => Promise<void>;
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

export function AccountReconciliationPanel({
  accounts,
  initialAccountId,
  onChanged,
}: AccountReconciliationPanelProps) {
  const { t, formatMoney } = useApp();
  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.is_archived),
    [accounts]
  );

  const prevInitialAccountIdRef = useRef<string | undefined>(undefined);
  const historyGuardRef = useRef(createRequestGuard());
  const previewGuardRef = useRef(createRequestGuard());
  const postGuardRef = useRef(createRequestGuard());
  const reverseGuardRef = useRef(createRequestGuard());

  const [accountId, setAccountId] = useState<string>(() =>
    resolveNextSelectedAccountId({
      activeAccounts,
      currentAccountId: "",
      initialAccountId,
      previousInitialAccountId: undefined,
    })
  );
  const [cutoffInput, setCutoffInput] = useState<string>(() =>
    formatCutoffForBusinessInput(new Date().toISOString(), DEFAULT_BUSINESS_TIMEZONE)
  );
  const [realInput, setRealInput] = useState<string>("");
  const [reasonCode, setReasonCode] = useState<
    "" | Exclude<ReconciliationReasonCode, "reversal">
  >("");
  const [note, setNote] = useState<string>("");
  const [liabilityConfirmed, setLiabilityConfirmed] = useState(false);

  const [preview, setPreview] = useState<ReconciliationPreview | null>(null);
  const [previewKey, setPreviewKey] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [posting, setPosting] = useState(false);

  const [history, setHistory] = useState<AccountReconciliationWithWarning[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [schemaNotReady, setSchemaNotReady] = useState(false);
  const [schemaNotReadyMessage, setSchemaNotReadyMessage] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [reversingRec, setReversingRec] =
    useState<AccountReconciliationWithWarning | null>(null);
  const [reverseReason, setReverseReason] = useState("");
  const [reversing, setReversing] = useState(false);

  useEffect(() => {
    setAccountId((prev) => {
      const next = resolveNextSelectedAccountId({
        activeAccounts,
        currentAccountId: prev,
        initialAccountId,
        previousInitialAccountId: prevInitialAccountIdRef.current,
      });
      prevInitialAccountIdRef.current = initialAccountId;
      return next;
    });
  }, [initialAccountId, activeAccounts]);

  useEffect(() => {
    const hGuard = historyGuardRef.current;
    const pGuard = previewGuardRef.current;
    const postGuard = postGuardRef.current;
    const rGuard = reverseGuardRef.current;
    return () => {
      hGuard.invalidate();
      pGuard.invalidate();
      postGuard.invalidate();
      rGuard.invalidate();
    };
  }, []);

  const selectedAccount = useMemo(
    () => activeAccounts.find((a) => a.id === accountId) ?? null,
    [activeAccounts, accountId]
  );

  const isLiability = selectedAccount ? isLiabilityAccount(selectedAccount) : false;

  const parsedRealMinor = useMemo(() => {
    if (!selectedAccount || !realInput.trim()) return null;
    return parseAmountInputToMinor(realInput, selectedAccount.currency, {
      allowZero: true,
      allowNegative: true,
    });
  }, [realInput, selectedAccount]);

  const positiveOnLiability =
    isLiability && parsedRealMinor !== null && parsedRealMinor > 0;

  const currentFormKey = `${accountId}|${cutoffInput}|${parsedRealMinor ?? ""}`;
  const hasFreshPreview = preview !== null && previewKey === currentFormKey;

  const activateSchemaNotReady = useCallback((json: Record<string, unknown> | null) => {
    const message =
      json && typeof json.error === "string" && json.error.trim()
        ? json.error
        : "Fitur rekonsiliasi belum siap pada database ini.";
    previewGuardRef.current.invalidate();
    setSchemaNotReady(true);
    setSchemaNotReadyMessage(message);
    setHistoryError(null);
    setHistory([]);
    setPreview(null);
    setPreviewKey(null);
    setPreviewLoading(false);
    setConfirmOpen(false);
    setReversingRec(null);
    setErr(null);
    setMsg(null);
  }, []);

  const clearPreview = useCallback(() => {
    previewGuardRef.current.invalidate();
    setPreview(null);
    setPreviewKey(null);
    setPreviewLoading(false);
  }, []);

  const loadHistory = useCallback(async () => {
    const req = historyGuardRef.current.begin();
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const res = await fetch("/api/reconciliations", {
        cache: "no-store",
        signal: req.signal,
      });
      if (!historyGuardRef.current.isCurrent(req.id)) return;
      const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (!historyGuardRef.current.isCurrent(req.id)) return;

      if (isSchemaNotReadyError(res.status, data)) {
        activateSchemaNotReady(data);
        return;
      }
      if (!res.ok) {
        const message =
          data && typeof data.error === "string" && data.error.trim()
            ? data.error
            : "Gagal memuat riwayat rekonsiliasi.";
        setSchemaNotReady(false);
        setSchemaNotReadyMessage(null);
        setHistoryError(message);
        return;
      }
      setSchemaNotReady(false);
      setSchemaNotReadyMessage(null);
      setHistoryError(null);
      setHistory(
        Array.isArray(data?.reconciliations)
          ? (data.reconciliations as AccountReconciliationWithWarning[])
          : []
      );
    } catch (fetchErr) {
      if (isAbortError(fetchErr) || !historyGuardRef.current.isCurrent(req.id)) {
        return;
      }
      setHistoryError("Koneksi bermasalah saat memuat riwayat rekonsiliasi. Coba lagi.");
    } finally {
      if (historyGuardRef.current.isCurrent(req.id)) {
        setHistoryLoading(false);
      }
    }
  }, [activateSchemaNotReady]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const resetForm = () => {
    clearPreview();
    setCutoffInput(
      formatCutoffForBusinessInput(new Date().toISOString(), DEFAULT_BUSINESS_TIMEZONE)
    );
    setRealInput("");
    setReasonCode("");
    setNote("");
    setLiabilityConfirmed(false);
    setErr(null);
    setMsg(null);
  };

  const calculatePreview = async () => {
    if (schemaNotReady) return;
    setErr(null);
    setMsg(null);
    if (!selectedAccount) {
      setErr("Pilih akun terlebih dahulu.");
      return;
    }
    if (parsedRealMinor === null) {
      setErr("Masukkan nominal saldo real yang valid (bilangan bulat).");
      return;
    }
    if (!cutoffInput.trim()) {
      setErr("Waktu cutoff wajib diisi.");
      return;
    }

    const reqKey = currentFormKey;
    const req = previewGuardRef.current.begin();
    setPreviewLoading(true);
    try {
      const res = await fetch("/api/reconciliations/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: req.signal,
        body: JSON.stringify({
          account_id: selectedAccount.id,
          cutoff_at: cutoffInput,
          business_timezone: DEFAULT_BUSINESS_TIMEZONE,
          real_balance_minor: parsedRealMinor,
        }),
      });
      if (!previewGuardRef.current.isCurrent(req.id)) return;
      const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (!previewGuardRef.current.isCurrent(req.id)) return;

      if (isSchemaNotReadyError(res.status, json)) {
        activateSchemaNotReady(json);
        return;
      }
      if (!res.ok || !json?.preview) {
        setErr(
          json && typeof json.error === "string" && json.error.trim()
            ? json.error
            : "Gagal menghitung preview rekonsiliasi."
        );
        setPreview(null);
        setPreviewKey(null);
        return;
      }
      setPreview(json.preview as ReconciliationPreview);
      setPreviewKey(reqKey);
      if (isLiability && parsedRealMinor > 0) {
        setLiabilityConfirmed(false);
      }
    } catch (fetchErr) {
      if (isAbortError(fetchErr) || !previewGuardRef.current.isCurrent(req.id)) {
        return;
      }
      setErr("Koneksi bermasalah saat menghitung preview. Silakan coba lagi.");
    } finally {
      if (previewGuardRef.current.isCurrent(req.id)) {
        setPreviewLoading(false);
      }
    }
  };

  const canPost =
    !schemaNotReady &&
    hasFreshPreview &&
    Boolean(reasonCode) &&
    (!positiveOnLiability || liabilityConfirmed) &&
    !posting;

  const confirmAndPost = async () => {
    if (!preview || !reasonCode || !selectedAccount || schemaNotReady) return;
    const req = postGuardRef.current.begin();
    setErr(null);
    setMsg(null);
    setPosting(true);
    try {
      const draftRes = await fetch("/api/reconciliations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: req.signal,
        body: JSON.stringify({
          account_id: selectedAccount.id,
          cutoff_at: preview.cutoff_at,
          business_timezone: preview.business_timezone,
          real_balance_minor: preview.real_balance_minor,
          reason_code: reasonCode,
          note: note.trim(),
        }),
      });
      if (!postGuardRef.current.isCurrent(req.id)) return;
      const draftJson = (await draftRes.json().catch(() => null)) as Record<string, unknown> | null;
      if (!postGuardRef.current.isCurrent(req.id)) return;

      if (isSchemaNotReadyError(draftRes.status, draftJson)) {
        activateSchemaNotReady(draftJson);
        return;
      }
      if (!draftRes.ok || !draftJson?.reconciliation) {
        setConfirmOpen(false);
        setErr(
          draftJson && typeof draftJson.error === "string" && draftJson.error.trim()
            ? draftJson.error
            : "Gagal membuat draf rekonsiliasi."
        );
        return;
      }
      const draft = draftJson.reconciliation as AccountReconciliationWithWarning;

      const postRes = await fetch(`/api/reconciliations/${draft.id}/post`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: req.signal,
        body: JSON.stringify({
          expected_ledger_balance_minor: preview.ledger_balance_minor,
          expected_real_balance_minor: preview.real_balance_minor,
          expected_version: draft.version,
          expected_fingerprint: preview.ledger_fingerprint,
        }),
      });
      if (!postGuardRef.current.isCurrent(req.id)) return;
      const postJson = (await postRes.json().catch(() => null)) as Record<string, unknown> | null;
      if (!postGuardRef.current.isCurrent(req.id)) return;

      if (isSchemaNotReadyError(postRes.status, postJson)) {
        activateSchemaNotReady(postJson);
        return;
      }
      setConfirmOpen(false);
      if (!postRes.ok) {
        const message =
          postJson && typeof postJson.error === "string" && postJson.error.trim()
            ? postJson.error
            : "Saldo buku berubah sejak preview. Muat ulang preview sebelum memposting.";
        clearPreview();
        setErr(message);
        await loadHistory();
        return;
      }

      setMsg("Rekonsiliasi berhasil diposting. Laporan Pemasukan/Pengeluaran tidak berubah.");
      clearPreview();
      setNote("");
      setRealInput("");
      setLiabilityConfirmed(false);
      await Promise.all([loadHistory(), onChanged()]);
    } catch (fetchErr) {
      if (isAbortError(fetchErr) || !postGuardRef.current.isCurrent(req.id)) {
        return;
      }
      setConfirmOpen(false);
      setErr("Koneksi bermasalah saat memposting rekonsiliasi. Periksa riwayat sebelum mengulang.");
    } finally {
      if (postGuardRef.current.isCurrent(req.id)) {
        setPosting(false);
      }
    }
  };

  const confirmAndReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reversingRec || schemaNotReady) return;
    if (!reverseReason.trim()) {
      setErr("Alasan pembalikan rekonsiliasi wajib diisi.");
      return;
    }
    const req = reverseGuardRef.current.begin();
    setErr(null);
    setMsg(null);
    setReversing(true);
    try {
      const res = await fetch(`/api/reconciliations/${reversingRec.id}/reverse`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: req.signal,
        body: JSON.stringify({ reason: reverseReason.trim() }),
      });
      if (!reverseGuardRef.current.isCurrent(req.id)) return;
      const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (!reverseGuardRef.current.isCurrent(req.id)) return;

      if (isSchemaNotReadyError(res.status, json)) {
        activateSchemaNotReady(json);
        return;
      }
      if (!res.ok) {
        setReversingRec(null);
        setErr(
          json && typeof json.error === "string" && json.error.trim()
            ? json.error
            : "Gagal membalik rekonsiliasi."
        );
        return;
      }
      setReversingRec(null);
      setReverseReason("");
      setMsg("Rekonsiliasi berhasil dibalik dengan entri pembalik baru.");
      await Promise.all([loadHistory(), onChanged()]);
    } catch (fetchErr) {
      if (isAbortError(fetchErr) || !reverseGuardRef.current.isCurrent(req.id)) {
        return;
      }
      setReversingRec(null);
      setErr("Koneksi bermasalah saat membalik rekonsiliasi. Silakan coba lagi.");
    } finally {
      if (reverseGuardRef.current.isCurrent(req.id)) {
        setReversing(false);
      }
    }
  };

  const accountsById = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts]
  );

  // Compact single-surface not-ready state: hide unusable form, disabled buttons, and duplicate history.
  if (schemaNotReady) {
    return (
      <section
        data-testid="account-reconciliation-panel"
        className="w-full"
      >
        <div
          data-testid="reconcil-schema-not-ready"
          role="status"
          className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-card px-5 py-4"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle
              size={18}
              className="mt-0.5 shrink-0 text-[var(--warning)]"
              aria-hidden="true"
            />
            <div className="space-y-0.5">
              <h2 className="text-[15px] font-medium text-foreground">
                Rekonsiliasi belum tersedia
              </h2>
              <p className="text-[13px] leading-5 text-secondary">
                {schemaNotReadyMessage ?? "Fitur rekonsiliasi belum siap pada database ini."}{" "}
                Ringkasan, Akun, dan pencatatan transaksi tetap berjalan normal.
              </p>
            </div>
          </div>
          <button
            type="button"
            className="quiet min-h-11 shrink-0 rounded-lg px-3 text-[13px]"
            onClick={() => void loadHistory()}
            disabled={historyLoading}
          >
            <RefreshCw size={14} aria-hidden="true" />
            <span>{historyLoading ? "Memeriksa…" : "Coba lagi"}</span>
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      data-testid="account-reconciliation-panel"
      className="space-y-6"
    >
      {/* Single primary surface */}
      <div className="min-w-0 space-y-6 overflow-x-clip rounded-xl border bg-card p-5 sm:p-6">
        <header className="flex flex-wrap items-baseline justify-between gap-2 border-b pb-4">
          <div className="space-y-1">
            <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
              <Scale size={18} className="text-secondary" aria-hidden="true" />
              <span>{t("Rekonsiliasi Saldo")}</span>
            </h2>
            <p className="text-[13px] text-secondary">
              Cocokkan saldo buku dengan saldo real tanpa mengubah Pemasukan atau Pengeluaran.
            </p>
          </div>
          <span className="text-xs text-secondary">{DEFAULT_BUSINESS_TIMEZONE} · WIB</span>
        </header>

        {err && <InlineFeedback kind="error">{err}</InlineFeedback>}
        {msg && <InlineFeedback kind="success">{msg}</InlineFeedback>}

        <div className="space-y-4">
          {/* Row 1: Account | Cutoff */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="field">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="rec-account" className="text-[13px] font-medium">
                  Akun
                </label>
                {selectedAccount && (
                  <span className="text-xs text-secondary">
                    {formatAccountTypeLabel(selectedAccount.type)}
                  </span>
                )}
              </div>
              <select
                id="rec-account"
                value={accountId}
                onChange={(e) => {
                  setAccountId(e.target.value);
                  setLiabilityConfirmed(false);
                  clearPreview();
                  setErr(null);
                  setMsg(null);
                }}
                className="control min-h-11 rounded-lg"
              >
                {activeAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="rec-cutoff" className="text-[13px] font-medium">
                Waktu cutoff (WIB)
              </label>
              <input
                id="rec-cutoff"
                type="datetime-local"
                value={cutoffInput}
                onChange={(e) => {
                  setCutoffInput(e.target.value);
                  clearPreview();
                }}
                className="control min-h-11 w-full min-w-0 max-w-full rounded-lg"
              />
            </div>
          </div>

          {/* Row 2: Real balance | Reason */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:items-start">
            <div className="space-y-1.5">
              <div className="field">
                <label htmlFor="rec-real" className="text-[13px] font-medium">
                  Saldo real pada cutoff
                </label>
                <input
                  id="rec-real"
                  type="text"
                  inputMode="text"
                  aria-describedby={selectedAccount ? "rec-real-help" : undefined}
                  placeholder={isLiability ? "contoh: -11282180" : "contoh: 13461240"}
                  value={realInput}
                  onChange={(e) => {
                    setRealInput(e.target.value);
                    setLiabilityConfirmed(false);
                    clearPreview();
                  }}
                  className="control min-h-11 rounded-lg tabular-nums"
                />
              </div>
              {selectedAccount && (
                <p id="rec-real-help" className="text-xs leading-5 text-secondary">
                  {isLiability
                    ? "Utang dicatat negatif (contoh: -11282180). Jangan masukkan sisa limit."
                    : getSignConventionNote(selectedAccount)}
                </p>
              )}
              {positiveOnLiability && (
                <div className="mt-2 space-y-1.5 rounded-lg border border-[var(--warning)] bg-muted px-3 py-2.5 text-xs">
                  <p className="text-[var(--warning)]">
                    Angka positif terdeteksi pada akun kewajiban. Utang biasanya negatif.
                  </p>
                  <label className="flex min-h-11 cursor-pointer items-center gap-2 text-foreground">
                    <input
                      type="checkbox"
                      checked={liabilityConfirmed}
                      onChange={(e) => setLiabilityConfirmed(e.target.checked)}
                      className="h-4 w-4"
                    />
                    <span>Saya sengaja memasukkan saldo positif pada akun kewajiban ini.</span>
                  </label>
                </div>
              )}
            </div>

            <div className="field">
              <label htmlFor="rec-reason" className="text-[13px] font-medium">
                Alasan
              </label>
              <select
                id="rec-reason"
                value={reasonCode}
                onChange={(e) =>
                  setReasonCode(
                    e.target.value as "" | Exclude<ReconciliationReasonCode, "reversal">
                  )
                }
                className="control min-h-11 rounded-lg"
              >
                <option value="">Pilih alasan…</option>
                {SELECTABLE_REASONS.map((code) => (
                  <option key={code} value={code}>
                    {REASON_LABELS[code]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Full-width optional note */}
          <div className="field">
            <label htmlFor="rec-note" className="text-[13px] font-medium">
              Catatan / referensi bukti (opsional)
            </label>
            <input
              id="rec-note"
              type="text"
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="contoh: e-statement Des 2026 hal. 1"
              className="control min-h-11 rounded-lg"
            />
          </div>

          {/* Action row: Reset neutral left, Hitung preview as sole primary CTA */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              className="quiet min-h-11 rounded-lg px-4 text-[13px]"
              onClick={resetForm}
              disabled={previewLoading || posting}
            >
              Reset
            </button>
            <button
              type="button"
              className="cta min-h-11 rounded-lg px-5 text-[13px]"
              disabled={previewLoading || !selectedAccount || parsedRealMinor === null}
              onClick={() => void calculatePreview()}
            >
              <RefreshCw size={15} aria-hidden="true" />
              <span>{previewLoading ? "Menghitung…" : "Hitung preview"}</span>
            </button>
          </div>
        </div>

        {/* Distinct preview review section — Posting rekonsiliasi is ONLY exposed here */}
        {preview && (
          <div
            data-testid="reconcil-preview-summary"
            className="space-y-4 border-t pt-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-secondary">
              <span>
                Tinjauan cutoff:{" "}
                <strong className="text-foreground">
                  {formatCutoffDisplay(preview.cutoff_at, preview.business_timezone)}
                </strong>
              </span>
              <span className="tabular-nums">
                {preview.ledger_transaction_count} transaksi dihitung
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="space-y-0.5">
                <p className="text-xs text-secondary">Saldo buku</p>
                <p className="text-base font-semibold tabular-nums">
                  <PrivateMoney
                    minor={preview.ledger_balance_minor}
                    currency={preview.currency}
                  />
                </p>
              </div>
              <div className="space-y-0.5">
                <p className="text-xs text-secondary">Saldo real</p>
                <p className="text-base font-semibold tabular-nums">
                  <PrivateMoney
                    minor={preview.real_balance_minor}
                    currency={preview.currency}
                  />
                </p>
              </div>
              <div className="space-y-0.5">
                <p className="text-xs text-secondary">Selisih (real − buku)</p>
                <p className="text-base font-semibold tabular-nums">
                  {formatMoney(preview.difference_minor, {
                    signed: true,
                    currency: preview.currency,
                  })}
                </p>
              </div>
            </div>

            <p className="text-[13px] text-secondary">{preview.effect_summary}</p>

            {preview.backdated_warning?.is_stale && (
              <p className="flex items-start gap-2 text-xs text-[var(--warning)]">
                <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>
                  Ada perubahan backdated pada rekonsiliasi sebelumnya (
                  {formatMoney(preview.backdated_warning.stale_delta_minor, {
                    signed: true,
                    currency: preview.currency,
                  })}
                  ).
                </span>
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-xs text-secondary">
                {hasFreshPreview
                  ? reasonCode
                    ? "Preview siap diposting."
                    : "Pilih alasan sebelum memposting."
                  : "Input berubah — hitung preview ulang."}
              </span>
              <button
                type="button"
                className="cta min-h-11 rounded-lg px-5 text-[13px]"
                disabled={!canPost}
                onClick={() => setConfirmOpen(true)}
              >
                <CheckCircle2 size={15} aria-hidden="true" />
                <span>Posting rekonsiliasi</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Compact History Section */}
      <div data-testid="reconcil-history" className="space-y-3">
        <div className="flex items-center justify-between gap-2 px-1">
          <h3 className="text-sm font-medium text-foreground">Riwayat Rekonsiliasi</h3>
          <span className="text-xs text-secondary tabular-nums">
            {history.length} entri
          </span>
        </div>

        {historyLoading ? (
          <div className="skeleton h-16 rounded-xl" />
        ) : historyError ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 text-[13px]">
            <span className="text-expense">{historyError}</span>
            <button
              type="button"
              className="quiet min-h-11 rounded-lg px-3 text-xs"
              onClick={() => void loadHistory()}
            >
              <RefreshCw size={14} aria-hidden="true" />
              <span>Coba lagi</span>
            </button>
          </div>
        ) : history.length === 0 ? (
          <p className="rounded-xl border bg-card px-4 py-3 text-[13px] text-secondary">
            Belum ada riwayat rekonsiliasi.
          </p>
        ) : (
          <div className="overflow-hidden rounded-xl border bg-card">
            {/* Desktop table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-[13px]">
                <thead className="border-b text-xs text-secondary">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Cutoff</th>
                    <th className="px-4 py-2.5 font-medium">Akun</th>
                    <th className="px-4 py-2.5 font-medium">Alasan</th>
                    <th className="px-4 py-2.5 text-right font-medium">Selisih</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                    <th className="px-4 py-2.5 text-right font-medium">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {history.map((rec) => {
                    const acc = accountsById.get(rec.account_id);
                    const isReversed = rec.status === "reversed";
                    const isReversalRow = Boolean(rec.reversal_of);
                    const statusLabel = isReversed
                      ? "Dibalik"
                      : isReversalRow
                        ? "Pembalik"
                        : rec.status === "posted"
                          ? "Tercatat"
                          : "Draf";
                    return (
                      <tr key={rec.id}>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-secondary">
                          {formatCutoffDisplay(rec.cutoff_at, rec.business_timezone)}
                        </td>
                        <td className="px-4 py-3 font-medium">
                          {acc?.name ?? rec.account_id}
                        </td>
                        <td className="max-w-[220px] px-4 py-3 text-secondary">
                          <div className="truncate" title={rec.note || REASON_LABELS[rec.reason_code]}>
                            {REASON_LABELS[rec.reason_code] ?? rec.reason_code}
                          </div>
                          {rec.note && (
                            <p className="truncate text-xs text-secondary" title={rec.note}>
                              {rec.note}
                            </p>
                          )}
                          {rec.backdated_warning?.is_stale && (
                            <p className="mt-1 text-xs text-[var(--warning)]">
                              Backdated{" "}
                              {formatMoney(rec.backdated_warning.stale_delta_minor, {
                                signed: true,
                                currency: acc?.currency ?? "IDR",
                              })}
                            </p>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums">
                          {formatMoney(rec.difference_minor, {
                            signed: true,
                            currency: acc?.currency ?? "IDR",
                          })}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-secondary">
                          {statusLabel}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2 text-right">
                          {rec.status === "posted" && !rec.reversal_of && (
                            <button
                              type="button"
                              className="quiet min-h-11 rounded-lg px-3 text-xs text-expense"
                              onClick={() => {
                                setReversingRec(rec);
                                setReverseReason("");
                                setErr(null);
                              }}
                            >
                              <RotateCcw size={13} aria-hidden="true" />
                              <span>Balik</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile stacked rows */}
            <div className="divide-y md:hidden">
              {history.map((rec) => {
                const acc = accountsById.get(rec.account_id);
                const isReversed = rec.status === "reversed";
                const isReversalRow = Boolean(rec.reversal_of);
                const statusLabel = isReversed
                  ? "Dibalik"
                  : isReversalRow
                    ? "Pembalik"
                    : rec.status === "posted"
                      ? "Tercatat"
                      : "Draf";
                return (
                  <div key={rec.id} className="space-y-1.5 px-4 py-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-medium">
                          {acc?.name ?? rec.account_id}
                        </p>
                        <p className="text-xs text-secondary">
                          {formatCutoffDisplay(rec.cutoff_at, rec.business_timezone)}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-[13px] font-semibold tabular-nums">
                          {formatMoney(rec.difference_minor, {
                            signed: true,
                            currency: acc?.currency ?? "IDR",
                          })}
                        </p>
                        <p className="text-xs text-secondary">{statusLabel}</p>
                      </div>
                    </div>
                    <p className="text-xs text-secondary break-words">
                      {REASON_LABELS[rec.reason_code] ?? rec.reason_code}
                      {rec.note ? ` · ${rec.note}` : ""}
                    </p>
                    {rec.backdated_warning?.is_stale && (
                      <p className="text-xs text-[var(--warning)]">
                        Backdated terdeteksi (
                        {formatMoney(rec.backdated_warning.stale_delta_minor, {
                          signed: true,
                          currency: acc?.currency ?? "IDR",
                        })}
                        ).
                      </p>
                    )}
                    {rec.status === "posted" && !rec.reversal_of && (
                      <div className="pt-1">
                        <button
                          type="button"
                          className="quiet min-h-11 rounded-lg px-3 text-xs text-expense"
                          onClick={() => {
                            setReversingRec(rec);
                            setReverseReason("");
                            setErr(null);
                          }}
                        >
                          <RotateCcw size={13} aria-hidden="true" />
                          <span>Balik Rekonsiliasi</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Confirm Post Modal */}
      {confirmOpen && preview && (
        <Modal
          title="Konfirmasi Posting Rekonsiliasi"
          close={() => setConfirmOpen(false)}
          dismissDisabled={posting}
        >
          <div className="space-y-4 text-sm">
            <div className="space-y-1.5 rounded-lg border bg-muted p-3 text-[13px] tabular-nums">
              <div className="flex justify-between gap-2">
                <span className="text-secondary">Akun</span>
                <span className="font-medium">{preview.account_name}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-secondary">Cutoff</span>
                <span>{formatCutoffDisplay(preview.cutoff_at, preview.business_timezone)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-secondary">Saldo buku</span>
                <span>{formatMoney(preview.ledger_balance_minor, { currency: preview.currency })}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-secondary">Saldo real</span>
                <span>{formatMoney(preview.real_balance_minor, { currency: preview.currency })}</span>
              </div>
              <div className="flex justify-between gap-2 border-t pt-1.5 font-semibold">
                <span>Selisih diposting</span>
                <span>
                  {formatMoney(preview.difference_minor, {
                    signed: true,
                    currency: preview.currency,
                  })}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-secondary">Alasan</span>
                <span>{reasonCode ? REASON_LABELS[reasonCode] : "—"}</span>
              </div>
              {note.trim() && (
                <div className="flex justify-between gap-2">
                  <span className="text-secondary">Catatan</span>
                  <span className="max-w-[200px] break-words text-right">{note.trim()}</span>
                </div>
              )}
            </div>
            <p className="text-xs text-secondary">
              Entri tercatat bersifat immutable. Koreksi dilakukan lewat entri pembalik baru.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="quiet min-h-11 rounded-lg px-4"
                onClick={() => setConfirmOpen(false)}
                disabled={posting}
              >
                Batal
              </button>
              <button
                type="button"
                className="cta min-h-11 rounded-lg px-4"
                disabled={posting}
                onClick={() => void confirmAndPost()}
              >
                {posting ? "Memposting…" : "Ya, Posting Rekonsiliasi"}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Confirm Reverse Modal */}
      {reversingRec && (
        <Modal
          title="Balik Rekonsiliasi"
          close={() => setReversingRec(null)}
          dismissDisabled={reversing}
        >
          <form onSubmit={(e) => void confirmAndReverse(e)} className="space-y-4 text-sm">
            <p className="text-[13px]">
              Membuat entri pembalik sebesar{" "}
              <strong className="tabular-nums">
                {formatMoney(-reversingRec.difference_minor, {
                  signed: true,
                  currency: accountsById.get(reversingRec.account_id)?.currency ?? "IDR",
                })}
              </strong>{" "}
              dan menandai entri awal sebagai Dibalik.
            </p>
            <div className="field">
              <label htmlFor="rec-reverse-reason">Alasan pembalikan</label>
              <input
                id="rec-reverse-reason"
                type="text"
                required
                maxLength={300}
                value={reverseReason}
                onChange={(e) => setReverseReason(e.target.value)}
                placeholder="contoh: Ada transaksi lama yang baru tercatat"
                className="control min-h-11 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="quiet min-h-11 rounded-lg px-4"
                onClick={() => setReversingRec(null)}
                disabled={reversing}
              >
                Batal
              </button>
              <button
                type="submit"
                className="quiet min-h-11 rounded-lg border-expense px-4 text-expense"
                disabled={reversing || !reverseReason.trim()}
              >
                {reversing ? "Memproses…" : "Ya, Balik Rekonsiliasi"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
