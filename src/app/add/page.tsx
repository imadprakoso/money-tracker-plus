"use client";

import React, { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  MessageSquareText,
  PenLine,
  Sparkles,
} from "lucide-react";
import type { Account, Category, ReceiptRetentionPolicy, TransactionType } from "@/domain/types";
import { formatMoney, parseIdrAmount } from "@/domain/money";
import { toLocalDate } from "@/domain/dates";
import type { AiReceiptExtractionResult, AiTextParseResult } from "@/lib/ai/schemas";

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
      fetch("/api/accounts?includeArchived=false").then((r) => r.json()),
      fetch("/api/categories?includeArchived=false").then((r) => r.json()),
    ])
      .then(([accRes, catRes]) => {
        const accs: Account[] = accRes.accounts ?? [];
        const cats: Category[] = catRes.categories ?? [];
        setAccounts(accs);
        setCategories(cats);

        const lastAcc = window.localStorage.getItem("mtp_last_account");
        const lastCat = window.localStorage.getItem("mtp_last_category");
        const defaultAcc =
          accs.find((a) => a.id === lastAcc)?.id ?? accs[0]?.id ?? "";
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

  const submitManual = async (status: "draft" | "posted") => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setDupWarning(null);

    const parsedAmt = parseIdrAmount(amountInput);
    if (!parsedAmt) {
      setErrorMsg("Nominal tidak valid. Contoh: 45000 atau 45 ribu.");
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
            txType === "transfer" || txType === "adjustment" ? null : categoryId || null,
          amount_minor: parsedAmt,
          local_date: localDate,
          description: description.trim(),
          merchant: merchant.trim() || null,
          is_refund: isRefund,
          is_expected: isExpected,
          adjustment_direction: txType === "adjustment" ? adjDirection : null,
          input_source: "manual",
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(typeof json.error === "string" ? json.error : "Gagal menyimpan.");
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
          : `Transaksi ${formatMoney(parsedAmt)} berhasil diposting!`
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
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error || "Gagal membaca teks.");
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
      setSuccessMsg(`Struk dikonfirmasi & diposting (${formatMoney(amt)}).`);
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
    <div className="max-w-xl mx-auto space-y-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Catat Transaksi</h1>
        <p className="text-xs text-mutedForeground">
          Input cepat satu tangan, kalimat bebas, atau foto struk. Hasil AI selalu menjadi draft.
        </p>
      </div>

      {/* Mode Switcher */}
      <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-muted border border-cardBorder">
        <button
          type="button"
          onClick={() => switchTab("manual")}
          className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold touch-target ${
            tab === "manual" ? "bg-card text-foreground shadow-sm" : "text-mutedForeground"
          }`}
        >
          <PenLine className="w-4 h-4" />
          <span>Manual</span>
        </button>
        <button
          type="button"
          onClick={() => switchTab("nlp")}
          className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold touch-target ${
            tab === "nlp" ? "bg-card text-foreground shadow-sm" : "text-mutedForeground"
          }`}
        >
          <MessageSquareText className="w-4 h-4" />
          <span>Teks AI</span>
        </button>
        <button
          type="button"
          onClick={() => switchTab("receipt")}
          className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold touch-target ${
            tab === "receipt" ? "bg-card text-foreground shadow-sm" : "text-mutedForeground"
          }`}
        >
          <Camera className="w-4 h-4" />
          <span>Struk</span>
        </button>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl border border-red-300 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}
      {dupWarning && (
        <div className="p-3 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>Kemungkinan duplikat: {dupWarning}</span>
        </div>
      )}
      {successMsg && (
        <div className="p-3 rounded-xl border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* TAB 1: MANUAL ENTRY */}
      {tab === "manual" && (
        <div className="rounded-xl border border-cardBorder bg-card p-4 space-y-4">
          <div className="grid grid-cols-4 gap-1.5">
            {(
              [
                { id: "expense", label: "Keluar" },
                { id: "income", label: "Masuk" },
                { id: "transfer", label: "Transfer" },
                { id: "adjustment", label: "Koreksi" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTxType(opt.id)}
                className={`py-2 rounded-lg border text-xs font-semibold touch-target ${
                  txType === opt.id
                    ? "border-primary bg-primary text-primaryForeground"
                    : "border-cardBorder text-mutedForeground hover:bg-muted"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div>
            <label htmlFor="manual-amount" className="block text-xs font-medium mb-1">
              Nominal (IDR — bisa ketik 45000 atau &ldquo;45 ribu&rdquo;)
            </label>
            <input
              id="manual-amount"
              type="text"
              inputMode="decimal"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              placeholder="Contoh: 45000 atau 150k"
              className="w-full px-3 py-3 rounded-xl border border-cardBorder bg-background text-lg font-bold tabular-nums touch-target focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="manual-account" className="block text-xs font-medium mb-1">
                {txType === "transfer" ? "Dari Akun" : "Akun"}
              </label>
              <select
                id="manual-account"
                value={accountId}
                disabled={loadingMeta}
                onChange={(e) => setAccountId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg border border-cardBorder bg-background text-sm touch-target"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.type})
                  </option>
                ))}
              </select>
            </div>

            {txType === "transfer" ? (
              <div>
                <label htmlFor="manual-dest-account" className="block text-xs font-medium mb-1">
                  Ke Akun Tujuan
                </label>
                <select
                  id="manual-dest-account"
                  value={destAccountId}
                  onChange={(e) => setDestAccountId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg border border-cardBorder bg-background text-sm touch-target"
                >
                  {accounts
                    .filter((a) => a.id !== accountId)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.type})
                      </option>
                    ))}
                </select>
              </div>
            ) : txType === "adjustment" ? (
              <div>
                <label htmlFor="adj-dir" className="block text-xs font-medium mb-1">
                  Arah Penyesuaian
                </label>
                <select
                  id="adj-dir"
                  value={adjDirection}
                  onChange={(e) => setAdjDirection(e.target.value as "credit" | "debit")}
                  className="w-full px-3 py-2.5 rounded-lg border border-cardBorder bg-background text-sm touch-target"
                >
                  <option value="credit">Tambah Saldo (+)</option>
                  <option value="debit">Kurangi Saldo (-)</option>
                </select>
              </div>
            ) : (
              <div>
                <label htmlFor="manual-category" className="block text-xs font-medium mb-1">
                  Kategori
                </label>
                <select
                  id="manual-category"
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg border border-cardBorder bg-background text-sm touch-target"
                >
                  {filteredCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="manual-date" className="block text-xs font-medium mb-1">
                Tanggal (WIB)
              </label>
              <input
                id="manual-date"
                type="date"
                value={localDate}
                onChange={(e) => setLocalDate(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg border border-cardBorder bg-background text-sm touch-target"
              />
            </div>
            <div>
              <label htmlFor="manual-desc" className="block text-xs font-medium mb-1">
                Keterangan
              </label>
              <input
                id="manual-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Mis. Kopi Kenangan / Makan siang"
                className="w-full px-3 py-2.5 rounded-lg border border-cardBorder bg-background text-sm touch-target"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-4 text-xs">
            <label className="inline-flex items-center gap-2 min-h-[36px]">
              <input
                type="checkbox"
                checked={isRefund}
                onChange={(e) => setIsRefund(e.target.checked)}
              />
              <span>Ini Refund</span>
            </label>
            {txType === "income" && (
              <label className="inline-flex items-center gap-2 min-h-[36px]">
                <input
                  type="checkbox"
                  checked={isExpected}
                  onChange={(e) => setIsExpected(e.target.checked)}
                />
                <span>Pemasukan Ekspektasi (belum cair)</span>
              </label>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={() => submitManual("draft")}
              className="py-2.5 px-3 rounded-xl border border-cardBorder font-semibold text-sm hover:bg-muted touch-target disabled:opacity-60"
            >
              Simpan Draft
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => submitManual("posted")}
              className="py-2.5 px-3 rounded-xl bg-primary text-primaryForeground font-semibold text-sm touch-target disabled:opacity-60"
            >
              {submitting ? "Menyimpan..." : "Catat & Posting"}
            </button>
          </div>
        </div>
      )}

      {/* TAB 2: NATURAL LANGUAGE INPUT */}
      {tab === "nlp" && (
        <div className="rounded-xl border border-cardBorder bg-card p-4 space-y-4">
          <form onSubmit={handleParseNlp} className="space-y-3">
            <div>
              <label htmlFor="nlp-input" className="block text-xs font-medium mb-1">
                Ketik transaksi dalam bahasa sehari-hari
              </label>
              <textarea
                id="nlp-input"
                rows={3}
                value={nlpText}
                onChange={(e) => setNlpText(e.target.value)}
                placeholder='Contoh: "Makan siang 45 ribu pakai BCA hari ini"'
                className="w-full px-3 py-2.5 rounded-xl border border-cardBorder bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary"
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
                  onClick={() => setNlpText(ex)}
                  className="text-[11px] px-2.5 py-1 rounded-full bg-muted text-mutedForeground hover:text-foreground"
                >
                  {ex}
                </button>
              ))}
            </div>

            <button
              type="submit"
              disabled={nlpParsing || !nlpText.trim()}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-primary text-primaryForeground text-sm font-semibold touch-target disabled:opacity-60"
            >
              <Sparkles className="w-4 h-4" />
              <span>{nlpParsing ? "Menganalisis..." : "Buat Preview Draft"}</span>
            </button>
          </form>

          {nlpDraft && (
            <div className="pt-3 border-t border-cardBorder space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">Review Draft AI</h2>
                <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                  Belum Diposting
                </span>
              </div>

              {(nlpDraft.warnings.length > 0 || nlpDupWarn) && (
                <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-300 text-xs space-y-1">
                  {nlpDupWarn && <div className="font-semibold">Duplikat terdeteksi: {nlpDupWarn}</div>}
                  {nlpDraft.warnings.map((w, i) => (
                    <div key={i}>• {w}</div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="block text-mutedForeground mb-1">Jenis</label>
                  <select
                    value={nlpDraft.type}
                    onChange={(e) =>
                      setNlpDraft({ ...nlpDraft, type: e.target.value as TransactionType })
                    }
                    className="w-full px-2.5 py-2 rounded-lg border border-cardBorder bg-background text-sm touch-target"
                  >
                    <option value="expense">Expense</option>
                    <option value="income">Income</option>
                    <option value="transfer">Transfer</option>
                  </select>
                </div>
                <div>
                  <label className="block text-mutedForeground mb-1">
                    Nominal (Conf: {Math.round((nlpDraft.field_confidence.amount ?? 0) * 100)}%)
                  </label>
                  <input
                    type="number"
                    value={nlpDraft.amount_minor ?? ""}
                    onChange={(e) =>
                      setNlpDraft({
                        ...nlpDraft,
                        amount_minor: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                    className="w-full px-2.5 py-2 rounded-lg border border-cardBorder bg-background text-sm font-semibold tabular-nums touch-target"
                  />
                </div>
                <div>
                  <label className="block text-mutedForeground mb-1">Akun</label>
                  <select
                    value={nlpDraft.account_id ?? ""}
                    onChange={(e) => setNlpDraft({ ...nlpDraft, account_id: e.target.value })}
                    className="w-full px-2.5 py-2 rounded-lg border border-cardBorder bg-background text-sm touch-target"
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
                  <div>
                    <label className="block text-mutedForeground mb-1">Akun Tujuan</label>
                    <select
                      value={nlpDraft.destination_account_id ?? ""}
                      onChange={(e) =>
                        setNlpDraft({ ...nlpDraft, destination_account_id: e.target.value })
                      }
                      className="w-full px-2.5 py-2 rounded-lg border border-cardBorder bg-background text-sm touch-target"
                    >
                      <option value="">-- Pilih Tujuan --</option>
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="block text-mutedForeground mb-1">Kategori</label>
                    <select
                      value={nlpDraft.category_id ?? ""}
                      onChange={(e) => setNlpDraft({ ...nlpDraft, category_id: e.target.value })}
                      className="w-full px-2.5 py-2 rounded-lg border border-cardBorder bg-background text-sm touch-target"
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

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => confirmNlpDraft("draft")}
                  className="py-2.5 rounded-xl border border-cardBorder text-sm font-semibold touch-target"
                >
                  Simpan Draft
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => confirmNlpDraft("posted")}
                  className="py-2.5 rounded-xl bg-primary text-primaryForeground text-sm font-semibold touch-target"
                >
                  Konfirmasi &amp; Posting
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: RECEIPT SCAN / UPLOAD */}
      {tab === "receipt" && (
        <div className="rounded-xl border border-cardBorder bg-card p-4 space-y-4">
          <form onSubmit={handleUploadReceipt} className="space-y-3">
            <div>
              <label htmlFor="receipt-file" className="block text-xs font-medium mb-1">
                Foto Struk atau Bukti Bayar (JPEG, PNG, WebP, PDF maks 5MB)
              </label>
              <input
                id="receipt-file"
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                capture="environment"
                onChange={(e) => setReceiptFile(e.target.files?.[0] ?? null)}
                className="w-full text-xs file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-muted file:text-foreground file:font-medium"
              />
            </div>

            <div>
              <label htmlFor="receipt-hint" className="block text-xs font-medium mb-1">
                Catatan Tambahan (opsional)
              </label>
              <input
                id="receipt-hint"
                type="text"
                value={receiptHint}
                onChange={(e) => setReceiptHint(e.target.value)}
                placeholder="Mis. Kopi Tuku pakai BCA"
                className="w-full px-3 py-2 rounded-lg border border-cardBorder bg-background text-sm touch-target"
              />
            </div>

            <div>
              <span className="block text-xs font-medium mb-1">Kebijakan Penyimpanan Gambar</span>
              <div className="space-y-1.5 text-xs">
                {(
                  [
                    { id: "keep", label: "Simpan file struk di storage privat" },
                    { id: "delete_after_extraction", label: "Hapus gambar segera setelah ekstraksi" },
                    { id: "delete_after_confirm", label: "Hapus gambar setelah transaksi dikonfirmasi" },
                  ] as const
                ).map((p) => (
                  <label key={p.id} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="retention"
                      checked={retention === p.id}
                      onChange={() => setRetention(p.id)}
                    />
                    <span>{p.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={uploadingReceipt || !receiptFile}
              className="w-full py-2.5 rounded-xl bg-primary text-primaryForeground text-sm font-semibold touch-target disabled:opacity-60"
            >
              {uploadingReceipt ? "Mengekstrak Struk..." : "Ekstrak ke Draft"}
            </button>
          </form>

          {receiptResult && (
            <div className="pt-3 border-t border-cardBorder space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">Review Hasil Ekstraksi Struk</h2>
                <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                  Draft
                </span>
              </div>

              {receiptResult.extracted.unresolved_fields.length > 0 && (
                <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-300 text-xs">
                  Field belum terbaca (unresolved):{" "}
                  <span className="font-semibold">
                    {receiptResult.extracted.unresolved_fields.join(", ")}
                  </span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="block text-mutedForeground mb-1">Merchant</label>
                  <input
                    type="text"
                    value={receiptMerchant}
                    onChange={(e) => setReceiptMerchant(e.target.value)}
                    placeholder="Tidak terbaca"
                    className="w-full px-2.5 py-2 rounded-lg border border-cardBorder bg-background text-sm touch-target"
                  />
                </div>
                <div>
                  <label className="block text-mutedForeground mb-1">Total (IDR)</label>
                  <input
                    type="text"
                    value={receiptAmountText}
                    onChange={(e) => setReceiptAmountText(e.target.value)}
                    placeholder="Wajib diisi"
                    className="w-full px-2.5 py-2 rounded-lg border border-cardBorder bg-background text-sm font-bold tabular-nums touch-target"
                  />
                </div>
                <div>
                  <label className="block text-mutedForeground mb-1">Akun</label>
                  <select
                    value={receiptAccountId}
                    onChange={(e) => setReceiptAccountId(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-cardBorder bg-background text-sm touch-target"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-mutedForeground mb-1">Kategori</label>
                  <select
                    value={receiptCategoryId}
                    onChange={(e) => setReceiptCategoryId(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-cardBorder bg-background text-sm touch-target"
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
                className="w-full py-2.5 rounded-xl bg-primary text-primaryForeground text-sm font-semibold touch-target"
              >
                {submitting ? "Memposting..." : "Konfirmasi & Posting Struk"}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
