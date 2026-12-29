import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Account, Category, Transaction } from "@/domain/types";
import {
  SEARCH_HISTORY_STORAGE_KEY,
  clearRecentSearchQueries,
  normalizeSearchQuery,
  parseSearchAmountMinor,
  parseSearchLimit,
  readRecentSearchQueries,
  recordRecentSearchQuery,
  runGlobalSearchInMemory,
} from "@/domain/search";

const ROOT = process.cwd();

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

function makeAccount(overrides: Partial<Account> = {}): Account {
  return {
    id: overrides.id ?? "acc-1",
    owner_id: overrides.owner_id ?? "owner-a",
    name: overrides.name ?? "BCA Mobile",
    type: overrides.type ?? "bank",
    currency: overrides.currency ?? "IDR",
    opening_balance_minor: overrides.opening_balance_minor ?? 0,
    institution: overrides.institution ?? "Bank Central Asia",
    icon: overrides.icon ?? "building-2",
    color: overrides.color ?? "azure",
    is_archived: overrides.is_archived ?? false,
    created_at: overrides.created_at ?? "2026-12-01T00:00:00.000Z",
    updated_at: overrides.updated_at ?? "2026-12-01T00:00:00.000Z",
  };
}

function makeCategory(overrides: Partial<Category> = {}): Category {
  return {
    id: overrides.id ?? "cat-1",
    owner_id: overrides.owner_id ?? "owner-a",
    name: overrides.name ?? "Food & Groceries",
    kind: overrides.kind ?? "expense",
    parent_id: overrides.parent_id ?? null,
    icon: overrides.icon ?? "utensils",
    color: overrides.color ?? "ochre",
    is_archived: overrides.is_archived ?? false,
    created_at: overrides.created_at ?? "2026-12-01T00:00:00.000Z",
    updated_at: overrides.updated_at ?? "2026-12-01T00:00:00.000Z",
  };
}

function makeTx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: overrides.id ?? "tx-1",
    owner_id: overrides.owner_id ?? "owner-a",
    occurred_at: overrides.occurred_at ?? "2026-12-20T05:00:00.000Z",
    local_date: overrides.local_date ?? "2026-12-20",
    type: overrides.type ?? "expense",
    status: overrides.status ?? "posted",
    is_expected: overrides.is_expected ?? false,
    is_refund: overrides.is_refund ?? false,
    adjustment_direction: overrides.adjustment_direction ?? null,
    account_id: overrides.account_id ?? "acc-1",
    destination_account_id: overrides.destination_account_id ?? null,
    transfer_group_id: overrides.transfer_group_id ?? null,
    amount_minor: overrides.amount_minor ?? 45000,
    currency: overrides.currency ?? "IDR",
    category_id: overrides.category_id ?? "cat-1",
    category_name_snapshot: overrides.category_name_snapshot ?? "Food & Groceries",
    merchant: overrides.merchant ?? null,
    description: overrides.description ?? "",
    notes: overrides.notes ?? "",
    input_source: overrides.input_source ?? "manual",
    ai_confidence: null,
    ai_field_confidence: null,
    receipt_id: null,
    external_id: null,
    idempotency_key: null,
    deleted_at: overrides.deleted_at ?? null,
    created_at: overrides.created_at ?? "2026-12-20T05:00:00.000Z",
    updated_at: overrides.updated_at ?? "2026-12-20T05:00:00.000Z",
    tags: overrides.tags ?? [],
    splits: overrides.splits ?? [],
  };
}

