"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Camera,
  CheckCircle2,
  FileText,
  ImagePlus,
  Loader2,
  RefreshCw,
  X,
} from "lucide-react";
import type { Account } from "@/domain/types";
import {
  claimShareHandoff,
  getShareErrorMessage,
  type ShareErrorCode,
} from "@/lib/pwa/share-target";
import { createQuickCaptureIdempotencyKey } from "@/lib/quick-capture/validation";
import { useApp } from "@/components/Providers";
import { FeedbackPanel, InlineFeedback } from "@/components/ui/Feedback";
import { StatusChip } from "@/components/ui/StatusChip";

const MAX_SIZE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);
const REQUEST_TIMEOUT_MS = 25_000;

interface SavedReceiptDraft {
  id: string;
  receiptId: string;
  accountName: string;
  categoryName: string | null;
  merchant: string | null;
  description: string;
  localDate: string;
  amountMinor: number;
  currency: string;
  deduplicated: boolean;
}

export function QuickCaptureReceiptFlow({
  accounts,
  currency,
  loadingMeta,
  metaError,
  currentUserId = null,
  initialShareId = null,
  initialShareError = null,
  onReloadMeta,
  onEntitlementRevoked,
  onDirtyChange,
}: {
  accounts: Account[];
  currency: string;
  loadingMeta: boolean;
  metaError: string | null;
  currentUserId?: string | null;
  initialShareId?: string | null;
  initialShareError?: ShareErrorCode | null;
  onReloadMeta: () => void;
  onEntitlementRevoked: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { formatMoney, t } = useApp();

  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [receivedFromShare, setReceivedFromShare] = useState(false);
  const [accountId, setAccountId] = useState("");
  const [note, setNote] = useState("");
  const [scanning, setScanning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<SavedReceiptDraft | null>(null);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const submittingRef = useRef(false);
  const activeAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const lastOpRef = useRef<{ fingerprint: string; key: string } | null>(null);
  const handledShareKeyRef = useRef<string | null>(null);
  const tRef = useRef(t);
  tRef.current = t;

  const eligibleAccounts = useMemo(
    () => accounts.filter((a) => !a.is_archived && a.currency === currency),
    [accounts, currency]
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      activeAbortRef.current?.abort();
      activeAbortRef.current = null;
    };
  }, []);

  // Create and strictly release temporary object URLs (never stored in localStorage / IndexedDB / SW cache)
  useEffect(() => {
    if (!file || file.type === "application/pdf") {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  useEffect(() => {
    if (accountId && !eligibleAccounts.some((a) => a.id === accountId)) {
      setAccountId("");
    }
  }, [accountId, eligibleAccounts]);

  useEffect(() => {
    onDirtyChange?.(Boolean(file && !result));
  }, [file, onDirtyChange, result]);

  // One-time atomic consumption of temporary Share Target handoff ID + URL scrubbing
  useEffect(() => {
    const shareKey = initialShareId
      ? `id:${initialShareId}`
      : initialShareError
        ? `err:${initialShareError}`
        : null;
    if (!shareKey || handledShareKeyRef.current === shareKey) return;
    handledShareKeyRef.current = shareKey;

    if (typeof window !== "undefined") {
      const current = new URL(window.location.href);
      if (current.searchParams.has("share") || current.searchParams.has("share_error")) {
        current.searchParams.delete("share");
        current.searchParams.delete("share_error");
        current.searchParams.set("type", "receipt");
        window.history.replaceState(null, "", `${current.pathname}${current.search}${current.hash}`);
      }
    }

    if (initialShareError && !initialShareId) {
      setErrorMsg(tRef.current(getShareErrorMessage(initialShareError)));
      return;
    }

    if (!initialShareId || !currentUserId) return;

    void claimShareHandoff(initialShareId, currentUserId).then((claimed) => {
      if (!mountedRef.current) return;
      if (claimed.status === "ok") {
        lastOpRef.current = null;
        setResult(null);
        setErrorMsg(null);
        setReceivedFromShare(true);
        setFile(claimed.file);
        return;
      }
      if (
        claimed.status === "expired" ||
        claimed.status === "missing" ||
        claimed.status === "unauthorized"
      ) {
        setErrorMsg(tRef.current(getShareErrorMessage("expired")));
      } else if (claimed.status === "invalid") {
        setErrorMsg(tRef.current(getShareErrorMessage("unsupported_file")));
      } else {
        setErrorMsg(tRef.current(getShareErrorMessage("handoff_failed")));
      }
    });
  }, [currentUserId, initialShareError, initialShareId]);

  const handleFilePicked = (picked: File | null) => {
    setErrorMsg(null);
    if (!picked) return;
    if (picked.size > MAX_SIZE_BYTES) {
      setErrorMsg(t("Ukuran file maksimal 5 MB."));
      return;
    }
    const normMime = (picked.type || "").split(";")[0].trim().toLowerCase();
    const effectiveMime = normMime === "image/jpg" ? "image/jpeg" : normMime;
    if (effectiveMime && !ALLOWED_MIME_TYPES.has(effectiveMime)) {
      setErrorMsg(t("Format file harus JPEG, PNG, WebP, atau PDF."));
      return;
    }
    lastOpRef.current = null;
    setResult(null);
    setReceivedFromShare(false);
    setFile(picked);
  };

  const resetAll = () => {
    activeAbortRef.current?.abort();
    activeAbortRef.current = null;
    submittingRef.current = false;
    setScanning(false);
    setErrorMsg(null);
    setResult(null);
    setReceivedFromShare(false);
    setFile(null);
    setNote("");
    lastOpRef.current = null;
    if (cameraInputRef.current) cameraInputRef.current.value = "";
    if (galleryInputRef.current) galleryInputRef.current.value = "";
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setErrorMsg(null);

    if (!file) {
      setErrorMsg(t("Foto atau file struk wajib dipilih."));
      return;
    }
    if (!accountId) {
      setErrorMsg(t("Pilih akun pembayaran untuk transaksi struk ini."));
      return;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setErrorMsg(
        t("Koneksi internet diperlukan untuk memindai struk. Coba lagi saat online.")
      );
      return;
    }

    const fingerprint = JSON.stringify([
      file.name,
      file.size,
      file.lastModified,
      accountId,
      note.trim(),
    ]);
    const idempotencyKey =
      lastOpRef.current && lastOpRef.current.fingerprint === fingerprint
        ? lastOpRef.current.key
        : createQuickCaptureIdempotencyKey();
    lastOpRef.current = { fingerprint, key: idempotencyKey };

    const fd = new FormData();
    fd.append("file", file);
    fd.append("account_id", accountId);
    fd.append("idempotency_key", idempotencyKey);
    if (note.trim()) fd.append("note", note.trim());

    submittingRef.current = true;
    setScanning(true);

    const controller = new AbortController();
    activeAbortRef.current = controller;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, REQUEST_TIMEOUT_MS);

    try {
      const res = await fetch("/api/quick-capture/receipt", {
        method: "POST",
        body: fd,
        signal: controller.signal,
      });

      const json = (await res.json().catch(() => ({}))) as {
        code?: string;
        error?: string;
        deduplicated?: boolean;
        receipt_id?: string;
        account_name?: string;
        category_name?: string | null;
        merchant?: string | null;
        local_date?: string;
        amount_minor?: number;
        currency?: string;
        transaction?: {
          id: string;
          description?: string;
          local_date?: string;
          amount_minor?: number;
          currency?: string;
        };
      };

      if (!mountedRef.current || activeAbortRef.current !== controller) return;

      if (res.status === 403 && json.code === "feature_not_enabled") {
        setFile(null);
        setScanning(false);
        onEntitlementRevoked();
        return;
      }

      if (!res.ok || !json.transaction?.id) {
        if (json.code === "AI_CONFIG_MISSING" || json.code === "ai_unavailable") {
          setErrorMsg(
            t("AI belum dikonfigurasi. Atur kunci API Gemini di Pengaturan terlebih dahulu.")
          );
        } else {
          setErrorMsg(
            typeof json.error === "string" && json.error.trim()
              ? json.error
              : t("Gagal memindai struk. Silakan coba lagi.")
          );
        }
        return;
      }

      setResult({
        id: json.transaction.id,
        receiptId: json.receipt_id ?? "",
        accountName:
          json.account_name ??
          eligibleAccounts.find((a) => a.id === accountId)?.name ??
          "",
        categoryName: json.category_name ?? null,
        merchant: json.merchant ?? null,
        description: json.transaction.description ?? "",
        localDate: json.local_date ?? json.transaction.local_date ?? "",
        amountMinor: json.amount_minor ?? json.transaction.amount_minor ?? 0,
        currency: json.currency ?? json.transaction.currency ?? currency,
        deduplicated: Boolean(json.deduplicated),
      });
      setReceivedFromShare(false);
      lastOpRef.current = null;
    } catch (err) {
      if (!mountedRef.current || activeAbortRef.current !== controller) return;
      const isAbort = err instanceof Error && err.name === "AbortError";
      if (timedOut || isAbort) {
        setErrorMsg(
          t("Pemindaian struk terlalu lama. Coba kirim ulang dengan aman.")
        );
      } else {
        setErrorMsg(
          t("Koneksi gagal. Foto Anda masih tersimpan sementara — silakan coba lagi.")
        );
      }
    } finally {
      clearTimeout(timer);
      if (activeAbortRef.current === controller) {
        activeAbortRef.current = null;
      }
      submittingRef.current = false;
      if (mountedRef.current) {
        setScanning(false);
      }
    }
  };

  if (result) {
    return (
      <section
        data-testid="qc-receipt-success"
        aria-live="polite"
        className="panel space-y-5 p-6"
      >
        <div className="flex items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-[var(--income)]/15 text-[var(--income-text)]">
            <CheckCircle2 size={22} aria-hidden="true" />
          </span>
          <div className="min-w-0 space-y-1">
            <h1 className="text-xl font-semibold tracking-tight">
              {t("Draf berhasil dibuat.")}
            </h1>
            <p className="text-sm text-secondary">{t("Saldo belum berubah.")}</p>
          </div>
        </div>

        <div className="divide-y rounded-2xl border bg-muted/35 px-4 text-sm">
          <div className="flex items-center justify-between gap-2 py-3">
            <span className="text-secondary">{t("Status")}</span>
            <StatusChip status="draft" />
          </div>
          {(result.merchant || result.description) && (
            <div className="flex items-center justify-between gap-2 py-3">
              <span className="text-secondary">{t("Merchant")}</span>
              <span className="truncate font-medium">
                {result.merchant || result.description}
              </span>
            </div>
          )}
          <div className="flex items-center justify-between gap-2 py-3">
            <span className="text-secondary">{t("Nominal")}</span>
            <span className="amount font-semibold">
              {formatMoney(result.amountMinor, { currency: result.currency })}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 py-3">
            <span className="text-secondary">{t("Akun")}</span>
            <span className="truncate font-medium">{result.accountName}</span>
          </div>
          {result.categoryName && (
            <div className="flex items-center justify-between gap-2 py-3">
              <span className="text-secondary">{t("Kategori")}</span>
              <span className="truncate font-medium">{result.categoryName}</span>
            </div>
          )}
          {result.localDate && (
            <div className="flex items-center justify-between gap-2 py-3">
              <span className="text-secondary">{t("Tanggal")}</span>
              <span className="tabular-nums font-medium">{result.localDate}</span>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2.5 pt-1">
          <button
            type="button"
            onClick={resetAll}
            className="cta min-h-12 w-full"
          >
            {t("Scan Lagi")}
          </button>
          <Link
            href="/transactions?view=drafts"
            className="quiet min-h-12 w-full justify-center text-sm font-medium"
          >
            {t("Tinjau Draf")}
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-4">
      <input
        ref={cameraInputRef}
        type="file"
        data-testid="qc-receipt-camera-input"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        className="sr-only"
        onChange={(e) => handleFilePicked(e.target.files?.[0] ?? null)}
      />
      <input
        ref={galleryInputRef}
        type="file"
        data-testid="qc-receipt-gallery-input"
        accept="image/jpeg,image/png,image/webp,application/pdf"
        className="sr-only"
        onChange={(e) => handleFilePicked(e.target.files?.[0] ?? null)}
      />

      {metaError && (
        <div className="space-y-2">
          <InlineFeedback kind="error">{metaError}</InlineFeedback>
          <button
            type="button"
            onClick={onReloadMeta}
            className="quiet min-h-11 w-full justify-center text-sm"
          >
            {t("Muat Ulang")}
          </button>
        </div>
      )}

      {!loadingMeta && !metaError && eligibleAccounts.length === 0 ? (
        <FeedbackPanel
          kind="empty"
          title={t("Belum ada akun aktif")}
          description={t("Tambahkan akun terlebih dahulu sebelum mencatat draf.")}
          action={
            <Link href="/accounts" className="cta min-h-11">
              {t("Buka Akun")}
            </Link>
          }
        />
      ) : scanning ? (
        <div
          data-testid="qc-receipt-scanning"
          role="status"
          aria-live="polite"
          className="panel flex flex-col items-center justify-center gap-3 px-6 py-12 text-center"
        >
          <span className="grid size-12 place-items-center rounded-full bg-active text-primary">
            <Loader2 size={22} className="animate-spin" aria-hidden="true" />
          </span>
          <div className="space-y-1">
            <p className="text-base font-medium">{t("Memindai struk…")}</p>
            <p className="text-xs text-secondary">
              {t("Mengekstrak detail struk dengan AI…")}
            </p>
          </div>
        </div>
      ) : !file ? (
        <div data-testid="qc-receipt-source" className="space-y-4">
          <div className="px-1">
            <h1 className="text-2xl font-semibold tracking-tight">
              {t("Scan Struk")}
            </h1>
            <p className="mt-1 text-sm text-secondary">
              {t("Pilih sumber struk untuk membuat draf transaksi otomatis.")}
            </p>
          </div>

          {errorMsg && <InlineFeedback kind="error">{errorMsg}</InlineFeedback>}

          <div className="space-y-2.5">
            <button
              type="button"
              data-testid="qc-receipt-camera-btn"
              onClick={() => cameraInputRef.current?.click()}
              className="panel pressable flex min-h-[76px] w-full items-center gap-4 px-5 py-4 text-left hover:bg-muted/40"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-active text-primary">
                <Camera size={21} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1 text-base font-medium">
                {t("Ambil Foto")}
              </span>
            </button>

            <button
              type="button"
              data-testid="qc-receipt-gallery-btn"
              onClick={() => galleryInputRef.current?.click()}
              className="panel pressable flex min-h-[76px] w-full items-center gap-4 px-5 py-4 text-left hover:bg-muted/40"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-active text-primary">
                <ImagePlus size={21} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1 text-base font-medium">
                {t("Pilih dari Galeri")}
              </span>
            </button>
          </div>

          <p className="px-1 text-xs leading-relaxed text-secondary">
            {t("Jika kamera tidak tersedia atau izin ditolak, gunakan Pilih dari Galeri.")}
          </p>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          noValidate
          data-testid="qc-receipt-preview"
          className="panel space-y-4 p-5"
        >
          {errorMsg && <InlineFeedback kind="error">{errorMsg}</InlineFeedback>}

          {receivedFromShare && (
            <p
              role="status"
              data-testid="qc-receipt-shared-notice"
              className="rounded-xl border bg-muted/40 px-3 py-2 text-xs text-secondary"
            >
              {t("Gambar diterima dari aplikasi lain.")}
            </p>
          )}

          <div className="overflow-hidden rounded-2xl border bg-muted/25">
            {previewUrl ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={previewUrl}
                alt={t("Pratinjau Struk")}
                className="mx-auto max-h-64 w-full object-contain"
              />
            ) : (
              <div className="flex items-center justify-center gap-2 px-4 py-8 text-sm text-secondary">
                <FileText size={20} aria-hidden="true" />
                <span className="truncate">{file.name}</span>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => galleryInputRef.current?.click()}
              className="quiet min-h-10 gap-1.5 px-3 text-xs"
            >
              <RefreshCw size={14} aria-hidden="true" />
              <span>{t("Ganti Foto")}</span>
            </button>
            <button
              type="button"
              onClick={resetAll}
              className="quiet min-h-10 gap-1.5 px-3 text-xs text-secondary"
            >
              <X size={14} aria-hidden="true" />
              <span>{t("Batal")}</span>
            </button>
          </div>

          <label className="field" htmlFor="qc-receipt-account">
            <span>{t("Akun")}</span>
            <select
              id="qc-receipt-account"
              data-testid="qc-receipt-account"
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              disabled={loadingMeta}
              className="control"
            >
              <option value="">
                {loadingMeta ? t("Memuat data") : t("Pilih akun…")}
              </option>
              {eligibleAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name}
                </option>
              ))}
            </select>
          </label>

          <label className="field" htmlFor="qc-receipt-note">
            <span>{t("Catatan (Opsional)")}</span>
            <input
              id="qc-receipt-note"
              type="text"
              maxLength={240}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t("Contoh: Kopi pagi dengan tim")}
              className="control"
            />
          </label>

          <p className="text-xs text-secondary">
            {t("Disimpan sebagai draf. Saldo belum berubah sampai diposting.")}
          </p>

          <button
            type="submit"
            data-testid="qc-receipt-submit"
            disabled={loadingMeta || !accountId}
            className="cta min-h-12 w-full"
          >
            {t("Pindai Struk")}
          </button>
        </form>
      )}
    </section>
  );
}
