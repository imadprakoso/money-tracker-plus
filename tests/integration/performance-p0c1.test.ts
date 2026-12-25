import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { computeAccountCutoffState } from "@/domain/reconciliation";
import {
  computeCategoryUsageCounts,
  computeMonthlyReport,
  computeMonthlySummariesByCurrency,
  computeTransactionMonths,
  filterTransactions,
} from "@/domain/ledger";
import type { Account, Category, Transaction } from "@/domain/types";

const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER_OWNER = "99999999-9999-4999-8999-999999999999";
const ACC_BCA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const ACC_USD = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const CAT_FOOD = "cccccccc-cccc-4ccc-8ccc-ccccccccccc1";
const CAT_TRANS = "cccccccc-cccc-4ccc-8ccc-ccccccccccc2";
const CAT_INC = "cccccccc-cccc-4ccc-8ccc-ccccccccccc3";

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
import { GET as dashboardRoute } from "@/app/api/dashboard/route";

interface QueryLogEntry {
  table: string;
  select: string;
  eq: Array<[string, unknown]>;
  is: Array<[string, unknown]>;
  gte: Array<[string, unknown]>;
  lte: Array<[string, unknown]>;
  in: Array<[string, unknown[]]>;
  order: Array<[string, boolean]>;
  limit?: number;
  range?: [number, number];
  returnedCount: number;
}

function projectRow(row: Record<string, unknown>, selectClause: string): Record<string, unknown> {
  const cleaned = selectClause.replace(/\s+/g, "");
  if (cleaned === "*" || cleaned.startsWith("*,")) return { ...row };
  const cols = cleaned.split(",").filter((c) => !c.includes(":"));
  const out: Record<string, unknown> = {};
  for (const col of cols) {
    out[col] = row[col];
  }
  return out;
}

function makeBehavioralSupabase(tables: Record<string, Array<Record<string, unknown>>>) {
  const queryLog: QueryLogEntry[] = [];

  const client = {
    from(table: string) {
      const entry: QueryLogEntry = {
        table,
        select: "*",
        eq: [],
        is: [],
        gte: [],
        lte: [],
        in: [],
        order: [],
        returnedCount: 0,
      };
      const exec = () => {
        let rows = (tables[table] ?? []).map((r) => ({ ...r }));
        for (const [k, v] of entry.eq) {
          rows = rows.filter((r) => r[k] === v);
        }
        for (const [k, v] of entry.is) {
          rows = rows.filter((r) => (v === null ? r[k] === null || r[k] === undefined : r[k] === v));
        }
        for (const [k, v] of entry.gte) {
          rows = rows.filter((r) => String(r[k] ?? "") >= String(v));
        }
        for (const [k, v] of entry.lte) {
          rows = rows.filter((r) => String(r[k] ?? "") <= String(v));
        }
        for (const [k, vals] of entry.in) {
          const set = new Set(vals);
          rows = rows.filter((r) => set.has(r[k]));
        }
        if (entry.order.length > 0) {
          rows.sort((a, b) => {
            for (const [col, asc] of entry.order) {
              const av = String(a[col] ?? "");
              const bv = String(b[col] ?? "");
              if (av !== bv) return asc ? av.localeCompare(bv) : bv.localeCompare(av);
            }
            return 0;
          });
        }
        if (entry.range) {
          rows = rows.slice(entry.range[0], entry.range[1] + 1);
        } else if (typeof entry.limit === "number") {
          rows = rows.slice(0, entry.limit);
        }

        const includesSplits = entry.select.includes("splits:transaction_splits(");
        const allSplits = tables.transaction_splits ?? [];
        const projected = rows.map((r) => {
          const base = projectRow(r, entry.select);
          if (includesSplits) {
            base.splits = allSplits.filter((s) => s.transaction_id === r.id);
          }
          return base;
        });

        entry.returnedCount = projected.length;
        queryLog.push(entry);
        return Promise.resolve({ data: projected, error: null });
      };

      const chain: Record<string, unknown> = {
        select(cols: string) {
          entry.select = cols;
          return chain;
        },
        eq(col: string, val: unknown) {
          entry.eq.push([col, val]);
          return chain;
        },
        is(col: string, val: unknown) {
          entry.is.push([col, val]);
          return chain;
        },
        gte(col: string, val: unknown) {
          entry.gte.push([col, val]);
          return chain;
        },
        lte(col: string, val: unknown) {
          entry.lte.push([col, val]);
          return chain;
        },
        in(col: string, vals: unknown[]) {
          entry.in.push([col, vals]);
          return chain;
        },
        order(col: string, opts?: { ascending?: boolean }) {
          entry.order.push([col, opts?.ascending ?? true]);
          return chain;
        },
        limit(n: number) {
          entry.limit = n;
          return chain;
        },
        range(from: number, to: number) {
          entry.range = [from, to];
          return chain;
        },
        then(resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) {
          return exec().then(resolve, reject);
        },
      };
      return chain;
    },
  } as unknown as SupabaseClient;

  return { client, queryLog };
}

