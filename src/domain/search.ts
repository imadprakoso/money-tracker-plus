import type {
  Account,
  AccountType,
  Category,
  CategoryKind,
  CurrencyCode,
  Transaction,
  TransactionStatus,
  TransactionType,
} from "./types";

export const SEARCH_MIN_QUERY_LENGTH = 1;
export const SEARCH_MAX_QUERY_LENGTH = 100;
export const SEARCH_DEFAULT_LIMIT = 8;
export const SEARCH_MAX_LIMIT = 20;
export const SEARCH_HISTORY_STORAGE_KEY = "mtp-recent-searches";
export const SEARCH_HISTORY_MAX_ITEMS = 5;

export interface GlobalSearchTransactionHit {
  id: string;
  occurred_at: string;
  local_date: string;
  type: TransactionType;
  status: TransactionStatus;
  amount_minor: number;
  currency: CurrencyCode;
  merchant: string | null;
  description: string;
  category_name_snapshot: string | null;
  account_name: string | null;
  notes: string;
  rank: number;
}

export interface GlobalSearchAccountHit {
  id: string;
  name: string;
  type: AccountType;
  currency: CurrencyCode;
  institution: string | null;
  rank: number;
}

export interface GlobalSearchCategoryHit {
  id: string;
  name: string;
  kind: CategoryKind;
  rank: number;
}

export interface GlobalSearchResult {
  query: string;
  transactions: GlobalSearchTransactionHit[];
  accounts: GlobalSearchAccountHit[];
  categories: GlobalSearchCategoryHit[];
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function normalizeSearchQuery(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (
    trimmed.length < SEARCH_MIN_QUERY_LENGTH ||
    trimmed.length > SEARCH_MAX_QUERY_LENGTH
  ) {
    return null;
  }
  return trimmed;
}

export function parseSearchLimit(raw: string | null | undefined): number {
  if (!raw) return SEARCH_DEFAULT_LIMIT;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return SEARCH_DEFAULT_LIMIT;
  return Math.min(parsed, SEARCH_MAX_LIMIT);
}

/**
 * Normalizes numeric search strings (e.g. "150000", "150.000", "150,000", "Rp150.000")
 * into exact IDR minor units (0 decimals in src/domain/money.ts).
 */
export function parseSearchAmountMinor(rawQuery: string): number | null {
  const trimmed = rawQuery.trim();
  if (!trimmed || trimmed.startsWith("-")) return null;
  const cleaned = trimmed.replace(/^rp\.?\s*/i, "").replace(/[.,\s]/g, "");
  if (!/^\d+$/.test(cleaned)) return null;
  const parsed = Number(cleaned);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) return null;
  return parsed;
}

function buildTrigrams(input: string): Set<string> {
  const normalized = input.toLowerCase().trim().replace(/\s+/g, " ");
  if (!normalized) return new Set();
  const padded = `  ${normalized} `;
  const grams = new Set<string>();
  for (let i = 0; i <= padded.length - 3; i += 1) {
    grams.add(padded.slice(i, i + 3));
  }
  return grams;
}

export function trigramSimilarity(a: string, b: string): number {
  const ga = buildTrigrams(a);
  const gb = buildTrigrams(b);
  if (ga.size === 0 || gb.size === 0) return 0;
  let intersect = 0;
  for (const g of ga) {
    if (gb.has(g)) intersect += 1;
  }
  const union = ga.size + gb.size - intersect;
  return union === 0 ? 0 : intersect / union;
}

export function trigramWordSimilarity(query: string, text: string): number {
  const q = query.toLowerCase().trim();
  const t = text.toLowerCase().trim();
  if (!q || !t) return 0;
  if (t.includes(q)) return 1;
  const tokens = t.split(/[\s,.;:/\\|()-]+/).filter(Boolean);
  let best = trigramSimilarity(q, t);
  for (const tok of tokens) {
    const sim = trigramSimilarity(q, tok);
    if (sim > best) best = sim;
  }
  return best;
}

function roundRank(score: number): number {
  return Math.round(score * 10000) / 10000;
}

function scoreTextMatch(query: string, text: string | null | undefined): number {
  if (!text) return 0;
  const lowerQ = query.toLowerCase();
  const lowerT = text.toLowerCase();
  if (lowerT === lowerQ) return 1.0;
  if (lowerT.includes(lowerQ)) return 0.92;
  const wordSim = trigramWordSimilarity(lowerQ, lowerT);
  const fullSim = trigramSimilarity(lowerQ, lowerT);
  const best = Math.max(wordSim, fullSim);
  return best >= 0.35 ? best : 0;
}

