"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Camera,
  ImagePlus,
  Lock,
  PencilLine,
  X,
  Zap,
} from "lucide-react";
import type {
  Account,
  Category,
  ReceiptRetentionPolicy,
  TransactionType,
} from "@/domain/types";
import {
  localDateAndTimeToJakartaIso,
  resolveIngestedOccurredAt,
  toJakartaTimeInput,
  toLocalDate,
} from "@/domain/dates";
import { deriveAiConfigUiState } from "@/lib/ai/model-catalog";
import type { AiReceiptExtractionResult } from "@/lib/ai/schemas";
import { useApp } from "@/components/Providers";
import { PageHeader } from "@/components/ui/PageHeader";
import { FeedbackPanel, InlineFeedback } from "@/components/ui/Feedback";
import { resolveCategoryVisual } from "@/components/categories/category-icons";
import {
  formatCurrencyMinor,
  minorToInputString,
  parseAmountInputToMinor,
} from "@/components/ui/formatters";

type AddTab = "manual" | "receipt";

interface AiConfigSummary {
  configured: boolean;
  available: boolean;
  source: string;
  provider: string;
  provider_label: string;
  model: string | null;
  capabilities: {
    text: boolean;
    receipt_vision: boolean;
  };
}

export default function AddTransactionPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { currency, session, sessionLoading, t } = useApp();
  const aiReceiptEntitled =
    !sessionLoading && Boolean(session?.entitlements?.ai_receipt_scan);

  const initialTab: AddTab =
    searchParams.get("tab") === "receipt" ? "receipt" : "manual";

  const [tab, setTab] = useState<AddTab>(initialTab);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loadingMeta, setLoadingMeta] = useState(true);
  const [aiConfig, setAiConfig] = useState<AiConfigSummary | null>(null);

  // Manual form state
  const [txType, setTxType] = useState<TransactionType>("expense");
  const [amountInput, setAmountInput] = useState("");
  const [accountId, setAccountId] = useState("");
  const [destAccountId, setDestAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [localDate, setLocalDate] = useState("");
  const [localTime, setLocalTime] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [dupWarning, setDupWarning] = useState<string | null>(null);

  useEffect(() => {
    const now = new Date();
    setLocalDate((prev) => prev || toLocalDate(now));
    setLocalTime((prev) => prev || toJakartaTimeInput(now));
  }, []);

  // Receipt AI & Manual fallback state
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState<string | null>(null);
  const [receiptHint, setReceiptHint] = useState("");
  const [retention, setRetention] = useState<ReceiptRetentionPolicy>("keep");
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const [receiptWarning, setReceiptWarning] = useState<string | null>(null);
  const [receiptResult, setReceiptResult] = useState<{
    receiptId: string;
    draftTxId: string | null;
    extracted: AiReceiptExtractionResult;
    suggestedAccountId: string | null;
    suggestedCategoryId: string | null;
  } | null>(null);
  const [receiptAccountId, setReceiptAccountId] = useState("");
  const [receiptCategoryId, setReceiptCategoryId] = useState("");
  const [receiptAmountText, setReceiptAmountText] = useState("");
  const [receiptDate, setReceiptDate] = useState(() => toLocalDate(new Date()));
  const [receiptMerchant, setReceiptMerchant] = useState("");

  useEffect(() => {
    const paramTab = searchParams.get("tab");
    if (paramTab === "receipt") setTab("receipt");
    else setTab("manual");
  }, [searchParams]);

  useEffect(() => {
    Promise.all([
      fetch("/api/accounts?includeArchived=false", { cache: "no-store" }).then((r) =>
        r.json()
      ),
      fetch("/api/categories?includeArchived=false", { cache: "no-store" }).then((r) =>
        r.json()
      ),
      fetch("/api/ai/config", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ])
      .then(([accRes, catRes, aiRes]) => {
        const accs: Account[] = accRes.accounts ?? [];
        const cats: Category[] = catRes.categories ?? [];
        setAccounts(accs);
        setCategories(cats);
        if (aiRes?.config && aiRes?.entitled !== false) {
          setAiConfig(aiRes.config as AiConfigSummary);
        }
      })
      .finally(() => setLoadingMeta(false));
  }, []);

  const effectiveAi = useMemo<AiConfigSummary>(() => {
    if (aiConfig) return aiConfig;
    return {
      configured: Boolean(session?.ai_configured),
      available: Boolean(session?.ai_available),
      source: session?.ai_source ?? "none",
      provider: session?.ai_provider ?? "disabled",
      provider_label: session?.ai_provider_label ?? "Belum dikonfigurasi",
      model: session?.ai_model ?? null,
      capabilities: session?.ai_capabilities ?? { text: false, receipt_vision: false },
    };
  }, [aiConfig, session]);

  const bookAccounts = useMemo(
    () => accounts.filter((a) => a.currency === currency),
    [accounts, currency]
  );

  useEffect(() => {
    if (loadingMeta) return;
    const pool = bookAccounts;
    const lastAcc =
      typeof window !== "undefined"
        ? window.localStorage.getItem("mtp_last_account")
        : null;
    const validAccount = pool.find((a) => a.id === accountId);
    const defaultAcc =
      validAccount?.id ?? pool.find((a) => a.id === lastAcc)?.id ?? pool[0]?.id ?? "";
    if (defaultAcc !== accountId) {
      setAccountId(defaultAcc);
    }
    if (!pool.some((a) => a.id === destAccountId) || destAccountId === defaultAcc) {
      const other = pool.find((a) => a.id !== defaultAcc)?.id ?? "";
      setDestAccountId(other);
    }
    if (!pool.some((a) => a.id === receiptAccountId)) {
      setReceiptAccountId(defaultAcc);
    }
    const expCat = categories.find((c) => c.kind === "expense")?.id ?? "";
    if (!categoryId && expCat) setCategoryId(expCat);
    if (!receiptCategoryId && expCat) setReceiptCategoryId(expCat);
  }, [
    accountId,
    bookAccounts,
    categories,
    categoryId,
    destAccountId,
    loadingMeta,
    receiptAccountId,
    receiptCategoryId,
  ]);

  useEffect(() => {
    if (!receiptFile) {
      setReceiptPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(receiptFile);
    setReceiptPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [receiptFile]);

  const activeAccount = bookAccounts.find((a) => a.id === accountId);
  const activeCurrency = activeAccount?.currency ?? currency;

  const filteredCategories = useMemo(
    () =>
      categories.filter(
        (c) => c.kind === (txType === "income" ? "income" : "expense")
      ),
    [categories, txType]
  );

  useEffect(() => {
    if (txType === "income" || txType === "expense") {
      const stillValid = filteredCategories.some((c) => c.id === categoryId);
      if (!stillValid) {
        setCategoryId(filteredCategories[0]?.id ?? "");
      }
    }
  }, [txType, filteredCategories, categoryId]);

  const submitManual = async (status: "draft" | "posted") => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setDupWarning(null);

    const parsedAmt = parseAmountInputToMinor(amountInput, activeCurrency);
    if (!parsedAmt) {
      setErrorMsg(
        activeCurrency === "USD"
          ? "Masukkan jumlah positif dengan maksimal dua desimal (mis. 12.34)."
          : "Nominal tidak valid. Contoh: 45000 atau 45 ribu."
      );
      return;
    }
    if (!accountId) {
      setErrorMsg("Pilih akun terlebih dahulu.");
      return;
    }
    if (txType === "transfer" && (!destAccountId || destAccountId === accountId)) {
      setErrorMsg("Transfer wajib memilih akun tujuan yang berbeda.");
      return;
    }

    let occurredAtIso: string;
    try {
      occurredAtIso = localDateAndTimeToJakartaIso(localDate, localTime);
    } catch {
      setErrorMsg("Tanggal atau waktu transaksi tidak valid.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: txType,
          status,
          account_id: accountId,
          destination_account_id: txType === "transfer" ? destAccountId : null,
          category_id: txType === "transfer" ? null : categoryId || null,
          amount_minor: parsedAmt,
          currency: activeCurrency,
          local_date: localDate,
          occurred_at: occurredAtIso,
          description: description.trim(),
          input_source: "manual",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(
          typeof json.error === "string" ? json.error : "Gagal menyimpan transaksi."
        );
        return;
      }

      try {
        window.localStorage.setItem("mtp_last_account", accountId);
        if (categoryId) window.localStorage.setItem("mtp_last_category", categoryId);
      } catch {
        // ignore storage errors
      }
      if (json.possible_duplicate_warning) {
        setDupWarning(json.possible_duplicate_warning);
      }

      const moneyText = formatCurrencyMinor(parsedAmt, activeCurrency);
      setSuccessMsg(
        status === "draft"
          ? `Draft ${moneyText} disimpan untuk review.`
          : `Transaksi ${moneyText} berhasil diposting!`
      );
      setAmountInput("");
      setDescription("");
      const nextNow = new Date();
      setLocalDate(toLocalDate(nextNow));
      setLocalTime(toJakartaTimeInput(nextNow));
    } finally {
      setSubmitting(false);
    }
  };

  const handleUploadReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setReceiptWarning(null);
    if (!receiptFile) {
      setErrorMsg("Pilih foto struk atau PDF terlebih dahulu.");
      return;
    }
    setUploadingReceipt(true);
    try {
      const fd = new FormData();
      fd.append("file", receiptFile);
      fd.append("retention_policy", retention);
      fd.append("hint", receiptHint);
      fd.append("create_draft", "true");

      const res = await fetch("/api/receipts/upload", {
        method: "POST",
        body: fd,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json.error || "Gagal memproses struk.");
        return;
      }
      if (json.warning_code === "receipt_vision_unsupported") {
        setReceiptWarning(json.warning);
        return;
      }
      const ex: AiReceiptExtractionResult = json.extracted;
      setReceiptResult({
        receiptId: json.receipt.id,
        draftTxId: json.draft_transaction_id,
        extracted: ex,
        suggestedAccountId: json.suggested_account_id,
        suggestedCategoryId: json.suggested_category_id,
      });
      if (json.suggested_account_id) setReceiptAccountId(json.suggested_account_id);
      if (json.suggested_category_id)
        setReceiptCategoryId(json.suggested_category_id);
      setReceiptAmountText(
        ex.total_minor ? minorToInputString(ex.total_minor, currency) : ""
      );
      setReceiptDate(ex.occurred_date || toLocalDate(new Date()));
      setReceiptMerchant(ex.merchant || "");
    } finally {
      setUploadingReceipt(false);
    }
  };

  const confirmReceiptDraft = async () => {
    if (!receiptResult) return;
    setErrorMsg(null);
    const recAcc = accounts.find((a) => a.id === receiptAccountId);
    const recCurr = recAcc?.currency ?? currency;
    const amt = parseAmountInputToMinor(receiptAmountText, recCurr);
    if (!amt || !receiptAccountId) {
      setErrorMsg("Total struk dan akun pembayaran wajib diisi.");
      return;
    }
    setSubmitting(true);
    try {
      const normalizedMerchant = receiptMerchant.trim();
      const resolvedOccurredAt = resolveIngestedOccurredAt({
        localDate: receiptDate,
        extractedTime: receiptResult.extracted.occurred_time,
      });
      let res: Response;
      if (receiptResult.draftTxId) {
        res = await fetch(`/api/transactions/${receiptResult.draftTxId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: "posted",
            account_id: receiptAccountId,
            category_id: receiptCategoryId || null,
            amount_minor: amt,
            local_date: receiptDate,
            occurred_at: resolvedOccurredAt,
            merchant: normalizedMerchant || null,
          }),
        });
      } else {
        res = await fetch("/api/transactions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "expense",
            status: "posted",
            account_id: receiptAccountId,
            category_id: receiptCategoryId || null,
            amount_minor: amt,
            currency: recCurr,
            local_date: receiptDate,
            occurred_at: resolvedOccurredAt,
            merchant: normalizedMerchant || null,
            description: normalizedMerchant ? "" : "Transaksi dari struk",
            input_source: "receipt",
            receipt_id: receiptResult.receiptId,
          }),
        });
      }
      if (!res.ok) {
        setErrorMsg("Gagal mengonfirmasi struk.");
        return;
      }
      setSuccessMsg(
        `Struk dikonfirmasi & diposting (${formatCurrencyMinor(amt, recCurr)}).`
      );
      setReceiptResult(null);
      setReceiptFile(null);
      setReceiptHint("");
    } finally {
      setSubmitting(false);
    }
  };

  const submitManualReceiptFallback = async (status: "draft" | "posted") => {
    setErrorMsg(null);
    setSuccessMsg(null);
    const recAcc = accounts.find((a) => a.id === receiptAccountId);
    const recCurr = recAcc?.currency ?? currency;
    const amt = parseAmountInputToMinor(receiptAmountText, recCurr);
    if (!amt || !receiptAccountId) {
      setErrorMsg("Nominal struk dan akun pembayaran wajib diisi.");
      return;
    }
    setSubmitting(true);
    try {
      const normalizedMerchant = receiptMerchant.trim();
      const resolvedOccurredAt = resolveIngestedOccurredAt({
        localDate: receiptDate,
      });
      const res = await fetch("/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "expense",
          status,
          account_id: receiptAccountId,
          category_id: receiptCategoryId || null,
          amount_minor: amt,
          currency: recCurr,
          local_date: receiptDate,
          occurred_at: resolvedOccurredAt,
          merchant: normalizedMerchant || null,
          description: normalizedMerchant ? "" : "Transaksi dari struk",
          notes: receiptHint.trim(),
          input_source: "manual",
        }),
      });
      if (!res.ok) {
        setErrorMsg("Gagal menyimpan transaksi.");
        return;
      }
      const moneyText = formatCurrencyMinor(amt, recCurr);
      setSuccessMsg(
        status === "draft"
          ? `Draft ${moneyText} disimpan.`
          : `Transaksi ${moneyText} berhasil diposting!`
      );
      setReceiptAmountText("");
      setReceiptMerchant("");
      setReceiptHint("");
      setReceiptFile(null);
    } finally {
      setSubmitting(false);
    }
  };

  const switchTab = (next: AddTab) => {
    setTab(next);
    setErrorMsg(null);
    setSuccessMsg(null);
    setReceiptWarning(null);
    router.replace(next === "manual" ? "/add" : "/add?tab=receipt");
  };

  const isTransfer = txType === "transfer";
  const isExpense = txType === "expense";
  const currencyPrefix =
    activeCurrency === "USD" ? "$" : activeCurrency === "JPY" ? "¥" : "Rp";
  const amountPrefix = `${isTransfer ? "" : isExpense ? "-" : "+"}${currencyPrefix}`;

  const aiUiState = useMemo(
    () => deriveAiConfigUiState(effectiveAi),
    [effectiveAi]
  );
  const canUseReceiptVision = aiUiState.canUseReceiptVision;
  const isUnavailableConfiguredModel =
    aiUiState.isStaleModel || (effectiveAi.configured && !effectiveAi.available);
  const isNonVisionProvider = aiUiState.isAvailableTextOnly;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader
        title="Catat Transaksi"
        actions={
          <Link
            href="/quick-capture"
            className="quiet min-h-11 gap-1.5 px-3.5 text-sm font-medium"
          >
            <Zap size={16} aria-hidden="true" />
            <span>{t("Catat Cepat")}</span>
          </Link>
        }
      />

      {!loadingMeta && bookAccounts.length === 0 && (
        <FeedbackPanel
          kind="empty"
          title="Belum ada akun aktif"
          description={`Tambahkan akun ${currency} terlebih dahulu sebelum mencatat transaksi.`}
          action={
            <Link href="/accounts" className="cta">
              {t("Buka Akun")}
            </Link>
          }
        />
      )}

      {bookAccounts.length > 0 && (
        <div className="panel space-y-6 p-5 sm:p-7">
          <div className="segment" role="group" aria-label={t("Catat Transaksi")}>
            <button
              type="button"
              aria-pressed={tab === "manual"}
              onClick={() => switchTab("manual")}
              className="option"
            >
              <PencilLine size={17} aria-hidden="true" />
              <span>{t("Catat Manual")}</span>
            </button>
            <button
              type="button"
              aria-pressed={tab === "receipt"}
              onClick={() => switchTab("receipt")}
              className="option"
            >
              <Camera size={17} aria-hidden="true" />
              <span>{t("Upload Struk")}</span>
              {!sessionLoading && !aiReceiptEntitled && (
                <Lock size={14} className="shrink-0 text-secondary" aria-hidden="true" />
              )}
            </button>
          </div>

          {errorMsg && <InlineFeedback kind="error">{errorMsg}</InlineFeedback>}
          {receiptWarning && (
            <InlineFeedback kind="error">{receiptWarning}</InlineFeedback>
          )}
          {dupWarning && (
            <div className="flex items-start gap-2.5 rounded-2xl border p-4 text-sm text-[var(--warning)]">
              <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>Kemungkinan duplikat: {dupWarning}</span>
            </div>
          )}
          {successMsg && <InlineFeedback kind="success">{successMsg}</InlineFeedback>}

          {tab === "manual" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitManual("posted");
              }}
              className="space-y-6"
            >
              <div
                className="grid grid-cols-3 gap-2"
                role="group"
                aria-label={t("Jenis transaksi")}
              >
                {(
                  [
                    {
                      id: "expense",
                      label: "Pengeluaran",
                      icon: ArrowUpRight,
                      colorVar: "var(--expense-text)",
                      borderVar: "var(--expense)",
                    },
                    {
                      id: "income",
                      label: "Pemasukan",
                      icon: ArrowDownLeft,
                      colorVar: "var(--income-text)",
                      borderVar: "var(--income)",
                    },
                    {
                      id: "transfer",
                      label: "Transfer",
                      icon: ArrowLeftRight,
                      colorVar: "var(--primary)",
                      borderVar: "var(--primary)",
                    },
                  ] as const
                ).map((opt) => {
                  const Icon = opt.icon;
                  const active = txType === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setTxType(opt.id);
                        setErrorMsg(null);
                      }}
                      style={
                        active
                          ? { borderColor: opt.borderVar, color: opt.colorVar }
                          : undefined
                      }
                      className={`flex min-h-12 flex-col items-center justify-center gap-1 rounded-full border py-2 text-xs sm:text-sm ${
                        active ? "bg-active font-medium" : "text-secondary hover:bg-muted"
                      }`}
                    >
                      <Icon size={17} aria-hidden="true" />
                      <span>{t(opt.label)}</span>
                    </button>
                  );
                })}
              </div>

              <label className="field" htmlFor="manual-amount">
                <span>
                  {t("Nominal")} ({activeCurrency})
                </span>
                <span
                  className="flex min-w-0 items-baseline gap-2 border-b pb-3 text-[34px] font-bold tracking-tight sm:text-[42px]"
                  style={{
                    color: isTransfer
                      ? "var(--foreground)"
                      : isExpense
                        ? "var(--expense)"
                        : "var(--income)",
                  }}
                >
                  <span className="shrink-0 whitespace-nowrap">{amountPrefix}</span>
                  <input
                    id="manual-amount"
                    type="text"
                    inputMode={activeCurrency === "USD" ? "decimal" : "numeric"}
                    value={amountInput}
                    onChange={(e) => {
                      setAmountInput(e.target.value);
                      setErrorMsg(null);
                    }}
                    placeholder="0"
                    autoComplete="off"
                    maxLength={18}
                    className="min-w-0 w-full bg-transparent tabular-nums placeholder:text-current focus:outline-none"
                  />
                </span>
              </label>

              {!isTransfer && (
                <fieldset>
                  <legend className="mb-3 text-sm text-secondary">
                    {t("Kategori")}
                  </legend>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 sm:gap-3">
                    {filteredCategories.map((cat) => {
                      const visual = resolveCategoryVisual(
                        cat.icon,
                        cat.color,
                        cat.name
                      );
                      const Icon = visual.icon;
                      const active = categoryId === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          data-category-id={cat.id}
                          data-category-color={visual.color}
                          aria-pressed={active}
                          onClick={() => setCategoryId(cat.id)}
                          className={`flex min-w-0 flex-col items-center gap-2 rounded-badge border py-3 text-xs sm:text-sm ${
                            active
                              ? "border-primary bg-active font-medium text-primary"
                              : "text-secondary hover:bg-muted"
                          }`}
                        >
                          <Icon
                            size={23}
                            style={{ color: `var(--${visual.color})` }}
                            aria-hidden="true"
                          />
                          <span className="max-w-full break-words px-1">
                            {t(cat.name)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              )}

              {isTransfer ? (
                <div className="space-y-4">
                  {bookAccounts.length < 2 ? (
                    <div className="space-y-3 rounded-2xl border p-4">
                      <p className="text-sm text-secondary">
                        {t("Transfer memerlukan minimal dua akun aktif.")}
                      </p>
                      <Link href="/accounts" className="quiet text-sm">
                        {t("Buka Akun")}
                      </Link>
                    </div>
                  ) : (
                    <>
                      <div className="grid min-w-0 gap-3 sm:grid-cols-[1fr_auto_1fr] sm:items-end">
                        <label className="field" htmlFor="manual-account">
                          <span>{t("Akun asal")}</span>
                          <select
                            id="manual-account"
                            value={accountId}
                            disabled={loadingMeta}
                            onChange={(e) => setAccountId(e.target.value)}
                            className="control"
                          >
                            {bookAccounts.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <button
                          type="button"
                          aria-label={t("Tukar akun")}
                          title={t("Tukar akun")}
                          className="quiet mx-auto size-12 rotate-90 px-0 sm:rotate-0"
                          onClick={() => {
                            const prevSrc = accountId;
                            setAccountId(destAccountId);
                            setDestAccountId(prevSrc);
                          }}
                        >
                          <ArrowLeftRight size={20} aria-hidden="true" />
                        </button>
                        <label className="field" htmlFor="manual-dest-account">
                          <span>{t("Akun tujuan")}</span>
                          <select
                            id="manual-dest-account"
                            value={destAccountId}
                            onChange={(e) => setDestAccountId(e.target.value)}
                            className="control"
                          >
                            <option value="">{t("Pilih akun tujuan")}</option>
                            {bookAccounts
                              .filter((a) => a.id !== accountId)
                              .map((a) => (
                                <option key={a.id} value={a.id}>
                                  {a.name}
                                </option>
                              ))}
                          </select>
                        </label>
                      </div>
                      <p className="text-sm leading-5 text-secondary">
                        Saldo akun asal berkurang dan saldo akun tujuan bertambah. Saldo total, pemasukan, dan pengeluaran tidak berubah.
                      </p>
                    </>
                  )}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <label className="field" htmlFor="manual-date">
                      <span>{t("Tanggal")}</span>
                      <input
                        id="manual-date"
                        type="date"
                        value={localDate}
                        onChange={(e) => setLocalDate(e.target.value)}
                        className="control"
                      />
                    </label>
                    <label className="field" htmlFor="manual-time">
                      <span>{t("Waktu")}</span>
                      <input
                        id="manual-time"
                        type="time"
                        value={localTime}
                        onChange={(e) => setLocalTime(e.target.value)}
                        className="control tabular-nums"
                      />
                    </label>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <label className="field" htmlFor="manual-account">
                    <span>{t("Akun")}</span>
                    <select
                      id="manual-account"
                      value={accountId}
                      disabled={loadingMeta}
                      onChange={(e) => setAccountId(e.target.value)}
                      className="control"
                    >
                      {bookAccounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <label className="field" htmlFor="manual-date">
                      <span>{t("Tanggal")}</span>
                      <input
                        id="manual-date"
                        type="date"
                        value={localDate}
                        onChange={(e) => setLocalDate(e.target.value)}
                        className="control"
                      />
                    </label>
                    <label className="field" htmlFor="manual-time">
                      <span>{t("Waktu")}</span>
                      <input
                        id="manual-time"
                        type="time"
                        value={localTime}
                        onChange={(e) => setLocalTime(e.target.value)}
                        className="control tabular-nums"
                      />
                    </label>
                  </div>
                </div>
              )}

              <label className="field" htmlFor="manual-desc">
                <span>{t("Catatan")}</span>
                <input
                  id="manual-desc"
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Nama transaksi (opsional)"
                  className="control"
                />
              </label>

              <div className="sticky-action space-y-2 border-t pt-4">
                <button
                  type="submit"
                  disabled={submitting || (isTransfer && bookAccounts.length < 2)}
                  className="cta w-full"
                >
                  {submitting ? t("Menyimpan...") : t("Simpan Transaksi")}
                </button>
                <button
                  type="button"
                  disabled={submitting || (isTransfer && bookAccounts.length < 2)}
                  onClick={() => void submitManual("draft")}
                  className="quiet w-full text-xs"
                >
                  {t("Simpan Draft")}
                </button>
              </div>
            </form>
          )}

          {tab === "receipt" && (
            <div className="space-y-5">
              {!aiReceiptEntitled ? (
                <div
                  data-testid="add-receipt-locked"
                  className="rounded-badge border border-dashed bg-background p-6 text-center"
                >
                  <span className="mx-auto mb-3 grid size-12 place-items-center rounded-full bg-muted text-secondary">
                    <Lock size={22} aria-hidden="true" />
                  </span>
                  <p className="font-medium text-foreground">
                    {t("Upload Struk")}
                  </p>
                  <p className="mt-1 text-sm text-secondary">
                    {t("Fitur ini belum tersedia untuk akun Anda.")}
                  </p>
                  <button
                    type="button"
                    onClick={() => switchTab("manual")}
                    className="quiet mt-4 min-h-11 px-4 text-sm font-medium"
                  >
                    {t("Kembali ke Catat Manual")}
                  </button>
                </div>
              ) : !canUseReceiptVision ? (
                <div className="space-y-5">
                  <div className="rounded-badge border border-dashed bg-background p-5 text-center">
                    {receiptPreviewUrl ? (
                      <div className="mb-3">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={receiptPreviewUrl}
                          alt="Pratinjau struk"
                          className="mx-auto max-h-64 max-w-full rounded-xl object-contain"
                        />
                        <p className="mt-2 truncate text-xs text-secondary">
                          {receiptFile?.name}
                        </p>
                      </div>
                    ) : (
                      <Camera
                        size={30}
                        className="mx-auto mb-3 text-primary"
                        aria-hidden="true"
                      />
                    )}

                    <div className="flex flex-wrap justify-center gap-2">
                      <label className="quiet cursor-pointer focus-within:ring-2">
                        <ImagePlus size={17} aria-hidden="true" />
                        <span>{receiptFile ? "Ganti gambar" : "Pilih gambar"}</span>
                        <input
                          id="receipt-file"
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="sr-only"
                          onChange={(e) => setReceiptFile(e.target.files?.[0] ?? null)}
                        />
                      </label>
                      {receiptFile && (
                        <button
                          type="button"
                          className="quiet"
                          onClick={() => setReceiptFile(null)}
                        >
                          <X size={16} aria-hidden="true" />
                          <span>Hapus gambar</span>
                        </button>
                      )}
                    </div>

                    <div className="mt-4 flex items-start gap-2.5 rounded-2xl border p-3.5 text-left text-sm text-secondary">
                      <AlertCircle
                        size={17}
                        className="mt-0.5 shrink-0"
                        aria-hidden="true"
                      />
                      <div className="min-w-0 space-y-1.5">
                        <p className="font-medium text-foreground">
                          {isUnavailableConfiguredModel
                            ? "Model AI tersimpan tidak tersedia"
                            : isNonVisionProvider
                              ? `${effectiveAi.provider_label} tidak mendukung pembacaan gambar struk`
                              : t("OCR / AI belum tersedia")}
                        </p>
                        <p className="leading-5">
                          {isUnavailableConfiguredModel
                            ? `Model tersimpan (${effectiveAi.provider_label} · ${effectiveAi.model ?? "tidak dikenal"}) tidak lagi tersedia. Pilih dan simpan model yang didukung di Pengaturan, atau isi detail transaksi di bawah secara manual.`
                            : isNonVisionProvider
                              ? `Model aktif (${effectiveAi.provider_label} · ${effectiveAi.model}) hanya mendukung pemrosesan teks dan belum mendukung ekstraksi gambar struk langsung. Pilih deepseek-flash atau Gemini di Pengaturan, atau isi detail transaksi di bawah secara manual.`
                              : "Ekstraksi otomatis tidak aktif. Isi detail transaksi di bawah secara manual atau aktifkan AI Assist di Pengaturan."}
                        </p>
                        <div className="flex flex-wrap gap-3 pt-1 text-xs font-medium">
                          <Link href="/settings" className="text-primary hover:underline">
                            {t("Pengaturan")} AI Assist
                          </Link>
                          <button
                            type="button"
                            onClick={() => switchTab("manual")}
                            className="text-secondary hover:text-primary hover:underline"
                          >
                            {t("Catat Manual")}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="field">
                      <span>{t("Merchant")}</span>
                      <input
                        type="text"
                        value={receiptMerchant}
                        onChange={(e) => setReceiptMerchant(e.target.value)}
                        placeholder="Nama toko / merchant"
                        className="control"
                      />
                    </label>
                    <label className="field">
                      <span>
                        {t("Nominal")} ({currency})
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={receiptAmountText}
                        onChange={(e) => setReceiptAmountText(e.target.value)}
                        placeholder={currency === "USD" ? "12.34" : "45000"}
                        className="control font-bold tabular-nums"
                      />
                    </label>
                    <label className="field">
                      <span>{t("Akun")}</span>
                      <select
                        value={receiptAccountId}
                        onChange={(e) => setReceiptAccountId(e.target.value)}
                        className="control"
                      >
                        {bookAccounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span>{t("Kategori")}</span>
                      <select
                        value={receiptCategoryId}
                        onChange={(e) => setReceiptCategoryId(e.target.value)}
                        className="control"
                      >
                        <option value="">-- Pilih --</option>
                        {categories
                          .filter((c) => c.kind === "expense")
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {t(c.name)}
                            </option>
                          ))}
                      </select>
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      disabled={submitting || !bookAccounts.length}
                      onClick={() => submitManualReceiptFallback("draft")}
                      className="quiet"
                    >
                      {t("Simpan Draft")}
                    </button>
                    <button
                      type="button"
                      disabled={submitting || !bookAccounts.length}
                      onClick={() => submitManualReceiptFallback("posted")}
                      className="cta"
                    >
                      {t("Simpan Transaksi")}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <form onSubmit={handleUploadReceipt} className="space-y-4">
                    <label className="field" htmlFor="receipt-file">
                      <span>
                        {effectiveAi.provider === "deepseek"
                          ? "Foto Struk atau Bukti Bayar (JPEG, PNG, WebP maks 5MB · PDF memerlukan Gemini)"
                          : "Foto Struk atau Bukti Bayar (JPEG, PNG, WebP, PDF maks 5MB)"}
                      </span>
                      <input
                        id="receipt-file"
                        type="file"
                        accept={
                          effectiveAi.provider === "deepseek"
                            ? "image/jpeg,image/png,image/webp"
                            : "image/jpeg,image/png,image/webp,application/pdf"
                        }
                        onChange={(e) => setReceiptFile(e.target.files?.[0] ?? null)}
                        className="w-full text-xs file:mr-3 file:rounded-full file:border file:bg-muted file:px-4 file:py-2 file:font-medium file:text-foreground"
                      />
                    </label>

                    <label className="field" htmlFor="receipt-hint">
                      <span>Catatan Tambahan (opsional)</span>
                      <input
                        id="receipt-hint"
                        type="text"
                        value={receiptHint}
                        onChange={(e) => setReceiptHint(e.target.value)}
                        placeholder="Mis. Kopi Tuku pakai BCA"
                        className="control"
                      />
                    </label>

                    <fieldset className="space-y-2 text-sm">
                      <legend className="text-secondary">
                        Kebijakan Penyimpanan Gambar
                      </legend>
                      {(
                        [
                          { id: "keep", label: "Simpan file struk di storage privat" },
                          {
                            id: "delete_after_extraction",
                            label: "Hapus gambar segera setelah ekstraksi",
                          },
                          {
                            id: "delete_after_confirm",
                            label: "Hapus gambar setelah transaksi dikonfirmasi",
                          },
                        ] as const
                      ).map((p) => (
                        <label key={p.id} className="flex min-h-9 items-center gap-2">
                          <input
                            type="radio"
                            name="retention"
                            checked={retention === p.id}
                            onChange={() => setRetention(p.id)}
                          />
                          <span>{p.label}</span>
                        </label>
                      ))}
                    </fieldset>

                    <button
                      type="submit"
                      disabled={uploadingReceipt || !receiptFile}
                      className="cta w-full"
                    >
                      {uploadingReceipt
                        ? "Mengekstrak Struk..."
                        : "Ekstrak ke Draft"}
                    </button>
                  </form>

                  {receiptResult && (
                    <div className="space-y-4 border-t pt-5">
                      <div className="flex items-center justify-between">
                        <h2 className="text-base font-medium">
                          Review Hasil Ekstraksi Struk
                        </h2>
                        <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-[var(--warning)]">
                          Draft
                        </span>
                      </div>

                      {receiptResult.extracted.unresolved_fields.length > 0 && (
                        <div className="rounded-2xl border bg-muted p-3 text-xs text-[var(--warning)]">
                          Field belum terbaca (unresolved):{" "}
                          <span className="font-semibold">
                            {receiptResult.extracted.unresolved_fields.join(", ")}
                          </span>
                        </div>
                      )}

                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="field">
                          <span>{t("Merchant")}</span>
                          <input
                            type="text"
                            value={receiptMerchant}
                            onChange={(e) => setReceiptMerchant(e.target.value)}
                            placeholder="Tidak terbaca"
                            className="control"
                          />
                        </label>
                        <label className="field">
                          <span>Total ({currency})</span>
                          <input
                            type="text"
                            value={receiptAmountText}
                            onChange={(e) => setReceiptAmountText(e.target.value)}
                            placeholder="Wajib diisi"
                            className="control font-bold tabular-nums"
                          />
                        </label>
                        <label className="field">
                          <span>{t("Akun")}</span>
                          <select
                            value={receiptAccountId}
                            onChange={(e) => setReceiptAccountId(e.target.value)}
                            className="control"
                          >
                            {bookAccounts.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="field">
                          <span>{t("Kategori")}</span>
                          <select
                            value={receiptCategoryId}
                            onChange={(e) => setReceiptCategoryId(e.target.value)}
                            className="control"
                          >
                            <option value="">-- Pilih --</option>
                            {categories
                              .filter((c) => c.kind === "expense")
                              .map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                          </select>
                        </label>
                      </div>

                      <button
                        type="button"
                        disabled={submitting}
                        onClick={confirmReceiptDraft}
                        className="cta w-full"
                      >
                        {submitting
                          ? "Memposting..."
                          : "Konfirmasi & Posting Struk"}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
