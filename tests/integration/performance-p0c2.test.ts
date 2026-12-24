import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  compareTransactionsDesc,
  decodeTransactionCursor,
  parseIsoToNanos,
} from "@/lib/data/transaction-cursor";
import { filterTransactions } from "@/domain/ledger";
import type { Transaction } from "@/domain/types";

const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER_OWNER = "99999999-9999-4999-8999-999999999999";
const ACC_1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const ACC_2 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const ACC_USD = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3";
const CAT_FOOD = "cccccccc-cccc-4ccc-8ccc-ccccccccccc1";
const CAT_TRANS = "cccccccc-cccc-4ccc-8ccc-ccccccccccc2";

const hoisted = vi.hoisted(() => ({
  mockSessionUser: { id: "11111111-1111-4111-8111-111111111111", email: "owner@example.com" } as {
    id: string;
    email: string;
  } | null,
  mockRepo: null as unknown,
}));

vi.mock("@/lib/auth", () => ({
  requireSessionUser: vi.fn(async () => {
    if (!hoisted.mockSessionUser) {
      return {
        response: new Response(JSON.stringify({ error: "Unauthorized" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        }),
      };
    }
    return { user: hoisted.mockSessionUser };
  }),
}));

vi.mock("@/lib/data", () => ({
  getRepository: vi.fn(async () => hoisted.mockRepo),
}));

import { SupabaseLedgerRepository } from "@/lib/data/supabase-repository";
import { LocalLedgerRepository } from "@/lib/data/local-repository";
import { GET as listTransactionsRoute } from "@/app/api/transactions/route";

function splitTopLevel(expr: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inQuotes = false;
  let start = 0;
  for (let i = 0; i < expr.length; i += 1) {
    const ch = expr[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes) {
      if (ch === "(") depth += 1;
      else if (ch === ")") depth -= 1;
      else if (ch === "," && depth === 0) {
        parts.push(expr.slice(start, i));
        start = i + 1;
      }
    }
  }
  parts.push(expr.slice(start));
  return parts;
}

function evalPostgrestExpr(row: Record<string, unknown>, expr: string): boolean {
  const trimmed = expr.trim();
  if (trimmed.startsWith("and(") && trimmed.endsWith(")")) {
    return splitTopLevel(trimmed.slice(4, -1)).every((p) => evalPostgrestExpr(row, p));
  }
  if (trimmed.startsWith("or(") && trimmed.endsWith(")")) {
    return splitTopLevel(trimmed.slice(3, -1)).some((p) => evalPostgrestExpr(row, p));
  }
  const m = trimmed.match(/^([a-z_]+)\.(eq|lt)\.(.*)$/);
  if (!m) throw new Error(`Unsupported test PostgREST expr: ${trimmed}`);
  const [, col, op, rawVal] = m;
  const val = rawVal.startsWith('"') && rawVal.endsWith('"') ? rawVal.slice(1, -1) : rawVal;
  const rv = row[col];
  if (col === "occurred_at") {
    const rNs = parseIsoToNanos(String(rv));
    const vNs = parseIsoToNanos(val);
    return op === "eq" ? rNs === vNs : rNs < vNs;
  }
  if (op === "eq") return String(rv ?? "") === val;
  return String(rv ?? "") < val;
}

function makeFakeSupabase(tables: Record<string, Array<Record<string, unknown>>>) {
  const queryLog: Array<{ table: string; head: boolean; limit?: number; or?: string }> = [];

  const client = {
    from(table: string) {
      let isHead = false;
      let limitN: number | undefined;
      let orExpr: string | undefined;
      const preds: Array<(r: Record<string, unknown>) => boolean> = [];
      const orders: Array<[string, boolean]> = [];

      const exec = () => {
        let rows = (tables[table] ?? []).map((r) => ({ ...r }));
        rows = rows.filter((r) => preds.every((p) => p(r)));
        if (orExpr) {
          const expr = orExpr;
          const parts = expr.startsWith("and(") && expr.endsWith(")")
            ? [expr]
            : splitTopLevel(expr);
          rows = rows.filter((r) => parts.some((p) => evalPostgrestExpr(r, p)));
        }
        if (orders.length > 0) {
          rows.sort((a, b) => {
            for (const [col, asc] of orders) {
              if (col === "occurred_at") {
                const diff = parseIsoToNanos(String(a[col])) - parseIsoToNanos(String(b[col]));
                if (diff !== 0n) return asc ? (diff > 0n ? 1 : -1) : diff > 0n ? -1 : 1;
              } else {
                const av = String(a[col] ?? "");
                const bv = String(b[col] ?? "");
                if (av !== bv) return asc ? av.localeCompare(bv) : bv.localeCompare(av);
              }
            }
            return 0;
          });
        }
        const total = rows.length;
        if (!isHead && typeof limitN === "number") {
          rows = rows.slice(0, limitN);
        }
        const allSplits = tables.transaction_splits ?? [];
        const data = isHead
          ? null
          : rows.map((r) => ({ ...r, splits: allSplits.filter((s) => s.transaction_id === r.id) }));
        queryLog.push({ table, head: isHead, limit: limitN, or: orExpr });
        return Promise.resolve({ data, error: null, count: total });
      };

      const chain: Record<string, unknown> = {
        select(_cols?: string, opts?: { count?: string; head?: boolean }) {
          if (opts?.head) isHead = true;
          return chain;
        },
        eq(col: string, val: unknown) {
          preds.push((r) => r[col] === val);
          return chain;
        },
        is(col: string, val: unknown) {
          preds.push((r) => (r[col] ?? null) === val);
          return chain;
        },
        not(col: string, op: string, val: unknown) {
          if (op === "is" && val === null) preds.push((r) => r[col] !== null && r[col] !== undefined);
          return chain;
        },
        gte(col: string, val: unknown) {
          preds.push((r) => String(r[col] ?? "") >= String(val));
          return chain;
        },
        lte(col: string, val: unknown) {
          preds.push((r) => String(r[col] ?? "") <= String(val));
          return chain;
        },
        or(expr: string) {
          orExpr = expr;
          return chain;
        },
        order(col: string, opts?: { ascending?: boolean }) {
          orders.push([col, opts?.ascending ?? true]);
          return chain;
        },
        limit(n: number) {
          limitN = n;
          return chain;
        },
        range(from: number, to: number) {
          const origExec = exec;
          return {
            then(res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) {
              return origExec()
                .then((out) => ({
                  ...out,
                  data: out.data ? out.data.slice(from, to + 1) : null,
                }))
                .then(res, rej);
            },
          };
        },
        then(res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) {
          return exec().then(res, rej);
        },
      };
      return chain;
    },
  } as unknown as SupabaseClient;

  return { client, queryLog };
}

function makeUuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

function buildDataset() {
  const base = (overrides: Record<string, unknown>) => ({
    owner_id: OWNER,
    occurred_at: "2026-12-20T10:00:00.123456+00:00",
    local_date: "2026-12-20",
    type: "expense",
    status: "posted",
    is_expected: false,
    is_refund: false,
    adjustment_direction: null,
    account_id: ACC_1,
    destination_account_id: null,
    transfer_group_id: null,
    amount_minor: 10_000,
    currency: "IDR",
    category_id: CAT_FOOD,
    category_name_snapshot: "Makan",
    merchant: "Warung",
    description: "Lunch",
    notes: "",
    input_source: "manual",
    ai_confidence: null,
    ai_field_confidence: null,
    receipt_id: null,
    external_id: null,
    idempotency_key: null,
    source_system: null,
    source_external_id: null,
    migration_batch_id: null,
    source_checksum: null,
    tags: [],
    deleted_at: null,
    voided_at: null,
    voided_by: null,
    void_reason: null,
    reversal_transaction_id: null,
    reverses_transaction_id: null,
    created_at: "2026-12-20T10:00:00.000Z",
    updated_at: "2026-12-20T10:00:00.000Z",
    ...overrides,
  });

  const transactions: Array<Record<string, unknown>> = [];
  const splits: Array<Record<string, unknown>> = [];

  // 5 rows with IDENTICAL local_date & occurred_at -> tie-broken strictly by id DESC!
  for (let i = 1; i <= 5; i += 1) {
    transactions.push(base({ id: makeUuid(i), amount_minor: 1_000 * i, description: `Tie ${i}` }));
  }

  // Transfer matching ACC_2 as destination
  transactions.push(
    base({
      id: makeUuid(10),
      local_date: "2026-12-19",
      occurred_at: "2026-12-19T08:00:00.000000Z",
      type: "transfer",
      account_id: ACC_1,
      destination_account_id: ACC_2,
      category_id: null,
      amount_minor: 50_000,
      description: "Transfer to ACC_2",
    })
  );

  // Split expense (main CAT_FOOD, splits CAT_FOOD + CAT_TRANS)
  transactions.push(
    base({
      id: makeUuid(11),
      local_date: "2026-12-18",
      occurred_at: "2026-12-18T08:00:00.000000Z",
      category_id: CAT_FOOD,
      amount_minor: 40_000,
      description: "SPLIT_NEEDLE",
      tags: ["shared"],
    })
  );
  splits.push(
    { id: makeUuid(501), owner_id: OWNER, transaction_id: makeUuid(11), category_id: CAT_FOOD, amount_minor: 25_000, description: "f" },
    { id: makeUuid(502), owner_id: OWNER, transaction_id: makeUuid(11), category_id: CAT_TRANS, amount_minor: 15_000, description: "t" }
  );

  // Draft + voided original + reversal
  transactions.push(
    base({
      id: makeUuid(12),
      local_date: "2026-12-17",
      occurred_at: "2026-12-17T08:00:00.000000Z",
      status: "draft",
      description: "Draft item",
    }),
    base({
      id: makeUuid(13),
      local_date: "2026-12-16",
      occurred_at: "2026-12-16T08:00:00.000000Z",
      voided_at: "2026-12-16T09:00:00.000000Z",
      reversal_transaction_id: makeUuid(14),
      description: "Voided original",
    }),
    base({
      id: makeUuid(14),
      local_date: "2026-12-16",
      occurred_at: "2026-12-16T09:00:00.000000Z",
      reverses_transaction_id: makeUuid(13),
      description: "Reversal row",
    })
  );

  // USD row (must be isolated from IDR!)
  transactions.push(
    base({
      id: makeUuid(15),
      local_date: "2026-12-21",
      occurred_at: "2026-12-21T08:00:00.000000Z",
      account_id: ACC_USD,
      currency: "USD",
      description: "USD row",
    })
  );

  // Soft-deleted & foreign-owner rows (must NEVER appear!)
  transactions.push(
    base({
      id: makeUuid(98),
      local_date: "2026-12-22",
      deleted_at: "2026-12-22T01:00:00.000Z",
      description: "Deleted",
    }),
    base({
      id: makeUuid(99),
      owner_id: OTHER_OWNER,
      local_date: "2026-12-22",
      description: "Foreign",
    })
  );

  return { transactions, transaction_splits: splits };
}

beforeEach(() => {
  hoisted.mockSessionUser = { id: OWNER, email: "owner@example.com" };
});

describe("P0-C2 Slice 2 — Supabase listTransactionsPage & Local parity", () => {
  it("paginates deterministically across tied date+timestamp rows with zero duplicates/skips and zero listTransactions calls", async () => {
    const tables = buildDataset();
    const { client } = makeFakeSupabase(tables);
    const repo = new SupabaseLedgerRepository(client);
    const listSpy = vi.spyOn(repo, "listTransactions");

    const collected: Transaction[] = [];
    let cursor = null;
    let guard = 0;
    let totalCount = -1;
    while (guard < 10) {
      guard += 1;
      const page = await repo.listTransactionsPage(OWNER, {
        limit: 3,
        cursor,
        currency: "IDR",
      });
      if (totalCount === -1) totalCount = page.total_count;
      else expect(page.total_count).toBe(totalCount);

      expect(page.transactions.length).toBeLessThanOrEqual(3);
      collected.push(...page.transactions);
      if (!page.has_more) {
        expect(page.next_cursor).toBeNull();
        break;
      }
      expect(page.next_cursor).not.toBeNull();
      cursor = decodeTransactionCursor(page.next_cursor!);
    }

    expect(listSpy).toHaveBeenCalledTimes(0);
    // 5 ties + 1 transfer + 1 split + 1 draft + 1 voided + 1 reversal = 10 IDR owner rows
    expect(totalCount).toBe(10);
    expect(collected.length).toBe(10);
    expect(new Set(collected.map((t) => t.id)).size).toBe(10);
    expect(collected.some((t) => t.id === makeUuid(15) || t.id === makeUuid(98) || t.id === makeUuid(99))).toBe(false);
    // Ties ordered strictly DESC: 5,4,3,2,1
    expect(collected.slice(0, 5).map((t) => t.id)).toEqual([
      makeUuid(5),
      makeUuid(4),
      makeUuid(3),
      makeUuid(2),
      makeUuid(1),
    ]);

    // Standard account filter (matches source OR destination!) + cursor uses 0 listTransactions calls
    const accPage = await repo.listTransactionsPage(OWNER, {
      limit: 5,
      cursor: null,
      currency: "IDR",
      accountId: ACC_2,
    });
    expect(accPage.total_count).toBe(1);
    expect(accPage.transactions[0].id).toBe(makeUuid(10));
    expect(listSpy).toHaveBeenCalledTimes(0);

    // Status=voided & date bounds use 0 listTransactions calls
    const voidedPage = await repo.listTransactionsPage(OWNER, {
      limit: 5,
      cursor: null,
      currency: "IDR",
      status: "voided",
    });
    expect(voidedPage.total_count).toBe(1);
    expect(voidedPage.transactions[0].id).toBe(makeUuid(13));
    expect(listSpy).toHaveBeenCalledTimes(0);

    // Complex filters (split categoryId, tag, search) use exact compatibility fallback
    const splitCatPage = await repo.listTransactionsPage(OWNER, {
      limit: 5,
      cursor: null,
      currency: "IDR",
      categoryId: CAT_TRANS,
    });
    expect(splitCatPage.total_count).toBe(1);
    expect(splitCatPage.transactions[0].id).toBe(makeUuid(11));

    const tagPage = await repo.listTransactionsPage(OWNER, {
      limit: 5,
      cursor: null,
      currency: "IDR",
      tag: "shared",
    });
    expect(tagPage.total_count).toBe(1);
    expect(tagPage.transactions[0].id).toBe(makeUuid(11));

    const searchPage = await repo.listTransactionsPage(OWNER, {
      limit: 5,
      cursor: null,
      currency: "IDR",
      search: "SPLIT_NEEDLE",
    });
    expect(searchPage.total_count).toBe(1);
    expect(searchPage.transactions[0].id).toBe(makeUuid(11));
  });

  it("matches LocalLedgerRepository parity with zero store writes", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mt-p0c2-local-"));
    try {
      const localRepo = new LocalLedgerRepository(tmpDir);
      await localRepo.ensureDefaultUserData(OWNER, "owner@example.com", "Owner");
      const acc1 = await localRepo.createAccount(OWNER, { name: "A1", type: "bank", currency: "IDR", opening_balance_minor: 1_000_000 });
      const acc2 = await localRepo.createAccount(OWNER, { name: "A2", type: "cash", currency: "IDR", opening_balance_minor: 0 });
      const catA = await localRepo.createCategory(OWNER, { name: "CA", kind: "expense" });
      const catB = await localRepo.createCategory(OWNER, { name: "CB", kind: "expense" });

      for (let i = 0; i < 4; i += 1) {
        await localRepo.createTransaction(OWNER, {
          account_id: acc1.id,
          category_id: catA.id,
          type: "expense",
          status: "posted",
          local_date: "2026-12-20",
          occurred_at: "2026-12-20T10:00:00.000Z",
          amount_minor: 1_000 + i,
          description: `Tie ${i}`,
        });
      }
      await localRepo.createTransaction(OWNER, {
        account_id: acc1.id,
        destination_account_id: acc2.id,
        type: "transfer",
        status: "posted",
        local_date: "2026-12-19",
        amount_minor: 5_000,
        description: "Xfer",
      });
      await localRepo.createTransaction(OWNER, {
        account_id: acc1.id,
        category_id: catA.id,
        type: "expense",
        status: "posted",
        local_date: "2026-12-18",
        amount_minor: 10_000,
        description: "Split",
        splits: [
          { category_id: catA.id, amount_minor: 6_000 },
          { category_id: catB.id, amount_minor: 4_000 },
        ],
      });

      const storePath = path.join(tmpDir, "store.json");
      const rawBefore = fs.readFileSync(storePath, "utf8");
      const allOwner = (await localRepo.listTransactions(OWNER)).sort(compareTransactionsDesc);

      const collected: Transaction[] = [];
      let cursor = null;
      while (true) {
        const res = await localRepo.listTransactionsPage(OWNER, { limit: 2, cursor, currency: "IDR" });
        expect(res.total_count).toBe(allOwner.length);
        collected.push(...res.transactions);
        if (!res.has_more) {
          expect(res.next_cursor).toBeNull();
          break;
        }
        cursor = decodeTransactionCursor(res.next_cursor!);
      }
      expect(collected.map((t) => t.id)).toEqual(allOwner.map((t) => t.id));
      expect(fs.readFileSync(storePath, "utf8")).toBe(rawBefore);

      const splitRes = await localRepo.listTransactionsPage(OWNER, {
        limit: 10,
        cursor: null,
        currency: "IDR",
        categoryId: catB.id,
      });
      expect(splitRes.total_count).toBe(1);
      expect(splitRes.transactions[0].splits.length).toBe(2);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("P0-C2 Slice 3 — GET /api/transactions cursor mode + legacy compatibility", () => {
  it("serves versioned cursor pagination, rejects invalid params with 400, preserves 401/no-store, and keeps legacy mode intact", async () => {
    const tables = buildDataset();
    const { client } = makeFakeSupabase(tables);
    const repo = new SupabaseLedgerRepository(client);
    const listSpy = vi.spyOn(repo, "listTransactions");
    hoisted.mockRepo = repo;

    // 401 unauthenticated
    hoisted.mockSessionUser = null;
    const unauth = await listTransactionsRoute(
      new NextRequest("http://localhost/api/transactions?pagination=cursor&limit=3&currency=IDR")
    );
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get("cache-control")).toContain("no-store");

    hoisted.mockSessionUser = { id: OWNER, email: "owner@example.com" };

    // Valid paginated v2 (ownerId query parameter must be ignored)
    const p1Res = await listTransactionsRoute(
      new NextRequest(
        `http://localhost/api/transactions?pagination=cursor&limit=3&currency=IDR&ownerId=${OTHER_OWNER}`
      )
    );
    const p1 = await p1Res.json();
    expect(p1Res.status).toBe(200);
    expect(p1Res.headers.get("cache-control")).toContain("no-store");
    expect(p1.response_version).toBe(2);
    expect(p1.transactions).toHaveLength(3);
    expect(p1.page).toMatchObject({ limit: 3, total_count: 10, has_more: true });
    expect(typeof p1.page.next_cursor).toBe("string");
    expect(listSpy).toHaveBeenCalledTimes(0);

    // Invalid pagination mode, limit, cursor -> controlled 400 with no-store
    for (const qs of [
      "pagination=offset",
      "pagination=cursor&limit=101",
      "pagination=cursor&limit=0",
      "pagination=cursor&cursor=bad!!!",
      "pagination=cursor&currency=EUR",
      "pagination=cursor&startDate=2026-12-31&endDate=2026-12-01",
      "pagination=cursor&accountId=not-a-uuid",
    ]) {
      const badRes = await listTransactionsRoute(
        new NextRequest(`http://localhost/api/transactions?${qs}`)
      );
      expect(badRes.status).toBe(400);
      expect(badRes.headers.get("cache-control")).toContain("no-store");
    }

    // Legacy unpaginated mode still returns full filtered list
    const legacyRes = await listTransactionsRoute(
      new NextRequest("http://localhost/api/transactions")
    );
    const legacy = await legacyRes.json();
    expect(legacyRes.status).toBe(200);
    expect(legacy.response_version).toBeUndefined();
    expect(legacy.transactions.length).toBe(11); // 10 IDR + 1 USD
    const expected = filterTransactions(legacy.transactions, {});
    expect(legacy.transactions.map((t: Transaction) => t.id)).toEqual(expected.map((t) => t.id));
  });
});