export function runGlobalSearchInMemory(params: {
  query: string;
  amountMinor: number | null;
  limit: number;
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
}): Omit<GlobalSearchResult, "query"> {
  const { query, amountMinor, limit, accounts, categories, transactions } = params;
  const lowerQ = query.toLowerCase();
  const accountNameById = new Map(accounts.map((a) => [a.id, a.name]));

  const txHits: GlobalSearchTransactionHit[] = [];
  for (const tx of transactions) {
    if (tx.deleted_at) continue;
    const exactAmount = amountMinor !== null && tx.amount_minor === amountMinor;
    const merchantScore = scoreTextMatch(lowerQ, tx.merchant);
    const descScore = scoreTextMatch(lowerQ, tx.description) * 0.95;
    const notesScore = scoreTextMatch(lowerQ, tx.notes) * 0.85;
    const catScore = scoreTextMatch(lowerQ, tx.category_name_snapshot) * 0.75;
    const textScore = Math.max(merchantScore, descScore, notesScore, catScore);
    if (!exactAmount && textScore <= 0) continue;

    txHits.push({
      id: tx.id,
      occurred_at: tx.occurred_at,
      local_date: tx.local_date,
      type: tx.type,
      status: tx.status,
      amount_minor: tx.amount_minor,
      currency: tx.currency,
      merchant: tx.merchant,
      description: tx.description,
      category_name_snapshot: tx.category_name_snapshot,
      account_name: accountNameById.get(tx.account_id) ?? null,
      notes: tx.notes,
      rank: roundRank((exactAmount ? 2.0 : 0) + textScore),
    });
  }

  txHits.sort((a, b) => {
    if (b.rank !== a.rank) return b.rank - a.rank;
    if (a.local_date !== b.local_date) return b.local_date.localeCompare(a.local_date);
    return b.occurred_at.localeCompare(a.occurred_at);
  });

  const accHits: GlobalSearchAccountHit[] = [];
  for (const acc of accounts) {
    if (acc.is_archived) continue;
    const nameScore = scoreTextMatch(lowerQ, acc.name);
    const instScore = scoreTextMatch(lowerQ, acc.institution) * 0.9;
    const score = Math.max(nameScore, instScore);
    if (score <= 0) continue;
    accHits.push({
      id: acc.id,
      name: acc.name,
      type: acc.type,
      currency: acc.currency,
      institution: acc.institution,
      rank: roundRank(score),
    });
  }
  accHits.sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name));

  const catHits: GlobalSearchCategoryHit[] = [];
  for (const cat of categories) {
    if (cat.is_archived) continue;
    const score = scoreTextMatch(lowerQ, cat.name);
    if (score <= 0) continue;
    catHits.push({
      id: cat.id,
      name: cat.name,
      kind: cat.kind,
      rank: roundRank(score),
    });
  }
  catHits.sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name));

  return {
    transactions: txHits.slice(0, limit),
    accounts: accHits.slice(0, limit),
    categories: catHits.slice(0, limit),
  };
}

function getDefaultSessionStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function readRecentSearchQueries(
  storage: StorageLike | null = getDefaultSessionStorage()
): string[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(SEARCH_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
      .slice(0, SEARCH_HISTORY_MAX_ITEMS);
  } catch {
    return [];
  }
}

export function recordRecentSearchQuery(
  query: string,
  storage: StorageLike | null = getDefaultSessionStorage()
): string[] {
  const normalized = normalizeSearchQuery(query);
  if (!normalized || !storage) return readRecentSearchQueries(storage);
  const prev = readRecentSearchQueries(storage);
  const lower = normalized.toLowerCase();
  const next = [
    normalized,
    ...prev.filter((item) => item.toLowerCase() !== lower),
  ].slice(0, SEARCH_HISTORY_MAX_ITEMS);
  try {
    storage.setItem(SEARCH_HISTORY_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore sessionStorage quota errors
  }
  return next;
}

export function clearRecentSearchQueries(
  storage: StorageLike | null = getDefaultSessionStorage()
): void {
  if (!storage) return;
  try {
    storage.removeItem(SEARCH_HISTORY_STORAGE_KEY);
  } catch {
    // Ignore sessionStorage errors
  }
}
