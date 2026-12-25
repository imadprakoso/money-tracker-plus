export const DEFAULT_TIMEZONE = "Asia/Jakarta";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const EXPLICIT_ISO_TS_RE =
  /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|([+-])(\d{2}):(\d{2}))$/;

/**
 * Validate a strict YYYY-MM-DD real calendar date.
 */
export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * Validate a strict 24-hour HH:mm wall time (00:00..23:59).
 */
export function isValidIsoTime(value: string): boolean {
  return ISO_TIME_RE.test(value);
}

/**
 * Validate an ISO-8601 timestamp with an explicit offset (±HH:MM) or Z.
 */
export function isValidExplicitIsoTimestamp(value: string): boolean {
  const match = value.match(EXPLICIT_ISO_TS_RE);
  if (!match) return false;
  const [, datePart, hhStr, mmStr, ssStr, , tz, , tzHStr, tzMStr] = match;
  if (!isValidIsoDate(datePart)) return false;
  const hh = Number(hhStr);
  const mm = Number(mmStr);
  const ss = Number(ssStr);
  if (hh > 23 || mm > 59 || ss > 59) return false;
  if (tz !== "Z") {
    const tzH = Number(tzHStr);
    const tzM = Number(tzMStr);
    if (tzH > 14 || tzM > 59 || (tzH === 14 && tzM !== 0)) return false;
  }
  return Number.isFinite(Date.parse(value));
}

/**
 * Parse an ISO timestamp into epoch nanoseconds while preserving sub-millisecond precision.
 */
export function parseIsoTimestampToNanos(iso: string): bigint | null {
  const match = iso.match(EXPLICIT_ISO_TS_RE);
  const wholeIso = match
    ? iso.replace(/\.\d+(?=(?:Z|[+-]\d{2}:\d{2})$)/, "")
    : iso;
  const ms = Date.parse(wholeIso);
  if (!Number.isFinite(ms)) return null;
  const fracStr = (match?.[5] ?? "").padEnd(9, "0").slice(0, 9);
  return BigInt(Math.trunc(ms / 1000)) * 1_000_000_000n + BigInt(fracStr);
}

/**
 * Canonical newest-first comparator: local_date DESC, full occurred_at instant DESC, id DESC.
 */
export function compareTransactionsNewestFirst(
  a: { local_date: string; occurred_at: string; id: string },
  b: { local_date: string; occurred_at: string; id: string }
): number {
  if (a.local_date !== b.local_date) {
    return b.local_date > a.local_date ? 1 : -1;
  }
  const aNs = parseIsoTimestampToNanos(a.occurred_at);
  const bNs = parseIsoTimestampToNanos(b.occurred_at);
  if (aNs !== null && bNs !== null && aNs !== bNs) {
    return bNs > aNs ? 1 : -1;
  }
  if (a.occurred_at !== b.occurred_at && (aNs === null || bNs === null)) {
    return b.occurred_at.localeCompare(a.occurred_at);
  }
  const aId = a.id.toLowerCase();
  const bId = b.id.toLowerCase();
  if (aId === bId) return 0;
  return bId > aId ? 1 : -1;
}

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
 * Format an instant as 24-hour HH:mm for `<input type="time">` in Asia/Jakarta (or given timezone).
 */
export function toJakartaTimeInput(
  input: Date | string = new Date(),
  timeZone = DEFAULT_TIMEZONE
): string {
  const date = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid date input: ${String(input)}`);
  }
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const hh = parts.find((p) => p.type === "hour")?.value ?? "00";
  const mm = parts.find((p) => p.type === "minute")?.value ?? "00";
  return `${hh === "24" ? "00" : hh}:${mm}`;
}

/**
 * Convert validated YYYY-MM-DD + HH:mm in Asia/Jakarta (+07:00) into an unambiguous UTC ISO instant.
 */
export function localDateAndTimeToJakartaIso(
  localDate: string,
  localTime: string
): string {
  if (!isValidIsoDate(localDate)) {
    throw new Error(`Invalid YYYY-MM-DD localDate: ${localDate}`);
  }
  if (!isValidIsoTime(localTime)) {
    throw new Error(`Invalid HH:mm localTime: ${localTime}`);
  }
  return new Date(`${localDate}T${localTime}:00+07:00`).toISOString();
}

/**
 * Convert a local YYYY-MM-DD date in Asia/Jakarta to an explicit UTC ISO timestamp
 * representing 12:00:00+07:00 (safe midday anchor so date never shifts).
 */
export function localDateToJakartaNoonIso(localDate: string): string {
  if (!isValidIsoDate(localDate)) {
    throw new Error(`Invalid YYYY-MM-DD localDate: ${localDate}`);
  }
  return new Date(`${localDate}T12:00:00+07:00`).toISOString();
}

/**
 * Resolve occurred_at for ingested entries (Shortcut, Receipt upload, fallback):
 * 1. Explicit valid ISO timestamp matching localDate in Asia/Jakarta
 * 2. Extracted receipt HH:mm(:ss) combined with localDate in Asia/Jakarta
 * 3. Current instant when localDate is today in Asia/Jakarta
 * 4. Safe 12:00+07:00 noon anchor for historical dates without a known time
 */
export function resolveIngestedOccurredAt(params: {
  localDate: string;
  explicitOccurredAt?: string | null;
  extractedTime?: string | null;
  now?: Date;
}): string {
  const { localDate, explicitOccurredAt, extractedTime, now = new Date() } = params;
  if (!isValidIsoDate(localDate)) {
    throw new Error(`Invalid YYYY-MM-DD localDate: ${localDate}`);
  }
  const explicitTrimmed =
    typeof explicitOccurredAt === "string" ? explicitOccurredAt.trim() : "";
  if (
    explicitTrimmed &&
    isValidExplicitIsoTimestamp(explicitTrimmed) &&
    toLocalDate(explicitTrimmed, DEFAULT_TIMEZONE) === localDate
  ) {
    return new Date(explicitTrimmed).toISOString();
  }
  const timeTrimmed = typeof extractedTime === "string" ? extractedTime.trim() : "";
  const timeMatch = timeTrimmed.match(/^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/);
  if (timeMatch) {
    return localDateAndTimeToJakartaIso(localDate, `${timeMatch[1]}:${timeMatch[2]}`);
  }
  if (localDate === toLocalDate(now, DEFAULT_TIMEZONE)) {
    return now.toISOString();
  }
  return localDateToJakartaNoonIso(localDate);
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