describe("Global Search domain helpers", () => {
  it("normalizes search queries and rejects empty or overly long input", () => {
    expect(normalizeSearchQuery("  indomaret  ")).toBe("indomaret");
    expect(normalizeSearchQuery("")).toBeNull();
    expect(normalizeSearchQuery("   \t\n ")).toBeNull();
    expect(normalizeSearchQuery("a".repeat(101))).toBeNull();
    expect(normalizeSearchQuery("a".repeat(100))).toHaveLength(100);
  });

  it("normalizes numeric amount inputs identically under IDR 0-decimal minor units", () => {
    expect(parseSearchAmountMinor("150000")).toBe(150000);
    expect(parseSearchAmountMinor("150.000")).toBe(150000);
    expect(parseSearchAmountMinor("150,000")).toBe(150000);
    expect(parseSearchAmountMinor("Rp150.000")).toBe(150000);
    expect(parseSearchAmountMinor("Rp 150.000")).toBe(150000);
    expect(parseSearchAmountMinor("rp 150000")).toBe(150000);
    expect(parseSearchAmountMinor("-150000")).toBeNull();
    expect(parseSearchAmountMinor("0")).toBeNull();
    expect(parseSearchAmountMinor("indomaret")).toBeNull();
  });

  it("clamps search group limit between 1 and 20 with default 8", () => {
    expect(parseSearchLimit(undefined)).toBe(8);
    expect(parseSearchLimit(null)).toBe(8);
    expect(parseSearchLimit("abc")).toBe(8);
    expect(parseSearchLimit("0")).toBe(8);
    expect(parseSearchLimit("2")).toBe(2);
    expect(parseSearchLimit("99")).toBe(20);
  });

  it("matches merchant, description typo, exact amount, account institution, and excludes deleted/archived", () => {
    const accounts = [
      makeAccount({ id: "acc-bca", name: "BCA Mobile", institution: "Bank Central Asia" }),
      makeAccount({ id: "acc-old", name: "Old BCA", institution: "BCA", is_archived: true }),
    ];
    const categories = [
      makeCategory({ id: "cat-food", name: "Food & Groceries", kind: "expense" }),
      makeCategory({ id: "cat-old", name: "Food Archived", kind: "expense", is_archived: true }),
    ];
    const transactions = [
      makeTx({
        id: "tx-merch",
        account_id: "acc-bca",
        merchant: "Indomaret",
        description: "Belanja harian",
        amount_minor: 45000,
      }),
      makeTx({
        id: "tx-desc",
        account_id: "acc-bca",
        merchant: null,
        description: "Indomaret Sosis",
        amount_minor: 25000,
      }),
      makeTx({
        id: "tx-amt",
        account_id: "acc-bca",
        description: "Beli headset",
        amount_minor: 150000,
      }),
      makeTx({
        id: "tx-del",
        account_id: "acc-bca",
        merchant: "Indomaret",
        description: "Deleted row",
        deleted_at: "2026-12-21T00:00:00.000Z",
      }),
    ];

    const typoRes = runGlobalSearchInMemory({
      query: "indomart",
      amountMinor: null,
      limit: 8,
      accounts,
      categories,
      transactions,
    });
    expect(typoRes.transactions.map((t) => t.id)).toContain("tx-merch");
    expect(typoRes.transactions.map((t) => t.id)).toContain("tx-desc");
    expect(typoRes.transactions.map((t) => t.id)).not.toContain("tx-del");

    const amtRes = runGlobalSearchInMemory({
      query: "Rp150.000",
      amountMinor: 150000,
      limit: 8,
      accounts,
      categories,
      transactions,
    });
    expect(amtRes.transactions.map((t) => t.id)).toEqual(["tx-amt"]);

    const instRes = runGlobalSearchInMemory({
      query: "Central Asia",
      amountMinor: null,
      limit: 8,
      accounts,
      categories,
      transactions,
    });
    expect(instRes.accounts.map((a) => a.id)).toEqual(["acc-bca"]);

    const archCatRes = runGlobalSearchInMemory({
      query: "Food",
      amountMinor: null,
      limit: 8,
      accounts,
      categories,
      transactions,
    });
    expect(archCatRes.categories.map((c) => c.id)).toEqual(["cat-food"]);
  });

  it("stores up to 5 distinct recent search queries in sessionStorage and clears cleanly", () => {
    const storage = makeMemoryStorage();
    recordRecentSearchQuery("Indomaret", storage);
    recordRecentSearchQuery("BCA", storage);
    recordRecentSearchQuery("indomaret", storage);
    recordRecentSearchQuery("Kopi", storage);
    recordRecentSearchQuery("Listrik", storage);
    recordRecentSearchQuery("Shopee", storage);
    recordRecentSearchQuery("Grab", storage);

    expect(readRecentSearchQueries(storage)).toEqual([
      "Grab",
      "Shopee",
      "Listrik",
      "Kopi",
      "indomaret",
    ]);
    expect(storage.getItem(SEARCH_HISTORY_STORAGE_KEY)).toBeTruthy();

    clearRecentSearchQueries(storage);
    expect(readRecentSearchQueries(storage)).toEqual([]);
  });
});

describe("Brand-consistent favicon & PWA metadata", () => {
  it("renders public/icon.svg matching BrandMark metallic gradient, radius, and lucide WalletCards paths", () => {
    const svg = fs.readFileSync(path.join(ROOT, "public/icon.svg"), "utf8");
    expect(svg).toContain('viewBox="0 0 128 128"');
    expect(svg).toContain("#d8d8d8");
    expect(svg).toContain("#8d8d8d");
    expect(svg).toContain("#525252");
    expect(svg).toContain('rx="44"');
    expect(svg).toContain("M3 9a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2");
    expect(svg).toContain(
      "M3 11h3c.8 0 1.6.3 2.1.9l1.1.9c1.6 1.6 4.1 1.6 5.7 0l1.1-.9c.5-.5 1.3-.9 2.1-.9H21"
    );
    // Must replace the old credit-card-with-chip circle glyph
    expect(svg).not.toContain('<circle cx="84" cy="64"');
    expect(svg).not.toContain("#0f766e");
  });

  it("declares explicit icons metadata in src/app/layout.tsx", () => {
    const layout = fs.readFileSync(path.join(ROOT, "src/app/layout.tsx"), "utf8");
    expect(layout).toContain("icons:");
    expect(layout).toContain('url: "/icon.svg"');
    expect(layout).toContain('url: "/icons/icon-192.png"');
    expect(layout).toContain('shortcut: "/icon.svg"');
    expect(layout).toContain('url: "/icons/apple-touch-icon.png"');
  });

  it("bumps static service worker cache version so updated icon.svg is refetched", () => {
    const sw = fs.readFileSync(path.join(ROOT, "public/sw.js"), "utf8");
    expect(sw).not.toContain('const CACHE_NAME = "mtp-static-v1";');
    expect(sw).not.toContain('const CACHE_NAME = "mtp-static-v2";');
    expect(sw).toMatch(/const CACHE_NAME = "mtp-static-v\d+";/);
  });
});
