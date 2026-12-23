import type {
  Account,
  AccountCutoffState,
  AccountReconciliation,
  ReconciliationBackdatedWarning,
  ReconciliationPreview,
  ReconciliationReasonCode,
  Transaction,
} from "./types";
import { DEFAULT_TIMEZONE } from "./dates";
import { ConflictError, ValidationError } from "./errors";
import { assertIntegerMinor } from "./money";
import { getAccountDeltaMinor } from "./ledger";

export const DEFAULT_BUSINESS_TIMEZONE = DEFAULT_TIMEZONE; // "Asia/Jakarta"

export const RECONCILIATION_REASON_CODES: ReconciliationReasonCode[] = [
  "statement_sync",
  "liability_statement_sync",
  "missing_transactions",
  "bank_fee_or_interest",
  "opening_gap",
  "other",
];

// Pure TypeScript FIPS 180-4 SHA-256 (UTF-8 -> lowercase hex) so browser & server share exact fingerprints.
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, highBits, false);
  view.setUint32(paddedLen - 4, lowBits, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let i = 0; i < paddedLen; i += 64) {
    for (let j = 0; j < 16; j++) w[j] = view.getUint32(i + j * 4, false);
    for (let j = 16; j < 64; j++) {
      const s0 = ((w[j - 15] >>> 7) | (w[j - 15] << 25)) ^ ((w[j - 15] >>> 18) | (w[j - 15] << 14)) ^ (w[j - 15] >>> 3);
      const s1 = ((w[j - 2] >>> 17) | (w[j - 2] << 15)) ^ ((w[j - 2] >>> 19) | (w[j - 2] << 13)) ^ (w[j - 2] >>> 10);
      w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let j = 0; j < 64; j++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[j] + w[j]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((x) => x.toString(16).padStart(8, "0"))
    .join("");
}

/**
 * Parse a business cutoff input into an exact UTC ISO string.
 * Accepts:
 * - Full ISO-8601 timestamp with offset or Z (e.g. "2026-12-22T17:00:00+07:00")
 * - Local datetime string without offset (e.g. "2026-12-22 17:00" or "2026-12-22T17:00")
 *   interpreted in `timeZone` (default "Asia/Jakarta", UTC+07:00 with no DST).
 */
export function parseBusinessCutoffToIso(
  input: string,
  timeZone: string = DEFAULT_BUSINESS_TIMEZONE
): string {
  const trimmed = (input ?? "").trim();
  if (!trimmed) {
    throw new ValidationError("Waktu cutoff wajib diisi.", "invalid_cutoff");
  }
  if (timeZone !== "Asia/Jakarta") {
    throw new ValidationError(`Timezone tidak didukung: ${timeZone}`, "unsupported_timezone");
  }

  // Has explicit timezone offset or trailing Z
  const isoOffsetMatch = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/i
  );
  if (/(?:Z|[+-]\d{2}:\d{2})$/i.test(trimmed)) {
    if (!isoOffsetMatch) {
      throw new ValidationError("Format waktu cutoff tidak valid.", "invalid_cutoff");
    }
    const [, yStr, moStr, dStr, hhStr, mmStr, ssStr = "00"] = isoOffsetMatch;
    const y = Number(yStr);
    const mo = Number(moStr);
    const d = Number(dStr);
    const hh = Number(hhStr);
    const mm = Number(mmStr);
    const ss = Number(ssStr);
    if (mo < 1 || mo > 12 || hh > 23 || mm > 59 || ss > 59) {
      throw new ValidationError("Tanggal/waktu cutoff tidak valid.", "invalid_cutoff");
    }
    const calCheck = new Date(Date.UTC(y, mo - 1, d));
    if (
      calCheck.getUTCFullYear() !== y ||
      calCheck.getUTCMonth() !== mo - 1 ||
      calCheck.getUTCDate() !== d
    ) {
      throw new ValidationError("Tanggal/waktu cutoff tidak valid.", "invalid_cutoff");
    }
    const dt = new Date(trimmed);
    if (Number.isNaN(dt.getTime())) {
      throw new ValidationError("Format waktu cutoff tidak valid.", "invalid_cutoff");
    }
    return dt.toISOString();
  }

  const m = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) {
    throw new ValidationError(
      "Format waktu cutoff harus YYYY-MM-DD HH:mm atau ISO-8601.",
      "invalid_cutoff"
    );
  }
  const [, y, mo, d, hh, mm, ss = "00"] = m;
  const iso = `${y}-${mo}-${d}T${hh}:${mm}:${ss}+07:00`;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) {
    throw new ValidationError("Tanggal/waktu cutoff tidak valid.", "invalid_cutoff");
  }
  // Verify calendar overflow (e.g. 2026-02-31)
  const localCheck = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(dt);
  const parts = Object.fromEntries(localCheck.map((p) => [p.type, p.value]));
  if (
    parts.year !== y ||
    parts.month !== mo ||
    parts.day !== d ||
    parts.hour !== hh ||
    parts.minute !== mm
  ) {
    throw new ValidationError("Tanggal/waktu cutoff tidak valid.", "invalid_cutoff");
  }
  return dt.toISOString();
}