function buildLargeTxDataset() {
  const accounts: Array<Record<string, unknown>> = [
    {
      id: ACC_BCA,
      owner_id: OWNER,
      name: "BCA",
      type: "bank",
      currency: "IDR",
      opening_balance_minor: 50_000_000,
      institution: null,
      icon: "landmark",
      color: "blue",
      is_archived: false,
      created_at: "2025-01-01T00:00:00.000Z",
      updated_at: "2025-01-01T00:00:00.000Z",
    },
    {
      id: ACC_USD,
      owner_id: OWNER,
      name: "USD Wallet",
      type: "ewallet",
      currency: "USD",
      opening_balance_minor: 100_000,
      institution: null,
      icon: "wallet",
      color: "green",
      is_archived: false,
      created_at: "2025-01-01T00:00:00.000Z",
      updated_at: "2025-01-01T00:00:00.000Z",
    },
  ];
  const categories: Array<Record<string, unknown>> = [
    { id: CAT_FOOD, owner_id: OWNER, name: "Makan", kind: "expense", parent_id: null, icon: "utensils", color: "sand", is_archived: false, created_at: "2025-01-01T00:00:00.000Z", updated_at: "2025-01-01T00:00:00.000Z" },
    { id: CAT_TRANS, owner_id: OWNER, name: "Transport", kind: "expense", parent_id: null, icon: "car", color: "blue", is_archived: false, created_at: "2025-01-01T00:00:00.000Z", updated_at: "2025-01-01T00:00:00.000Z" },
    { id: CAT_INC, owner_id: OWNER, name: "Gaji", kind: "income", parent_id: null, icon: "wallet", color: "green", is_archived: false, created_at: "2025-01-01T00:00:00.000Z", updated_at: "2025-01-01T00:00:00.000Z" },
  ];

  const baseTx = (overrides: Record<string, unknown>) => ({
    owner_id: OWNER,
    occurred_at: "2025-06-01T05:00:00.000Z",
    local_date: "2025-06-01",
    type: "expense",
    status: "posted",
    is_expected: false,
    is_refund: false,
    adjustment_direction: null,
    account_id: ACC_BCA,
    destination_account_id: null,
    transfer_group_id: null,
    amount_minor: 1_000,
    currency: "IDR",
    category_id: CAT_FOOD,
    category_name_snapshot: "Makan",
    merchant: "HIST_MERCHANT_SECRET",
    description: "HIST_DESC_SECRET",
    notes: "HIST_NOTE_SECRET",
    input_source: "manual",
    ai_confidence: null,
    ai_field_confidence: null,
    receipt_id: "HIST_RECEIPT_SECRET",
    external_id: null,
    idempotency_key: null,
    source_system: "notion",
    source_external_id: "HIST_EXT_SECRET",
    migration_batch_id: "batch-hist",
    source_checksum: "chk-hist",
    tags: ["hist"],
    deleted_at: null,
    voided_at: null,
    voided_by: null,
    void_reason: null,
    reversal_transaction_id: null,
    reverses_transaction_id: null,
    created_at: "2025-06-01T05:00:00.000Z",
    updated_at: "2025-06-01T05:00:00.000Z",
    ...overrides,
  });

  const transactions: Array<Record<string, unknown>> = [];
  const splits: Array<Record<string, unknown>> = [];

  // 1,220 older historical rows (2025-05-01..2025-06-28) -> forces >1,000 pagination!
  for (let i = 0; i < 1220; i += 1) {
    const day = String((i % 28) + 1).padStart(2, "0");
    const month = i < 600 ? "05" : "06";
    transactions.push(
      baseTx({
        id: `hist-${String(i).padStart(4, "0")}`,
        local_date: `2025-${month}-${day}`,
        occurred_at: `2025-${month}-${day}T05:${String(i % 60).padStart(2, "0")}:00.000Z`,
        amount_minor: 1_000,
      })
    );
  }

  // Historical split transaction (2025-07-01)
  transactions.push(
    baseTx({
      id: "hist-split",
      local_date: "2025-07-01",
      occurred_at: "2025-07-01T05:00:00.000Z",
      category_id: CAT_FOOD,
      amount_minor: 50_000,
    })
  );
  splits.push(
    { id: "sp-1", owner_id: OWNER, transaction_id: "hist-split", category_id: CAT_FOOD, amount_minor: 20_000, description: "a" },
    { id: "sp-2", owner_id: OWNER, transaction_id: "hist-split", category_id: CAT_TRANS, amount_minor: 30_000, description: "b" }
  );

  // Historical original linked to a recent reversal in 2026-12!
  transactions.push(
    baseTx({
      id: "orig-old-linked",
      local_date: "2025-08-10",
      occurred_at: "2025-08-10T05:00:00.000Z",
      category_id: CAT_TRANS,
      amount_minor: 75_000,
      voided_at: "2026-12-22T05:00:00.000Z",
      reversal_transaction_id: "recent-00",
      merchant: "LINKED_ORIG_MERCHANT",
      description: "Linked original desc",
      notes: "",
      receipt_id: null,
      source_external_id: null,
    })
  );

  // Previous month (2026-11)
  transactions.push(
    baseTx({
      id: "prev-inc",
      local_date: "2026-11-10",
      occurred_at: "2026-11-10T05:00:00.000Z",
      type: "income",
      category_id: CAT_INC,
      amount_minor: 4_000_000,
      merchant: "Company",
      description: "Salary Nov",
      notes: "",
      receipt_id: null,
      source_external_id: null,
    })
  );

  // 15 posted transactions in 2026-12 (recent_posted must cap at 12!)
  for (let i = 0; i < 15; i += 1) {
    const day = String(22 - i).padStart(2, "0");
    const isRev = i === 0;
    transactions.push(
      baseTx({
        id: `recent-${String(i).padStart(2, "0")}`,
        local_date: `2026-12-${day}`,
        occurred_at: `2026-12-${day}T10:00:00.000Z`,
        amount_minor: isRev ? 75_000 : 10_000 + i * 1_000,
        category_id: isRev ? CAT_TRANS : CAT_FOOD,
        reverses_transaction_id: isRev ? "orig-old-linked" : null,
        merchant: `Recent ${i}`,
        description: `Desc ${i}`,
        notes: "",
        receipt_id: null,
        source_external_id: null,
      })
    );
  }

  // 2 drafts
  transactions.push(
    baseTx({
      id: "draft-1",
      local_date: "2026-12-23",
      occurred_at: "2026-12-23T08:00:00.000Z",
      status: "draft",
      amount_minor: 20_000,
      merchant: "Draft 1",
      description: "D1",
      notes: "",
      receipt_id: null,
      source_external_id: null,
    }),
    baseTx({
      id: "draft-2",
      local_date: "2025-04-01",
      occurred_at: "2025-04-01T08:00:00.000Z",
      status: "draft",
      amount_minor: 15_000,
      currency: "USD",
      account_id: ACC_USD,
      merchant: "Draft USD",
      description: "D2",
      notes: "",
      receipt_id: null,
      source_external_id: null,
    })
  );

  // Soft-deleted & foreign-owner rows (MUST NEVER APPEAR!)
  transactions.push(
    baseTx({
      id: "deleted-row",
      local_date: "2026-12-23",
      occurred_at: "2026-12-23T12:00:00.000Z",
      amount_minor: 999_999,
      deleted_at: "2026-12-23T12:01:00.000Z",
    }),
    baseTx({
      id: "foreign-owner-row",
      owner_id: OTHER_OWNER,
      local_date: "2026-12-23",
      occurred_at: "2026-12-23T12:00:00.000Z",
      amount_minor: 888_888,
    })
  );
  splits.push(
    { id: "sp-foreign", owner_id: OTHER_OWNER, transaction_id: "foreign-owner-row", category_id: CAT_TRANS, amount_minor: 888_888, description: "leak" }
  );

  return { accounts, categories, transactions, transaction_splits: splits, budgets: [], savings_goals: [], account_reconciliations: [] };
}

