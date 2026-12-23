import { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SupabaseLedgerRepository } from "@/lib/data/supabase-repository";
import { listReconciliationsForSharedRead } from "@/lib/data/reconciliation-schema";
import { computeAccountCutoffState } from "@/domain/reconciliation";
import { InternalServerError } from "@/domain/errors";
import type { Account, Transaction } from "@/domain/types";
import { GET as listAccountsRoute } from "@/app/api/accounts/route";
import { GET as getAccountRoute } from "@/app/api/accounts/[id]/route";
import { GET as dashboardRoute } from "@/app/api/dashboard/route";

const OWNER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_OWNER_ID = "99999999-9999-4999-8999-999999999999";
const ACCOUNT_1_ID = "22222222-2222-4222-8222-222222222222";
const ACCOUNT_2_ID = "33333333-3333-4333-8333-333333333333";
const REC_POSTED_ID = "44444444-4444-4444-8444-444444444444";
const REC_DRAFT_ID = "55555555-5555-4555-8555-555555555555";
const TX_BEFORE_ID = "66666666-6666-4666-8666-666666666666";
const TX_BACKDATED_ID = "77777777-7777-4777-8777-777777777777";
const BUDGET_ID = "88888888-8888-4888-8888-888888888888";
const CATEGORY_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const GOAL_ACTIVE_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const GOAL_ARCHIVED_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const hoisted = vi.hoisted(() => ({
  mockSessionUser: null as { id: string; email: string } | null,
  mockRepo: null as SupabaseLedgerRepository | null,
}));

vi.mock("@/lib/auth", async () => {
  const { noStoreJson } = await import("@/lib/http");
  return {
    requireSessionUser: vi.fn(async () => {
      if (!hoisted.mockSessionUser) {
        return { response: noStoreJson({ error: "Unauthorized" }, { status: 401 }) };
      }
      return { user: hoisted.mockSessionUser };
    }),
  };
});

vi.mock("@/lib/data", () => ({
  getRepository: vi.fn(async () => hoisted.mockRepo!),
}));

type CountingDbOptions = {
  accounts?: Array<Record<string, unknown>>;
  categories?: Array<Record<string, unknown>>;
  transactions?: Array<Record<string, unknown>>;
  budgets?: Array<Record<string, unknown>>;
  savings_goals?: Array<Record<string, unknown>>;
  recurring_rules?: Array<Record<string, unknown>>;
  account_reconciliations?: Array<Record<string, unknown>>;
  tableErrors?: Record<string, { code?: string; message: string; details?: string | null; hint?: string | null }>;
};

function makeCountingSupabase(options: CountingDbOptions = {}) {
  const counts: Record<string, number> = {};
  const fullSelectCounts: Record<string, number> = {};

  const tables: Record<string, Array<Record<string, unknown>>> = {
    accounts: options.accounts ?? [],
    categories: options.categories ?? [],
    transactions: options.transactions ?? [],
    budgets: options.budgets ?? [],
    savings_goals: options.savings_goals ?? [],
    recurring_rules: options.recurring_rules ?? [],
    account_reconciliations: options.account_reconciliations ?? [],
  };

  const client = {
    from(table: string) {
      counts[table] = (counts[table] ?? 0) + 1;
      let isHead = false;
      let filters: Array<(row: Record<string, unknown>) => boolean> = [];

      const applyFilters = () => {
        const rows = tables[table] ?? [];
        return rows.filter((r) => filters.every((fn) => fn(r)));
      };

      const execute = () => {
        if (!isHead) {
          fullSelectCounts[table] = (fullSelectCounts[table] ?? 0) + 1;
        }
        const err = options.tableErrors?.[table];
        if (err) {
          return Promise.resolve({ data: null, error: err, count: null });
        }
        const matched = applyFilters();
        return Promise.resolve({
          data: isHead ? null : matched,
          error: null,
          count: matched.length,
        });
      };

      const chain: Record<string, unknown> = {
        select(_cols?: string, opts?: { count?: string; head?: boolean }) {
          if (opts?.head) isHead = true;
          return chain;
        },
        eq(col: string, val: unknown) {
          filters.push((r) => r[col] === val);
          return chain;
        },
        neq(col: string, val: unknown) {
          filters.push((r) => r[col] !== val);
          return chain;
        },
        is(col: string, val: unknown) {
          filters.push((r) => (r[col] ?? null) === val);
          return chain;
        },
        gte(col: string, val: unknown) {
          filters.push((r) => String(r[col] ?? "") >= String(val));
          return chain;
        },
        lte(col: string, val: unknown) {
          filters.push((r) => String(r[col] ?? "") <= String(val));
          return chain;
        },
        in(col: string, vals: unknown[]) {
          const set = new Set(vals);
          filters.push((r) => set.has(r[col]));
          return chain;
        },
        or() {
          return chain;
        },
        order() {
          return chain;
        },
        range() {
          return chain;
        },
        limit() {
          return chain;
        },
        async maybeSingle() {
          if (!isHead) {
            fullSelectCounts[table] = (fullSelectCounts[table] ?? 0) + 1;
          }
          const err = options.tableErrors?.[table];
          if (err) return { data: null, error: err };
          const matched = applyFilters();
          return { data: matched[0] ?? null, error: null };
        },
        then(
          onFulfilled?: ((value: unknown) => unknown) | null,
          onRejected?: ((reason: unknown) => unknown) | null
        ) {
          return execute().then(onFulfilled, onRejected);
        },
      };
      return chain;
    },
    rpc: async () => ({ data: null, error: null }),
  } as unknown as SupabaseClient;

  return { client, counts, fullSelectCounts };
}

