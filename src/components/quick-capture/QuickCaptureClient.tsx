"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Camera,
  CheckCircle2,
  ChevronRight,
  Lock,
  X,
} from "lucide-react";
import type { Account, Category } from "@/domain/types";
import {
  localDateAndTimeToJakartaIso,
  toJakartaTimeInput,
  toLocalDate,
} from "@/domain/dates";
import {
  buildQuickCaptureFingerprint,
  createQuickCaptureIdempotencyKey,
  type QuickCaptureEntryType,
  type QuickCaptureType,
} from "@/lib/quick-capture/validation";
import { useApp } from "@/components/Providers";
import { BrandMark, CompactThemeSwitch } from "@/components/Navigation";
import { FeedbackPanel, InlineFeedback } from "@/components/ui/Feedback";
import { StatusChip } from "@/components/ui/StatusChip";
import { parseAmountInputToMinor } from "@/components/ui/formatters";
import { QuickCaptureReceiptFlow } from "@/components/quick-capture/QuickCaptureReceiptFlow";
import { OfflineStatusIndicator } from "@/components/offline/OfflineStatusIndicator";
import { useOfflineSync } from "@/components/offline/OfflineSyncProvider";
import {
  createOutboxRecord,
  deleteOutboxRecordForOwner,
  enqueueOutboxTransaction,
  updateOutboxRecordForOwner,
} from "@/lib/offline/outbox";
import { notifyOfflineStateChanged } from "@/lib/offline/trusted-device";
import type { ShareErrorCode } from "@/lib/pwa/share-target";

const QUICK_CAPTURE_TIMEOUT_MS = 15_000;

interface SavedDraftSummary {
  id: string;
  type: QuickCaptureType;
  amountMinor: number;
  currency: string;
  accountName: string;
  destAccountName: string | null;
  categoryName: string | null;
  deduplicated: boolean;
}

const TYPE_META: Record<
  QuickCaptureType,
  {
    label: string;
    icon: typeof ArrowUpRight;
    toneClass: string;
    prefixSign: string;
  }
> = {
  expense: {
    label: "Pengeluaran",
    icon: ArrowUpRight,
    toneClass: "bg-[var(--expense)]/12 text-[var(--expense-text)]",
    prefixSign: "-",
  },
  income: {
    label: "Pemasukan",
    icon: ArrowDownLeft,
    toneClass: "bg-[var(--income)]/15 text-[var(--income-text)]",
    prefixSign: "+",
  },
  transfer: {
    label: "Transfer",
    icon: ArrowLeftRight,
    toneClass: "bg-active text-primary",
    prefixSign: "",
  },
};