beforeEach(() => {
  hoisted.mockSessionUser = { id: OWNER, email: "owner@example.com" };
});

describe("P0-C1 Slice 3 — Supabase scoped dashboard read model", () => {
  it("pages beyond 1,000 narrow rows, never invokes listTransactions, scopes all queries, bounds period/recent, and resolves linked context", async () => {
    const tables = buildLargeTxDataset();
    const { client, queryLog } = makeBehavioralSupabase(tables);
    const repo = new SupabaseLedgerRepository(client);
    const listTxSpy = vi.spyOn(repo, "listTransactions");

    const model = await repo.getDashboardReadModel(OWNER, {
      monthKey: "2026-12",
      periodStartDate: "2026-11-01",
      periodEndDate: "2026-12-31",
      recentLimit: 12,
    });

    // Never invokes full listTransactions()
    expect(listTxSpy).toHaveBeenCalledTimes(0);

    // Every query on transactions & transaction_splits is owner-scoped
    const txQueries = queryLog.filter((q) => q.table === "transactions");
    expect(txQueries.length).toBeGreaterThanOrEqual(5);
    for (const q of txQueries) {
      expect(q.eq).toContainEqual(["owner_id", OWNER]);
      expect(q.is).toContainEqual(["deleted_at", null]);
    }
    const splitQueries = queryLog.filter((q) => q.table === "transaction_splits");
    expect(splitQueries.length).toBeGreaterThanOrEqual(1);
    for (const q of splitQueries) {
      expect(q.eq).toContainEqual(["owner_id", OWNER]);
      expect(q.select).not.toContain("*");
    }

    // All-history balance query uses narrow select (no '*', no split join) and pages past 1,000
    const balanceQueries = txQueries.filter(
      (q) => !q.select.includes("*") && !q.select.includes("splits:") && q.range !== undefined
    );
    expect(balanceQueries.length).toBe(2); // 1,240 owner rows -> page 0 (1000) + page 1 (240)
    for (const q of balanceQueries) {
      expect(q.select).not.toContain("merchant");
      expect(q.select).not.toContain("description");
      expect(q.select).not.toContain("notes");
      expect(q.select).not.toContain("receipt_id");
      expect(q.select).not.toContain("source_external_id");
    }

    // Period detail query has exact lower/upper bounds
    const periodQueries = txQueries.filter(
      (q) =>
        q.select.includes("splits:transaction_splits(") &&
        q.gte.some(([k, v]) => k === "local_date" && v === "2026-11-01") &&
        q.lte.some(([k, v]) => k === "local_date" && v === "2026-12-31")
    );
    expect(periodQueries.length).toBe(1);

    // Exact row counts (1220 hist + 1 split + 1 orig-old-linked + 1 prev-inc + 15 recent + 2 drafts = 1240)
    expect(model.balance_ledger_rows.length).toBe(1240);
    expect(model.balance_ledger_rows.some((r) => r.id === "deleted-row" || r.id === "foreign-owner-row")).toBe(false);

    // Period transactions exclude rows outside [2026-11-01, 2026-12-31]
    expect(model.period_transactions.length).toBe(17); // prev-inc + 15 recent + draft-1
    expect(model.period_transactions.some((t) => t.id === "hist-0000" || t.id === "orig-old-linked")).toBe(false);

    // Drafts complete and ordered DESC
    expect(model.drafts.map((d) => d.id)).toEqual(["draft-1", "draft-2"]);

    // Recent posted capped at 12 active (skips reversal recent-00) and ordered DESC
    expect(model.recent_posted.length).toBe(12);
    expect(model.recent_posted[0].id).toBe("recent-01");
    expect(model.recent_posted[11].id).toBe("recent-12");

    // Reversal recent-00 and its linked original are excluded from active recent_posted context
    const ctxIds = new Set(model.transaction_context.map((t) => t.id));
    expect(ctxIds.has("orig-old-linked")).toBe(false);
    expect(ctxIds.has("recent-00")).toBe(false);
    expect(ctxIds.has("recent-01")).toBe(true);
    expect(ctxIds.has("draft-1")).toBe(true);
    expect(ctxIds.has("draft-2")).toBe(true);
    expect(ctxIds.has("hist-0000")).toBe(false);
    // Bounded: 2 drafts + 12 active recent = 14 unique rows
    expect(model.transaction_context.length).toBe(14);

    // Split refs exclude foreign owner
    expect(model.split_category_refs.length).toBe(2);

    // Month keys & category usage match legacy exact values
    expect(computeTransactionMonths(model.balance_ledger_rows)).toEqual([
      "2026-12",
      "2026-11",
      "2025-08",
      "2025-07",
      "2025-06",
      "2025-05",
      "2025-04",
    ]);
    const usage = computeCategoryUsageCounts(model.balance_ledger_rows, model.split_category_refs);
    expect(usage[CAT_INC]).toBe(1);
    expect(usage[CAT_TRANS]).toBe(3); // hist-split(sp-2), orig-old-linked, recent-00
    expect(usage[CAT_FOOD]).toBe(1237); // 1220 hist + 1 hist-split(sp-1) + 14 recent + 2 drafts

    // Report equivalence check against full list
    const ownerAccounts = tables.accounts as unknown as Account[];
    const ownerCategories = tables.categories as unknown as Category[];
    const legacyFull = await repo.listTransactions(OWNER);
    const legacySummary = computeMonthlyReport({
      monthKey: "2026-12",
      accounts: ownerAccounts,
      categories: ownerCategories,
      transactions: legacyFull,
      budgets: [],
      savingsGoals: [],
    });
    const scopedByCur = computeMonthlySummariesByCurrency({
      monthKey: "2026-12",
      accounts: ownerAccounts,
      categories: ownerCategories,
      balanceLedgerRows: model.balance_ledger_rows,
      periodTransactions: model.period_transactions,
      budgets: [],
      savingsGoals: [],
    });
    expect(scopedByCur.IDR?.total_active_balance_minor).toBe(
      legacySummary.account_balances.find((a) => a.id === ACC_BCA)?.current_balance_minor
    );
    expect(listTxSpy).toHaveBeenCalledTimes(1); // only from our explicit assertion call above
  });
});

