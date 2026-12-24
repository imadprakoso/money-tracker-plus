import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { computeAccountCutoffState } from "@/domain/reconciliation";
import type { Account, AccountReconciliation, Budget, Category, SavingsGoal, Transaction } from "@/domain/types";
import {
  computeBucketPoints,
  computeCanonicalReport,
  getPreviousInterval,
  type ReportFilter,
} from "@/components/reports/report-engine";

const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER_OWNER = "99999999-9999-4999-8999-999999999999";
const ACC_BCA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const ACC_GOPAY = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const ACC_OTHER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9";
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
import { GET as reportsRoute } from "@/app/api/reports/route";

interface QueryLogEntry {
  table: string;
  select: string;
  eq: Array<[string, unknown]>;
  is: Array<[string, unknown]>;
  gte: Array<[string, unknown]>;
  lte: Array<[string, unknown]>;
  in: Array<[string, unknown[]]>;
  order: Array<[string, boolean]>;
  returnedCount: number;
}

function projectRow(row: Record<string, unknown>, selectClause: string): Record<string, unknown> {
  const cleaned = selectClause.replace(/\s+/g, "");
  if (cleaned === "*" || cleaned.startsWith("*,")) return { ...row };
  const cols = cleaned.split(",").filter((c) => !c.includes(":"));
  const out: Record<string, unknown> = {};
  for (const col of cols) out[col] = row[col];
  return out;
}

function makeFakeSupabase(
  tables: Record<string, Array<Record<string, unknown>>>,
  options?: { reconciliationError?: { code: string; message: string } | null }
) {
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
        if (table === "account_reconciliations" && options?.reconciliationError) {
          queryLog.push(entry);
          return { data: null, error: options.reconciliationError };
        }
        let rows = (tables[table] ?? []).map((r) => ({ ...r }));
        for (const [k, v] of entry.eq) rows = rows.filter((r) => r[k] === v);
        for (const [k, v] of entry.is) {
          rows = rows.filter((r) => (v === null ? r[k] === null || r[k] === undefined : r[k] === v));
        }
        for (const [k, v] of entry.gte) rows = rows.filter((r) => String(r[k] ?? "") >= String(v));
        for (const [k, v] of entry.lte) rows = rows.filter((r) => String(r[k] ?? "") <= String(v));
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
        const resultRows = rows.map((r) => {
          const projected = projectRow(r, entry.select);
          if (table === "transactions" && entry.select.includes("transaction_splits")) {
            projected.splits = (tables.transaction_splits ?? []).filter(
              (s) => s.transaction_id === r.id && s.owner_id === r.owner_id
            );
          }
          return projected;
        });
        entry.returnedCount = resultRows.length;
        queryLog.push(entry);
        return { data: resultRows, error: null };
      };
      const chain = {
        select(cols = "*") {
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
        range() {
          return Promise.resolve(exec());
        },
        then(onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) {
          return Promise.resolve(exec()).then(onFulfilled, onRejected);
        },
      };
      return chain;
    },
  } as unknown as SupabaseClient;

  return { client, queryLog };
}

