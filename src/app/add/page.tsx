"use client";

import React, { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Camera,
  Info,
  MessageSquareText,
  PenLine,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Wallet,
} from "lucide-react";
import type { Account, Category, ReceiptRetentionPolicy, TransactionType } from "@/domain/types";
import { formatMoney, parseIdrAmount } from "@/domain/money";
import { toLocalDate } from "@/domain/dates";
import type { AiReceiptExtractionResult, AiTextParseResult } from "@/lib/ai/schemas";
import { PageHeader } from "@/components/ui/PageHeader";
import { InlineFeedback } from "@/components/ui/InlineFeedback";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { getAccountTypeLabel } from "@/components/ui/formatters";

type AddTab = "manual" | "nlp" | "receipt";

export default function AddTransactionPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const initialTab =
    searchParams.get("tab") === "receipt"
      ? "receipt"
      : searchParams.get("tab") === "nlp"
        ? "nlp"
        : "manual";

  const [tab, setTab] = useState<AddTab>(initialTab);
  const [aiAvailable, setAiAvailable] = useState<boolean | null>(null);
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
  const [fieldErrors, setFieldErrors] = useState<{
    amount?: string;
    account?: string;
    destAccount?: string;
  }>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [dupWarning, setDupWarning] = useState<string | null>(null);

  // NLP state
  const [nlpText, setNlpText] = useState("");
  const [nlpParsing, setNlpParsing] = useState(false);
  const [nlpDraft, setNlpDraft] = useState<AiTextParseResult | null>(null);
  const [nlpDupWarn, setNlpDupWarn] = useState<string | null>(null);

  // Receipt state
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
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
      fetch("/api/auth/session").then((r) => r.json()).catch(() => ({})),
      fetch("/api/accounts?includeArchived=false").then((r) => r.json()),
      fetch("/api/categories?includeArchived=false").then((r) => r.json()),
    ])
      .then(([sessRes, accRes, catRes]) => {
        setAiAvailable(Boolean(sessRes?.ai_available));
        const accs: Account[] = accRes.accounts ?? [];
        const cats: Category[] = catRes.categories ?? [];
        setAccounts(accs);
        setCategories(cats);

        const lastAcc = window.localStorage.getItem("mtp_last_account");
        const lastCat = window.localStorage.getItem("mtp_last_category");
        const defaultAcc = accs.find((a) => a.id === lastAcc)?.id ?? accs[0]?.id ?? "";
        setAccountId(defaultAcc);
        if (accs.length > 1) {
          setDestAccountId(accs.find((a) => a.id !== defaultAcc)?.id ?? accs[1].id);
        }
        const expCat =
          cats.find((c) => c.id === lastCat && c.kind === "expense")?.id ??
          cats.find((c) => c.kind === "expense")?.id ??
          "";
        setCategoryId(expCat);
        setReceiptAccountId(defaultAcc);
        setReceiptCategoryId(expCat);
      })
      .finally(() => setLoadingMeta(false));
  }, []);

  const isDirty = Boolean(
    amountInput.trim() || description.trim() || merchant.trim() || nlpText.trim() || receiptFile
  );

  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isDirty]);

  const filteredCategories = categories.filter(
    (c) => c.kind === (txType === "income" ? "income" : "expense")
  );

  useEffect(() => {
    if (txType === "income" || txType === "expense") {
      const stillValid = filteredCategories.some((c) => c.id === categoryId);
      if (!stillValid) {
        setCategoryId(filteredCategories[0]?.id ?? "");
      }
    }
  }, [txType, filteredCategories, categoryId]);

  useEffect(() => {
    if (txType === "transfer" && accountId && destAccountId === accountId) {
      const alternative = accounts.find((a) => a.id !== accountId)?.id ?? "";
      setDestAccountId(alternative);
    }
  }, [txType, accountId, destAccountId, accounts]);

  const submitManual = async (status: "draft" | "posted") => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setDupWarning(null);
    const nextFieldErrors: typeof fieldErrors = {};

    const parsedAmt = parseIdrAmount(amountInput);
    if (!parsedAmt) {
      nextFieldErrors.amount = "Masukkan nominal bulat lebih dari 0, mis. 45000 atau 45 ribu.";
    }
    if (!accountId) {
      nextFieldErrors.account = "Pilih akun terlebih dahulu.";
    }
    if (txType === "transfer" && (!destAccountId || destAccountId === accountId)) {
      nextFieldErrors.destAccount = "Pilih akun tujuan yang berbeda dari akun sumber.";
    }

    setFieldErrors(nextFieldErrors);
    if (Object.keys(nextFieldErrors).length > 0 || !parsedAmt) {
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
            txType === "transfer" || txType === "adjustment" ? null : categoryId || null,
          amount_minor: parsedAmt,
          local_date: localDate,
          description: description.trim(),
          merchant: merchant.trim() || null,
          is_refund: txType === "transfer" || txType === "adjustment" ? false : isRefund,
          is_expected: txType === "income" ? isExpected : false,
          adjustment_direction: txType === "adjustment" ? adjDirection : null,
          input_source: "manual",
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(typeof json.error === "string" ? json.error : "Gagal menyimpan transaksi.");
        return;
      }

      window.localStorage.setItem("mtp_last_account", accountId);
      if (categoryId) window.localStorage.setItem("mtp_last_category", categoryId);
      if (json.possible_duplicate_warning) {
        setDupWarning(json.possible_duplicate_warning);
      }

      setSuccessMsg(
        status === "draft"
          ? `Draft ${formatMoney(parsedAmt)} disimpan untuk review.`
          : `Transaksi ${formatMoney(parsedAmt)} berhasil dicatat!`
      );
      setAmountInput("");
      setDescription("");
      setMerchant("");
      setFieldErrors({});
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
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error || "Gagal membaca teks transaksi.");
        return;
      }
      setNlpDraft(json.draft);
      setNlpDupWarn(json.duplicate_check?.duplicate ? json.duplicate_check.reason : null);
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
          local_date: nlpDraft.local_date || toLocalDate(new Date()),
          description: nlpDraft.description,
          merchant: nlpDraft.merchant,
          input_source: "nlp",
          ai_confidence: nlpDraft.field_confidence.amount ?? null,
          ai_field_confidence: nlpDraft.field_confidence,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(typeof json.error === "string" ? json.error : "Gagal menyimpan.");
        return;
      }
      setSuccessMsg(
        status === "draft"
          ? "Hasil draf kalimat disimpan sebagai draft."
          : "Draft berhasil dikonfirmasi dan dicatat!"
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
      const json = await res.json();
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
      if (json.suggested_category_id) setReceiptCategoryId(json.suggested_category_id);
      setReceiptAmountText(ex.total_minor ? String(ex.total_minor) : "");
      setReceiptDate(ex.occurred_date || toLocalDate(new Date()));
      setReceiptMerchant(ex.merchant || "");
    } finally {
      setUploadingReceipt(false);
    }
  };

  const confirmReceiptDraft = async () => {
    if (!receiptResult) return;
    setErrorMsg(null);
    const amt = parseIdrAmount(receiptAmountText);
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
            description: receiptMerchant ? `Struk: ${receiptMerchant}` : "Struk Terkonfirmasi",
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
            local_date: receiptDate,
            merchant: receiptMerchant || null,
            description: receiptMerchant ? `Struk: ${receiptMerchant}` : "Struk Terkonfirmasi",
            input_source: "receipt",
            receipt_id: receiptResult.receiptId,
          }),
        });
      }
      if (!res.ok) {
        setErrorMsg("Gagal mengonfirmasi struk.");
        return;
      }
      setSuccessMsg(`Struk dikonfirmasi & dicatat (${formatMoney(amt)}).`);
      setReceiptResult(null);
      setReceiptFile(null);
      setReceiptHint("");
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
    <div className="max-w-2xl mx-auto space-y-5">
      <PageHeader
        title="Catat Transaksi"
        description="Input cepat transaksi baru. Kamu bisa menyimpannya sebagai draft atau langsung mencatat ke saldo."
      />

      {/* Mode Switcher */}
      <div role="tablist" aria-label="Metode pencatatan" className="segment">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "manual"}
          onClick={() => switchTab("manual")}
          className="option touch-target"
        >
          <PenLine className="w-4 h-4" aria-hidden="true" />
          <span>Manual</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "nlp"}
          onClick={() => switchTab("nlp")}
          className="option touch-target"
        >
          <MessageSquareText className="w-4 h-4" aria-hidden="true" />
          <span>Kalimat</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "receipt"}
          onClick={() => switchTab("receipt")}
          className="option touch-target"
        >
          <Camera className="w-4 h-4" aria-hidden="true" />
          <span>Upload Struk</span>
        </button>
      </div>

      {errorMsg && (
        <InlineFeedback variant="error" message={errorMsg} onDismiss={() => setErrorMsg(null)} />
      )}
      {dupWarning && (
        <InlineFeedback
          variant="warning"
          message={`Kemungkinan transaksi duplikat: ${dupWarning}`}
          onDismiss={() => setDupWarning(null)}
        />
      )}
      {successMsg && (
        <InlineFeedback
          variant="success"
          message={successMsg}
          onDismiss={() => setSuccessMsg(null)}
        />
      )}

      {/* TAB 1: MANUAL ENTRY */}
      {tab === "manual" && (
        <div className="space-y-4">
          <div className="panel p-5 sm:p-7 space-y-5">
            {!loadingMeta && accounts.length === 0 ? (
              <EmptyState
                icon={<Wallet className="w-5 h-5" aria-hidden="true" />}
                title="Belum ada akun untuk mencatat transaksi"
                description="Buat minimal satu akun (misalnya rekening bank atau uang tunai) sebelum mencatat transaksi."
                actionLabel="Buat Akun Sekarang"
                actionHref="/accounts"
              />
            ) : (
              <>
                <div className="space-y-2">
                  <span className="block text-xs font-medium text-mutedForeground">
                    Jenis Transaksi
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" role="group" aria-label="Jenis transaksi">
                    {(
                      [
                        { id: "expense", label: "Pengeluaran", icon: ArrowUpRight },
                        { id: "income", label: "Pemasukan", icon: ArrowDownLeft },
                        { id: "transfer", label: "Transfer", icon: ArrowLeftRight },
                        { id: "adjustment", label: "Penyesuaian", icon: SlidersHorizontal },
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
                            setFieldErrors({});
                          }}
                          className={`quiet px-2.5 py-2.5 text-xs touch-target ${
                            active
                              ? opt.id === "expense"
                                ? "border-red-500 text-expense bg-red-50/70 dark:bg-red-950/30 font-semibold"
                                : opt.id === "income"
                                  ? "border-emerald-600 text-income bg-emerald-50/70 dark:bg-emerald-950/30 font-semibold"
                                  : "border-primary bg-active text-foreground font-semibold"
                              : ""
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <CurrencyInput
                  id="manual-amount"
                  label="Nominal (IDR)"
                  value={amountInput}
                  onChange={(val) => {
                    setAmountInput(val);
                    if (fieldErrors.amount) setFieldErrors({ ...fieldErrors, amount: undefined });
                  }}
                  placeholder="45000 atau 45 ribu"
                  hint='Kamu bisa mengetik angka langsung atau singkatan seperti "45 ribu" / "150k".'
                  error={fieldErrors.amount}
                  large
                />

                {txType !== "transfer" && txType !== "adjustment" && (
                  <fieldset className="space-y-2.5">
                    <legend className="text-xs font-medium text-mutedForeground">Kategori</legend>
                    <div className="grid grid-cols-2 min-[380px]:grid-cols-3 sm:grid-cols-4 gap-2">
                      {filteredCategories.map((c) => {
                        const selected = categoryId === c.id;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => setCategoryId(c.id)}
                            className={`flex flex-col items-center justify-center gap-1.5 rounded-badge border px-2 py-3 text-xs text-center touch-target transition-colors ${
                              selected
                                ? "border-primary bg-active text-foreground font-semibold"
                                : "border-cardBorder bg-card text-mutedForeground hover:bg-muted hover:text-foreground"
                            }`}
                          >
                            <span
                              className="grid size-8 place-items-center rounded-full"
                              style={{
                                color: c.color || "var(--primary)",
                                backgroundColor: "color-mix(in srgb, currentColor 12%, var(--card))",
                              }}
                            >
                              <Tag className="w-4 h-4" aria-hidden="true" />
                            </span>
                            <span className="truncate max-w-full px-1">{c.name}</span>
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        aria-pressed={categoryId === ""}
                        onClick={() => setCategoryId("")}
                        className={`flex flex-col items-center justify-center gap-1.5 rounded-badge border px-2 py-3 text-xs text-center touch-target transition-colors ${
                          categoryId === ""
                            ? "border-primary bg-active text-foreground font-semibold"
                            : "border-cardBorder bg-card text-mutedForeground hover:bg-muted hover:text-foreground"
                        }`}
                      >
                        <span className="grid size-8 place-items-center rounded-full bg-muted text-mutedForeground">
                          <Tag className="w-4 h-4" aria-hidden="true" />
                        </span>
                        <span className="truncate max-w-full px-1">Tanpa Kategori</span>
                      </button>
                    </div>
                  </fieldset>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1.5">
                    <label htmlFor="manual-account" className="block text-xs font-medium text-mutedForeground">
                      {txType === "transfer" ? "Dari Akun" : "Akun"}
                    </label>
                    <select
                      id="manual-account"
                      value={accountId}
                      disabled={loadingMeta}
                      onChange={(e) => {
                        setAccountId(e.target.value);
                        if (fieldErrors.account) setFieldErrors({ ...fieldErrors, account: undefined });
                      }}
                      className="control touch-target"
                    >
                      <option value="">-- Pilih Akun --</option>
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ({getAccountTypeLabel(a.type)})
                        </option>
                      ))}
                    </select>
                    {fieldErrors.account && (
                      <p role="alert" className="text-xs text-expense">
                        {fieldErrors.account}
                      </p>
                    )}
                  </div>

                  {txType === "transfer" ? (
                    <div className="space-y-1.5">
                      <label htmlFor="manual-dest-account" className="block text-xs font-medium text-mutedForeground">
                        Ke Akun Tujuan
                      </label>
                      <select
                        id="manual-dest-account"
                        value={destAccountId}
                        onChange={(e) => {
                          setDestAccountId(e.target.value);
                          if (fieldErrors.destAccount) {
                            setFieldErrors({ ...fieldErrors, destAccount: undefined });
                          }
                        }}
                        className="control touch-target"
                      >
                        <option value="">-- Pilih Akun Tujuan --</option>
                        {accounts
                          .filter((a) => a.id !== accountId)
                          .map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name} ({getAccountTypeLabel(a.type)})
                            </option>
                          ))}
                      </select>
                      {fieldErrors.destAccount && (
                        <p role="alert" className="text-xs text-expense">
                          {fieldErrors.destAccount}
                        </p>
                      )}
                    </div>
                  ) : txType === "adjustment" ? (
                    <div className="space-y-1.5">
                      <label htmlFor="adj-dir" className="block text-xs font-medium text-mutedForeground">
                        Arah Penyesuaian
                      </label>
                      <select
                        id="adj-dir"
                        value={adjDirection}
                        onChange={(e) => setAdjDirection(e.target.value as "credit" | "debit")}
                        className="control touch-target"
                      >
                        <option value="credit">Tambah Saldo (+)</option>
                        <option value="debit">Kurangi Saldo (-)</option>
                      </select>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <label htmlFor="manual-date" className="block text-xs font-medium text-mutedForeground">
                        Tanggal (WIB)
                      </label>
                      <input
                        id="manual-date"
                        type="date"
                        value={localDate}
                        onChange={(e) => setLocalDate(e.target.value)}
                        className="control touch-target"
                      />
                    </div>
                  )}
                </div>

                {(txType === "transfer" || txType === "adjustment") && (
                  <div className="space-y-1.5">
                    <label htmlFor="manual-date" className="block text-xs font-medium text-mutedForeground">
                      Tanggal (WIB)
                    </label>
                    <input
                      id="manual-date"
                      type="date"
                      value={localDate}
                      onChange={(e) => setLocalDate(e.target.value)}
                      className="control touch-target"
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1.5">
                    <label htmlFor="manual-desc" className="block text-xs font-medium text-mutedForeground">
                      Keterangan
                    </label>
                    <input
                      id="manual-desc"
                      type="text"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Mis. Makan siang / Kopi"
                      className="control touch-target"
                    />
                  </div>

                  {txType !== "transfer" && txType !== "adjustment" && (
                    <div className="space-y-1.5">
                      <label htmlFor="manual-merchant" className="block text-xs font-medium text-mutedForeground">
                        Toko / Penerima (opsional)
                      </label>
                      <input
                        id="manual-merchant"
                        type="text"
                        value={merchant}
                        onChange={(e) => setMerchant(e.target.value)}
                        placeholder="Mis. Indomaret / Tokopedia"
                        className="control touch-target"
                      />
                    </div>
                  )}
                </div>

                {txType !== "transfer" && txType !== "adjustment" && (
                  <div className="flex flex-wrap gap-4 text-xs">
                    <label className="inline-flex items-center gap-2 min-h-[44px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isRefund}
                        onChange={(e) => setIsRefund(e.target.checked)}
                        className="w-4 h-4 rounded"
                      />
                      <span>Tandai sebagai Refund</span>
                    </label>
                    {txType === "income" && (
                      <label className="inline-flex items-center gap-2 min-h-[44px] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isExpected}
                          onChange={(e) => setIsExpected(e.target.checked)}
                          className="w-4 h-4 rounded"
                        />
                        <span>Pemasukan Ekspektasi (belum cair ke saldo)</span>
                      </label>
                    )}
                  </div>
                )}

                <p className="text-[11px] text-mutedForeground flex items-start gap-1.5 pt-2 border-t border-cardBorder/60">
                  <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                  <span>
                    <strong>Simpan Draft</strong> tidak mengubah saldo sebelum kamu tinjau nanti;{" "}
                    <strong>Catat Sekarang</strong> langsung memperbarui saldo.
                  </span>
                </p>
              </>
            )}
          </div>

          {!(!loadingMeta && accounts.length === 0) && (
            <div className="sticky-action px-1">
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => submitManual("draft")}
                  className="quiet py-3 touch-target disabled:opacity-60"
                >
                  Simpan Draft
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => submitManual("posted")}
                  className="cta py-3 touch-target disabled:opacity-60"
                >
                  {submitting ? "Menyimpan..." : "Catat Sekarang"}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: NATURAL LANGUAGE INPUT */}
      {tab === "nlp" && (
        <div className="panel p-5 sm:p-7 space-y-4">
          {aiAvailable === false && (
            <div className="space-y-3">
              <InlineFeedback
                variant="info"
                message="AI belum diaktifkan. Pembacaan transaksi dari kalimat otomatis tidak tersedia saat ini; gunakan Input Manual untuk mencatat transaksi."
              />
              <button
                type="button"
                onClick={() => switchTab("manual")}
                className="cta text-xs px-4 py-2.5 touch-target"
              >
                Kembali ke Input Manual
              </button>
            </div>
          )}

          <form onSubmit={handleParseNlp} className="space-y-3.5">
            <div className="space-y-1.5">
              <label htmlFor="nlp-input" className="block text-xs font-medium text-mutedForeground">
                Ketik transaksi dalam bahasa sehari-hari
              </label>
              <textarea
                id="nlp-input"
                rows={3}
                value={nlpText}
                disabled={aiAvailable === false}
                onChange={(e) => setNlpText(e.target.value)}
                placeholder='Contoh: "Makan siang 45 ribu pakai BCA hari ini"'
                className="control min-h-[96px] py-3 disabled:opacity-60"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[
                "Makan siang 45 ribu pakai BCA hari ini",
                "Gaji masuk 8 juta ke BCA tanggal 25",
                "Transfer 500 ribu dari BCA ke GoPay",
                "Beli bensin 150k cash kemarin",
              ].map((ex) => (
                <button
                  key={ex}
                  type="button"
                  disabled={aiAvailable === false}
                  onClick={() => setNlpText(ex)}
                  className="text-xs px-3 py-1.5 rounded-full bg-muted text-mutedForeground hover:text-foreground touch-target disabled:opacity-50"
                >
                  {ex}
                </button>
              ))}
            </div>

            <button
              type="submit"
              disabled={aiAvailable === false || nlpParsing || !nlpText.trim()}
              className="cta w-full py-3 touch-target disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4" aria-hidden="true" />
              <span>{nlpParsing ? "Menganalisis..." : "Buat Preview Draft"}</span>
            </button>
          </form>

          {nlpDraft && (
            <div className="pt-4 border-t border-cardBorder/60 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">Tinjau Draft</h2>
                <StatusBadge tone="draft" label="Draft" />
              </div>

              {(nlpDraft.warnings.length > 0 || nlpDupWarn) && (
                <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 text-xs space-y-1">
                  {nlpDupWarn && (
                    <div className="font-semibold flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> Duplikat terdeteksi:{" "}
                      {nlpDupWarn}
                    </div>
                  )}
                  {nlpDraft.warnings.map((w, i) => (
                    <div key={i}>• {w}</div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="space-y-1">
                  <label htmlFor="nlp-type" className="block text-mutedForeground font-medium">
                    Jenis
                  </label>
                  <select
                    id="nlp-type"
                    value={nlpDraft.type}
                    onChange={(e) =>
                      setNlpDraft({ ...nlpDraft, type: e.target.value as TransactionType })
                    }
                    className="control touch-target"
                  >
                    <option value="expense">Pengeluaran</option>
                    <option value="income">Pemasukan</option>
                    <option value="transfer">Transfer</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="nlp-amount" className="block text-mutedForeground font-medium">
                    Nominal (Keyakinan {Math.round((nlpDraft.field_confidence.amount ?? 0) * 100)}%)
                  </label>
                  <input
                    id="nlp-amount"
                    type="number"
                    value={nlpDraft.amount_minor ?? ""}
                    onChange={(e) =>
                      setNlpDraft({
                        ...nlpDraft,
                        amount_minor: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                    className="control font-semibold tabular-nums touch-target"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="nlp-account" className="block text-mutedForeground font-medium">
                    Akun
                  </label>
                  <select
                    id="nlp-account"
                    value={nlpDraft.account_id ?? ""}
                    onChange={(e) => setNlpDraft({ ...nlpDraft, account_id: e.target.value })}
                    className="control touch-target"
                  >
                    <option value="">-- Pilih Akun --</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
                {nlpDraft.type === "transfer" ? (
                  <div className="space-y-1">
                    <label htmlFor="nlp-dest" className="block text-mutedForeground font-medium">
                      Akun Tujuan
                    </label>
                    <select
                      id="nlp-dest"
                      value={nlpDraft.destination_account_id ?? ""}
                      onChange={(e) =>
                        setNlpDraft({ ...nlpDraft, destination_account_id: e.target.value })
                      }
                      className="control touch-target"
                    >
                      <option value="">-- Pilih Tujuan --</option>
                      {accounts
                        .filter((a) => a.id !== nlpDraft.account_id)
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                    </select>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <label htmlFor="nlp-cat" className="block text-mutedForeground font-medium">
                      Kategori
                    </label>
                    <select
                      id="nlp-cat"
                      value={nlpDraft.category_id ?? ""}
                      onChange={(e) => setNlpDraft({ ...nlpDraft, category_id: e.target.value })}
                      className="control touch-target"
                    >
                      <option value="">-- Pilih Kategori --</option>
                      {categories
                        .filter((c) => c.kind === (nlpDraft.type === "income" ? "income" : "expense"))
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => confirmNlpDraft("draft")}
                  className="quiet py-3 touch-target"
                >
                  Simpan Draft
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => confirmNlpDraft("posted")}
                  className="cta py-3 touch-target"
                >
                  Konfirmasi &amp; Catat
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: RECEIPT UPLOAD */}
      {tab === "receipt" && (
        <div className="panel p-5 sm:p-7 space-y-4">
          {aiAvailable === false && (
            <div className="space-y-3">
              <InlineFeedback
                variant="info"
                message="AI belum diaktifkan. Ekstraksi struk otomatis belum tersedia saat ini — gunakan Input Manual untuk mencatat pengeluaran."
              />
              <button
                type="button"
                onClick={() => switchTab("manual")}
                className="cta text-xs px-4 py-2.5 touch-target"
              >
                Kembali ke Input Manual
              </button>
            </div>
          )}

          <form onSubmit={handleUploadReceipt} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="receipt-file" className="block text-xs font-medium text-mutedForeground">
                Foto Struk atau Bukti Bayar (JPEG, PNG, WebP, PDF maks 5MB)
              </label>
              <input
                id="receipt-file"
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                capture="environment"
                disabled={aiAvailable === false}
                onChange={(e) => setReceiptFile(e.target.files?.[0] ?? null)}
                className="w-full min-h-[44px] py-2.5 px-3 rounded-2xl border border-dashed border-cardBorder bg-background text-xs file:mr-3 file:py-1.5 file:px-3.5 file:rounded-full file:border-0 file:bg-muted file:text-foreground file:font-semibold disabled:opacity-50"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="receipt-hint" className="block text-xs font-medium text-mutedForeground">
                Catatan Tambahan (opsional)
              </label>
              <input
                id="receipt-hint"
                type="text"
                value={receiptHint}
                disabled={aiAvailable === false}
                onChange={(e) => setReceiptHint(e.target.value)}
                placeholder="Mis. Kopi Tuku pakai BCA"
                className="control touch-target disabled:opacity-50"
              />
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-mutedForeground">
                Kebijakan Penyimpanan Gambar
              </span>
              <div className="space-y-1 text-xs">
                {(
                  [
                    { id: "keep", label: "Simpan file struk di penyimpanan privat" },
                    { id: "delete_after_extraction", label: "Hapus gambar segera setelah ekstraksi" },
                    { id: "delete_after_confirm", label: "Hapus gambar setelah transaksi dikonfirmasi" },
                  ] as const
                ).map((p) => (
                  <label key={p.id} className="flex items-center gap-2.5 min-h-[44px] cursor-pointer">
                    <input
                      type="radio"
                      name="retention"
                      checked={retention === p.id}
                      disabled={aiAvailable === false}
                      onChange={() => setRetention(p.id)}
                      className="w-4 h-4"
                    />
                    <span>{p.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={aiAvailable === false || uploadingReceipt || !receiptFile}
              className="cta w-full py-3 touch-target disabled:opacity-50"
            >
              {uploadingReceipt ? "Mengekstrak Struk..." : "Ekstrak ke Draft"}
            </button>
          </form>

          {receiptResult && (
            <div className="pt-4 border-t border-cardBorder/60 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">Review Hasil Ekstraksi Struk</h2>
                <StatusBadge tone="draft" label="Draft" />
              </div>

              {receiptResult.extracted.unresolved_fields.length > 0 && (
                <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 text-xs">
                  Field belum terbaca:{" "}
                  <span className="font-semibold">
                    {receiptResult.extracted.unresolved_fields.join(", ")}
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="space-y-1">
                  <label htmlFor="receipt-merchant" className="block text-mutedForeground font-medium">
                    Toko / Merchant
                  </label>
                  <input
                    id="receipt-merchant"
                    type="text"
                    value={receiptMerchant}
                    onChange={(e) => setReceiptMerchant(e.target.value)}
                    placeholder="Tidak terbaca"
                    className="control touch-target"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="receipt-amount" className="block text-mutedForeground font-medium">
                    Total (IDR)
                  </label>
                  <input
                    id="receipt-amount"
                    type="text"
                    inputMode="decimal"
                    value={receiptAmountText}
                    onChange={(e) => setReceiptAmountText(e.target.value)}
                    placeholder="Wajib diisi"
                    className="control font-bold tabular-nums touch-target"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="receipt-account" className="block text-mutedForeground font-medium">
                    Akun
                  </label>
                  <select
                    id="receipt-account"
                    value={receiptAccountId}
                    onChange={(e) => setReceiptAccountId(e.target.value)}
                    className="control touch-target"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="receipt-category" className="block text-mutedForeground font-medium">
                    Kategori
                  </label>
                  <select
                    id="receipt-category"
                    value={receiptCategoryId}
                    onChange={(e) => setReceiptCategoryId(e.target.value)}
                    className="control touch-target"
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
                </div>
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={confirmReceiptDraft}
                className="cta w-full py-3 touch-target"
              >
                {submitting ? "Mencatat..." : "Konfirmasi & Catat Struk"}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