export function QuickCaptureClient({
  initialType,
  aiReceiptEntitled = false,
  currentUserId = null,
  initialShareId = null,
  initialShareError = null,
}: {
  initialType: QuickCaptureEntryType | null;
  aiReceiptEntitled?: boolean;
  currentUserId?: string | null;
  initialShareId?: string | null;
  initialShareError?: ShareErrorCode | null;
}) {
  const router = useRouter();
  const { currency, session, sessionLoading, formatMoney, t } = useApp();
  const { trustStatus, refreshOfflineState } = useOfflineSync();

  const [activeType, setActiveType] = useState<QuickCaptureEntryType | null>(initialType);
  const [receiptEntitled, setReceiptEntitled] = useState(aiReceiptEntitled);
  const [receiptLockedNotice, setReceiptLockedNotice] = useState(false);
  const [receiptDirty, setReceiptDirty] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loadingMeta, setLoadingMeta] = useState(true);
  const [metaError, setMetaError] = useState<string | null>(null);

  // Form state kept strictly in memory (never persisted to localStorage / Cache / IndexedDB)
  const [amountInput, setAmountInput] = useState("");
  const [accountId, setAccountId] = useState("");
  const [destAccountId, setDestAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [localDate, setLocalDate] = useState("");
  const [localTime, setLocalTime] = useState("");
  const [description, setDescription] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedDraft, setSavedDraft] = useState<SavedDraftSummary | null>(null);
  const [pendingTypeSwitch, setPendingTypeSwitch] = useState<
    QuickCaptureEntryType | null | undefined
  >(undefined);

  useEffect(() => {
    if (session?.entitlements && session.entitlements.ai_receipt_scan === false) {
      setReceiptEntitled(false);
    }
  }, [session?.entitlements]);

  const submittingRef = useRef(false);
  const lastOpRef = useRef<{ fingerprint: string; key: string } | null>(null);
  const activeAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const now = new Date();
    setLocalDate((prev) => prev || toLocalDate(now));
    setLocalTime((prev) => prev || toJakartaTimeInput(now));
    return () => {
      mountedRef.current = false;
      activeAbortRef.current?.abort();
      activeAbortRef.current = null;
    };
  }, []);

  useEffect(() => {
    setActiveType((current) => {
      if (current === initialType) {
        setPendingTypeSwitch(undefined);
        return current;
      }
      const hasUnsavedInput =
        activeType === "receipt"
          ? receiptDirty
          : !savedDraft &&
            (amountInput.trim().length > 0 || description.trim().length > 0);
      if (hasUnsavedInput) {
        setPendingTypeSwitch(initialType);
        return current;
      }
      setPendingTypeSwitch(undefined);
      setSavedDraft(null);
      setErrorMsg(null);
      setCategoryId("");
      setDestAccountId("");
      lastOpRef.current = null;
      return initialType;
    });
    // Only react to external route initialType changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialType]);

  const confirmTypeSwitch = () => {
    if (pendingTypeSwitch === undefined) return;
    const next = pendingTypeSwitch;
    setPendingTypeSwitch(undefined);
    setAmountInput("");
    setDescription("");
    setCategoryId("");
    setDestAccountId("");
    setSavedDraft(null);
    setErrorMsg(null);
    lastOpRef.current = null;
    setActiveType(next);
  };

  const cancelTypeSwitch = () => {
    setPendingTypeSwitch(undefined);
    if (activeType) {
      router.replace(`/quick-capture?type=${activeType}`);
    } else {
      router.replace("/quick-capture");
    }
  };

  // Fail-closed client session check
  useEffect(() => {
    if (!sessionLoading && session && !session.authenticated) {
      const target = activeType
        ? `/quick-capture?type=${activeType}`
        : "/quick-capture";
      router.replace(`/login?next=${encodeURIComponent(target)}`);
    }
  }, [activeType, router, session, sessionLoading]);

  const loadMetadata = useCallback(async () => {
    setLoadingMeta(true);
    setMetaError(null);
    try {
      const [accResp, catResp] = await Promise.all([
        fetch("/api/accounts?includeArchived=false", { cache: "no-store" }),
        fetch("/api/categories?includeArchived=false", { cache: "no-store" }),
      ]);
      if (accResp.status === 401 || catResp.status === 401) {
        const target = initialType
          ? `/quick-capture?type=${initialType}`
          : "/quick-capture";
        router.replace(`/login?next=${encodeURIComponent(target)}`);
        return;
      }
      if (!accResp.ok || !catResp.ok) {
        throw new Error("meta_fetch_failed");
      }
      const accJson = (await accResp.json()) as { accounts?: Account[] };
      const catJson = (await catResp.json()) as { categories?: Category[] };
      if (!mountedRef.current) return;
      setAccounts(accJson.accounts ?? []);
      setCategories(catJson.categories ?? []);
    } catch {
      if (mountedRef.current) {
        setMetaError(t("Gagal memuat daftar akun dan kategori. Coba lagi."));
      }
    } finally {
      if (mountedRef.current) {
        setLoadingMeta(false);
      }
    }
  }, [initialType, router, t]);

  useEffect(() => {
    void loadMetadata();
  }, [loadMetadata]);

  const eligibleAccounts = useMemo(
    () => accounts.filter((a) => !a.is_archived && a.currency === currency),
    [accounts, currency]
  );

  const destinationAccounts = useMemo(
    () => eligibleAccounts.filter((a) => a.id !== accountId),
    [eligibleAccounts, accountId]
  );

  const eligibleCategories = useMemo(() => {
    if (!activeType || activeType === "transfer") return [];
    return categories.filter((c) => !c.is_archived && c.kind === activeType);
  }, [activeType, categories]);

  // Reset invalid selections cleanly if currency book or type changes
  useEffect(() => {
    if (accountId && !eligibleAccounts.some((a) => a.id === accountId)) {
      setAccountId("");
    }
  }, [accountId, eligibleAccounts]);

  useEffect(() => {
    if (
      destAccountId &&
      (!destinationAccounts.some((a) => a.id === destAccountId) ||
        destAccountId === accountId)
    ) {
      setDestAccountId("");
    }
  }, [accountId, destAccountId, destinationAccounts]);

  useEffect(() => {
    if (categoryId && !eligibleCategories.some((c) => c.id === categoryId)) {
      setCategoryId("");
    }
  }, [categoryId, eligibleCategories]);

  const resetFormForNewEntry = () => {
    const now = new Date();
    setAmountInput("");
    setDescription("");
    setLocalDate(toLocalDate(now));
    setLocalTime(toJakartaTimeInput(now));
    setErrorMsg(null);
    setSavedDraft(null);
    lastOpRef.current = null;
  };

  const selectType = (next: QuickCaptureEntryType) => {
    if (next === "receipt" && !receiptEntitled) {
      setReceiptLockedNotice(true);
      return;
    }
    setReceiptLockedNotice(false);
    setErrorMsg(null);
    setSavedDraft(null);
    setCategoryId("");
    setDestAccountId("");
    lastOpRef.current = null;
    setActiveType(next);
    router.replace(`/quick-capture?type=${next}`);
  };

  const backToMenu = () => {
    activeAbortRef.current?.abort();
    activeAbortRef.current = null;
    submittingRef.current = false;
    setSubmitting(false);
    setErrorMsg(null);
    setSavedDraft(null);
    setReceiptDirty(false);
    lastOpRef.current = null;
    setActiveType(null);
    router.replace("/quick-capture");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeType || activeType === "receipt" || submittingRef.current) return;
    setErrorMsg(null);

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setErrorMsg(
        t("Koneksi internet diperlukan untuk menyimpan draf. Data Anda tetap aman di halaman ini.")
      );
      return;
    }

    const selectedAccount = eligibleAccounts.find((a) => a.id === accountId);
    const activeCurrency = selectedAccount?.currency ?? currency;

    const parsedAmount = parseAmountInputToMinor(amountInput, activeCurrency);
    if (!parsedAmount) {
      setErrorMsg(
        activeCurrency === "USD"
          ? t("Masukkan nominal positif dengan maksimal dua desimal (mis. 12.34).")
          : t("Masukkan nominal positif yang valid (contoh: 45000).")
      );
      return;
    }

    if (!selectedAccount) {
      setErrorMsg(t("Pilih akun terlebih dahulu."));
      return;
    }

    let selectedDest: Account | undefined;
    if (activeType === "transfer") {
      selectedDest = destinationAccounts.find((a) => a.id === destAccountId);
      if (!selectedDest || selectedDest.id === selectedAccount.id) {
        setErrorMsg(t("Transfer wajib memilih akun tujuan yang berbeda."));
        return;
      }
    }

    const selectedCategory =
      activeType === "transfer"
        ? undefined
        : eligibleCategories.find((c) => c.id === categoryId);

    if (activeType !== "transfer" && eligibleCategories.length > 0 && !selectedCategory) {
      setErrorMsg(t("Pilih kategori terlebih dahulu."));
      return;
    }

    let occurredAtIso: string;
    try {
      occurredAtIso = localDateAndTimeToJakartaIso(localDate, localTime);
    } catch {
      setErrorMsg(t("Tanggal atau waktu transaksi tidak valid."));
      return;
    }

    const payloadBody = {
      type: activeType,
      account_id: selectedAccount.id,
      destination_account_id:
        activeType === "transfer" ? selectedDest?.id ?? null : null,
      category_id:
        activeType === "transfer" ? null : selectedCategory?.id ?? null,
      amount_minor: parsedAmount,
      currency: selectedAccount.currency,
      local_date: localDate,
      occurred_at: occurredAtIso,
      description: description.trim(),
    };

    const fingerprint = buildQuickCaptureFingerprint(payloadBody);
    const idempotencyKey =
      lastOpRef.current && lastOpRef.current.fingerprint === fingerprint
        ? lastOpRef.current.key
        : createQuickCaptureIdempotencyKey();
    lastOpRef.current = { fingerprint, key: idempotencyKey };

    const activeOwnerId = session?.authenticated
      ? session.user?.id ?? currentUserId
      : currentUserId;
    const useDurableOutbox =
      trustStatus === "allowed" && Boolean(activeOwnerId);

    // When Pencatatan Offline is enabled & trusted, durably persist the outbox
    // record BEFORE the first network request so lost responses can never duplicate.
    let outboxRecordId: string | null = null;
    if (useDurableOutbox && activeOwnerId) {
      try {
        const rec = createOutboxRecord({
          ownerUserId: activeOwnerId,
          currencyBookId: selectedAccount.currency,
          type: activeType,
          sourceAccountId: selectedAccount.id,
          sourceAccountName: selectedAccount.name,
          destinationAccountId:
            activeType === "transfer" ? selectedDest?.id ?? null : null,
          destinationAccountName:
            activeType === "transfer" ? selectedDest?.name ?? null : null,
          categoryId:
            activeType === "transfer" ? null : selectedCategory?.id ?? null,
          categoryName:
            activeType === "transfer" ? null : selectedCategory?.name ?? null,
          amountMinor: parsedAmount,
          transactionDate: localDate,
          occurredAt: occurredAtIso,
          note: description.trim(),
          idempotencyKey,
        });
        await enqueueOutboxTransaction(rec);
        outboxRecordId = rec.client_transaction_id;
        notifyOfflineStateChanged("enqueued_online");

        // If browser hints offline, confirm local persistence honestly instead of waiting
        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          await refreshOfflineState();
          setErrorMsg(
            t("Tersimpan di perangkat. Menunggu sinkronisasi saat koneksi kembali.")
          );
          setAmountInput("");
          setDescription("");
          lastOpRef.current = null;
          return;
        }
      } catch {
        // Fall through to normal in-memory online submission if IDB fails
        outboxRecordId = null;
      }
    }

    submittingRef.current = true;
    setSubmitting(true);

    if (outboxRecordId && activeOwnerId) {
      await updateOutboxRecordForOwner(
        outboxRecordId,
        activeOwnerId,
        (cur) => ({
          ...cur,
          sync_status: "syncing",
          ever_submitted: true,
          last_attempt_at: Date.now(),
        })
      ).catch(() => {});
    }

    const controller = new AbortController();
    activeAbortRef.current = controller;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, QUICK_CAPTURE_TIMEOUT_MS);

    try {
      const res = await fetch("/api/quick-capture", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...payloadBody,
          idempotency_key: idempotencyKey,
          ...(activeOwnerId ? { expected_owner_id: activeOwnerId } : {}),
        }),
        signal: controller.signal,
      });

      if (res.status === 401) {
        if (outboxRecordId && activeOwnerId) {
          await updateOutboxRecordForOwner(
            outboxRecordId,
            activeOwnerId,
            (cur) => ({
              ...cur,
              sync_status: "auth_required",
              safe_error_code: "auth_required",
            })
          ).catch(() => {});
          await refreshOfflineState();
        }
        const target = `/quick-capture?type=${activeType}`;
        router.replace(`/login?next=${encodeURIComponent(target)}`);
        return;
      }

      const json = (await res.json().catch(() => ({}))) as {
        transaction?: { id: string };
        deduplicated?: boolean;
        code?: string;
        error?: string;
      };

      if (!mountedRef.current || activeAbortRef.current !== controller) return;

      if (!res.ok || !json.transaction?.id) {
        if (outboxRecordId && activeOwnerId) {
          await updateOutboxRecordForOwner(
            outboxRecordId,
            activeOwnerId,
            (cur) => ({
              ...cur,
              sync_status: res.status >= 500 ? "outcome_unknown" : "needs_review",
              safe_error_code: res.status >= 500 ? "server_unavailable" : "invalid_payload",
            })
          ).catch(() => {});
          await refreshOfflineState();
        }
        setErrorMsg(
          typeof json.error === "string" && json.error.trim().length > 0
            ? json.error
            : t("Gagal menyimpan draf. Silakan coba lagi.")
        );
        return;
      }

      if (outboxRecordId && activeOwnerId) {
        await deleteOutboxRecordForOwner(outboxRecordId, activeOwnerId).catch(
          () => {}
        );
        notifyOfflineStateChanged("synced");
        void refreshOfflineState();
      }

      setSavedDraft({
        id: json.transaction.id,
        type: activeType,
        amountMinor: parsedAmount,
        currency: selectedAccount.currency,
        accountName: selectedAccount.name,
        destAccountName: selectedDest?.name ?? null,
        categoryName: selectedCategory?.name ?? null,
        deduplicated: Boolean(json.deduplicated),
      });
      lastOpRef.current = null;
    } catch (err) {
      if (!mountedRef.current || activeAbortRef.current !== controller) return;
      const isAbort = err instanceof Error && err.name === "AbortError";
      if (outboxRecordId && activeOwnerId) {
        await updateOutboxRecordForOwner(
          outboxRecordId,
          activeOwnerId,
          (cur) => ({
            ...cur,
            sync_status: "outcome_unknown",
            safe_error_code: isAbort || timedOut ? "timeout" : "network_error",
          })
        ).catch(() => {});
        notifyOfflineStateChanged("outcome_unknown");
        await refreshOfflineState();
        setErrorMsg(
          t(
            "Koneksi terputus sebelum konfirmasi diterima. Catatan diamankan di antrean lokal untuk diperiksa dengan aman."
          )
        );
      } else if (typeof navigator !== "undefined" && navigator.onLine === false) {
        setErrorMsg(
          t("Koneksi internet diperlukan untuk menyimpan draf. Data Anda tetap aman di halaman ini.")
        );
      } else if (timedOut || isAbort) {
        setErrorMsg(
          t("Permintaan penyimpanan terlalu lama. Periksa koneksi Anda lalu coba kirim ulang dengan aman.")
        );
      } else {
        setErrorMsg(
          t("Koneksi gagal. Data Anda tetap tersimpan di formulir — silakan coba kirim ulang.")
        );
      }
    } finally {
      clearTimeout(timer);
      if (activeAbortRef.current === controller) {
        activeAbortRef.current = null;
      }
      submittingRef.current = false;
      if (mountedRef.current) {
        setSubmitting(false);
      }
    }
  };

  const activeAccount = eligibleAccounts.find((a) => a.id === accountId);
  const displayCurrency = activeAccount?.currency ?? currency;
  const currencyPrefix =
    displayCurrency === "USD" ? "$" : displayCurrency === "JPY" ? "¥" : "Rp";
  const manualType: QuickCaptureType | null =
    activeType && activeType !== "receipt" ? activeType : null;
  const activeMeta = manualType ? TYPE_META[manualType] : null;
  const headerTitle =
    activeType === "receipt"
      ? t("Scan Struk")
      : activeMeta
        ? t(activeMeta.label)
        : t("Catat Cepat");
  const needsMoreAccounts =
    manualType === "transfer"
      ? eligibleAccounts.length < 2
      : eligibleAccounts.length < 1;

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <a
        href="#quick-capture-main"
        className="sr-only focus-visible:not-sr-only focus-visible:fixed focus-visible:left-4 focus-visible:top-3 focus-visible:z-50 focus-visible:rounded-full focus-visible:bg-primary focus-visible:px-4 focus-visible:py-2 focus-visible:text-sm focus-visible:font-medium focus-visible:text-onprimary focus-visible:shadow-md"
      >
        {t("Lewati ke konten utama")}
      </a>

      <header
        className="sticky top-0 z-20 border-b pt-[env(safe-area-inset-top)] backdrop-blur-xl"
        style={{
          backgroundColor: "color-mix(in srgb, var(--background) 90%, transparent)",
          borderColor: "color-mix(in srgb, var(--card-border) 48%, transparent)",
        }}
      >
        <div className="mx-auto flex h-16 max-w-lg items-center justify-between gap-2 px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            {activeType && !savedDraft ? (
              <button
                type="button"
                onClick={backToMenu}
                aria-label={t("Kembali ke menu Catat Cepat")}
                className="round border"
              >
                <ArrowLeft size={18} aria-hidden="true" />
              </button>
            ) : (
              <BrandMark className="size-9 shrink-0 rounded-[12px]" />
            )}
            <span className="truncate text-base font-semibold tracking-tight">
              {headerTitle}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <OfflineStatusIndicator />
            <CompactThemeSwitch />
            <Link
              href="/"
              aria-label={t("Tutup Catat Cepat")}
              title={t("Kembali ke Ringkasan")}
              className="round bg-muted text-foreground"
            >
              <X size={19} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </header>

      <main
        id="quick-capture-main"
        tabIndex={-1}
        className="mx-auto w-full max-w-lg px-4 pb-[calc(32px+env(safe-area-inset-bottom))] pt-5"
      >
        {pendingTypeSwitch !== undefined && (
          <div
            data-testid="quick-capture-unsaved-guard"
            role="alertdialog"
            aria-label={t("Perubahan belum disimpan")}
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-muted/45 px-4 py-3 text-xs"
          >
            <span className="text-foreground">
              {t("Anda memiliki input yang belum disimpan. Beralih jenis transaksi?")}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={cancelTypeSwitch}
                className="quiet min-h-9 px-3 py-1 text-xs"
              >
                {t("Tetap di sini")}
              </button>
              <button
                type="button"
                onClick={confirmTypeSwitch}
                className="cta min-h-9 px-3 py-1 text-xs"
              >
                {t("Beralih")}
              </button>
            </div>
          </div>
        )}

        {savedDraft ? (
          <section
            data-testid="quick-capture-success"
            aria-live="polite"
            className="panel space-y-5 p-6"
          >
            <div className="flex items-start gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-full bg-[var(--income)]/15 text-[var(--income-text)]">
                <CheckCircle2 size={22} aria-hidden="true" />
              </span>
              <div className="min-w-0 space-y-1">
                <h1 className="text-xl font-semibold tracking-tight">
                  {t("Draf berhasil disimpan.")}
                </h1>
                <p className="text-sm text-secondary">
                  {t("Saldo belum berubah.")}
                </p>
              </div>
            </div>

            <div className="divide-y rounded-2xl border bg-muted/35 px-4 text-sm">
              <div className="flex items-center justify-between gap-2 py-3">
                <span className="text-secondary">{t("Status")}</span>
                <StatusChip status="draft" />
              </div>
              <div className="flex items-center justify-between gap-2 py-3">
                <span className="text-secondary">{t("Jenis")}</span>
                <span className="font-medium">
                  {t(TYPE_META[savedDraft.type].label)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 py-3">
                <span className="text-secondary">{t("Nominal")}</span>
                <span className="amount font-semibold">
                  {formatMoney(savedDraft.amountMinor, {
                    currency: savedDraft.currency,
                  })}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 py-3">
                <span className="text-secondary">
                  {savedDraft.type === "transfer" ? t("Akun asal") : t("Akun")}
                </span>
                <span className="truncate font-medium">
                  {savedDraft.accountName}
                </span>
              </div>
              {savedDraft.type === "transfer" && savedDraft.destAccountName && (
                <div className="flex items-center justify-between gap-2 py-3">
                  <span className="text-secondary">{t("Akun tujuan")}</span>
                  <span className="truncate font-medium">
                    {savedDraft.destAccountName}
                  </span>
                </div>
              )}
              {savedDraft.type !== "transfer" && savedDraft.categoryName && (
                <div className="flex items-center justify-between gap-2 py-3">
                  <span className="text-secondary">{t("Kategori")}</span>
                  <span className="truncate font-medium">
                    {savedDraft.categoryName}
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-col gap-2.5 pt-1">
              <button
                type="button"
                onClick={resetFormForNewEntry}
                className="cta min-h-12 w-full"
              >
                {t("Catat Lagi")}
              </button>
              <Link
                href="/transactions?view=drafts"
                className="quiet min-h-12 w-full justify-center text-sm font-medium"
              >
                {t("Tinjau Draf")}
              </Link>
            </div>
          </section>
        ) : !activeType ? (
          <section aria-labelledby="qc-menu-heading" className="space-y-4">
            <div className="px-1">
              <h1
                id="qc-menu-heading"
                className="text-2xl font-semibold tracking-tight"
              >
                {t("Catat Cepat")}
              </h1>
              <p className="mt-1 text-sm text-secondary">
                {t("Semua catatan cepat disimpan sebagai draf. Saldo belum berubah.")}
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
                    data-testid={`quick-capture-option-${typeKey}`}
                    onClick={() => selectType(typeKey)}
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

              <button
                type="button"
                data-testid="quick-capture-option-receipt"
                aria-disabled={!receiptEntitled}
                onClick={() => selectType("receipt")}
                className={`panel flex min-h-[72px] w-full items-center gap-4 px-5 py-4 text-left ${
                  receiptEntitled
                    ? "pressable hover:bg-muted/40"
                    : "cursor-not-allowed opacity-75"
                }`}
              >
                <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-muted text-secondary">
                  <Camera size={21} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1 text-base font-medium">
                  {t("Scan Struk")}
                </span>
                {receiptEntitled ? (
                  <ChevronRight
                    size={18}
                    className="shrink-0 text-secondary"
                    aria-hidden="true"
                  />
                ) : (
                  <Lock
                    size={17}
                    data-testid="quick-capture-receipt-lock"
                    className="shrink-0 text-secondary"
                    aria-hidden="true"
                  />
                )}
              </button>

              {receiptLockedNotice && !receiptEntitled && (
                <p
                  role="status"
                  data-testid="quick-capture-receipt-locked-notice"
                  className="rounded-2xl border bg-muted/40 px-4 py-3 text-sm text-secondary"
                >
                  {t("Fitur ini belum tersedia untuk akun Anda.")}
                </p>
              )}
            </div>
          </section>
        ) : activeType === "receipt" ? (
          !receiptEntitled ? (
            <section
              data-testid="quick-capture-receipt-locked-view"
              className="panel space-y-4 p-6 text-center"
            >
              <span className="mx-auto grid size-12 place-items-center rounded-full bg-muted text-secondary">
                <Lock size={22} aria-hidden="true" />
              </span>
              <div className="space-y-1">
                <h1 className="text-lg font-semibold tracking-tight">
                  {t("Scan Struk")}
                </h1>
                <p className="text-sm text-secondary">
                  {t("Fitur ini belum tersedia untuk akun Anda.")}
                </p>
              </div>
              <button
                type="button"
                onClick={backToMenu}
                className="quiet min-h-11 w-full justify-center text-sm font-medium"
              >
                {t("Kembali ke Catat Cepat")}
              </button>
            </section>
          ) : (
            <QuickCaptureReceiptFlow
              accounts={accounts}
              currency={currency}
              loadingMeta={loadingMeta}
              metaError={metaError}
              currentUserId={currentUserId}
              initialShareId={initialShareId}
              initialShareError={initialShareError}
              onReloadMeta={() => void loadMetadata()}
              onEntitlementRevoked={() => {
                setReceiptEntitled(false);
                setReceiptDirty(false);
              }}
              onDirtyChange={setReceiptDirty}
            />
          )
        ) : (
          <section aria-labelledby="qc-form-heading" className="space-y-4">
            <h1 id="qc-form-heading" className="sr-only">
              {manualType ? t(TYPE_META[manualType].label) : t("Catat Cepat")}
            </h1>

            {metaError && (
              <div className="space-y-2">
                <InlineFeedback kind="error">{metaError}</InlineFeedback>
                <button
                  type="button"
                  onClick={() => void loadMetadata()}
                  className="quiet min-h-11 w-full justify-center text-sm"
                >
                  {t("Muat Ulang")}
                </button>
              </div>
            )}

            {!loadingMeta && !metaError && needsMoreAccounts ? (
              <FeedbackPanel
                kind="empty"
                title={
                  activeType === "transfer"
                    ? t("Perlu minimal 2 akun aktif")
                    : t("Belum ada akun aktif")
                }
                description={
                  activeType === "transfer"
                    ? t("Tambahkan minimal dua akun aktif pada mata uang yang sama untuk membuat draf transfer.")
                    : t("Tambahkan akun terlebih dahulu sebelum mencatat draf.")
                }
                action={
                  <Link href="/accounts" className="cta min-h-11">
                    {t("Buka Akun")}
                  </Link>
                }
              />
            ) : (
              <form
                onSubmit={handleSubmit}
                noValidate
                className="panel space-y-4 p-5"
              >
                {errorMsg && (
                  <InlineFeedback kind="error">{errorMsg}</InlineFeedback>
                )}

                <label className="field" htmlFor="qc-amount">
                  <span>
                    {t("Nominal")} ({displayCurrency})
                  </span>
                  <div className="flex items-baseline gap-2 rounded-2xl border bg-muted/25 px-4 py-3 focus-within:border-primary">
                    <span
                      aria-hidden="true"
                      className="shrink-0 whitespace-nowrap text-xl font-medium text-secondary"
                    >
                      {manualType ? TYPE_META[manualType].prefixSign : ""}
                      {currencyPrefix}
                    </span>
                    <input
                      id="qc-amount"
                      type="text"
                      inputMode={displayCurrency === "USD" ? "decimal" : "numeric"}
                      placeholder={displayCurrency === "USD" ? "0.00" : "0"}
                      value={amountInput}
                      onChange={(e) => setAmountInput(e.target.value)}
                      autoComplete="off"
                      className="w-full min-w-0 bg-transparent text-3xl font-semibold tabular-nums text-foreground outline-none placeholder:text-secondary/50"
                    />
                  </div>
                </label>

                <label className="field" htmlFor="qc-account">
                  <span>
                    {activeType === "transfer" ? t("Akun asal") : t("Akun")}
                  </span>
                  <select
                    id="qc-account"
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

                {activeType === "transfer" ? (
                  <label className="field" htmlFor="qc-dest-account">
                    <span>{t("Akun tujuan")}</span>
                    <select
                      id="qc-dest-account"
                      value={destAccountId}
                      onChange={(e) => setDestAccountId(e.target.value)}
                      disabled={loadingMeta || destinationAccounts.length === 0}
                      className="control"
                    >
                      <option value="">{t("Pilih akun tujuan…")}</option>
                      {destinationAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <label className="field" htmlFor="qc-category">
                    <span>{t("Kategori")}</span>
                    <select
                      id="qc-category"
                      value={categoryId}
                      onChange={(e) => setCategoryId(e.target.value)}
                      disabled={loadingMeta || eligibleCategories.length === 0}
                      className="control"
                    >
                      <option value="">
                        {loadingMeta
                          ? t("Memuat data")
                          : eligibleCategories.length === 0
                            ? t("Belum ada kategori aktif")
                            : t("Pilih kategori…")}
                      </option>
                      {eligibleCategories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <label className="field" htmlFor="qc-date">
                    <span>{t("Tanggal")}</span>
                    <input
                      id="qc-date"
                      type="date"
                      value={localDate}
                      onChange={(e) => setLocalDate(e.target.value)}
                      className="control"
                    />
                  </label>
                  <label className="field" htmlFor="qc-time">
                    <span>{t("Waktu")} (WIB)</span>
                    <input
                      id="qc-time"
                      type="time"
                      value={localTime}
                      onChange={(e) => setLocalTime(e.target.value)}
                      className="control"
                    />
                  </label>
                </div>

                <label className="field" htmlFor="qc-description">
                  <span>
                    {t("Deskripsi")}{" "}
                    <span className="text-xs opacity-75">({t("Opsional")})</span>
                  </span>
                  <input
                    id="qc-description"
                    type="text"
                    maxLength={240}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder={
                      activeType === "transfer"
                        ? t("Contoh: Pindah dana ke tabungan")
                        : t("Contoh: Makan siang")
                    }
                    className="control"
                  />
                </label>

                <p className="text-xs text-secondary">
                  {t("Disimpan sebagai draf. Saldo belum berubah sampai diposting.")}
                </p>

                <button
                  type="submit"
                  disabled={submitting || loadingMeta}
                  className="cta min-h-12 w-full"
                >
                  {submitting ? t("Menyimpan…") : t("Simpan Draf")}
                </button>
              </form>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