function buildDataset() {
  const accounts: Account[] = [
    {
      id: ACC_BCA, owner_id: OWNER, name: "BCA", type: "bank", currency: "IDR",
      opening_balance_minor: 5_000_000, institution: null, icon: "Landmark", color: "pine",
      is_archived: false, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
    },
    {
      id: ACC_GOPAY, owner_id: OWNER, name: "GoPay", type: "ewallet", currency: "IDR",
      opening_balance_minor: 500_000, institution: null, icon: "Wallet", color: "azure",
      is_archived: false, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
    },
    {
      id: ACC_OTHER, owner_id: OTHER_OWNER, name: "Other Bank", type: "bank", currency: "IDR",
      opening_balance_minor: 99_000_000, institution: null, icon: "Landmark", color: "pine",
      is_archived: false, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
    },
  ];
  const categories: Category[] = [
    { id: CAT_FOOD, owner_id: OWNER, name: "Makan", kind: "expense", parent_id: null, icon: "Utensils", color: "pine", is_archived: false, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" },
    { id: CAT_TRANS, owner_id: OWNER, name: "Transport", kind: "expense", parent_id: null, icon: "Bus", color: "azure", is_archived: false, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" },
    { id: CAT_INC, owner_id: OWNER, name: "Gaji", kind: "income", parent_id: null, icon: "Briefcase", color: "pine", is_archived: false, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" },
  ];
  const budgets: Budget[] = [
    { id: "bbbb1111-1111-4111-8111-111111111111", owner_id: OWNER, category_id: CAT_FOOD, month_key: "2026-12", amount_minor: 1_000_000, currency: "IDR", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" },
    { id: "bbbb2222-2222-4222-8222-222222222222", owner_id: OWNER, category_id: CAT_TRANS, month_key: "2026-09", amount_minor: 400_000, currency: "IDR", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" },
    { id: "bbbb3333-3333-4333-8333-333333333333", owner_id: OWNER, category_id: CAT_FOOD, month_key: "2026-12", amount_minor: 250_00, currency: "USD", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" },
  ];
  const savings_goals: SavingsGoal[] = [
    { id: "gggg1111-1111-4111-8111-111111111111", owner_id: OWNER, name: "Dana Darurat", linked_account_id: null, target_amount_minor: 10_000_000, current_saved_minor: 3_000_000, target_date: null, currency: "IDR", status: "active", is_archived: false, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" },
  ];

  const base = (id: string, date: string, overrides: Partial<Transaction>): Transaction => ({
    id,
    owner_id: OWNER,
    occurred_at: `${date}T10:00:00.000Z`,
    local_date: date,
    type: "expense",
    status: "posted",
    is_expected: false,
    is_refund: false,
    adjustment_direction: null,
    account_id: ACC_BCA,
    destination_account_id: null,
    transfer_group_id: null,
    amount_minor: 100_000,
    currency: "IDR",
    category_id: CAT_FOOD,
    category_name_snapshot: null,
    merchant: null,
    description: id,
    notes: "",
    input_source: "manual",
    ai_confidence: null,
    ai_field_confidence: null,
    receipt_id: null,
    external_id: null,
    idempotency_key: null,
    tags: [],
    splits: [],
    deleted_at: null,
    voided_at: null,
    void_reason: null,
    reversal_transaction_id: null,
    reverses_transaction_id: null,
    created_at: `${date}T10:00:00.000Z`,
    updated_at: `${date}T10:00:00.000Z`,
    ...overrides,
  });

  const TX_HIST_ORIG = "00000000-0000-4000-8000-000000000001";
  const TX_CURR_REV = "00000000-0000-4000-8000-000000000002";
  const TX_HIST_SPLIT = "00000000-0000-4000-8000-000000000003";
  const TX_HIST_UNRELATED = "00000000-0000-4000-8000-000000000004";
  const TX_PREV = "00000000-0000-4000-8000-000000000005";
  const TX_CURR_INC = "00000000-0000-4000-8000-000000000006";
  const TX_CURR_SPLIT = "00000000-0000-4000-8000-000000000007";
  const TX_OTHER = "00000000-0000-4000-8000-000000000009";

  const transactions: Transaction[] = [
    base(TX_HIST_UNRELATED, "2026-04-01", { type: "income", category_id: CAT_INC, amount_minor: 6_000_000 }),
    base(TX_HIST_ORIG, "2026-05-10", { type: "expense", amount_minor: 200_000, voided_at: "2026-11-05T00:00:00.000Z", reversal_transaction_id: TX_CURR_REV }),
    base(TX_HIST_SPLIT, "2026-05-15", {
      type: "expense",
      category_id: CAT_FOOD,
      amount_minor: 300_000,
      splits: [
        { id: "s1", owner_id: OWNER, transaction_id: TX_HIST_SPLIT, category_id: CAT_FOOD, amount_minor: 120_000, description: "A" },
        { id: "s2", owner_id: OWNER, transaction_id: TX_HIST_SPLIT, category_id: CAT_TRANS, amount_minor: 180_000, description: "B" },
      ],
    }),
    base(TX_PREV, "2026-08-10", { type: "expense", amount_minor: 250_000 }),
    base(TX_CURR_INC, "2026-10-15", { type: "income", category_id: CAT_INC, amount_minor: 8_000_000 }),
    base(TX_CURR_REV, "2026-11-05", { type: "expense", amount_minor: 200_000, reverses_transaction_id: TX_HIST_ORIG }),
    base(TX_CURR_SPLIT, "2026-11-20", {
      type: "expense",
      account_id: ACC_GOPAY,
      category_id: CAT_FOOD,
      amount_minor: 150_000,
      splits: [
        { id: "s3", owner_id: OWNER, transaction_id: TX_CURR_SPLIT, category_id: CAT_FOOD, amount_minor: 100_000, description: "C" },
        { id: "s4", owner_id: OWNER, transaction_id: TX_CURR_SPLIT, category_id: CAT_TRANS, amount_minor: 50_000, description: "D" },
      ],
    }),
    base(TX_OTHER, "2026-11-22", { owner_id: OTHER_OWNER, account_id: ACC_OTHER, amount_minor: 5_000_000 }),
  ];

  const transaction_splits = transactions.flatMap((t) => t.splits);
  const rawTransactions = transactions.map(({ splits: _s, ...rest }) => rest);

  return {
    tables: {
      accounts: accounts as unknown as Array<Record<string, unknown>>,
      categories: categories as unknown as Array<Record<string, unknown>>,
      budgets: budgets as unknown as Array<Record<string, unknown>>,
      savings_goals: savings_goals as unknown as Array<Record<string, unknown>>,
      transactions: rawTransactions as unknown as Array<Record<string, unknown>>,
      transaction_splits: transaction_splits as unknown as Array<Record<string, unknown>>,
      account_reconciliations: [] as Array<Record<string, unknown>>,
    },
    accounts,
    categories,
    budgets,
    savingsGoals: savings_goals,
    transactions,
    ids: { TX_HIST_ORIG, TX_CURR_REV, TX_HIST_UNRELATED, TX_PREV, TX_OTHER },
  };
}

beforeEach(() => {
  hoisted.mockSessionUser = { id: OWNER, email: "owner@example.com" };
});

describe("P0-C3 Slices 2-3 — getReportsReadModel & GET /api/reports", () => {
  it("serves versioned scoped reports without listTransactions(), omits top-level transactions and historical rows, isolates owner, and validates params", async () => {
    const ds = buildDataset();
    const { client, queryLog } = makeFakeSupabase(ds.tables);
    const repo = new SupabaseLedgerRepository(client);
    const listSpy = vi.spyOn(repo, "listTransactions");
    hoisted.mockRepo = repo;

    // 401 unauthenticated + no-store
    hoisted.mockSessionUser = null;
    const unauth = await reportsRoute(
      new NextRequest("http://localhost/api/reports?start=2026-10-01&end=2026-12-31&currency=IDR")
    );
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get("cache-control")).toContain("no-store");

    hoisted.mockSessionUser = { id: OWNER, email: "owner@example.com" };

    // 400 validation cases + no-store
    for (const qs of [
      "",
      "start=2026-12-31&end=2026-10-01&currency=IDR",
      "start=2026-02-30&end=2026-03-01&currency=IDR",
      "start=1899-12-31&end=2026-10-01&currency=IDR",
      "start=2026-10-01&end=2026-12-31&currency=EUR",
      "start=2026-10-01&end=2026-12-31&currency=IDR&type=bogus",
      "start=2026-10-01&end=2026-12-31&currency=IDR&accountId=not-a-uuid",
      "start=2026-10-01&end=2026-12-31&currency=IDR&categoryId=not-a-uuid",
    ]) {
      const bad = await reportsRoute(new NextRequest(`http://localhost/api/reports?${qs}`));
      expect(bad.status).toBe(400);
      expect(bad.headers.get("cache-control")).toContain("no-store");
    }

    // Unfiltered request: ownerId query param ignored, zero listTransactions(), zero historical split scan
    queryLog.length = 0;
    const res = await reportsRoute(
      new NextRequest(
        `http://localhost/api/reports?start=2026-10-01&end=2026-12-31&currency=IDR&ownerId=${OTHER_OWNER}`
      )
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    const body = await res.json();

    expect(body.response_version).toBe(1);
    expect("transactions" in body).toBe(false);
    expect("rows" in body.previous_report).toBe(false);
    expect(listSpy).toHaveBeenCalledTimes(0);
    expect(queryLog.filter((q) => q.table === "transaction_splits")).toHaveLength(0);

    const oracleTxs = await repo.listTransactions(OWNER);
    const oracleGoals = await repo.listSavingsGoals(OWNER, true);
    const ownerAccs = ds.accounts.filter((a) => a.owner_id === OWNER);
    const ownerCats = ds.categories.filter((c) => c.owner_id === OWNER);
    const filter: ReportFilter = { start: "2026-10-01", end: "2026-12-31", accountId: "", categoryId: "", type: "" };
    const prevInterval = getPreviousInterval(filter);
    const oracleCurr = computeCanonicalReport({ accounts: ownerAccs, categories: ownerCats, transactions: oracleTxs, budgets: ds.budgets, savingsGoals: oracleGoals, filter, currency: "IDR", reconciliations: [] });
    const oraclePrev = computeCanonicalReport({ accounts: ownerAccs, categories: ownerCats, transactions: oracleTxs, budgets: ds.budgets, savingsGoals: oracleGoals, filter: { ...filter, ...prevInterval }, currency: "IDR", reconciliations: [] });
    const { rows: _or, ...oraclePrevSummary } = oraclePrev;

    expect(body.report).toEqual(oracleCurr);
    expect(body.previous_report).toEqual(oraclePrevSummary);
    expect(body.previous_bucket_points.month).toEqual(computeBucketPoints(oraclePrev.rows, prevInterval, "month", ""));
    // Only cross-period original referenced by TX_CURR_REV is included in linked_transactions; unrelated historical row is absent
    expect(body.linked_transactions.map((t: Transaction) => t.id)).toEqual([ds.ids.TX_HIST_ORIG]);
    expect(body.report.rows.some((t: Transaction) => t.id === ds.ids.TX_OTHER)).toBe(false);

    // Category-filtered request: triggers narrow split amount projection and maintains exact parity
    listSpy.mockClear();
    queryLog.length = 0;
    const catRes = await reportsRoute(
      new NextRequest(
        `http://localhost/api/reports?start=2026-10-01&end=2026-12-31&currency=IDR&categoryId=${CAT_TRANS}`
      )
    );
    expect(catRes.status).toBe(200);
    const catBody = await catRes.json();
    expect(listSpy).toHaveBeenCalledTimes(0);
    const splitQueries = queryLog.filter((q) => q.table === "transaction_splits");
    expect(splitQueries).toHaveLength(1);
    expect(splitQueries[0].select).toBe("transaction_id,category_id,amount_minor");

    const catFilter: ReportFilter = { ...filter, categoryId: CAT_TRANS };
    const oracleCat = computeCanonicalReport({ accounts: ownerAccs, categories: ownerCats, transactions: oracleTxs, budgets: ds.budgets, savingsGoals: oracleGoals, filter: catFilter, currency: "IDR", reconciliations: [] });
    expect(catBody.report).toEqual(oracleCat);
  });

  it("matches LocalLedgerRepository parity with zero store writes", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-p0c3-local-"));
    try {
      const ds = buildDataset();
      const localRepo = new LocalLedgerRepository(tmpDir);
      const storePath = path.join(tmpDir, "store.json");
      const storeContent = {
        users: [{ id: OWNER, email: "owner@example.com", password_hash: "x", created_at: "2026-01-01T00:00:00Z" }],
        profiles: [],
        accounts: ds.accounts.filter((a) => a.owner_id === OWNER),
        categories: ds.categories.filter((c) => c.owner_id === OWNER),
        transactions: ds.transactions.filter((t) => t.owner_id === OWNER),
        budgets: ds.budgets,
        recurring_rules: [],
        savings_goals: ds.savingsGoals,
        receipt_uploads: [],
        ai_extraction_jobs: [],
        import_jobs: [],
        personal_api_tokens: [],
        audit_logs: [],
        ai_provider_configs: [],
        account_reconciliations: [],
      };
      fs.writeFileSync(storePath, JSON.stringify(storeContent));
      const beforeStat = fs.readFileSync(storePath, "utf8");

      const rm = await localRepo.getReportsReadModel(OWNER, {
        periodStartDate: "2026-07-01",
        periodEndDate: "2026-12-31",
        includeSplitAmounts: true,
      });
      const afterStat = fs.readFileSync(storePath, "utf8");
      expect(afterStat).toBe(beforeStat);
      expect(rm.period_transactions.map((t) => t.id)).toContain(ds.ids.TX_PREV);
      expect(rm.linked_transactions.map((t) => t.id)).toContain(ds.ids.TX_HIST_ORIG);
      expect(rm.split_amount_refs.length).toBeGreaterThanOrEqual(4);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("handles reconciliation schema-not-ready as 200 unreconciled fallback, surfaces 42501 as 500, and preserves posted active reconciliation", async () => {
    const ds = buildDataset();

    // Missing reconciliation table -> 200 fallback
    const missing = makeFakeSupabase(ds.tables, {
      reconciliationError: { code: "PGRST205", message: "Could not find the table 'public.account_reconciliations' in the schema cache" },
    });
    hoisted.mockRepo = new SupabaseLedgerRepository(missing.client);
    const missingRes = await reportsRoute(
      new NextRequest("http://localhost/api/reports?start=2026-10-01&end=2026-12-31&currency=IDR")
    );
    expect(missingRes.status).toBe(200);

    // Unexpected permission error -> 500 (never masked)
    const denied = makeFakeSupabase(ds.tables, {
      reconciliationError: { code: "42501", message: "permission denied for table account_reconciliations" },
    });
    hoisted.mockRepo = new SupabaseLedgerRepository(denied.client);
    const deniedRes = await reportsRoute(
      new NextRequest("http://localhost/api/reports?start=2026-10-01&end=2026-12-31&currency=IDR")
    );
    expect(deniedRes.status).toBe(500);
    expect(deniedRes.headers.get("cache-control")).toContain("no-store");

    // Active posted reconciliation -> exact adjustment included in account movement
    const ownerAcc = ds.accounts.find((a) => a.id === ACC_BCA)!;
    const ownerTxs = ds.transactions.filter((t) => t.owner_id === OWNER);
    const cutoff = computeAccountCutoffState({
      account: ownerAcc,
      transactions: ownerTxs,
      reconciliations: [],
      cutoffAtIso: "2026-11-10T12:00:00.000Z",
      businessTimezone: "Asia/Jakarta",
    });
    const activeRec: AccountReconciliation = {
      id: "rrrr1111-1111-4111-8111-111111111111",
      owner_id: OWNER,
      account_id: ACC_BCA,
      cutoff_at: "2026-11-10T12:00:00.000Z",
      business_timezone: "Asia/Jakarta",
      ledger_balance_minor: cutoff.ledger_balance_minor,
      real_balance_minor: cutoff.ledger_balance_minor + 50_000,
      difference_minor: 50_000,
      ledger_transaction_count: cutoff.ledger_transaction_count,
      ledger_fingerprint: cutoff.ledger_fingerprint,
      status: "posted",
      reason_code: "statement_sync",
      note: "",
      version: 1,
      created_at: "2026-11-10T12:00:00.000Z",
      updated_at: "2026-11-10T12:00:00.000Z",
      posted_at: "2026-11-10T12:05:00.000Z",
      reversed_at: null,
      reversal_of: null,
      reversed_by_id: null,
      created_by: OWNER,
      posted_by: OWNER,
      reversed_by: null,
    };
    const withRecTables = {
      ...ds.tables,
      account_reconciliations: [activeRec as unknown as Record<string, unknown>],
    };
    const withRec = makeFakeSupabase(withRecTables);
    const recRepo = new SupabaseLedgerRepository(withRec.client);
    const recListSpy = vi.spyOn(recRepo, "listTransactions");
    hoisted.mockRepo = recRepo;
    const recRes = await reportsRoute(
      new NextRequest("http://localhost/api/reports?start=2026-10-01&end=2026-12-31&currency=IDR")
    );
    expect(recRes.status).toBe(200);
    // CRITICAL P0-C3 guarantee: active posted reconciliation must NOT trigger a hidden full-ledger listTransactions()
    expect(recListSpy).toHaveBeenCalledTimes(0);
    const recBody = await recRes.json();
    recListSpy.mockClear();
    const oracleRecTxs = await recRepo.listTransactions(OWNER);
    const oracleRecGoals = await recRepo.listSavingsGoals(OWNER, true);
    const oracleWithRec = computeCanonicalReport({
      accounts: ds.accounts.filter((a) => a.owner_id === OWNER),
      categories: ds.categories.filter((c) => c.owner_id === OWNER),
      transactions: oracleRecTxs,
      budgets: ds.budgets,
      savingsGoals: oracleRecGoals,
      filter: { start: "2026-10-01", end: "2026-12-31", accountId: "", categoryId: "", type: "" },
      currency: "IDR",
      reconciliations: [activeRec],
    });
    expect(recBody.report).toEqual(oracleWithRec);
  });
});