describe("P0-C1 Slice 4 — LocalLedgerRepository parity", () => {
  it("returns identical scoped read-model semantics and ordering without mutating the store", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mt-p0c1-local-"));
    try {
      const localRepo = new LocalLedgerRepository(tmpDir);
      await localRepo.ensureDefaultUserData(OWNER, "owner@example.com", "Owner");
      await localRepo.ensureDefaultUserData(OTHER_OWNER, "other@example.com", "Other");
      const acc = await localRepo.createAccount(OWNER, { name: "BCA Local", type: "bank", currency: "IDR", opening_balance_minor: 5_000_000 });
      const catFood = await localRepo.createCategory(OWNER, { name: "Food Local", kind: "expense" });
      const catTrans = await localRepo.createCategory(OWNER, { name: "Trans Local", kind: "expense" });
      const otherAcc = await localRepo.createAccount(OTHER_OWNER, { name: "Other BCA", type: "bank", currency: "IDR", opening_balance_minor: 9_000_000 });

      // Old split tx outside [2026-11-01, 2026-12-31]
      await localRepo.createTransaction(OWNER, {
        account_id: acc.id,
        category_id: catFood.id,
        type: "expense",
        status: "posted",
        local_date: "2025-07-01",
        occurred_at: "2025-07-01T05:00:00.000Z",
        amount_minor: 50_000,
        description: "Old split",
        splits: [
          { category_id: catFood.id, amount_minor: 20_000, description: "p1" },
          { category_id: catTrans.id, amount_minor: 30_000, description: "p2" },
        ],
      });

      // Old original + recent reversal
      const { transaction: origOld } = await localRepo.createTransaction(OWNER, {
        account_id: acc.id,
        category_id: catTrans.id,
        type: "expense",
        status: "posted",
        local_date: "2025-08-10",
        occurred_at: "2025-08-10T05:00:00.000Z",
        amount_minor: 75_000,
        description: "Old voided orig",
      });
      await localRepo.voidTransaction(OWNER, origOld.id, "Mistake");

      // 14 posted in 2026-12
      for (let i = 0; i < 14; i += 1) {
        const day = String(20 - i).padStart(2, "0");
        await localRepo.createTransaction(OWNER, {
          account_id: acc.id,
          category_id: catFood.id,
          type: "expense",
          status: "posted",
          local_date: `2026-12-${day}`,
          occurred_at: `2026-12-${day}T09:00:00.000Z`,
          amount_minor: 10_000,
          description: `Recent ${i}`,
        });
      }

      // Draft + foreign tx + soft-deleted draft
      const { transaction: draftKeep } = await localRepo.createTransaction(OWNER, {
        account_id: acc.id,
        category_id: catFood.id,
        type: "expense",
        status: "draft",
        local_date: "2026-12-23",
        amount_minor: 20_000,
        description: "Keep draft",
      });
      const { transaction: draftDel } = await localRepo.createTransaction(OWNER, {
        account_id: acc.id,
        category_id: catFood.id,
        type: "expense",
        status: "draft",
        local_date: "2026-12-23",
        amount_minor: 30_000,
        description: "Delete draft",
      });
      await localRepo.softDeleteTransaction(OWNER, draftDel.id);
      await localRepo.createTransaction(OTHER_OWNER, {
        account_id: otherAcc.id,
        type: "expense",
        status: "posted",
        local_date: "2026-12-23",
        amount_minor: 999_999,
        description: "Other owner",
      });

      const storePath = path.join(tmpDir, "store.json");
      const rawBefore = fs.readFileSync(storePath, "utf8");
      const mtimeBefore = fs.statSync(storePath).mtimeMs;

      const listSpy = vi.spyOn(localRepo, "listTransactions");
      const model = await localRepo.getDashboardReadModel(OWNER, {
        monthKey: "2026-12",
        periodStartDate: "2026-11-01",
        periodEndDate: "2026-12-31",
        recentLimit: 12,
      });

      expect(listSpy).toHaveBeenCalledTimes(0);
      expect(fs.readFileSync(storePath, "utf8")).toBe(rawBefore);
      expect(fs.statSync(storePath).mtimeMs).toBe(mtimeBefore);

      // Exact parity against listTransactions(OWNER) (includes any seeded owner rows from ensureDefaultUserData)
      const fullOwnerTxs = await localRepo.listTransactions(OWNER);
      expect(model.balance_ledger_rows.length).toBe(fullOwnerTxs.length);
      expect(model.drafts.map((d) => d.id)).toContain(draftKeep.id);
      expect(model.drafts.map((d) => d.id)).not.toContain(draftDel.id);
      expect(model.drafts.every((d) => d.status === "draft" && !d.deleted_at)).toBe(true);
      expect(model.recent_posted.length).toBe(12);
      expect(model.split_category_refs.length).toBe(2);
      expect(model.period_transactions.every((t) => t.local_date >= "2026-11-01" && t.local_date <= "2026-12-31")).toBe(true);
      expect(model.transaction_context.some((t) => t.id === draftKeep.id)).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("P0-C1 Slice 5 — GET /api/dashboard response_version 2", () => {
  it("returns response_version=2 without transactions field, without leaking old historical fields, with zero listTransactions calls, and preserves 401/no-store", async () => {
    const tables = buildLargeTxDataset();
    const { client } = makeBehavioralSupabase(tables);
    const repo = new SupabaseLedgerRepository(client);
    const listTxSpy = vi.spyOn(repo, "listTransactions");
    hoisted.mockRepo = repo;

    // Unauthenticated fail-closed
    hoisted.mockSessionUser = null;
    const unauthRes = await dashboardRoute(
      new NextRequest("http://127.0.0.1:3100/api/dashboard?month=2026-12")
    );
    expect(unauthRes.status).toBe(401);
    expect(unauthRes.headers.get("cache-control")).toContain("no-store");

    // Authenticated normal unfiltered path
    hoisted.mockSessionUser = { id: OWNER, email: "owner@example.com" };
    const res = await dashboardRoute(
      new NextRequest("http://127.0.0.1:3100/api/dashboard?month=2026-12")
    );
    const rawText = await res.text();
    const json = JSON.parse(rawText);

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(json.response_version).toBe(2);
    expect("transactions" in json).toBe(false);
    expect(listTxSpy).toHaveBeenCalledTimes(0);

    for (const key of [
      "response_version",
      "summary",
      "summaries_by_currency",
      "drafts",
      "recent_posted",
      "transaction_context",
      "transaction_months",
      "category_usage_counts",
      "categories",
      "accounts",
      "account_balances",
      "budgets",
      "savings_goals",
      "reconciliations",
    ]) {
      expect(json).toHaveProperty(key);
    }

    // Historical private/heavy fields from old non-linked rows MUST NOT appear in JSON payload
    expect(rawText).not.toContain("HIST_MERCHANT_SECRET");
    expect(rawText).not.toContain("HIST_DESC_SECRET");
    expect(rawText).not.toContain("HIST_NOTE_SECRET");
    expect(rawText).not.toContain("HIST_RECEIPT_SECRET");
    expect(rawText).not.toContain("HIST_EXT_SECRET");

    // Historical reversal recent-00 and its linked original are excluded from active recent_posted context
    expect(
      json.transaction_context.some((t: { id: string }) => t.id === "orig-old-linked")
    ).toBe(false);
    expect(json.transaction_context.length).toBe(14);
    expect(json.recent_posted.length).toBe(12);
    expect(json.drafts.length).toBe(2);
    expect(json.transaction_months).toEqual([
      "2026-12",
      "2026-11",
      "2025-08",
      "2025-07",
      "2025-06",
      "2025-05",
      "2025-04",
    ]);
    expect(json.category_usage_counts[CAT_TRANS]).toBe(3);
    expect(json.category_usage_counts[CAT_FOOD]).toBe(1237);

    // Exact equivalence with legacy computation
    const allTxs = await repo.listTransactions(OWNER);
    const legacy = computeMonthlyReport({
      monthKey: "2026-12",
      accounts: tables.accounts as unknown as Account[],
      categories: tables.categories as unknown as Category[],
      transactions: allTxs,
      budgets: [],
      savingsGoals: [],
    });
    expect(json.summary).toEqual(legacy);
    expect(json.account_balances).toEqual(legacy.account_balances);
    expect(Object.keys(json.summaries_by_currency).sort()).toEqual(["IDR", "USD"]);
  });
});

describe("P0-C1 Slice 6 — Filtered Dashboard compatibility fallback", () => {
  it("matches exact legacy semantics for accountId, split categoryId, type, search, and combined filters while still returning response_version=2 without transactions", async () => {
    const tables = buildLargeTxDataset();
    // Put a split expense inside 2026-12 for split category filtering
    tables.transactions.push({
      ...tables.transactions[0],
      id: "dec-split-filter",
      local_date: "2026-12-21",
      occurred_at: "2026-12-21T11:00:00.000Z",
      type: "expense",
      status: "posted",
      category_id: CAT_FOOD,
      amount_minor: 60_000,
      merchant: "SplitMart",
      description: "UNIQUE_SEARCH_NEEDLE",
      notes: "",
      receipt_id: null,
      source_external_id: null,
    });
    tables.transaction_splits.push(
      { id: "sp-dec-1", owner_id: OWNER, transaction_id: "dec-split-filter", category_id: CAT_FOOD, amount_minor: 40_000, description: "f" },
      { id: "sp-dec-2", owner_id: OWNER, transaction_id: "dec-split-filter", category_id: CAT_TRANS, amount_minor: 20_000, description: "t" }
    );

    const { client } = makeBehavioralSupabase(tables);
    const repo = new SupabaseLedgerRepository(client);
    hoisted.mockRepo = repo;
    const allTxs = await repo.listTransactions(OWNER);

    const filterCases = [
      { qs: `accountId=${ACC_BCA}`, filters: { accountId: ACC_BCA } },
      { qs: `categoryId=${CAT_TRANS}`, filters: { categoryId: CAT_TRANS } },
      { qs: "type=expense", filters: { type: "expense" as const } },
      { qs: "search=UNIQUE_SEARCH_NEEDLE", filters: { search: "UNIQUE_SEARCH_NEEDLE" } },
      {
        qs: `accountId=${ACC_BCA}&categoryId=${CAT_TRANS}&type=expense&search=UNIQUE_SEARCH_NEEDLE`,
        filters: {
          accountId: ACC_BCA,
          categoryId: CAT_TRANS,
          type: "expense" as const,
          search: "UNIQUE_SEARCH_NEEDLE",
        },
      },
    ];

    for (const tc of filterCases) {
      const res = await dashboardRoute(
        new NextRequest(`http://127.0.0.1:3100/api/dashboard?month=2026-12&${tc.qs}`)
      );
      const json = await res.json();
      const legacy = computeMonthlyReport({
        monthKey: "2026-12",
        accounts: tables.accounts as unknown as Account[],
        categories: tables.categories as unknown as Category[],
        transactions: allTxs,
        budgets: [],
        savingsGoals: [],
        filters: tc.filters,
      });
      const legacyRecent = filterTransactions(allTxs, {
        ...tc.filters,
        view: "active",
      }).slice(0, 12);

      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toContain("no-store");
      expect(json.response_version).toBe(2);
      expect("transactions" in json).toBe(false);
      expect(json.summary).toEqual(legacy);
      expect(json.recent_posted.map((t: { id: string }) => t.id)).toEqual(
        legacyRecent.map((t) => t.id)
      );
    }
  });
});

describe("P0-C1 Slice 7 — Reconciliation warning fallback correctness", () => {
  it("skips full-ledger fallback for empty, draft-only, and reversal-only reconciliations, and uses exact fallback for posted active reconciliation", async () => {
    const baseTables = buildLargeTxDataset();
    const cutoffAt = "2026-12-15T17:00:00.000Z";
    const baseRec = {
      owner_id: OWNER,
      account_id: ACC_BCA,
      cutoff_at: cutoffAt,
      business_timezone: "Asia/Jakarta",
      ledger_balance_minor: 0,
      real_balance_minor: 5_000,
      difference_minor: 5_000,
      ledger_transaction_count: 0,
      ledger_fingerprint: "stale-fp",
      reason_code: "statement_sync",
      note: "",
      version: 1,
      created_at: "2026-12-16T00:00:00.000Z",
      updated_at: "2026-12-16T00:00:00.000Z",
      posted_at: null,
      reversed_at: null,
      reversal_of: null,
      reversed_by_id: null,
      created_by: OWNER,
      posted_by: null,
      reversed_by: null,
    };

    // 1. Empty -> 0 listTransactions
    {
      const { client } = makeBehavioralSupabase(baseTables);
      const repo = new SupabaseLedgerRepository(client);
      const spy = vi.spyOn(repo, "listTransactions");
      hoisted.mockRepo = repo;
      const res = await dashboardRoute(new NextRequest("http://127.0.0.1:3100/api/dashboard?month=2026-12"));
      expect(res.status).toBe(200);
      expect(spy).toHaveBeenCalledTimes(0);
    }

    // 2. Draft-only -> 0 listTransactions
    {
      const t = { ...baseTables, account_reconciliations: [{ ...baseRec, id: "r-draft", status: "draft" }] };
      const { client } = makeBehavioralSupabase(t);
      const repo = new SupabaseLedgerRepository(client);
      const spy = vi.spyOn(repo, "listTransactions");
      hoisted.mockRepo = repo;
      const res = await dashboardRoute(new NextRequest("http://127.0.0.1:3100/api/dashboard?month=2026-12"));
      expect(res.status).toBe(200);
      expect(spy).toHaveBeenCalledTimes(0);
    }

    // 3. Reversal-only -> 0 listTransactions
    {
      const t = {
        ...baseTables,
        account_reconciliations: [
          { ...baseRec, id: "r-rev", status: "posted", reversal_of: "r-orig", posted_at: "2026-12-16T00:00:00.000Z", posted_by: OWNER },
        ],
      };
      const { client } = makeBehavioralSupabase(t);
      const repo = new SupabaseLedgerRepository(client);
      const spy = vi.spyOn(repo, "listTransactions");
      hoisted.mockRepo = repo;
      const res = await dashboardRoute(new NextRequest("http://127.0.0.1:3100/api/dashboard?month=2026-12"));
      expect(res.status).toBe(200);
      expect(spy).toHaveBeenCalledTimes(0);
    }

    // 4. Posted active reconciliation -> exact backdated_warning via isolated full-ledger fallback
    {
      const { client: seedClient } = makeBehavioralSupabase(baseTables);
      const seedRepo = new SupabaseLedgerRepository(seedClient);
      const allTxs = await seedRepo.listTransactions(OWNER);
      const state = computeAccountCutoffState({
        account: baseTables.accounts[0] as unknown as Account,
        transactions: allTxs,
        reconciliations: [],
        cutoffAtIso: cutoffAt,
      });
      const t = {
        ...baseTables,
        account_reconciliations: [
          {
            ...baseRec,
            id: "r-posted",
            status: "posted",
            posted_at: "2026-12-16T00:00:00.000Z",
            posted_by: OWNER,
            ledger_balance_minor: state.ledger_balance_minor,
            ledger_transaction_count: state.ledger_transaction_count,
            ledger_fingerprint: "intentionally-mismatched-fp",
          },
        ],
      };
      const { client } = makeBehavioralSupabase(t);
      const repo = new SupabaseLedgerRepository(client);
      const spy = vi.spyOn(repo, "listTransactions");
      hoisted.mockRepo = repo;
      const res = await dashboardRoute(new NextRequest("http://127.0.0.1:3100/api/dashboard?month=2026-12"));
      const json = await res.json();
      expect(res.status).toBe(200);
      expect(json.response_version).toBe(2);
      expect("transactions" in json).toBe(false);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(json.reconciliations[0].backdated_warning).not.toBeNull();
    }

    // 5. Non-schema error (42501) still propagates and PGRST205 still degrades to []
    {
      const makeErrClient = (err: { code: string; message: string }) =>
        ({
          from(table: string) {
            const base = makeBehavioralSupabase(baseTables).client.from(table);
            if (table !== "account_reconciliations") return base;
            const chain: Record<string, unknown> = {
              select: () => chain,
              eq: () => chain,
              order: () => chain,
              range: () => chain,
              then: (res: (v: unknown) => unknown) => Promise.resolve({ data: null, error: err }).then(res),
            };
            return chain;
          },
        }) as unknown as SupabaseClient;

      hoisted.mockRepo = new SupabaseLedgerRepository(
        makeErrClient({ code: "42501", message: "permission denied for relation account_reconciliations" })
      );
      await expect(
        dashboardRoute(new NextRequest("http://127.0.0.1:3100/api/dashboard?month=2026-12"))
      ).rejects.toThrow();

      hoisted.mockRepo = new SupabaseLedgerRepository(
        makeErrClient({ code: "PGRST205", message: "Could not find the table 'public.account_reconciliations' in the schema cache" })
      );
      const missingRes = await dashboardRoute(
        new NextRequest("http://127.0.0.1:3100/api/dashboard?month=2026-12")
      );
      const missingJson = await missingRes.json();
      expect(missingRes.status).toBe(200);
      expect(missingJson.reconciliations).toEqual([]);
      expect(missingJson.response_version).toBe(2);
    }
  });
});
