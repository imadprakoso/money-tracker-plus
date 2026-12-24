import type { CurrencyCode, InputSource } from "@/domain/types";
import { DEFAULT_TIMEZONE, isValidExplicitIsoTimestamp } from "@/domain/dates";
import type { Language } from "@/components/i18n/translations";

export function formatInputSourceLabel(source: InputSource): string {
  switch (source) {
    case "manual":
      return "Manual";
    case "receipt":
      return "Upload Struk";
    case "csv_import":
      return "Impor CSV";
    case "nlp":
      return "Teks";
    case "system":
      return "Sistem";
    default:
      return "Apple Shortcut";
  }
}

/**
 * Format integer minor units cleanly according to currency book and active language.
 * - IDR / JPY: 0 decimals (minor = major integer, e.g., 45000 -> "Rp 45.000" / "Rp45,000")
 * - USD / SGD: 2 decimals (minor = cents, e.g., 1234 -> "$12.34")
 */
export function formatCurrencyMinor(
  amountMinor: number,
  currency: CurrencyCode | string = "IDR",
  language: Language = "id",
  options?: { signed?: boolean; compact?: boolean }
): string {
  const safe = Number.isFinite(amountMinor) ? Math.round(amountMinor) : 0;
  const isNeg = safe < 0;
  const absMinor = Math.abs(safe);
  const decimals = currency === "IDR" || currency === "JPY" ? 0 : 2;
  const major = absMinor / Math.pow(10, decimals);
  const loc = language === "en" ? "en-US" : "id-ID";
  const prefix = isNeg ? "-" : options?.signed && safe > 0 ? "+" : "";

  if (options?.compact && currency === "IDR" && decimals === 0) {
    if (absMinor >= 1_000_000) {
      const jt = (absMinor / 1_000_000).toLocaleString(loc, {
        maximumFractionDigits: 1,
      });
      return `${prefix}Rp ${jt} ${language === "en" ? "M" : "jt"}`;
    }
    if (absMinor >= 1_000) {
      const k = Math.round(absMinor / 1_000);
      return `${prefix}Rp ${k} ${language === "en" ? "k" : "rb"}`;
    }
  }

  if (currency === "IDR") {
    return `${prefix}Rp ${Math.round(major).toLocaleString(loc)}`;
  }
  if (currency === "USD") {
    return `${prefix}$${major.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  if (currency === "JPY") {
    return `${prefix}¥${Math.round(major).toLocaleString("en-US")}`;
  }
  return `${prefix}${currency} ${major.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatDecimal(value: number, language: Language = "id"): string {
  const loc = language === "en" ? "en-US" : "id-ID";
  return value.toLocaleString(loc, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

export function minorToInputString(
  minor: number,
  currency: CurrencyCode | string = "IDR"
): string {
  const decimals = currency === "IDR" || currency === "JPY" ? 0 : 2;
  if (decimals === 0) return String(Math.round(minor));
  return (minor / Math.pow(10, decimals)).toFixed(decimals);
}

/**
 * Parse a user-entered monetary string into exact integer minor units for the given currency.
 * - For IDR/JPY: supports shorthand ("250 ribu", "150k", "1.5 juta", "Rp 45.000", "45000") and rejects negative/zero when allowZero is false.
 * - For USD/SGD: supports standard decimals ("12.34", "$12.34", "1,234.50", "12") converted accurately into integer cents without float drift.
 */
export function parseAmountInputToMinor(
  rawInput: string,
  currency: CurrencyCode | string = "IDR",
  options?: { allowZero?: boolean; allowNegative?: boolean }
): number | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  const isNeg = trimmed.startsWith("-");
  if (isNeg && !options?.allowNegative) return null;
  const unsigned = isNeg ? trimmed.slice(1).trim() : trimmed;
  if (!unsigned) return null;

  if (currency === "IDR" || currency === "JPY") {
    if ((unsigned === "0" || /^0+[.,]0+$/.test(unsigned)) && options?.allowZero) {
      return 0;
    }
    const lower = unsigned.toLowerCase();
    const unitMatch = lower.match(
      /^(?:rp\.?\s*)?(\d+(?:[.,]\d+)?)\s*(juta|jt|ribu|rb|k)\b/i
    );
    if (unitMatch) {
      const num = Number(unitMatch[1].replace(",", "."));
      if (!Number.isFinite(num) || num <= 0) return null;
      const mult = unitMatch[2].toLowerCase().startsWith("j") ? 1_000_000 : 1_000;
      const res = Math.round(num * mult);
      if (!Number.isSafeInteger(res)) return null;
      return isNeg ? -res : res;
    }

    let numeric = lower.replace(/^rp\.?\s*/i, "").replace(/\s+/g, "");
    numeric = numeric.replace(/(?:[.,]00)$/, "");
    if (!/^[0-9.,]+$/.test(numeric)) return null;
    if (/^\d{1,3}(\.\d{3})+$/.test(numeric)) {
      numeric = numeric.replace(/\./g, "");
    } else if (/^\d{1,3}(,\d{3})+$/.test(numeric)) {
      numeric = numeric.replace(/,/g, "");
    } else if (!/^\d+$/.test(numeric)) {
      numeric = numeric.replace(/[.,]/g, "");
    }
    const parsed = Number(numeric);
    if (!Number.isSafeInteger(parsed)) return null;
    if (parsed === 0 && !options?.allowZero) return null;
    return isNeg ? -parsed : parsed;
  }

  // USD / SGD cents
  const cleaned = unsigned.replace(/^(?:usd|sgd|\$)\s*/i, "").replace(/,/g, "");
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) {
    return null;
  }
  const [wholeStr, fracStr = ""] = cleaned.split(".");
  const whole = Number(wholeStr);
  const cents = Number(fracStr.padEnd(2, "0"));
  if (!Number.isSafeInteger(whole) || !Number.isSafeInteger(cents)) return null;
  const totalMinor = whole * 100 + cents;
  if (!Number.isSafeInteger(totalMinor)) return null;
  if (totalMinor === 0 && !options?.allowZero) return null;
  return isNeg ? -totalMinor : totalMinor;
}

export function formatDateShort(
  localDate: string,
  language: Language = "id"
): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(localDate)) return localDate;
  const dt = new Date(`${localDate}T12:00:00Z`);
  return dt.toLocaleDateString(language === "en" ? "en-US" : "id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Format an ISO instant in Asia/Jakarta as 24-hour HH.mm WIB (id) or HH:mm WIB (en).
 * Fails safely with "—" for malformed or missing timestamps.
 */
export function formatTimeJakarta(
  occurredAt: string | null | undefined,
  language: Language = "id"
): string {
  if (!occurredAt || typeof occurredAt !== "string") return "—";
  const trimmed = occurredAt.trim();
  if (!isValidExplicitIsoTimestamp(trimmed)) return "—";
  const dt = new Date(trimmed);
  if (Number.isNaN(dt.getTime())) return "—";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: DEFAULT_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(dt);
  const hh = parts.find((p) => p.type === "hour")?.value;
  const mm = parts.find((p) => p.type === "minute")?.value;
  if (!hh || !mm) return "—";
  const safeHour = hh === "24" ? "00" : hh;
  const sep = language === "en" ? ":" : ".";
  return `${safeHour}${sep}${mm} WIB`;
}

export function formatMonthHeading(
  monthKey: string,
  language: Language = "id"
): string {
  if (!/^\d{4}-\d{2}$/.test(monthKey)) return monthKey;
  const dt = new Date(`${monthKey}-01T12:00:00Z`);
  return dt.toLocaleDateString(language === "en" ? "en-US" : "id-ID", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Protect spreadsheet exports against CSV formula injection (CWE-1236).
 */
export function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const guarded = /^[\s]*[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${guarded.replace(/"/g, '""')}"`;
}
