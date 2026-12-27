import { ValidationError } from "@/domain/errors";
import type { TransactionVisibilityView } from "@/domain/transaction-visibility";
import type { CurrencyCode, TransactionStatus, TransactionType } from "@/domain/types";

export const DEFAULT_TRANSACTION_PAGE_LIMIT = 20;
export const MAX_TRANSACTION_PAGE_LIMIT = 100;
const MAX_CURSOR_LENGTH = 1024;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.(\d{1,9}))?(?:Z|[+-]\d{2}:\d{2})$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;
const VALID_CURRENCIES = new Set<string>(["IDR", "USD", "SGD", "JPY"]);
const VALID_TYPES = new Set<string>(["income", "expense", "transfer", "adjustment"]);
const VALID_STATUSES = new Set<string>(["draft", "posted", "voided"]);
const VALID_VIEWS = new Set<string>(["active", "drafts", "audit"]);

export interface TransactionCursorPayload {
  local_date: string;
  occurred_at: string;
  id: string;
}

export interface ParsedTransactionPageQuery {
  limit: number;
  cursor: TransactionCursorPayload | null;
  currency?: CurrencyCode;
  startDate?: string;
  endDate?: string;
  accountId?: string;
  categoryId?: string;
  type?: TransactionType;
  status?: TransactionStatus | "voided";
  view?: TransactionVisibilityView;
  tag?: string;
  search?: string;
}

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

export function isValidIsoTimestamp(value: string): boolean {
  const match = value.match(ISO_TS_RE);
  if (!match) return false;
  if (!isValidIsoDate(value.slice(0, 10))) return false;
  return Number.isFinite(Date.parse(value));
}

export function parseIsoToNanos(iso: string): bigint {
  const match = iso.match(ISO_TS_RE);
  const wholeIso = match
    ? iso.replace(/\.\d+(?=(?:Z|[+-]\d{2}:\d{2})$)/, "")
    : iso;
  const ms = Date.parse(wholeIso);
  if (!Number.isFinite(ms)) {
    throw new ValidationError("Timestamp cursor tidak valid.", "invalid_cursor");
  }
  const fracStr = (match?.[1] ?? "").padEnd(9, "0").slice(0, 9);
  return BigInt(Math.trunc(ms / 1000)) * 1_000_000_000n + BigInt(fracStr);
}

export function compareTransactionsDesc(
  a: TransactionCursorPayload,
  b: TransactionCursorPayload
): number {
  if (a.local_date !== b.local_date) {
    return b.local_date > a.local_date ? 1 : -1;
  }
  const aNs = parseIsoToNanos(a.occurred_at);
  const bNs = parseIsoToNanos(b.occurred_at);
  if (aNs !== bNs) {
    return bNs > aNs ? 1 : -1;
  }
  const aId = a.id.toLowerCase();
  const bId = b.id.toLowerCase();
  if (aId === bId) return 0;
  return bId > aId ? 1 : -1;
}

export function isAfterTransactionCursor(
  row: TransactionCursorPayload,
  cursor: TransactionCursorPayload
): boolean {
  return compareTransactionsDesc(row, cursor) > 0;
}

export function encodeTransactionCursor(payload: TransactionCursorPayload): string {
  if (!isValidIsoDate(payload.local_date)) {
    throw new ValidationError("Tanggal cursor tidak valid.", "invalid_cursor");
  }
  if (!isValidIsoTimestamp(payload.occurred_at)) {
    throw new ValidationError("Timestamp cursor tidak valid.", "invalid_cursor");
  }
  if (!UUID_RE.test(payload.id)) {
    throw new ValidationError("ID cursor tidak valid.", "invalid_cursor");
  }
  const raw = JSON.stringify({
    v: 1,
    d: payload.local_date,
    o: payload.occurred_at,
    i: payload.id,
  });
  return Buffer.from(raw, "utf8").toString("base64url");
}

export function decodeTransactionCursor(token: string): TransactionCursorPayload {
  const trimmed = token.trim();
  if (!trimmed || trimmed.length > MAX_CURSOR_LENGTH || !BASE64URL_RE.test(trimmed)) {
    throw new ValidationError("Cursor paginasi tidak valid.", "invalid_cursor");
  }
  let parsed: unknown;
  try {
    const json = Buffer.from(trimmed, "base64url").toString("utf8");
    parsed = JSON.parse(json);
  } catch {
    throw new ValidationError("Cursor paginasi tidak valid.", "invalid_cursor");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ValidationError("Cursor paginasi tidak valid.", "invalid_cursor");
  }
  const obj = parsed as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  if (keys.join(",") !== "d,i,o,v" || obj.v !== 1) {
    throw new ValidationError("Cursor paginasi tidak valid.", "invalid_cursor");
  }
  if (
    typeof obj.d !== "string" ||
    typeof obj.o !== "string" ||
    typeof obj.i !== "string" ||
    !isValidIsoDate(obj.d) ||
    !isValidIsoTimestamp(obj.o) ||
    !UUID_RE.test(obj.i)
  ) {
    throw new ValidationError("Cursor paginasi tidak valid.", "invalid_cursor");
  }
  return {
    local_date: obj.d,
    occurred_at: obj.o,
    id: obj.i,
  };
}