const ACCOUNT_1_ROW = {
  id: ACCOUNT_1_ID,
  owner_id: OWNER_ID,
  name: "BCA Utama",
  type: "bank",
  currency: "IDR",
  opening_balance_minor: 1_000_000,
  institution: "BCA",
  icon: "landmark",
  color: "blue",
  is_archived: false,
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: "2026-12-01T00:00:00.000Z",
};

const TX_BEFORE_ROW = {
  id: TX_BEFORE_ID,
  owner_id: OWNER_ID,
  account_id: ACCOUNT_1_ID,
  destination_account_id: null,
  category_id: CATEGORY_ID,
  category_name_snapshot: "Makanan",
  type: "expense",
  status: "posted",
  is_expected: false,
  is_refund: false,
  local_date: "2026-12-10",
  occurred_at: "2026-12-10T05:00:00.000Z",
  amount_minor: 200_000,
  currency: "IDR",
  merchant: "Warung",
  description: "Makan",
  notes: "",
  input_source: "manual",
  tags: [],
  splits: [],
  deleted_at: null,
  created_at: "2026-12-10T05:00:00.000Z",
  updated_at: "2026-12-10T05:00:00.000Z",
};

describe("P0-B Slice 1 — Empty reconciliation short-circuit", () => {
  beforeEach(() => {
    hoisted.mockSessionUser = { id: OWNER_ID, email: "owner@example.com" };
    hoisted.mockRepo = null;
  });

  it("returns [] without querying accounts or transactions when reconciliation rows are empty", async () => {
    const db = makeCountingSupabase({
      accounts: [ACCOUNT_1_ROW],
      transactions: [TX_BEFORE_ROW],
      account_reconciliations: [],
    });
    const repo = new SupabaseLedgerRepository(db.client);

    const rows = await repo.listReconciliations(OWNER_ID);

    expect(rows).toEqual([]);
    expect(db.counts.account_reconciliations).toBe(1);
    expect(db.counts.accounts ?? 0).toBe(0);
    expect(db.counts.transactions ?? 0).toBe(0);
  });

  it("preserves exact missing-schema fallback and propagates non-schema errors in listReconciliationsForSharedRead", async () => {
    const missingDb = makeCountingSupabase({
      tableErrors: {
        account_reconciliations: {
          code: "42P01",
          message: 'relation "public.account_reconciliations" does not exist',
        },
      },
    });
    const missingRepo = new SupabaseLedgerRepository(missingDb.client);
    const missingRes = await listReconciliationsForSharedRead(missingRepo, OWNER_ID);
    expect(missingRes).toEqual([]);
    expect(missingDb.counts.accounts ?? 0).toBe(0);
    expect(missingDb.counts.transactions ?? 0).toBe(0);

    const rlsDb = makeCountingSupabase({
      tableErrors: {
        account_reconciliations: {
          code: "42501",
          message: "permission denied for table account_reconciliations",
        },
      },
    });
    const rlsRepo = new SupabaseLedgerRepository(rlsDb.client);
    await expect(listReconciliationsForSharedRead(rlsRepo, OWNER_ID)).rejects.toBeInstanceOf(
      InternalServerError
    );
  });
});

