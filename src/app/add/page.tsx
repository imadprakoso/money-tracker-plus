"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  Camera,
  ImagePlus,
  MessageSquareText,
  PenLine,
  Sparkles,
  X,
} from "lucide-react";
import type {
  Account,
  Category,
  ReceiptRetentionPolicy,
  TransactionType,
} from "@/domain/types";
import { toLocalDate } from "@/domain/dates";
import type {
  AiReceiptExtractionResult,
  AiTextParseResult,
} from "@/lib/ai/schemas";
import { useApp } from "@/components/Providers";
import { PageHeader } from "@/components/ui/PageHeader";
import { InlineFeedback, FeedbackPanel } from "@/components/ui/Feedback";
import {
  formatCurrencyMinor,
  minorToInputString,
  parseAmountInputToMinor,
} from "@/components/ui/formatters";

type AddTab = "manual" | "nlp" | "receipt";

export default function AddTransactionPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { currency, session, t } = useApp();
  const aiAvailable = Boolean(session?.ai_available);

  const initialTab: AddTab =
    searchParams.get("tab") === "receipt"
      ? "receipt"
      : searchParams.get("tab") === "nlp"
        ? "nlp"
        : "manual";

  const [tab, setTab] = useState<AddTab>(initialTab);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loadingMeta, setLoadingMeta] = useState(true);

  // Manual form state
  const [txType, setTxType] = useState<TransactionType>("expense");
  const [amountInput, setAmountInput] = useState("");
  const [accountId, setAccountId] = useState("");
  const [destAccountId, setDestAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [localDate, setLocalDate] = useState(() => toLocalDate(new Date()));
  const [description, setDescription] = useState("");
  const [merchant, setMerchant] = useState("");
  const [isRefund, setIsRefund] = useState(false);
  const [isExpected, setIsExpected] = useState(false);
  const [adjDirection, setAdjDirection] = useState<"credit" | "debit">("credit");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [dupWarning, setDupWarning] = useState<string | null>(null);

  // NLP state
  const [nlpText, setNlpText] = useState("");
  const [nlpParsing, setNlpParsing] = useState(false);
  const [nlpDraft, setNlpDraft] = useState<AiTextParseResult | null>(null);
  const [nlpDupWarn, setNlpDupWarn] = useState<string | null>(null);

  // Receipt AI & Manual fallback state
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState<string | null>(null);
  const [receiptHint, setReceiptHint] = useState("");
  const [retention, setRetention] = useState<ReceiptRetentionPolicy>("keep");
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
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
    else if (paramTab === "nlp") setTab("nlp");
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
    ])
      .then(([accRes, catRes]) => {
        const accs: Account[] = accRes.accounts ?? [];
        const cats: Category[] = catRes.categories ?? [];
        setAccounts(accs);
        setCategories(cats);
      })
      .finally(() => setLoadingMeta(false));
  }, []);

  const bookAccounts = useMemo(() => {
    const matching = accounts.filter((a) => a.currency === currency);
    return matching;
  }, [accounts, currency]);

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
    const expCat =
      categories.find((c) => c.kind === "expense")?.id ?? "";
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
          category_id:
            txType === "transfer" || txType === "adjustment"
              ? null
              : categoryId || null,
          amount_minor: parsedAmt,
          currency: activeCurrency,
          local_date: localDate,
          description: description.trim(),
          merchant: merchant.trim() || null,
          is_refund: isRefund,
          is_expected: isExpected,
          adjustment_direction: txType === "adjustment" ? adjDirection : null,
          input_source: "manual",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(
          typeof json.error === "string" ? json.error : "Gagal menyimpan."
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
      setMerchant("");
    } finally {
      setSubmitting(false);
    }
  };

  const handleParseNlp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setNlpParsing(true);
    try {
      const res = await fetch("/api/ai/parse-text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: nlpText }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json.error || "Gagal membaca teks.");
        return;
      }
      setNlpDraft(json.draft);
      setNlpDupWarn(
        json.duplicate_check?.duplicate ? json.duplicate_check.reason : null
      );
    } finally {
      setNlpParsing(false);
    }
  };

  const confirmNlpDraft = async (status: "draft" | "posted") => {
    if (!nlpDraft) return;
    setErrorMsg(null);
    if (!nlpDraft.amount_minor || !nlpDraft.account_id) {
      setErrorMsg("Lengkapi nominal dan akun terlebih dahulu sebelum menyimpan.");
      return;
    }
    const draftAcc = accounts.find((a) => a.id === nlpDraft.account_id);
    setSubmitting(true);
    try {
      const res = await fetch("/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: nlpDraft.type,
          status,
          account_id: nlpDraft.account_id,
          destination_account_id: nlpDraft.destination_account_id,
          category_id: nlpDraft.type === "transfer" ? null : nlpDraft.category_id,
          amount_minor: nlpDraft.amount_minor,
          currency: draftAcc?.currency ?? currency,
          local_date: nlpDraft.local_date || toLocalDate(new Date()),
          description: nlpDraft.description,
          merchant: nlpDraft.merchant,
          input_source: "nlp",
          ai_confidence: nlpDraft.field_confidence.amount ?? null,
          ai_field_confidence: nlpDraft.field_confidence,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(
          typeof json.error === "string" ? json.error : "Gagal menyimpan."
        );
        return;
      }
      setSuccessMsg(
        status === "draft"
          ? "Hasil NLP disimpan sebagai draft."
          : "Draft NLP dikonfirmasi dan diposting!"
      );
      setNlpDraft(null);
      setNlpText("");
    } finally {
      setSubmitting(false);
    }
  };

  const handleUploadReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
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
            merchant: receiptMerchant || null,
            description: receiptMerchant
              ? `Struk: ${receiptMerchant}`
              : "Struk Terkonfirmasi",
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
            merchant: receiptMerchant || null,
            description: receiptMerchant
              ? `Struk: ${receiptMerchant}`
              : "Struk Terkonfirmasi",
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
          merchant: receiptMerchant.trim() || null,
          description: receiptMerchant.trim()
            ? `Struk: ${receiptMerchant.trim()}`
            : "Transaksi dari struk",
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
    router.replace(next === "manual" ? "/add" : `/add?tab=${next}`);
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <PageHeader
        title="Catat Transaksi"
        subtitle={`Buku ${currency} · Asia/Jakarta (WIB)`}
      />

      <div className="segment" role="group" aria-label={t("Catat Transaksi")}>
        <button
          type="button"
          aria-pressed={tab === "manual"}
          onClick={() => switchTab("manual")}
          className="option"
        >
          <PenLine size={17} aria-hidden="true" />
          <span>{t("Manual")}</span>
        </button>
        <button
          type="button"
          aria-pressed={tab === "nlp"}
          onClick={() => switchTab("nlp")}
          className="option"
        >
          <MessageSquareText size={17} aria-hidden="true" />
          <span>{t("Teks AI")}</span>
        </button>
        <button
          type="button"
          aria-pressed={tab === "receipt"}
          onClick={() => switchTab("receipt")}
          className="option"
        >
          <Camera size={17} aria-hidden="true" />
          <span>{t("Upload Struk")}</span>
        </button>
      </div>

      {errorMsg && <InlineFeedback kind="error">{errorMsg}</InlineFeedback>}
      {dupWarning && (
        <div className="panel flex items-start gap-2.5 p-4 text-sm text-[var(--warning)]">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>Kemungkinan duplikat: {dupWarning}</span>
        </div>
      )}
      {successMsg && <InlineFeedback kind="success">{successMsg}</InlineFeedback>}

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

      {tab === "manual" && bookAccounts.length > 0 && (
        <section className="panel space-y-5 p-5 sm:p-7">
          <div
            className="segment grid-cols-4"
            role="group"
            aria-label={t("Jenis transaksi")}
          >
            {(
              [
                { id: "expense", label: "Pengeluaran" },
                { id: "income", label: "Pemasukan" },
                { id: "transfer", label: "Transfer" },
                { id: "adjustment", label: "Penyesuaian" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={txType === opt.id}
                onClick={() => setTxType(opt.id)}
                className="option"
              >
                {t(opt.label)}
              </button>
            ))}
          </div>

          <label className="field" htmlFor="manual-amount">
            <span>
              {t("Nominal")} ({activeCurrency})
            </span>
            <input
              id="manual-amount"
              type="text"
              inputMode="decimal"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              placeholder={
                activeCurrency === "USD" ? "Contoh: 12.34" : "Contoh: 45000 atau 45 ribu"
              }
              className="control text-lg font-bold tabular-nums"
            />
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="field" htmlFor="manual-account">
              <span>{txType === "transfer" ? t("Akun asal") : t("Akun")}</span>
              <select
                id="manual-account"
                value={accountId}
                disabled={loadingMeta}
                onChange={(e) => setAccountId(e.target.value)}
                className="control"
              >
                {bookAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.currency})
                  </option>
                ))}
              </select>
            </label>

            {txType === "transfer" ? (
              <div className="field">
                <div className="flex items-center justify-between">
                  <label htmlFor="manual-dest-account">{t("Akun tujuan")}</label>
                  {bookAccounts.length >= 2 && (
                    <button
                      type="button"
                      className="text-xs font-medium text-primary hover:underline"
                      onClick={() => {
                        const prevSrc = accountId;
                        setAccountId(destAccountId);
                        setDestAccountId(prevSrc);
                      }}
                    >
                      <ArrowLeftRight
                        size={12}
                        className="mr-1 inline"
                        aria-hidden="true"
                      />
                      {t("Tukar akun")}
                    </button>
                  )}
                </div>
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
                        {a.name} ({a.currency})
                      </option>
                    ))}
                </select>
              </div>
            ) : txType === "adjustment" ? (
              <label className="field" htmlFor="adj-dir">
                <span>Arah Penyesuaian</span>
                <select
                  id="adj-dir"
                  value={adjDirection}
                  onChange={(e) =>
                    setAdjDirection(e.target.value as "credit" | "debit")
                  }
                  className="control"
                >
                  <option value="credit">Tambah Saldo (+)</option>
                  <option value="debit">Kurangi Saldo (-)</option>
                </select>
              </label>
            ) : (
              <label className="field" htmlFor="manual-category">
                <span>{t("Kategori")}</span>
                <select
                  id="manual-category"
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="control"
                >
                  {filteredCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {t(c.name)}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          {txType === "transfer" && bookAccounts.length < 2 && (
            <InlineFeedback kind="error">
              Transfer memerlukan minimal dua akun aktif dalam mata uang yang sama.
            </InlineFeedback>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="field" htmlFor="manual-date">
              <span>{t("Tanggal")} (WIB)</span>
              <input
                id="manual-date"
                type="date"
                value={localDate}
                onChange={(e) => setLocalDate(e.target.value)}
                className="control"
              />
            </label>
            <label className="field" htmlFor="manual-desc">
              <span>{t("Catatan")} / Keterangan</span>
              <input
                id="manual-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Mis. Kopi pagi / Makan siang"
                className="control"
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-4 text-sm">
            <label className="inline-flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                className="size-4 accent-[var(--primary)]"
                checked={isRefund}
                onChange={(e) => setIsRefund(e.target.checked)}
              />
              <span>Ini Refund</span>
            </label>
            {txType === "income" && (
              <label className="inline-flex min-h-11 items-center gap-2">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--primary)]"
                  checked={isExpected}
                  onChange={(e) => setIsExpected(e.target.checked)}
                />
                <span>Pemasukan Ekspektasi (belum cair)</span>
              </label>
            )}
          </div>

          <div className="sticky-action grid grid-cols-2 gap-3 border-t">
            <button
              type="button"
              disabled={submitting}
              onClick={() => submitManual("draft")}
              className="quiet"
            >
              Simpan Draft
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => submitManual("posted")}
              className="cta"
            >
              {submitting ? "Menyimpan..." : "Catat & Posting"}
            </button>
          </div>
        </section>
      )}

      {tab === "nlp" && (
        <section className="panel space-y-5 p-5 sm:p-7">
          {!aiAvailable ? (
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-2xl border bg-muted p-4 text-sm text-secondary">
                <AlertCircle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-medium text-foreground">{t("AI belum diaktifkan")}</p>
                  <p className="mt-1 leading-6">
                    Input teks otomatis memerlukan penyedia AI yang dikonfigurasi di server. Gunakan input manual agar data Anda tetap akurat.
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="cta"
                onClick={() => switchTab("manual")}
              >
                {t("Catat Manual")}
              </button>
            </div>
          ) : (
            <>
              <form onSubmit={handleParseNlp} className="space-y-4">
                <label className="field" htmlFor="nlp-input">
                  <span>Ketik transaksi dalam bahasa sehari-hari</span>
                  <textarea
                    id="nlp-input"
                    rows={3}
                    value={nlpText}
                    onChange={(e) => setNlpText(e.target.value)}
                    placeholder='Contoh: "Makan siang 45 ribu pakai BCA hari ini"'
                    className="control h-auto py-3"
                  />
                </label>

                <div className="flex flex-wrap gap-2">
                  {[
                    "Makan siang 45 ribu pakai BCA hari ini",
                    "Gaji masuk 8 juta ke BCA tanggal 25",
                    "Transfer 500 ribu dari BCA ke GoPay",
                    "Beli bensin 150k cash kemarin",
                  ].map((ex) => (
                    <button
                      key={ex}
                      type="button"
                      onClick={() => setNlpText(ex)}
                      className="quiet px-3 py-1.5 text-xs"
                    >
                      {ex}
                    </button>
                  ))}
                </div>

                <button
                  type="submit"
                  disabled={nlpParsing || !nlpText.trim()}
                  className="cta w-full"
                >
                  <Sparkles size={17} aria-hidden="true" />
                  <span>{nlpParsing ? "Menganalisis..." : "Buat Preview Draft"}</span>
                </button>
              </form>

              {nlpDraft && (
                <div className="space-y-4 border-t pt-5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-medium">Review Draft AI</h2>
                    <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-[var(--warning)]">
                      Belum Diposting
                    </span>
                  </div>

                  {(nlpDraft.warnings.length > 0 || nlpDupWarn) && (
                    <div className="space-y-1 rounded-2xl border bg-muted p-3 text-xs text-[var(--warning)]">
                      {nlpDupWarn && (
                        <p className="font-medium">Duplikat terdeteksi: {nlpDupWarn}</p>
                      )}
                      {nlpDraft.warnings.map((w, i) => (
                        <p key={i}>• {w}</p>
                      ))}
                    </div>
                  )}

                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="field">
                      <span>{t("Jenis")}</span>
                      <select
                        value={nlpDraft.type}
                        onChange={(e) =>
                          setNlpDraft({
                            ...nlpDraft,
                            type: e.target.value as TransactionType,
                          })
                        }
                        className="control"
                      >
                        <option value="expense">Expense</option>
                        <option value="income">Income</option>
                        <option value="transfer">Transfer</option>
                      </select>
                    </label>
                    <label className="field">
                      <span>
                        Nominal (Conf:{" "}
                        {Math.round((nlpDraft.field_confidence.amount ?? 0) * 100)}%)
                      </span>
                      <input
                        type="number"
                        value={nlpDraft.amount_minor ?? ""}
                        onChange={(e) =>
                          setNlpDraft({
                            ...nlpDraft,
                            amount_minor: e.target.value
                              ? Number(e.target.value)
                              : null,
                          })
                        }
                        className="control font-semibold tabular-nums"
                      />
                    </label>
                    <label className="field">
                      <span>{t("Akun")}</span>
                      <select
                        value={nlpDraft.account_id ?? ""}
                        onChange={(e) =>
                          setNlpDraft({ ...nlpDraft, account_id: e.target.value })
                        }
                        className="control"
                      >
                        <option value="">-- Pilih Akun --</option>
                        {accounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    {nlpDraft.type === "transfer" ? (
                      <label className="field">
                        <span>{t("Akun tujuan")}</span>
                        <select
                          value={nlpDraft.destination_account_id ?? ""}
                          onChange={(e) =>
                            setNlpDraft({
                              ...nlpDraft,
                              destination_account_id: e.target.value,
                            })
                          }
                          className="control"
                        >
                          <option value="">-- Pilih Tujuan --</option>
                          {accounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : (
                      <label className="field">
                        <span>{t("Kategori")}</span>
                        <select
                          value={nlpDraft.category_id ?? ""}
                          onChange={(e) =>
                            setNlpDraft({ ...nlpDraft, category_id: e.target.value })
                          }
                          className="control"
                        >
                          <option value="">-- Pilih Kategori --</option>
                          {categories
                            .filter(
                              (c) =>
                                c.kind ===
                                (nlpDraft.type === "income" ? "income" : "expense")
                            )
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                        </select>
                      </label>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => confirmNlpDraft("draft")}
                      className="quiet"
                    >
                      Simpan Draft
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => confirmNlpDraft("posted")}
                      className="cta"
                    >
                      Konfirmasi &amp; Posting
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {tab === "receipt" && (
        <section className="panel space-y-5 p-5 sm:p-7">
          {!aiAvailable ? (
            <div className="space-y-5">
              <div
                className="rounded-badge border border-dashed bg-background p-5 text-center"
              >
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
                  <Camera size={30} className="mx-auto mb-3 text-primary" aria-hidden="true" />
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

                <div className="mt-4 flex items-start gap-2 rounded-2xl border p-3 text-left text-sm text-secondary">
                  <AlertCircle size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">
                      {t("OCR / AI belum tersedia")}
                    </p>
                    <p className="mt-1 leading-5">
                      Ekstraksi otomatis tidak aktif. Isi detail transaksi di bawah secara manual untuk menyimpannya ke buku kas Anda.
                    </p>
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
                  Simpan Draft
                </button>
                <button
                  type="button"
                  disabled={submitting || !bookAccounts.length}
                  onClick={() => submitManualReceiptFallback("posted")}
                  className="cta"
                >
                  Catat &amp; Posting
                </button>
              </div>
            </div>
          ) : (
            <>
              <form onSubmit={handleUploadReceipt} className="space-y-4">
                <label className="field" htmlFor="receipt-file">
                  <span>Foto Struk atau Bukti Bayar (JPEG, PNG, WebP, PDF maks 5MB)</span>
                  <input
                    id="receipt-file"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    capture="environment"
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
                  <legend className="text-secondary">Kebijakan Penyimpanan Gambar</legend>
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
                  {uploadingReceipt ? "Mengekstrak Struk..." : "Ekstrak ke Draft"}
                </button>
              </form>

              {receiptResult && (
                <div className="space-y-4 border-t pt-5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-medium">Review Hasil Ekstraksi Struk</h2>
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
                        {accounts.map((a) => (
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
                    {submitting ? "Memposting..." : "Konfirmasi & Posting Struk"}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