export function parseTransactionPageQuery(
  sp: URLSearchParams
): ParsedTransactionPageQuery {
  const limitRaw = sp.get("limit");
  let limit = DEFAULT_TRANSACTION_PAGE_LIMIT;
  if (limitRaw !== null && limitRaw !== "") {
    if (!/^\d+$/.test(limitRaw)) {
      throw new ValidationError("Parameter limit harus berupa bilangan bulat 1–100.", "invalid_limit");
    }
    const parsedLimit = Number(limitRaw);
    if (!Number.isSafeInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > MAX_TRANSACTION_PAGE_LIMIT) {
      throw new ValidationError("Parameter limit harus berada di antara 1 dan 100.", "invalid_limit");
    }
    limit = parsedLimit;
  }

  const cursorRaw = sp.get("cursor");
  const cursor = cursorRaw !== null && cursorRaw !== "" ? decodeTransactionCursor(cursorRaw) : null;

  const currencyRaw = sp.get("currency");
  let currency: CurrencyCode | undefined;
  if (currencyRaw) {
    if (!VALID_CURRENCIES.has(currencyRaw)) {
      throw new ValidationError("Parameter currency tidak valid.", "invalid_currency");
    }
    currency = currencyRaw as CurrencyCode;
  }

  const startDateRaw = sp.get("startDate");
  const startDate = startDateRaw || undefined;
  if (startDate && !isValidIsoDate(startDate)) {
    throw new ValidationError("Parameter startDate tidak valid (YYYY-MM-DD).", "invalid_date");
  }

  const endDateRaw = sp.get("endDate");
  const endDate = endDateRaw || undefined;
  if (endDate && !isValidIsoDate(endDate)) {
    throw new ValidationError("Parameter endDate tidak valid (YYYY-MM-DD).", "invalid_date");
  }

  if (startDate && endDate && startDate > endDate) {
    throw new ValidationError("startDate tidak boleh lebih besar dari endDate.", "invalid_date_range");
  }

  const accountIdRaw = sp.get("accountId");
  const accountId = accountIdRaw || undefined;
  if (accountId && !UUID_RE.test(accountId)) {
    throw new ValidationError("Parameter accountId tidak valid.", "invalid_account_id");
  }

  const categoryIdRaw = sp.get("categoryId");
  const categoryId = categoryIdRaw || undefined;
  if (categoryId && !UUID_RE.test(categoryId)) {
    throw new ValidationError("Parameter categoryId tidak valid.", "invalid_category_id");
  }

  const typeRaw = sp.get("type");
  let type: TransactionType | undefined;
  if (typeRaw) {
    if (!VALID_TYPES.has(typeRaw)) {
      throw new ValidationError("Parameter type tidak valid.", "invalid_type");
    }
    type = typeRaw as TransactionType;
  }

  const statusRaw = sp.get("status");
  let status: TransactionStatus | "voided" | undefined;
  if (statusRaw) {
    if (!VALID_STATUSES.has(statusRaw)) {
      throw new ValidationError("Parameter status tidak valid.", "invalid_status");
    }
    status = statusRaw as TransactionStatus | "voided";
  }

  let view: TransactionVisibilityView | undefined;
  if (sp.has("view")) {
    const viewRaw = sp.get("view") ?? "";
    if (!VALID_VIEWS.has(viewRaw)) {
      throw new ValidationError(
        "Parameter view tidak valid. Gunakan active, drafts, atau audit.",
        "invalid_view"
      );
    }
    view = viewRaw as TransactionVisibilityView;
  }

  const tag = sp.get("tag")?.trim() || undefined;
  if (tag && tag.length > 40) {
    throw new ValidationError("Parameter tag terlalu panjang.", "invalid_tag");
  }

  const search = sp.get("search")?.trim() || undefined;
  if (search && search.length > 200) {
    throw new ValidationError("Parameter search terlalu panjang.", "invalid_search");
  }

  return {
    limit,
    cursor,
    currency,
    startDate,
    endDate,
    accountId,
    categoryId,
    type,
    status,
    view,
    tag,
    search,
  };
}

export function buildTransactionPageOrFilter(params: {
  cursor: TransactionCursorPayload | null;
  accountId?: string;
  view?: TransactionVisibilityView;
}): string | null {
  const { cursor, accountId, view } = params;
  const accountExpr = accountId
    ? `account_id.eq.${accountId},destination_account_id.eq.${accountId}`
    : null;
  const cursorExpr = cursor
    ? `local_date.lt.${cursor.local_date},` +
      `and(local_date.eq.${cursor.local_date},occurred_at.lt."${cursor.occurred_at}"),` +
      `and(local_date.eq.${cursor.local_date},occurred_at.eq."${cursor.occurred_at}",id.lt.${cursor.id})`
    : null;
  const auditExpr =
    view === "audit"
      ? "voided_at.not.is.null,reverses_transaction_id.not.is.null"
      : null;

  const clauses = [accountExpr, cursorExpr, auditExpr].filter(
    (expr): expr is string => Boolean(expr)
  );
  if (clauses.length === 0) return null;
  if (clauses.length === 1) return clauses[0];
  return `and(${clauses.map((c) => `or(${c})`).join(",")})`;
}
