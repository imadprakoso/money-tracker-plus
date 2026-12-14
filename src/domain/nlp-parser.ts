import type { Account, Category, TransactionType } from "./types";
import { parseIdrAmount } from "./money";
import { resolveRelativeIndonesianDate } from "./dates";

export interface NlpParsedDraft {
  type: TransactionType;
  amount_minor: number | null;
  currency: "IDR";
  local_date: string | null;
  account_id: string | null;
  account_name: string | null;
  destination_account_id: string | null;
  destination_account_name: string | null;
  category_id: string | null;
  category_name: string | null;
  merchant: string | null;
  description: string;
  field_confidence: Record<string, number>;
  missing_fields: string[];
  warnings: string[];
  ambiguous_date: boolean;
}

const CATEGORY_HINTS: Array<{ keywords: RegExp; categoryNames: string[]; kind: "income" | "expense" }> = [
  { keywords: /\b(makan|sarapan|siang|malam|nasi|bakso|ayam|sate|warteg|resto|cafe|dinner|lunch)\b/i, categoryNames: ["Food & Dining", "Food & Groceries"], kind: "expense" },
  { keywords: /\b(kopi|coffee|ngopi|latte|americano|matcha|teazzi|tuku|kopken|fore)\b/i, categoryNames: ["Coffee & Drinks", "Food & Dining"], kind: "expense" },
  { keywords: /\b(bensin|pertalite|pertamax|bbm|tol|parkir|ojek|gojek|grab|kereta|mrt|buss|transport)\b/i, categoryNames: ["Transport", "Transportation"], kind: "expense" },
  { keywords: /\b(listrik|pln|air|pdam|internet|wifi|biznet|pulsa|kuota|tagihan)\b/i, categoryNames: ["Bills & Utilities", "Utilities"], kind: "expense" },
  { keywords: /\b(belanja|indomaret|alfamart|tokopedia|shopee|baju|sepatu)\b/i, categoryNames: ["Shopping"], kind: "expense" },
  { keywords: /\b(obat|dokter|apotek|rs|klinik|vitamin)\b/i, categoryNames: ["Health", "Healthcare"], kind: "expense" },
  { keywords: /\b(netflix|spotify|youtube|chatgpt|apple|langganan|subscription)\b/i, categoryNames: ["Subscriptions", "Subscription"], kind: "expense" },
  { keywords: /\b(gaji|payroll|salary)\b/i, categoryNames: ["Salary", "Payroll"], kind: "income" },
  { keywords: /\b(bonus|thr|insentif)\b/i, categoryNames: ["Bonus"], kind: "income" },
  { keywords: /\b(freelance|project|proyek|komisi)\b/i, categoryNames: ["Freelance", "Business"], kind: "income" },
];

function matchAccountByName(
  fragment: string,
  accounts: Account[]
): Account | undefined {
  const lower = fragment.toLowerCase();
  // Sort longest name first so "BCA Mobile" matches before "BCA"
  const sorted = [...accounts].sort((a, b) => b.name.length - a.name.length);
  return sorted.find((acc) => {
    const accLower = acc.name.toLowerCase();
    if (lower.includes(accLower)) return true;
    const firstWord = accLower.split(/\s+/)[0];
    return firstWord.length >= 3 && new RegExp(`\\b${firstWord}\\b`, "i").test(lower);
  });
}

/**
 * Deterministic Indonesian natural-language parser for fast transaction capture.
 * Designed so tests and local dev never depend on external AI keys while returning
 * explicit confidence scores, missing fields, and ambiguity notices.
 */
