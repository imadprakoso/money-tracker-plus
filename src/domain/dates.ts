export const DEFAULT_TIMEZONE = "Asia/Jakarta";

/**
 * Format an instant (Date or ISO string) as YYYY-MM-DD in Asia/Jakarta (or given timezone).
 */
export function toLocalDate(
  input: Date | string = new Date(),
  timeZone = DEFAULT_TIMEZONE
): string {
  const date = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid date input: ${String(input)}`);
  }
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/**
 * Convert a local YYYY-MM-DD date in Asia/Jakarta to an explicit UTC ISO timestamp
 * representing 12:00:00+07:00 (safe midday anchor so date never shifts).
 */
export function localDateToJakartaNoonIso(localDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(localDate)) {
    throw new Error(`Invalid YYYY-MM-DD localDate: ${localDate}`);
  }
  return new Date(`${localDate}T12:00:00+07:00`).toISOString();
}

/**
 * Returns inclusive startDate and endDate (YYYY-MM-DD) for a monthKey (YYYY-MM).
 */
export function getMonthDateBounds(monthKey: string): {
  monthKey: string;
  startDate: string;
  endDate: string;
} {
  const match = monthKey.match(/^(\d{4})-(\d{2})$/);
  if (!match) {
    throw new Error(`Invalid monthKey: ${monthKey}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) {
    throw new Error(`Month out of range: ${monthKey}`);
  }
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, "0");
  const dd = String(lastDay).padStart(2, "0");
  return {
    monthKey,
    startDate: `${year}-${mm}-01`,
    endDate: `${year}-${mm}-${dd}`,
  };
}

/**
 * Get the YYYY-MM month key in Asia/Jakarta for a given Date.
 */
export function getCurrentJakartaMonthKey(now: Date = new Date()): string {
  return toLocalDate(now, DEFAULT_TIMEZONE).slice(0, 7);
}

/**
 * Get the previous YYYY-MM month key.
 */
export function getPreviousMonthKey(monthKey: string): string {
  const [yStr, mStr] = monthKey.split("-");
  let year = Number(yStr);
  let month = Number(mStr) - 1;
  if (month === 0) {
    month = 12;
    year -= 1;
  }
  return `${year}-${String(month).padStart(2, "0")}`;
}

/**
 * Shift a YYYY-MM-DD date by deltaDays without timezone drift.
 */
export function addDaysToLocalDate(localDate: string, deltaDays: number): string {
  const [y, m, d] = localDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

/**
 * Resolve Indonesian date expressions relative to referenceDate (in Asia/Jakarta).
 * Returns { localDate, confidence, ambiguous, reason }.
 */
export function resolveRelativeIndonesianDate(
  text: string,
  referenceNow: Date = new Date()
): {
  localDate: string | null;
  confidence: number;
  ambiguous: boolean;
  reason?: string;
} {
  const today = toLocalDate(referenceNow, DEFAULT_TIMEZONE);
  const lower = text.toLowerCase();

  // Explicit ISO YYYY-MM-DD
  const isoMatch = lower.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (isoMatch) {
    return {
      localDate: `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`,
      confidence: 0.99,
      ambiguous: false,
    };
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = lower.match(/\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const mon = Number(dmyMatch[2]);
    const yr = Number(dmyMatch[3]);
    if (mon >= 1 && mon <= 12 && day >= 1 && day <= 31) {
      return {
        localDate: `${yr}-${String(mon).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
        confidence: 0.95,
        ambiguous: false,
      };
    }
  }

  if (/\bhari ini\b|\btoday\b|\btadi\b/.test(lower)) {
    return { localDate: today, confidence: 0.98, ambiguous: false };
  }

  if (/\bkemarin lusa\b/.test(lower)) {
    return {
      localDate: addDaysToLocalDate(today, -2),
      confidence: 0.92,
      ambiguous: false,
    };
  }

  if (/\bkemarin\b|\byesterday\b/.test(lower)) {
    return {
      localDate: addDaysToLocalDate(today, -1),
      confidence: 0.96,
      ambiguous: false,
    };
  }

  // "tanggal 25" or "tgl 25"
  const tglMatch = lower.match(/\b(?:tanggal|tgl)\s+(\d{1,2})\b/);
  if (tglMatch) {
    const day = Number(tglMatch[1]);
    if (day >= 1 && day <= 31) {
      const [yy, mm] = today.split("-").map(Number);
      const lastDay = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
      const clampedDay = Math.min(day, lastDay);
      return {
        localDate: `${yy}-${String(mm).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`,
        confidence: 0.72,
        ambiguous: true,
        reason: `Tanggal "${tglMatch[0]}" diasumsikan pada bulan berjalan (${yy}-${String(mm).padStart(2, "0")}).`,
      };
    }
  }

  // No date mentioned at all -> flag ambiguous so user reviews
  return {
    localDate: today,
    confidence: 0.6,
    ambiguous: true,
    reason: "Tanggal tidak disebut eksplisit; default ke hari ini (Asia/Jakarta).",
  };
}