describe("P0-B Slice 2 — Reuse caller-owned reads when reconciliation rows exist", () => {
  const txBefore: Transaction = {
    ...(TX_BEFORE_ROW as unknown as Transaction),
    adjustment_direction: null,
    transfer_group_id: null,
    ai_confidence: null,
    ai_field_confidence: null,
    receipt_id: null,
    external_id: null,
    idempotency_key: null,
    source_system: null,
    source_external_id: null,
    migration_batch_id: null,
    source_checksum: null,
    voided_at: null,
    voided_by: null,
    void_reason: null,
    reversal_transaction_id: null,
    reverses_transaction_id: null,
  };

  const txBackdated: Transaction = {
    ...txBefore,
    id: TX_BACKDATED_ID,
    amount_minor: 50_000,
    occurred_at: "2026-12-11T05:00:00.000Z",
    local_date: "2026-12-11",
    created_at: "2026-12-15T05:00:00.000Z",
    updated_at: "2026-12-15T05:00:00.000Z",
    description: "Late backdated expense",
  };

  const foreignTx: Transaction = {
    ...txBackdated,
    id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    owner_id: OTHER_OWNER_ID,
    amount_minor: 999_999,
  };

  const cutoffAt = "2026-12-12T17:00:00.000Z";
  const initialState = computeAccountCutoffState({
    account: ACCOUNT_1_ROW as unknown as Account,
    transactions: [txBefore],
    reconciliations: [],
    cutoffAtIso: cutoffAt,
  });

  const postedRecRow = {
    id: REC_POSTED_ID,
    owner_id: OWNER_ID,
    account_id: ACCOUNT_1_ID,
    cutoff_at: cutoffAt,
    business_timezone: "Asia/Jakarta",
    ledger_balance_minor: initialState.ledger_balance_minor,
    real_balance_minor: initialState.ledger_balance_minor + 100_000,
    difference_minor: 100_000,
    ledger_transaction_count: initialState.ledger_transaction_count,
    ledger_fingerprint: initialState.ledger_fingerprint,
    status: "posted",
    reason_code: "statement_sync",
    note: "Statement match",
    version: 2,
    created_at: "2026-12-13T00:00:00.000Z",
    updated_at: "2026-12-13T00:05:00.000Z",
    posted_at: "2026-12-13T00:05:00.000Z",
    reversed_at: null,
    reversal_of: null,
    reversed_by_id: null,
    created_by: OWNER_ID,
    posted_by: OWNER_ID,
    reversed_by: null,
  };

  it("reuses supplied account/transaction promises without issuing duplicate DB scans and computes identical backdated_warning", async () => {
    const db = makeCountingSupabase({
      accounts: [ACCOUNT_1_ROW],
      transactions: [txBefore as unknown as Record<string, unknown>, txBackdated as unknown as Record<string, unknown>],
      account_reconciliations: [postedRecRow],
    });
    const repo = new SupabaseLedgerRepository(db.client);

    // Baseline without context
    const baseline = await repo.listReconciliations(OWNER_ID);
    expect(baseline).toHaveLength(1);
    expect(baseline[0].backdated_warning?.is_stale).toBe(true);
    expect(db.counts.accounts).toBe(1);
    expect(db.counts.transactions).toBe(1);

    // Reset counts and pass in-flight promises (including a foreign-owner tx that must be ignored)
    db.counts.accounts = 0;
    db.counts.transactions = 0;
    db.counts.account_reconciliations = 0;

    const reused = await repo.listReconciliations(OWNER_ID, ACCOUNT_1_ID, {
      accounts: Promise.resolve([ACCOUNT_1_ROW as unknown as Account]),
      transactions: Promise.resolve([txBefore, txBackdated, foreignTx]),
    });

    expect(db.counts.account_reconciliations).toBe(1);
    expect(db.counts.accounts ?? 0).toBe(0);
    expect(db.counts.transactions ?? 0).toBe(0);
    expect(reused).toEqual(baseline);
  });

  it("passes supplied context through listReconciliationsForSharedRead without extra queries", async () => {
    const db = makeCountingSupabase({
      accounts: [ACCOUNT_1_ROW],
      transactions: [txBefore as unknown as Record<string, unknown>, txBackdated as unknown as Record<string, unknown>],
      account_reconciliations: [postedRecRow],
    });
    const repo = new SupabaseLedgerRepository(db.client);

    const rows = await listReconciliationsForSharedRead(repo, OWNER_ID, undefined, {
      accounts: [ACCOUNT_1_ROW as unknown as Account],
      transactions: [txBefore, txBackdated],
    });

    expect(rows).toHaveLength(1);
    expect(rows[0].backdated_warning?.is_stale).toBe(true);
    expect(db.counts.accounts ?? 0).toBe(0);
    expect(db.counts.transactions ?? 0).toBe(0);
  });
});