export function parseIndonesianTransactionText(
  input: string,
  accounts: Account[],
  categories: Category[],
  referenceNow: Date = new Date()
): NlpParsedDraft {
  const text = input.trim();
  const activeAccounts = accounts.filter((a) => !a.is_archived);
  const activeCategories = categories.filter((c) => !c.is_archived);
  const warnings: string[] = [];
  const missingFields: string[] = [];
  const fieldConfidence: Record<string, number> = {};

  // 1. Detect type
  let type: TransactionType = "expense";
  if (/\b(transfer|tf|pindah|top\s*up|topup)\b/i.test(text) || /\bdari\s+.+\s+ke\s+.+/i.test(text)) {
    type = "transfer";
    fieldConfidence.type = 0.95;
  } else if (/\b(gaji|bonus|masuk|terima|pendapatan|income|refund)\b/i.test(text)) {
    type = "income";
    fieldConfidence.type = 0.92;
  } else {
    type = "expense";
    fieldConfidence.type = 0.85;
  }

  // 2. Parse IDR amount
  const amountMatch = text.match(
    /(?:rp\.?\s*)?\d+(?:[.,]\d+)?\s*(?:juta|jt|ribu|rb|k)\b|(?:rp\.?\s*)?\d{1,3}(?:[.,]\d{3})+|\b\d{4,}\b/i
  );
  const amountMinor = amountMatch ? parseIdrAmount(amountMatch[0]) : null;
  if (amountMinor) {
    fieldConfidence.amount = 0.96;
  } else {
    fieldConfidence.amount = 0.1;
    missingFields.push("amount");
    warnings.push("Nominal belum terbaca jelas. Silakan isi manual.");
  }

  // 3. Date parsing in Asia/Jakarta
  const dateRes = resolveRelativeIndonesianDate(text, referenceNow);
  fieldConfidence.date = dateRes.confidence;
  if (dateRes.ambiguous && dateRes.reason) {
    warnings.push(dateRes.reason);
  }

  // 4. Accounts matching (special support for "dari X ke Y")
  let sourceAccount: Account | undefined;
  let destAccount: Account | undefined;

  if (type === "transfer") {
    const dariKe = text.match(/\bdari\s+([a-z0-9\s]+?)\s+ke\s+([a-z0-9\s]+?)(?:\s+(?:hari|kemarin|tgl|tanggal|\d)|$)/i);
    if (dariKe) {
      sourceAccount = matchAccountByName(dariKe[1], activeAccounts);
      destAccount = matchAccountByName(dariKe[2], activeAccounts);
    }
    if (!sourceAccount || !destAccount) {
      // Fallback: find any two distinct mentioned accounts in order of appearance
      const mentioned = activeAccounts
        .map((acc) => ({
          acc,
          pos: text.toLowerCase().indexOf(acc.name.toLowerCase().split(/\s+/)[0]),
        }))
        .filter((x) => x.pos >= 0)
        .sort((a, b) => a.pos - b.pos);
      if (!sourceAccount && mentioned[0]) sourceAccount = mentioned[0].acc;
      if (!destAccount && mentioned[1]) destAccount = mentioned[1].acc;
    }
    if (!sourceAccount) missingFields.push("account");
    if (!destAccount) missingFields.push("destination_account");
    fieldConfidence.account = sourceAccount ? 0.92 : 0.15;
    fieldConfidence.destination_account = destAccount ? 0.92 : 0.15;
    if (!sourceAccount || !destAccount) {
      warnings.push("Akun asal atau tujuan transfer belum dikenali.");
    }
  } else {
    sourceAccount = matchAccountByName(text, activeAccounts);
    if (sourceAccount) {
      fieldConfidence.account = 0.92;
    } else {
      fieldConfidence.account = 0.2;
      missingFields.push("account");
      warnings.push("Akun belum dikenali dari teks; pilih akun sebelum posting.");
    }
  }

  // 5. Category matching (skipped for transfers)
  let matchedCat: Category | undefined;
  if (type !== "transfer") {
    // Direct category name match first
    matchedCat = activeCategories.find(
      (c) =>
        c.kind === (type === "income" ? "income" : "expense") &&
        text.toLowerCase().includes(c.name.toLowerCase())
    );
    if (!matchedCat) {
      for (const hint of CATEGORY_HINTS) {
        if (hint.kind !== (type === "income" ? "income" : "expense")) continue;
        if (hint.keywords.test(text)) {
          matchedCat = activeCategories.find((c) =>
            hint.categoryNames.some(
              (n) => c.name.toLowerCase() === n.toLowerCase() && c.kind === hint.kind
            )
          );
          if (matchedCat) break;
        }
      }
    }
    if (matchedCat) {
      fieldConfidence.category = 0.88;
    } else {
      fieldConfidence.category = 0.25;
      missingFields.push("category");
      warnings.push("Kategori belum yakin; silakan pilih kategori saat review.");
    }
  }

  // 6. Clean description & merchant heuristic
  const description = text.slice(0, 180) || "Transaksi dari input teks";

  return {
    type,
    amount_minor: amountMinor,
    currency: "IDR",
    local_date: dateRes.localDate,
    account_id: sourceAccount?.id ?? null,
    account_name: sourceAccount?.name ?? null,
    destination_account_id: destAccount?.id ?? null,
    destination_account_name: destAccount?.name ?? null,
    category_id: matchedCat?.id ?? null,
    category_name: matchedCat?.name ?? null,
    merchant: null,
    description,
    field_confidence: fieldConfidence,
    missing_fields: missingFields,
    warnings,
    ambiguous_date: dateRes.ambiguous,
  };
}