export function formatCutoffForBusinessInput(
  iso: string,
  timeZone: string = DEFAULT_BUSINESS_TIMEZONE
): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(dt)
      .map((p) => [p.type, p.value])
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

export function formatCutoffDisplay(
  iso: string,
  timeZone: string = DEFAULT_BUSINESS_TIMEZONE
): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  const formatted = new Intl.DateTimeFormat("id-ID", {
    timeZone,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(dt);
  return `${formatted} ${timeZone === "Asia/Jakarta" ? "WIB" : timeZone}`;
}

/**
 * Identifies liability accounts solely for UI sign-convention explanations.
 * All accounts share the exact same signed-ledger formula.
 */
export function isLiabilityAccount(account: Pick<Account, "type" | "name">): boolean {
  if (account.type === "credit_card") return true;
  if (account.type === "other") {
    const n = account.name.toLowerCase();
    if (/paylater|spaylater|kredivo|akulaku|kartu kredit|credit card|cicilan|pinjaman|utang|hutang|loan|debt/.test(n)) {
      return true;
    }
  }
  return false;
}

export function getReconciliationDeltaMinor(
  rec: Pick<AccountReconciliation, "account_id" | "status" | "difference_minor" | "cutoff_at">,
  accountId: string,
  cutoffMs?: number
): number {
  if (rec.account_id !== accountId) return 0;
  // Draft reconciliations NEVER affect balances.
  // Both posted and reversed originals remain effective so original + linked reversal net to 0.
  if (rec.status !== "posted" && rec.status !== "reversed") return 0;
  if (cutoffMs !== undefined) {
    const recMs = Date.parse(rec.cutoff_at);
    if (!Number.isFinite(recMs) || recMs > cutoffMs) return 0;
  }
  return assertIntegerMinor(rec.difference_minor, "reconciliation.difference_minor");
}

function buildCanonicalFingerprint(params: {
  accountId: string;
  openingBalanceMinor: number;
  cutoffMs: number;
  txEntries: Array<{ id: string; delta: number }>;
  recEntries: Array<{ id: string; delta: number }>;
}): string {
  const sortedTx = [...params.txEntries].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const sortedRec = [...params.recEntries].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const txNet = sortedTx.reduce((s, r) => s + r.delta, 0);
  const recNet = sortedRec.reduce((s, r) => s + r.delta, 0);
  const txHash = sha256Hex(sortedTx.map((r) => `${r.id}:${r.delta}`).join("\n"));
  const recHash = sha256Hex(sortedRec.map((r) => `${r.id}:${r.delta}`).join("\n"));

  return `v1|acct=${params.accountId}|open=${params.openingBalanceMinor}|cutoff=${params.cutoffMs}|tx=${sortedTx.length}:${txNet}:${txHash}|rec=${sortedRec.length}:${recNet}:${recHash}`;
}

export function computeAccountCutoffState(params: {
  account: Account;
  transactions: Transaction[];
  reconciliations: AccountReconciliation[];
  cutoffAtIso: string;
  businessTimezone?: string;
  beforePostedAtIso?: string | null;
  excludeReconciliationId?: string | null;
}): AccountCutoffState {
  const {
    account,
    transactions,
    reconciliations,
    cutoffAtIso,
    businessTimezone = DEFAULT_BUSINESS_TIMEZONE,
    beforePostedAtIso = null,
    excludeReconciliationId = null,
  } = params;

  const cutoffMs = Date.parse(cutoffAtIso);
  if (!Number.isFinite(cutoffMs)) {
    throw new ValidationError("Timestamp cutoff tidak valid.", "invalid_cutoff");
  }
  const beforePostedMs = beforePostedAtIso ? Date.parse(beforePostedAtIso) : null;
  const opening = assertIntegerMinor(account.opening_balance_minor, "opening_balance_minor");

  const txById = new Map<string, Transaction>();
  for (const tx of transactions) {
    if (!tx.deleted_at) txById.set(tx.id, tx);
  }

  const txEntries: Array<{ id: string; delta: number }> = [];
  let txNet = 0;
  for (const tx of transactions) {
    if (tx.deleted_at || tx.status !== "posted" || tx.is_expected) continue;
    if (tx.account_id !== account.id && tx.destination_account_id !== account.id) continue;
    const txMs = Date.parse(tx.occurred_at);
    if (!Number.isFinite(txMs)) continue;
    let effectiveMs = txMs;
    if (tx.reverses_transaction_id) {
      const orig = txById.get(tx.reverses_transaction_id);
      if (orig) {
        const origMs = Date.parse(orig.occurred_at);
        if (Number.isFinite(origMs) && origMs < effectiveMs) {
          effectiveMs = origMs;
        }
      }
    }
    if (effectiveMs > cutoffMs) continue;
    const delta = getAccountDeltaMinor(tx, account.id);
    txEntries.push({ id: tx.id, delta });
    txNet += delta;
  }

  const recEntries: Array<{ id: string; delta: number }> = [];
  let recNet = 0;
  for (const rec of reconciliations) {
    if (excludeReconciliationId && rec.id === excludeReconciliationId) continue;
    if (rec.account_id !== account.id) continue;
    if (rec.status !== "posted" && rec.status !== "reversed") continue;
    const recCutoffMs = Date.parse(rec.cutoff_at);
    if (!Number.isFinite(recCutoffMs) || recCutoffMs > cutoffMs) continue;
    if (beforePostedMs !== null && rec.posted_at) {
      const pMs = Date.parse(rec.posted_at);
      if (Number.isFinite(pMs) && pMs >= beforePostedMs) continue;
    }
    const delta = assertIntegerMinor(rec.difference_minor, "reconciliation.difference_minor");
    recEntries.push({ id: rec.id, delta });
    recNet += delta;
  }

  const ledgerBalance = assertIntegerMinor(opening + txNet + recNet, "ledger_balance_minor");
  const fingerprint = buildCanonicalFingerprint({
    accountId: account.id,
    openingBalanceMinor: opening,
    cutoffMs,
    txEntries,
    recEntries,
  });

  return {
    account_id: account.id,
    cutoff_at: new Date(cutoffMs).toISOString(),
    business_timezone: businessTimezone,
    opening_balance_minor: opening,
    transaction_net_minor: txNet,
    reconciliation_adjustment_minor: recNet,
    ledger_balance_minor: ledgerBalance,
    ledger_transaction_count: txEntries.length,
    posted_reconciliation_count: recEntries.length,
    ledger_fingerprint: fingerprint,
  };
}

export function getSignConventionNote(account: Pick<Account, "type" | "name">): string {
  if (isLiabilityAccount(account)) {
    return "Akun kewajiban (liabilitas): saldo negatif menunjukkan utang/tagihan berjalan. Nilai yang semakin negatif berarti kewajiban bertambah. Jangan masukkan sisa limit kredit.";
  }
  return "Akun aset: saldo positif menunjukkan dana tersedia. Pembayaran kartu/paylater dicatat sebagai transfer keluar dari akun aset ke akun kewajiban.";
}

export function describeReconciliationEffect(
  account: Pick<Account, "type" | "name">,
  differenceMinor: number
): string {
  if (differenceMinor === 0) {
    return "Saldo buku sudah cocok dengan saldo real (tidak berubah). Penyesuaian nol akan disimpan sebagai jejak audit.";
  }
  if (isLiabilityAccount(account)) {
    if (differenceMinor < 0) {
      return "Selisih negatif: kewajiban/utang bertambah (saldo menjadi lebih negatif).";
    }
    return "Selisih positif: kewajiban/utang berkurang (saldo bergerak mendekati nol).";
  }
  if (differenceMinor > 0) {
    return "Selisih positif: saldo aset bertambah untuk menyamai saldo real.";
  }
  return "Selisih negatif: saldo aset berkurang untuk menyamai saldo real.";
}

export function detectBackdatedReconciliationWarning(params: {
  reconciliation: AccountReconciliation;
  account: Account;
  transactions: Transaction[];
  reconciliations: AccountReconciliation[];
}): ReconciliationBackdatedWarning {
  const { reconciliation, account, transactions, reconciliations } = params;
  const current = computeAccountCutoffState({
    account,
    transactions,
    reconciliations,
    cutoffAtIso: reconciliation.cutoff_at,
    businessTimezone: reconciliation.business_timezone || DEFAULT_BUSINESS_TIMEZONE,
    excludeReconciliationId: reconciliation.id,
  });

  const staleDelta = current.ledger_balance_minor - reconciliation.ledger_balance_minor;
  const staleTxCountDelta = current.ledger_transaction_count - reconciliation.ledger_transaction_count;
  const isStale =
    current.ledger_fingerprint !== reconciliation.ledger_fingerprint ||
    staleDelta !== 0 ||
    staleTxCountDelta !== 0;

  return {
    reconciliation_id: reconciliation.id,
    account_id: reconciliation.account_id,
    cutoff_at: reconciliation.cutoff_at,
    business_timezone: reconciliation.business_timezone || DEFAULT_BUSINESS_TIMEZONE,
    is_stale: isStale,
    snapshot_ledger_balance_minor: reconciliation.ledger_balance_minor,
    current_ledger_balance_minor: current.ledger_balance_minor,
    stale_delta_minor: staleDelta,
    snapshot_transaction_count: reconciliation.ledger_transaction_count,
    current_transaction_count: current.ledger_transaction_count,
    stale_tx_count_delta: staleTxCountDelta,
    snapshot_fingerprint: reconciliation.ledger_fingerprint,
    current_fingerprint: current.ledger_fingerprint,
  };
}

export function buildReconciliationPreview(params: {
  account: Account;
  transactions: Transaction[];
  reconciliations: AccountReconciliation[];
  cutoffInput: string;
  businessTimezone?: string;
  realBalanceMinor: number;
}): ReconciliationPreview {
  const {
    account,
    transactions,
    reconciliations,
    cutoffInput,
    businessTimezone = DEFAULT_BUSINESS_TIMEZONE,
    realBalanceMinor,
  } = params;

  const validReal = assertIntegerMinor(realBalanceMinor, "real_balance_minor");
  const cutoffIso = parseBusinessCutoffToIso(cutoffInput, businessTimezone);
  const cutoffState = computeAccountCutoffState({
    account,
    transactions,
    reconciliations,
    cutoffAtIso: cutoffIso,
    businessTimezone,
  });
  const diffMinor = assertIntegerMinor(
    validReal - cutoffState.ledger_balance_minor,
    "difference_minor"
  );
  const liability = isLiabilityAccount(account);

  // Latest active posted reconciliation for this account (if any) to surface live backdated warnings
  const latestPosted = [...reconciliations]
    .filter((r) => r.account_id === account.id && r.status === "posted" && !r.reversal_of)
    .sort((a, b) => Date.parse(b.cutoff_at) - Date.parse(a.cutoff_at))[0];

  const warning = latestPosted
    ? detectBackdatedReconciliationWarning({
        reconciliation: latestPosted,
        account,
        transactions,
        reconciliations,
      })
    : null;

  return {
    account_id: account.id,
    account_name: account.name,
    account_type: account.type,
    currency: account.currency,
    is_liability: liability,
    cutoff_at: cutoffState.cutoff_at,
    business_timezone: businessTimezone,
    opening_balance_minor: cutoffState.opening_balance_minor,
    ledger_balance_minor: cutoffState.ledger_balance_minor,
    real_balance_minor: validReal,
    difference_minor: diffMinor,
    ledger_transaction_count: cutoffState.ledger_transaction_count,
    reconciliation_adjustment_minor: cutoffState.reconciliation_adjustment_minor,
    ledger_fingerprint: cutoffState.ledger_fingerprint,
    effect_summary: describeReconciliationEffect(account, diffMinor),
    sign_convention_note: getSignConventionNote(account),
    backdated_warning: warning?.is_stale ? warning : null,
  };
}

export function assertCanPostReconciliation(
  rec: Pick<AccountReconciliation, "status" | "reversal_of">
): void {
  if (rec.reversal_of) {
    throw new ConflictError(
      "Baris reversal rekonsiliasi tidak dapat diposting ulang.",
      "cannot_post_reversal"
    );
  }
  if (rec.status !== "draft") {
    throw new ConflictError(
      "Hanya draft rekonsiliasi yang dapat diposting.",
      "reconciliation_not_draft"
    );
  }
}

export function assertCanReverseReconciliation(
  rec: Pick<AccountReconciliation, "status" | "reversal_of" | "reversed_at" | "reversed_by_id">,
  reason: string
): string {
  const trimmed = (reason ?? "").trim();
  if (!trimmed) {
    throw new ValidationError(
      "Alasan pembalikan (reversal) rekonsiliasi wajib diisi.",
      "reconciliation_reason_required"
    );
  }
  if (rec.reversal_of) {
    throw new ConflictError(
      "Baris reversal rekonsiliasi tidak dapat dibalik ulang.",
      "cannot_reverse_reversal"
    );
  }
  if (rec.status === "reversed" || rec.reversed_at || rec.reversed_by_id) {
    throw new ConflictError(
      "Rekonsiliasi ini sudah dibalik (reversed) sebelumnya.",
      "reconciliation_already_reversed"
    );
  }
  if (rec.status !== "posted") {
    throw new ConflictError(
      "Hanya rekonsiliasi berstatus posted yang dapat dibalik.",
      "reconciliation_not_posted"
    );
  }
  return trimmed;
}