describe("P0-B Slice 3 — Route-level single-read contracts", () => {
  const txBefore: Transaction = {
    ...(TX_BEFORE_ROW as unknown as Transaction),
    adjustment_direction: null,
    transfer_group_id: null,
    ai_confidence: null,
    ai_field_confidence: null,
    receipt_id: null,
    external_id: null,
    idempotency_key: null,
    source_system: null,
    source_external_id: null,
    migration_batch_id: null,
    source_checksum: null,
    voided_at: null,
    voided_by: null,
    void_reason: null,
    reversal_transaction_id: null,
    reverses_transaction_id: null,
  };

  const cutoffAt = "2026-12-12T17:00:00.000Z";
  const initialState = computeAccountCutoffState({
    account: ACCOUNT_1_ROW as unknown as Account,
    transactions: [txBefore],
    reconciliations: [],
    cutoffAtIso: cutoffAt,
  });

  const postedRecRow = {
    id: REC_POSTED_ID,
    owner_id: OWNER_ID,
    account_id: ACCOUNT_1_ID,
    cutoff_at: cutoffAt,
    business_timezone: "Asia/Jakarta",
    ledger_balance_minor: initialState.ledger_balance_minor,
    real_balance_minor: initialState.ledger_balance_minor + 100_000,
    difference_minor: 100_000,
    ledger_transaction_count: initialState.ledger_transaction_count,
    ledger_fingerprint: initialState.ledger_fingerprint,
    status: "posted",
    reason_code: "statement_sync",
    note: "Statement match",
    version: 2,
    created_at: "2026-12-13T00:00:00.000Z",
    updated_at: "2026-12-13T00:05:00.000Z",
    posted_at: "2026-12-13T00:05:00.000Z",
    reversed_at: null,
    reversal_of: null,
    reversed_by_id: null,
    created_by: OWNER_ID,
    posted_by: OWNER_ID,
    reversed_by: null,
  };

  beforeEach(() => {
    hoisted.mockSessionUser = { id: OWNER_ID, email: "owner@example.com" };
  });

  it("GET /api/accounts issues listAccounts=1 and listTransactions=1 even with posted reconciliations and keeps no-store/401", async () => {
    const db = makeCountingSupabase({
      accounts: [ACCOUNT_1_ROW],
      transactions: [txBefore as unknown as Record<string, unknown>],
      account_reconciliations: [postedRecRow],
    });
    const repo = new SupabaseLedgerRepository(db.client);
    const listAccSpy = vi.spyOn(repo, "listAccounts");
    const listTxSpy = vi.spyOn(repo, "listTransactions");
    hoisted.mockRepo = repo;

    hoisted.mockSessionUser = null;
    const unauthRes = await listAccountsRoute(
      new NextRequest("http://127.0.0.1:3100/api/accounts?includeArchived=true")
    );
    expect(unauthRes.status).toBe(401);
    expect(unauthRes.headers.get("cache-control")).toContain("no-store");
    expect(listAccSpy).not.toHaveBeenCalled();
    expect(listTxSpy).not.toHaveBeenCalled();

    hoisted.mockSessionUser = { id: OWNER_ID, email: "owner@example.com" };
    const res = await listAccountsRoute(
      new NextRequest("http://127.0.0.1:3100/api/accounts?includeArchived=true")
    );
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(listAccSpy).toHaveBeenCalledTimes(1);
    expect(listTxSpy).toHaveBeenCalledTimes(1);
    expect(db.fullSelectCounts.accounts).toBe(1);
    expect(db.fullSelectCounts.transactions).toBe(1);
    expect(json.accounts[0].current_balance_minor).toBe(900_000);
  });

  it("GET /api/dashboard issues listAccounts=1 and listTransactions=1 even with posted reconciliations", async () => {
    const db = makeCountingSupabase({
      accounts: [ACCOUNT_1_ROW],
      transactions: [txBefore as unknown as Record<string, unknown>],
      account_reconciliations: [postedRecRow],
    });
    const repo = new SupabaseLedgerRepository(db.client);
    const listAccSpy = vi.spyOn(repo, "listAccounts");
    const listTxSpy = vi.spyOn(repo, "listTransactions");
    hoisted.mockRepo = repo;

    const res = await dashboardRoute(
      new NextRequest("http://127.0.0.1:3100/api/dashboard?month=2026-12")
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(listAccSpy).toHaveBeenCalledTimes(1);
    // Posted reconciliation triggers 1 isolated listTransactions fallback for exact warning fingerprint
    expect(listTxSpy).toHaveBeenCalledTimes(1);
    expect(db.fullSelectCounts.accounts).toBe(1);
  });

  it("GET /api/accounts/[id] does not trigger duplicate full account/transaction scans during reconciliation hydration", async () => {
    const db = makeCountingSupabase({
      accounts: [ACCOUNT_1_ROW],
      transactions: [txBefore as unknown as Record<string, unknown>],
      account_reconciliations: [postedRecRow],
    });
    const repo = new SupabaseLedgerRepository(db.client);
    const listAccSpy = vi.spyOn(repo, "listAccounts");
    const listTxSpy = vi.spyOn(repo, "listTransactions");
    hoisted.mockRepo = repo;

    const res = await getAccountRoute(
      new NextRequest(`http://127.0.0.1:3100/api/accounts/${ACCOUNT_1_ID}`),
      { params: Promise.resolve({ id: ACCOUNT_1_ID }) }
    );
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(listAccSpy).toHaveBeenCalledTimes(0);
    expect(listTxSpy).toHaveBeenCalledTimes(1);
    expect(db.fullSelectCounts.accounts).toBe(1);
    expect(db.fullSelectCounts.transactions).toBe(1);
    expect(json.account.current_balance_minor).toBe(900_000);
  });
});

describe("P0-B Slice 4 — Additive dashboard payload contract", () => {
  it("returns account_balances, budgets, and savings_goals alongside all legacy fields with exact reconciliation-adjusted balance semantics", async () => {
    const account2Row = {
      ...ACCOUNT_1_ROW,
      id: ACCOUNT_2_ID,
      name: "Dompet Tunai",
      type: "cash",
      opening_balance_minor: 500_000,
    };
    const tx1 = {
      ...TX_BEFORE_ROW,
      amount_minor: 200_000,
    };
    const cutoffAt = "2026-12-12T17:00:00.000Z";
    const cutoffState = computeAccountCutoffState({
      account: ACCOUNT_1_ROW as unknown as Account,
      transactions: [
        {
          ...(tx1 as unknown as Transaction),
          adjustment_direction: null,
          transfer_group_id: null,
          ai_confidence: null,
          ai_field_confidence: null,
          receipt_id: null,
          external_id: null,
          idempotency_key: null,
          source_system: null,
          source_external_id: null,
          migration_batch_id: null,
          source_checksum: null,
          voided_at: null,
          voided_by: null,
          void_reason: null,
          reversal_transaction_id: null,
          reverses_transaction_id: null,
        },
      ],
      reconciliations: [],
      cutoffAtIso: cutoffAt,
    });
    const postedRec = {
      id: REC_POSTED_ID,
      owner_id: OWNER_ID,
      account_id: ACCOUNT_1_ID,
      cutoff_at: cutoffAt,
      business_timezone: "Asia/Jakarta",
      ledger_balance_minor: cutoffState.ledger_balance_minor,
      real_balance_minor: cutoffState.ledger_balance_minor + 75_000,
      difference_minor: 75_000,
      ledger_transaction_count: cutoffState.ledger_transaction_count,
      ledger_fingerprint: cutoffState.ledger_fingerprint,
      status: "posted",
      reason_code: "statement_sync",
      note: "Posted adjust",
      version: 2,
      created_at: "2026-12-13T00:00:00.000Z",
      updated_at: "2026-12-13T00:05:00.000Z",
      posted_at: "2026-12-13T00:05:00.000Z",
      reversed_at: null,
      reversal_of: null,
      reversed_by_id: null,
      created_by: OWNER_ID,
      posted_by: OWNER_ID,
      reversed_by: null,
    };
    const draftRec = {
      ...postedRec,
      id: REC_DRAFT_ID,
      account_id: ACCOUNT_2_ID,
      ledger_balance_minor: 500_000,
      real_balance_minor: 999_000,
      difference_minor: 499_000,
      status: "draft",
      note: "Draft must not affect balance",
      version: 1,
      posted_at: null,
      posted_by: null,
    };
    const budgetRow = {
      id: BUDGET_ID,
      owner_id: OWNER_ID,
      category_id: CATEGORY_ID,
      month_key: "2026-12",
      amount_minor: 1_500_000,
      currency: "IDR",
    };
    const goalActive = {
      id: GOAL_ACTIVE_ID,
      owner_id: OWNER_ID,
      name: "Dana Darurat",
      target_amount_minor: 10_000_000,
      current_saved_minor: 2_500_000,
      currency: "IDR",
      is_archived: false,
      status: "active",
    };
    const goalArchived = {
      id: GOAL_ARCHIVED_ID,
      owner_id: OWNER_ID,
      name: "Target Lama",
      target_amount_minor: 2_000_000,
      current_saved_minor: 2_000_000,
      currency: "IDR",
      is_archived: true,
      status: "archived",
    };
    const catRow = {
      id: CATEGORY_ID,
      owner_id: OWNER_ID,
      name: "Makanan",
      kind: "expense",
      color: "sand",
      icon: "utensils",
      is_archived: false,
    };

    const db = makeCountingSupabase({
      accounts: [ACCOUNT_1_ROW, account2Row],
      categories: [catRow],
      transactions: [tx1],
      budgets: [budgetRow],
      savings_goals: [goalActive, goalArchived],
      account_reconciliations: [postedRec, draftRec],
    });
    hoisted.mockSessionUser = { id: OWNER_ID, email: "owner@example.com" };
    hoisted.mockRepo = new SupabaseLedgerRepository(db.client);

    const [dashRes, accRes] = await Promise.all([
      dashboardRoute(new NextRequest("http://127.0.0.1:3100/api/dashboard?month=2026-12")),
      listAccountsRoute(new NextRequest("http://127.0.0.1:3100/api/accounts?includeArchived=true")),
    ]);
    const dash = await dashRes.json();
    const acc = await accRes.json();

    expect(dashRes.status).toBe(200);
    // Response v2 fields present, legacy full `transactions` intentionally removed in P0-C1
    expect(dash.response_version).toBe(2);
    expect("transactions" in dash).toBe(false);
    for (const key of [
      "summary",
      "summaries_by_currency",
      "drafts",
      "recent_posted",
      "transaction_context",
      "transaction_months",
      "category_usage_counts",
      "categories",
      "accounts",
      "reconciliations",
    ]) {
      expect(dash).toHaveProperty(key);
    }
    // Additive fields match semantics exactly
    expect(dash.account_balances).toEqual(acc.accounts);
    const acc1Balanced = dash.account_balances.find((a: { id: string }) => a.id === ACCOUNT_1_ID);
    const acc2Balanced = dash.account_balances.find((a: { id: string }) => a.id === ACCOUNT_2_ID);
    expect(acc1Balanced.current_balance_minor).toBe(875_000); // 1,000,000 - 200,000 + 75,000 posted
    expect(acc2Balanced.current_balance_minor).toBe(500_000); // draft +499,000 excluded
    // Raw accounts remain raw (unreplaced)
    const rawAcc1 = dash.accounts.find((a: { id: string }) => a.id === ACCOUNT_1_ID);
    expect(rawAcc1.opening_balance_minor).toBe(1_000_000);
    expect(rawAcc1.current_balance_minor).toBeUndefined();
    // Budgets and savings goals (active + archived for /accounts Target management)
    expect(dash.budgets).toEqual([budgetRow]);
    expect(dash.savings_goals).toHaveLength(2);
    // Summary progress still excludes archived goals
    expect(dash.summary.savings_progress).toHaveLength(1);
    expect(dash.summary.savings_progress[0].id).toBe(GOAL_ACTIVE_ID);
  });
});
