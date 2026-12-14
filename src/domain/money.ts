import type { CurrencyCode } from "./types";

const CURRENCY_DECIMALS: Record<CurrencyCode, number> = {
  IDR: 0,
  JPY: 0,
  USD: 2,
  SGD: 2,
};

export function getCurrencyDecimals(currency: CurrencyCode = "IDR"): number {
  return CURRENCY_DECIMALS[currency] ?? 0;
}

/**
 * Ensures any financial amount is an exact integer in minor units.
 */
export function assertIntegerMinor(value: number, label = "amount_minor"): number {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${label} must be a safe integer minor unit`);
  }
  return value;
}

/**
 * Format integer minor units into human-readable currency string.
 * For IDR: 45000 -> "Rp 45.000", -45000 -> "-Rp 45.000"
 */
export function formatMoney(
  amountMinor: number,
  currency: CurrencyCode = "IDR",
  options?: { signed?: boolean; compact?: boolean }
): string {
  const decimals = getCurrencyDecimals(currency);
  const divisor = 10 ** decimals;
  const absMajor = Math.abs(amountMinor) / divisor;
  const sign =
    amountMinor < 0 ? "-" : options?.signed && amountMinor > 0 ? "+" : "";

  if (options?.compact && currency === "IDR") {
    if (absMajor >= 1_000_000) {
      const m = (absMajor / 1_000_000).toFixed(absMajor % 1_000_000 === 0 ? 0 : 2);
      return `${sign}Rp ${m.replace(".", ",")} jt`;
    }
    if (absMajor >= 1_000) {
      const k = Math.round(absMajor / 1_000);
      return `${sign}Rp ${k} rb`;
    }
  }

  if (currency === "IDR") {
    const formatted = Math.round(absMajor).toLocaleString("id-ID");
    return `${sign}Rp ${formatted}`;
  }

  const formatted = absMajor.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${sign}${currency} ${formatted}`;
}

/**
 * Parse Indonesian shorthand and formatted currency amounts into exact IDR integer minor units.
 * Supports:
 * - "45 ribu", "45rb", "45 rb" -> 45000
 * - "150k", "150 K" -> 150000
 * - "8 juta", "8jt", "1,5 juta", "1.5 jt" -> 8000000 / 1500000
 * - "Rp 45.000", "Rp45.000,00", "45.000", "45,000" -> 45000
 * Returns null if invalid or <= 0.
 */
export function parseIdrAmount(rawInput: string | number): number | null {
  if (typeof rawInput === "number") {
    if (!Number.isFinite(rawInput) || rawInput <= 0) return null;
    return Math.round(rawInput);
  }

  const cleaned = rawInput.trim().toLowerCase();
  if (!cleaned) return null;
  if (cleaned.startsWith("-")) return null;

  // Check unit multipliers: juta/jt, ribu/rb, k
  const unitMatch = cleaned.match(
    /(?:rp\.?\s*)?(\d+(?:[.,]\d+)?)\s*(juta|jt|ribu|rb|k)\b/i
  );
  if (unitMatch) {
    const rawNum = unitMatch[1].replace(",", ".");
    const num = Number(rawNum);
    if (!Number.isFinite(num) || num <= 0) return null;
    const unit = unitMatch[2].toLowerCase();
    const mult = unit.startsWith("j") ? 1_000_000 : 1_000;
    const result = Math.round(num * mult);
    return Number.isSafeInteger(result) && result > 0 ? result : null;
  }

  // Strip Rp currency prefix and trailing ,00 / .00 decimal zeros
  let numeric = cleaned.replace(/^rp\.?\s*/i, "").replace(/\s+/g, "");
  numeric = numeric.replace(/(?:[.,]00)$/, "");

  // Reject characters other than digits, dots, commas
  if (!/^[0-9.,]+$/.test(numeric)) {
    return null;
  }

  // Handle thousand separators like 45.000 or 1,250,000
  if (/^\d{1,3}(\.\d{3})+$/.test(numeric)) {
    numeric = numeric.replace(/\./g, "");
  } else if (/^\d{1,3}(,\d{3})+$/.test(numeric)) {
    numeric = numeric.replace(/,/g, "");
  } else if (/^\d+$/.test(numeric)) {
    // Plain integer digits
  } else {
    // Fallback strip single dot/comma if ambiguous like 45.500
    numeric = numeric.replace(/[.,]/g, "");
  }

  const parsed = Number(numeric);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) return null;
  return parsed;
}
