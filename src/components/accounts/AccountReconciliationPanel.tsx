"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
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

  const [accountId, setAccountId] = useState<string>(
    () => initialAccountId || activeAccounts[0]?.id || ""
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
    if (initialAccountId && activeAccounts.some((a) => a.id === initialAccountId)) {
      setAccountId(initialAccountId);
    } else if (activeAccounts.length > 0) {
      setAccountId((prev) =>
        prev && activeAccounts.some((a) => a.id === prev) ? prev : activeAccounts[0].id
      );
    }
  }, [initialAccountId, activeAccounts]);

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

  const isSchemaNotReadyResponse = useCallback(
    (res: Response, json: Record<string, unknown>) =>
      res.status === 503 || json.code === "RECONCILIATION_SCHEMA_NOT_READY",
    []
  );

  const activateSchemaNotReady = useCallback((json: Record<string, unknown>) => {
    const message =
      typeof json.error === "string" && json.error.trim()
        ? json.error
        : "Fitur rekonsiliasi belum siap pada database ini.";
    setSchemaNotReady(true);
    setSchemaNotReadyMessage(message);
    setPreview(null);
    setPreviewKey(null);
    setConfirmOpen(false);
    setReversingRec(null);
    setErr(null);
    setMsg(null);
  }, []);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const res = await fetch("/api/reconciliations", { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (isSchemaNotReadyResponse(res, data)) {
        activateSchemaNotReady(data);
        setHistory([]);
        return;
      }
      if (res.ok) {
        setSchemaNotReady(false);
        setSchemaNotReadyMessage(null);
        setHistory((data.reconciliations as AccountReconciliationWithWarning[]) ?? []);
      }
    } finally {
      setHistoryLoading(false);
    }
  }, [activateSchemaNotReady, isSchemaNotReadyResponse]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const clearPreview = () => {
    setPreview(null);
    setPreviewKey(null);
  };

  const calculatePreview = async () => {
    if (schemaNotReady) {
      return;
    }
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

    setPreviewLoading(true);
    try {
      const res = await fetch("/api/reconciliations/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          account_id: selectedAccount.id,
          cutoff_at: cutoffInput,
          business_timezone: DEFAULT_BUSINESS_TIMEZONE,
          real_balance_minor: parsedRealMinor,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (isSchemaNotReadyResponse(res, json)) {
        activateSchemaNotReady(json);
        return;
      }
      if (!res.ok) {
        setErr(
          typeof json.error === "string"
            ? json.error
            : "Gagal menghitung preview rekonsiliasi."
        );
        clearPreview();
        return;
      }
      setPreview(json.preview as ReconciliationPreview);
      setPreviewKey(currentFormKey);
      if (positiveOnLiability) {
        setLiabilityConfirmed(false);
      }
    } finally {
      setPreviewLoading(false);
    }
  };

  const canPost =
    !schemaNotReady &&
    hasFreshPreview &&
    Boolean(reasonCode) &&
    (!positiveOnLiability || liabilityConfirmed) &&
    !posting;

  const confirmAndPost = async () => {
    if (!preview || !reasonCode || !selectedAccount) return;
    if (schemaNotReady) {
      return;
    }
    setErr(null);
    setMsg(null);
    setPosting(true);
    try {
      // Step 1: Create draft from reviewed cutoff & real balance
      const draftRes = await fetch("/api/reconciliations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          account_id: selectedAccount.id,
          cutoff_at: preview.cutoff_at,
          business_timezone: preview.business_timezone,
          real_balance_minor: preview.real_balance_minor,
          reason_code: reasonCode,
          note: note.trim(),
        }),
      });
      const draftJson = (await draftRes.json().catch(() => ({}))) as Record<string, unknown>;
      if (isSchemaNotReadyResponse(draftRes, draftJson)) {
        activateSchemaNotReady(draftJson);
        return;
      }
      if (!draftRes.ok || !draftJson.reconciliation) {
        setConfirmOpen(false);
        setErr(
          typeof draftJson.error === "string"
            ? draftJson.error
            : "Gagal membuat draft rekonsiliasi."
        );
        return;
      }
      const draft = draftJson.reconciliation as AccountReconciliationWithWarning;

      // Step 2: Guarded atomic post verified against reviewed preview snapshot
      const postRes = await fetch(`/api/reconciliations/${draft.id}/post`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expected_ledger_balance_minor: preview.ledger_balance_minor,
          expected_real_balance_minor: preview.real_balance_minor,
          expected_version: draft.version,
          expected_fingerprint: preview.ledger_fingerprint,
        }),
      });
      const postJson = (await postRes.json().catch(() => ({}))) as Record<string, unknown>;
      if (isSchemaNotReadyResponse(postRes, postJson)) {
        activateSchemaNotReady(postJson);
        return;
      }
      setConfirmOpen(false);
      if (!postRes.ok) {
        const message =
          typeof postJson.error === "string"
            ? postJson.error
            : "Saldo buku berubah sejak preview. Muat ulang preview sebelum memposting.";
        clearPreview();
        setErr(message);
        await loadHistory();
        return;
      }

      setMsg("Rekonsiliasi berhasil diposting. Saldo akun telah diperbarui tanpa mengubah laporan Pemasukan/Pengeluaran.");
      clearPreview();
      setNote("");
      setRealInput("");
      setLiabilityConfirmed(false);
      await Promise.all([loadHistory(), onChanged()]);
    } finally {
      setPosting(false);
    }
  };

  const confirmAndReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reversingRec) return;
    if (!reverseReason.trim()) {
      setErr("Alasan pembalikan rekonsiliasi wajib diisi.");
      return;
    }
    if (schemaNotReady) {
      return;
    }
    setErr(null);
    setMsg(null);
    setReversing(true);
    try {
      const res = await fetch(`/api/reconciliations/${reversingRec.id}/reverse`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: reverseReason.trim() }),
      });
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (isSchemaNotReadyResponse(res, json)) {
        activateSchemaNotReady(json);
        return;
      }
      if (!res.ok) {
        setErr(
          typeof json.error === "string"
            ? json.error
            : "Gagal membalik rekonsiliasi."
        );
        return;
      }
      setReversingRec(null);
      setReverseReason("");
      setMsg("Rekonsiliasi berhasil dibalik dengan entri pembalik baru. Saldo akun kembali sesuai.");
      await Promise.all([loadHistory(), onChanged()]);
    } finally {
      setReversing(false);
    }
  };

  const accountsById = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts]
  );

  return (
    <section
      data-testid="account-reconciliation-panel"
      className="space-y-6"
    >
      <div className="panel space-y-5 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <Scale size={20} aria-hidden="true" />
              <span>{t("Rekonsiliasi Saldo")}</span>
            </h2>
            <p className="text-sm text-secondary">
              Bandingkan saldo buku dari transaksi dengan saldo real pada waktu cutoff. Zona waktu bisnis:{" "}
              <strong>{DEFAULT_BUSINESS_TIMEZONE}</strong> (WIB, UTC+7).
            </p>
          </div>
        </div>

        {schemaNotReady && (
          <div
            data-testid="reconcil-schema-not-ready"
            role="status"
            className="flex items-start gap-2 rounded-xl border border-[var(--warning)] bg-muted p-3 text-sm text-foreground"
          >
            <AlertTriangle
              size={18}
              className="mt-0.5 shrink-0 text-[var(--warning)]"
              aria-hidden="true"
            />
            <div className="space-y-1">
              <p className="font-medium">
                {schemaNotReadyMessage ?? "Fitur rekonsiliasi belum siap pada database ini."}
              </p>
              <p className="text-xs text-secondary">
                Halaman Ringkasan, Akun, dan pencatatan transaksi tetap berjalan normal tanpa gangguan.
              </p>
            </div>
          </div>
        )}
        {err && <InlineFeedback kind="error">{err}</InlineFeedback>}
        {msg && <InlineFeedback kind="success">{msg}</InlineFeedback>}

        <div className="grid gap-4 md:grid-cols-2">
          <div className="field">
            <label htmlFor="rec-account">Akun</label>
            <select
              id="rec-account"
              value={accountId}
              onChange={(e) => {
                setAccountId(e.target.value);
                setLiabilityConfirmed(false);
                clearPreview();
                setErr(null);
              }}
              className="control min-h-11"
            >
              {activeAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {`${acc.name} (${acc.type})`}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="rec-cutoff">Waktu cutoff (WIB)</label>
            <input
              id="rec-cutoff"
              type="datetime-local"
              value={cutoffInput}
              onChange={(e) => {
                setCutoffInput(e.target.value);
                clearPreview();
              }}
              className="control min-h-11"
            />
          </div>
        </div>

        {selectedAccount && (
          <div className="rounded-xl border bg-muted p-3 text-sm text-secondary">
            <p className="font-medium text-foreground">
              {isLiability ? "Konvensi Akun Kewajiban (Liabilitas)" : "Konvensi Akun Aset"}
            </p>
            <p className="mt-1">{getSignConventionNote(selectedAccount)}</p>
          </div>
        )}

        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <div className="field">
              <label htmlFor="rec-real">Saldo real pada cutoff</label>
              <input
                id="rec-real"
                type="text"
                inputMode="text"
                placeholder={isLiability ? "contoh: -11282180" : "contoh: 13461240"}
                value={realInput}
                onChange={(e) => {
                  setRealInput(e.target.value);
                  setLiabilityConfirmed(false);
                  clearPreview();
                }}
                className="control min-h-11"
              />
            </div>
            {positiveOnLiability && (
              <div className="mt-2 space-y-2 rounded-xl border border-[var(--warning)] bg-muted p-3 text-xs">
                <p className="font-medium text-[var(--warning)]">
                  Anda memasukkan angka positif pada akun kewajiban. Pada konvensi buku ini, utang/tagihan berjalan dicatat sebagai angka negatif (contoh: -11282180). Aplikasi tidak mengubah angka secara diam-diam.
                </p>
                <label className="flex min-h-11 cursor-pointer items-center gap-2">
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
            <label htmlFor="rec-reason">Alasan</label>
            <select
              id="rec-reason"
              value={reasonCode}
              onChange={(e) =>
                setReasonCode(
                  e.target.value as "" | Exclude<ReconciliationReasonCode, "reversal">
                )
              }
              className="control min-h-11"
            >
              <option value="">Pilih alasan...</option>
              {SELECTABLE_REASONS.map((code) => (
                <option key={code} value={code}>
                  {REASON_LABELS[code]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="field">
          <label htmlFor="rec-note">Catatan / referensi bukti (opsional)</label>
          <input
            id="rec-note"
            type="text"
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="contoh: e-statement BCA Des 2026 hal. 1"
            className="control min-h-11"
          />
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            className="quiet min-h-11"
            disabled={
              schemaNotReady || previewLoading || !selectedAccount || parsedRealMinor === null
            }
            onClick={() => void calculatePreview()}
          >
            <RefreshCw size={16} aria-hidden="true" />
            <span>{previewLoading ? "Menghitung..." : "Hitung Preview"}</span>
          </button>

          <button
            type="button"
            className="cta min-h-11"
            disabled={!canPost}
            onClick={() => setConfirmOpen(true)}
          >
            <CheckCircle2 size={16} aria-hidden="true" />
            <span>Simpan & Posting Rekonsiliasi</span>
          </button>
        </div>

        {preview && (
          <div
            data-testid="reconcil-preview-summary"
            className="space-y-3 rounded-xl border bg-muted p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-secondary">
              <span>
                Cutoff: <strong>{formatCutoffDisplay(preview.cutoff_at, preview.business_timezone)}</strong>
              </span>
              <span>Transaksi dihitung: {preview.ledger_transaction_count}</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border bg-card p-3">
                <p className="text-xs text-secondary">Saldo Buku</p>
                <p className="mt-1 text-base font-semibold tabular-nums">
                  <PrivateMoney minor={preview.ledger_balance_minor} currency={preview.currency} />
                </p>
              </div>
              <div className="rounded-lg border bg-card p-3">
                <p className="text-xs text-secondary">Saldo Real</p>
                <p className="mt-1 text-base font-semibold tabular-nums">
                  <PrivateMoney minor={preview.real_balance_minor} currency={preview.currency} />
                </p>
              </div>
              <div className="rounded-lg border bg-card p-3">
                <p className="text-xs text-secondary">Selisih (Real - Buku)</p>
                <p className="mt-1 text-base font-semibold tabular-nums">
                  {formatMoney(preview.difference_minor, {
                    signed: true,
                    currency: preview.currency,
                  })}
                </p>
              </div>
            </div>
            <p className="text-sm text-secondary">{preview.effect_summary}</p>
            <p className="text-xs text-secondary">
              Penyesuaian rekonsiliasi <strong>tidak</strong> dihitung sebagai Pemasukan, Pengeluaran, atau Transfer dan tidak mengubah kategori atau laporan P&amp;L.
            </p>
            {!hasFreshPreview && (
              <p className="text-xs font-medium text-[var(--warning)]">
                Input telah berubah — tekan &ldquo;Hitung Preview&rdquo; lagi sebelum memposting.
              </p>
            )}
          </div>
        )}
      </div>

      {/* History & Backdated Warnings */}
      <div data-testid="reconcil-history" className="panel space-y-4 p-5">
        <h3 className="text-base font-semibold">Riwayat Rekonsiliasi</h3>
        {historyLoading ? (
          <div className="skeleton h-24 rounded-lg" />
        ) : schemaNotReady ? (
          <p className="text-sm text-secondary">
            {schemaNotReadyMessage ?? "Fitur rekonsiliasi belum siap pada database ini."}
          </p>
        ) : history.length === 0 ? (
          <p className="text-sm text-secondary">
            Belum ada rekonsiliasi akun. Pilih akun dan hitung preview untuk memulai.
          </p>
        ) : (
          <div className="divide-y">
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
                <div key={rec.id} className="space-y-2 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <p className="font-medium">
                        {acc?.name ?? rec.account_id}{" "}
                        <span className="ml-1 inline-flex rounded-full border bg-muted px-2 py-0.5 text-xs font-medium">
                          {statusLabel}
                        </span>
                      </p>
                      <p className="text-xs text-secondary">
                        {formatCutoffDisplay(rec.cutoff_at, rec.business_timezone)} ·{" "}
                        {REASON_LABELS[rec.reason_code] ?? rec.reason_code}
                      </p>
                      {rec.note && (
                        <p className="text-xs text-secondary">{rec.note}</p>
                      )}
                    </div>
                    <div className="text-right tabular-nums">
                      <p className="font-semibold">
                        {formatMoney(rec.difference_minor, {
                          signed: true,
                          currency: acc?.currency ?? "IDR",
                        })}
                      </p>
                      <p className="text-xs text-secondary">
                        Buku {formatMoney(rec.ledger_balance_minor, { currency: acc?.currency ?? "IDR" })} → Real{" "}
                        {formatMoney(rec.real_balance_minor, { currency: acc?.currency ?? "IDR" })}
                      </p>
                    </div>
                  </div>

                  {rec.backdated_warning?.is_stale && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--warning)] bg-muted p-3 text-xs">
                      <div className="flex items-start gap-2">
                        <AlertTriangle size={16} className="mt-0.5 shrink-0 text-[var(--warning)]" aria-hidden="true" />
                        <span>
                          Transaksi backdated terdeteksi pada cutoff ini. Saldo buku saat cutoff berubah{" "}
                          <strong>
                            {formatMoney(rec.backdated_warning.stale_delta_minor, {
                              signed: true,
                              currency: acc?.currency ?? "IDR",
                            })}
                          </strong>{" "}
                          ({rec.backdated_warning.stale_tx_count_delta >= 0 ? "+" : ""}
                          {rec.backdated_warning.stale_tx_count_delta} transaksi), sehingga snapshot ini tidak lagi cocok. Riwayat tidak diubah otomatis; balik rekonsiliasi ini atau buat rekonsiliasi baru.
                        </span>
                      </div>
                    </div>
                  )}

                  {rec.status === "posted" && !rec.reversal_of && (
                    <div className="pt-1">
                      <button
                        type="button"
                        className="quiet min-h-11 text-sm text-expense"
                        onClick={() => {
                          setReversingRec(rec);
                          setReverseReason("");
                          setErr(null);
                        }}
                      >
                        <RotateCcw size={15} aria-hidden="true" />
                        <span>Balik Rekonsiliasi</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Confirm Post Modal */}
      {confirmOpen && preview && (
        <Modal
          title="Konfirmasi Posting Rekonsiliasi"
          close={() => setConfirmOpen(false)}
        >
          <div className="space-y-4 text-sm">
            <p>
              Anda akan memposting penyesuaian saldo non-P&amp;L untuk{" "}
              <strong>{preview.account_name}</strong> pada cutoff{" "}
              <strong>{formatCutoffDisplay(preview.cutoff_at, preview.business_timezone)}</strong>.
            </p>
            <div className="space-y-1 rounded-xl border bg-muted p-3 tabular-nums">
              <div className="flex justify-between">
                <span className="text-secondary">Saldo buku</span>
                <span>{formatMoney(preview.ledger_balance_minor, { currency: preview.currency })}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-secondary">Saldo real</span>
                <span>{formatMoney(preview.real_balance_minor, { currency: preview.currency })}</span>
              </div>
              <div className="flex justify-between border-t pt-1 font-semibold">
                <span>Selisih diposting</span>
                <span>{formatMoney(preview.difference_minor, { signed: true, currency: preview.currency })}</span>
              </div>
            </div>
            <p className="text-xs text-secondary">
              Entri yang sudah diposting bersifat immutable dan tidak dapat dihapus. Jika ada kesalahan, Anda harus membaliknya melalui aksi Balik Rekonsiliasi.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="quiet min-h-11"
                onClick={() => setConfirmOpen(false)}
                disabled={posting}
              >
                Batal
              </button>
              <button
                type="button"
                className="cta min-h-11"
                disabled={posting}
                onClick={() => void confirmAndPost()}
              >
                {posting ? "Memposting..." : "Ya, Posting Rekonsiliasi"}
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
        >
          <form onSubmit={(e) => void confirmAndReverse(e)} className="space-y-4 text-sm">
            <p>
              Tindakan ini membuat entri pembalik baru sebesar{" "}
              <strong>
                {formatMoney(-reversingRec.difference_minor, {
                  signed: true,
                  currency: accountsById.get(reversingRec.account_id)?.currency ?? "IDR",
                })}
              </strong>{" "}
              dan menandai rekonsiliasi awal sebagai Dibalik. Riwayat awal tetap tersimpan untuk audit.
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
                className="control min-h-11"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="quiet min-h-11"
                onClick={() => setReversingRec(null)}
                disabled={reversing}
              >
                Batal
              </button>
              <button
                type="submit"
                className="cta min-h-11"
                disabled={reversing || !reverseReason.trim()}
              >
                {reversing ? "Memproses..." : "Ya, Balik Rekonsiliasi"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
