import type { Transaction, TransactionType } from "./types";
import { parseIdrAmount } from "./money";
import { toLocalDate } from "./dates";

export interface CsvColumnMapping {
  title: string;
  date: string;
  amount: string;
  type?: string;
  account?: string;
  destination_account?: string;
  category?: string;
  notes?: string;
  external_id?: string;
}

export interface ParsedCsvRowPreview {
  rowNumber: number;
  raw: Record<string, string>;
  valid: boolean;
  duplicate: boolean;
  error?: string;
  normalized?: {
    local_date: string;
    type: TransactionType;
    amount_minor: number;
    description: string;
    account_name: string;
    destination_account_name: string | null;
    category_name: string | null;
    notes: string;
    external_id: string | null;
  };
}

/**
 * RFC-4180 compliant CSV parser handling quoted fields and embedded commas/newlines.
 */
export function parseCsvText(csvText: string): { headers: string[]; rows: Record<string, string>[] } {
  const clean = csvText.replace(/^\uFEFF/, "").trim();
  if (!clean) return { headers: [], rows: [] };

  const matrix: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\r" && next === "\n") {
      row.push(cell.trim());
      matrix.push(row);
      row = [];
      cell = "";
      i++;
    } else if (ch === "\n" || ch === "\r") {
      row.push(cell.trim());
      matrix.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((v) => v.length > 0)) {
    matrix.push(row);
  }

  if (matrix.length === 0) return { headers: [], rows: [] };
  const headers = matrix[0];
  const rows = matrix.slice(1).map((cols) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = cols[idx] ?? "";
    });
    return obj;
  });

  return { headers, rows };
}

/**
 * Auto-detect column mapping for Notion Money Tracker+ CSV exports or generic CSVs.
 */
export function detectNotionCsvMapping(headers: string[]): CsvColumnMapping {
  const findHeader = (candidates: string[]) =>
    headers.find((h) => candidates.some((c) => h.toLowerCase() === c.toLowerCase())) ??
    headers.find((h) => candidates.some((c) => h.toLowerCase().includes(c.toLowerCase()))) ??
    "";

  return {
    title: findHeader([
      "Expense Record",
      "Income Name",
      "Transfer",
      "Description",
      "Title",
      "Name",
    ]),
    date: findHeader(["Date", "Transaction Date", "Tanggal"]),
    amount: findHeader(["Amount", "Nominal", "Total"]),
    type: findHeader(["Transaction Type", "Type", "Jenis"]),
    account: findHeader(["Account", "From", "Source Account"]),
    destination_account: findHeader(["To", "Destination Account"]),
    category: findHeader(["Expense Type", "Income Type", "Category", "Kategori"]),
    notes: findHeader(["Note", "Notes", "Catatan"]),
    external_id: findHeader(["ID", "External ID", "Notion ID"]),
  };
}

function normalizeCsvDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;

  // Handle DD/MM/YYYY
  const dmy = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (dmy) {
    const d = Number(dmy[1]);
    const m = Number(dmy[2]);
    const y = Number(dmy[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return toLocalDate(parsed);
}

function inferType(
  rawType: string | undefined,
  mapping: CsvColumnMapping,
  rawRow: Record<string, string>
): TransactionType {
  const t = (rawType ?? "").toLowerCase();
  if (t.includes("transfer")) return "transfer";
  if (t.includes("income") || t.includes("masuk") || t.includes("gaji")) return "income";
  if (t.includes("adjust")) return "adjustment";
  if (t.includes("expense") || t.includes("keluar")) return "expense";

  // Infer from Notion template headers if type column not present
  const titleHeader = mapping.title.toLowerCase();
  if (titleHeader.includes("income")) return "income";
  if (titleHeader.includes("transfer") || (rawRow["From"] && rawRow["To"])) return "transfer";
  return "expense";
}

/**
 * Validates and previews CSV rows against existing transactions (dry-run ready).
 */
export function previewMappedCsvRows(params: {
  rows: Record<string, string>[];
  mapping: CsvColumnMapping;
  existingTransactions: Transaction[];
  defaultType?: TransactionType;
}): ParsedCsvRowPreview[] {
  const { rows, mapping, existingTransactions, defaultType } = params;
  const seenKeys = new Set<string>();

  for (const tx of existingTransactions) {
    if (tx.deleted_at) continue;
    if (tx.external_id) seenKeys.add(`ext:${tx.external_id}`);
    seenKeys.add(
      `sig:${tx.local_date}|${tx.amount_minor}|${tx.type}|${tx.description.toLowerCase().trim()}`
    );
  }

  return rows.map((raw, index) => {
    const rowNumber = index + 2; // 1-indexed including header row
    const rawDate = raw[mapping.date] ?? "";
    const localDate = normalizeCsvDate(rawDate);
    if (!localDate) {
      return {
        rowNumber,
        raw,
        valid: false,
        duplicate: false,
        error: `Tanggal tidak valid: "${rawDate}"`,
      };
    }

    const rawAmount = raw[mapping.amount] ?? "";
    const amountMinor = parseIdrAmount(rawAmount);
    if (!amountMinor) {
      return {
        rowNumber,
        raw,
        valid: false,
        duplicate: false,
        error: `Nominal tidak valid / <= 0: "${rawAmount}"`,
      };
    }

    const txType = mapping.type
      ? inferType(raw[mapping.type], mapping, raw)
      : defaultType ?? inferType(undefined, mapping, raw);

    const description = (raw[mapping.title] ?? "").trim();
    const accountName = (mapping.account ? raw[mapping.account] : "")?.trim() || "Cash";
    const destAccountName =
      (mapping.destination_account ? raw[mapping.destination_account] : "")?.trim() || null;

    if (txType === "transfer" && !destAccountName) {
      return {
        rowNumber,
        raw,
        valid: false,
        duplicate: false,
        error: "Transfer wajib memiliki akun tujuan (To).",
      };
    }

    const categoryName = (mapping.category ? raw[mapping.category] : "")?.trim() || null;
    const notes = (mapping.notes ? raw[mapping.notes] : "")?.trim() || "";
    const externalId = (mapping.external_id ? raw[mapping.external_id] : "")?.trim() || null;

    const extKey = externalId ? `ext:${externalId}` : null;
    const sigKey = `sig:${localDate}|${amountMinor}|${txType}|${description.toLowerCase()}`;
    const isDup = Boolean((extKey && seenKeys.has(extKey)) || seenKeys.has(sigKey));

    if (!isDup) {
      if (extKey) seenKeys.add(extKey);
      seenKeys.add(sigKey);
    }

    return {
      rowNumber,
      raw,
      valid: true,
      duplicate: isDup,
      normalized: {
        local_date: localDate,
        type: txType,
        amount_minor: amountMinor,
        description: description || "Imported transaction",
        account_name: accountName,
        destination_account_name: destAccountName,
        category_name: categoryName,
        notes,
        external_id: externalId,
      },
    };
  });
}

/**
 * Neutralize CSV formula injection (OWASP CSV Injection):
 * Prefix any cell whose trimmed or raw value begins with =, +, -, @, \t, or \r with a single quote.
 */
export function sanitizeCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? "" : String(value);
  const needsNeutralization = /^[=+\-@\t\r]/.test(str);
  const safe = needsNeutralization ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * Serialize rows safely to CSV string with formula injection protection.
 */
export function serializeCsv(
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>
): string {
  const lines = [headers.map((h) => sanitizeCsvCell(h)).join(",")];
  for (const r of rows) {
    lines.push(r.map((cell) => sanitizeCsvCell(cell)).join(","));
  }
  return lines.join("\n");
}
