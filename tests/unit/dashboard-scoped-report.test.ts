import { describe, expect, it } from "vitest";
import {
  computeAccountBalance,
  computeAllAccountBalances,
  computeCategoryUsageCounts,
  computeMonthlyReport,
  computeMonthlySummariesByCurrency,
  computeScopedMonthlyReport,
  computeTransactionMonths,
  getAccountDeltaMinor,
  type BalanceLedgerRow,
  type SplitCategoryRef,
} from "@/domain/ledger";
import type {
  Account,
  AccountReconciliation,
  Budget,
  Category,
  SavingsGoal,
  Transaction,
} from "@/domain/types";

const OWNER = "11111111-1111-4111-8111-111111111111";
const ACC_BCA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const ACC_CASH = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const ACC_USD = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3";
const ACC_ARCH = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4";
const CAT_FOOD = "cccccccc-cccc-4ccc-8ccc-ccccccccccc1";

function makeAccount(overrides: Partial<Account> & Pick<Account, "id" | "name">): Account {
  return {
    owner_id: OWNER,
    type: "bank",
    currency: "IDR",
    opening_balance_minor: 0,
    institution: null,
    icon: "landmark",
    color: "blue",
    is_archived: false,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeFullTx(
  overrides: Partial<Transaction> & Pick<Transaction, "id" | "account_id" | "type" | "amount_minor" | "local_date">
): Transaction {
  return {
    owner_id: OWNER,
    occurred_at: `${overrides.local_date}T05:00:00.000Z`,
    status: "posted",
    is_expected: false,
    is_refund: false,
    adjustment_direction: null,
    destination_account_id: null,
    transfer_group_id: null,
    currency: "IDR",
    category_id: null,
    category_name_snapshot: null,
    merchant: "Secret Historical Merchant",
    description: "Long historical description",
    notes: "Sensitive historical notes",
    input_source: "manual",
    ai_confidence: 0.99,
    ai_field_confidence: { amount_minor: 0.99 },
    receipt_id: "rrrrrrrr-rrrr-4rrr-8rrr-rrrrrrrrrrr1",
    external_id: null,
    idempotency_key: null,
    source_system: "notion",
    source_external_id: "ext-123",
    migration_batch_id: "batch-1",
    source_checksum: "chk-123",
    tags: ["legacy"],
    splits: [],
    deleted_at: null,
    voided_at: null,
    voided_by: null,
    void_reason: null,
    reversal_transaction_id: null,
    reverses_transaction_id: null,
    created_at: `${overrides.local_date}T05:00:00.000Z`,
    updated_at: `${overrides.local_date}T05:00:00.000Z`,
    ...overrides,
  };
}

function toNarrowRow(tx: Transaction): BalanceLedgerRow {
  return {
    id: tx.id,
    owner_id: tx.owner_id,
    local_date: tx.local_date,
    type: tx.type,
    status: tx.status,
    is_expected: tx.is_expected,
    is_refund: tx.is_refund,
    account_id: tx.account_id,
    destination_account_id: tx.destination_account_id,
    amount_minor: tx.amount_minor,
    currency: tx.currency,
    adjustment_direction: tx.adjustment_direction,
    reverses_transaction_id: tx.reverses_transaction_id ?? null,
    category_id: tx.category_id,
    deleted_at: tx.deleted_at,
  };
}

function makeRec(
  overrides: Partial<AccountReconciliation> & Pick<AccountReconciliation, "id" | "account_id" | "status" | "difference_minor">
): AccountReconciliation {
  return {
    owner_id: OWNER,
    cutoff_at: "2026-12-10T17:00:00.000Z",
    business_timezone: "Asia/Jakarta",
    ledger_balance_minor: 0,
    real_balance_minor: overrides.difference_minor,
    ledger_transaction_count: 0,
    ledger_fingerprint: "fp",
    reason_code: "statement_sync",
    note: "",
    version: 1,
    created_at: "2026-12-11T00:00:00.000Z",
    updated_at: "2026-12-11T00:00:00.000Z",
    posted_at: overrides.status === "posted" || overrides.status === "reversed" ? "2026-12-11T00:00:00.000Z" : null,
    reversed_at: overrides.status === "reversed" ? "2026-12-12T00:00:00.000Z" : null,
    reversal_of: null,
    reversed_by_id: null,
    created_by: OWNER,
    posted_by: overrides.status === "draft" ? null : OWNER,
    reversed_by: overrides.status === "reversed" ? OWNER : null,
    ...overrides,
  };
}

describe("P0-C1 Slice 1 — Narrow BalanceLedgerRow preserves exact ledger arithmetic", () => {
  it("produces identical deltas and account balances as full Transaction[] across all transaction and reconciliation types", () => {
    const accounts: Account[] = [
      makeAccount({ id: ACC_BCA, name: "BCA", opening_balance_minor: 1_000_000 }),
      makeAccount({ id: ACC_CASH, name: "Cash", type: "cash", opening_balance_minor: 200_000 }),
      makeAccount({ id: ACC_USD, name: "USD Wallet", currency: "USD", opening_balance_minor: 10_000 }),
      makeAccount({ id: ACC_ARCH, name: "Old Bank", is_archived: true, opening_balance_minor: 500_000 }),
    ];

    const fullTxs: Transaction[] = [
      // income
      makeFullTx({ id: "t1", account_id: ACC_BCA, type: "income", amount_minor: 500_000, local_date: "2026-10-01" }),
      // expense
      makeFullTx({ id: "t2", account_id: ACC_BCA, type: "expense", amount_minor: 120_000, local_date: "2026-10-02", category_id: CAT_FOOD }),
      // expense refund (+)
      makeFullTx({ id: "t3", account_id: ACC_BCA, type: "expense", is_refund: true, amount_minor: 20_000, local_date: "2026-10-03" }),
      // transfer source/destination
      makeFullTx({ id: "t4", account_id: ACC_BCA, destination_account_id: ACC_CASH, type: "transfer", amount_minor: 150_000, local_date: "2026-10-04" }),
      // adjustment credit / debit
      makeFullTx({ id: "t5", account_id: ACC_BCA, type: "adjustment", adjustment_direction: "credit", amount_minor: 10_000, local_date: "2026-10-05" }),
      makeFullTx({ id: "t6", account_id: ACC_BCA, type: "adjustment", adjustment_direction: "debit", amount_minor: 5_000, local_date: "2026-10-06" }),
      // expected exclusion
      makeFullTx({ id: "t7", account_id: ACC_BCA, type: "income", is_expected: true, amount_minor: 999_000, local_date: "2026-10-07" }),
      // draft exclusion
      makeFullTx({ id: "t8", account_id: ACC_BCA, type: "expense", status: "draft", amount_minor: 888_000, local_date: "2026-10-08" }),
      // deleted exclusion
      makeFullTx({ id: "t9", account_id: ACC_BCA, type: "expense", deleted_at: "2026-10-09T00:00:00.000Z", amount_minor: 777_000, local_date: "2026-10-09" }),
      // original + reversal pair (net 0)
      makeFullTx({ id: "t10", account_id: ACC_CASH, type: "expense", amount_minor: 40_000, local_date: "2026-10-10", voided_at: "2026-10-11T00:00:00.000Z", reversal_transaction_id: "t11" }),
      makeFullTx({ id: "t11", account_id: ACC_CASH, type: "expense", amount_minor: 40_000, local_date: "2026-10-10", reverses_transaction_id: "t10" }),
      // archived account activity
      makeFullTx({ id: "t12", account_id: ACC_ARCH, type: "expense", amount_minor: 50_000, local_date: "2026-09-01" }),
      // USD currency account (must not contaminate IDR accounts)
      makeFullTx({ id: "t13", account_id: ACC_USD, type: "income", currency: "USD", amount_minor: 5_000, local_date: "2026-10-12" }),
      makeFullTx({ id: "t14", account_id: ACC_USD, type: "expense", currency: "USD", amount_minor: 1_500, local_date: "2026-10-13" }),
    ];

    const reconciliations: AccountReconciliation[] = [
      makeRec({ id: "r1", account_id: ACC_BCA, status: "posted", difference_minor: 25_000 }),
      makeRec({ id: "r2", account_id: ACC_BCA, status: "draft", difference_minor: 999_999 }),
      makeRec({ id: "r3", account_id: ACC_CASH, status: "reversed", difference_minor: 30_000 }),
      makeRec({ id: "r4", account_id: ACC_CASH, status: "posted", difference_minor: -30_000, reversal_of: "r3" }),
    ];

    const narrowRows = fullTxs.map(toNarrowRow);

    for (const acc of accounts) {
      for (let i = 0; i < fullTxs.length; i += 1) {
        expect(getAccountDeltaMinor(narrowRows[i], acc.id)).toBe(
          getAccountDeltaMinor(fullTxs[i], acc.id)
        );
      }
      expect(computeAccountBalance(acc, narrowRows, reconciliations)).toBe(
        computeAccountBalance(acc, fullTxs, reconciliations)
      );
    }

    const fromFull = computeAllAccountBalances(accounts, fullTxs, reconciliations);
    const fromNarrow = computeAllAccountBalances(accounts, narrowRows, reconciliations);
    expect(fromNarrow).toEqual(fromFull);

    // Explicit exact values
    // BCA: 1_000_000 + 500_000 - 120_000 + 20_000 - 150_000 + 10_000 - 5_000 + 25_000(posted) = 1_280_000
    expect(fromNarrow.find((a) => a.id === ACC_BCA)?.current_balance_minor).toBe(1_280_000);
    // Cash: 200_000 + 150_000 - 40_000 + 40_000 + 30_000 - 30_000 = 350_000
    expect(fromNarrow.find((a) => a.id === ACC_CASH)?.current_balance_minor).toBe(350_000);
    // USD: 10_000 + 5_000 - 1_500 = 13_500
    expect(fromNarrow.find((a) => a.id === ACC_USD)?.current_balance_minor).toBe(13_500);
    // Archived: 500_000 - 50_000 = 450_000
    expect(fromNarrow.find((a) => a.id === ACC_ARCH)?.current_balance_minor).toBe(450_000);
  });
});

describe("P0-C1 Slice 2 — Scoped monthly summary equals legacy summary", () => {
  const CAT_TRANS = "cccccccc-cccc-4ccc-8ccc-ccccccccccc2";
  const CAT_ARCH = "cccccccc-cccc-4ccc-8ccc-ccccccccccc3";
  const CAT_INC = "cccccccc-cccc-4ccc-8ccc-ccccccccccc4";

  const categories: Category[] = [
    {
      id: CAT_FOOD,
      owner_id: OWNER,
      name: "Makan",
      kind: "expense",
      parent_id: null,
      icon: "utensils",
      color: "sand",
      is_archived: false,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    },
    {
      id: CAT_TRANS,
      owner_id: OWNER,
      name: "Transport",
      kind: "expense",
      parent_id: null,
      icon: "car",
      color: "blue",
      is_archived: false,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    },
    {
      id: CAT_ARCH,
      owner_id: OWNER,
      name: "Arsip",
      kind: "expense",
      parent_id: null,
      icon: "archive",
      color: "slate",
      is_archived: true,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    },
    {
      id: CAT_INC,
      owner_id: OWNER,
      name: "Gaji",
      kind: "income",
      parent_id: null,
      icon: "wallet",
      color: "green",
      is_archived: false,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    },
  ];

  const accounts: Account[] = [
    makeAccount({ id: ACC_BCA, name: "BCA", type: "bank", opening_balance_minor: 2_000_000 }),
    makeAccount({ id: ACC_CASH, name: "Cash", type: "cash", opening_balance_minor: 300_000 }),
    makeAccount({ id: ACC_USD, name: "USD Wallet", type: "ewallet", currency: "USD", opening_balance_minor: 50_000 }),
    makeAccount({ id: ACC_ARCH, name: "Old Savings", type: "savings", is_archived: true, opening_balance_minor: 1_000_000 }),
  ];

  const budgets: Budget[] = [
    {
      id: "b-idr",
      owner_id: OWNER,
      category_id: CAT_FOOD,
      month_key: "2026-12",
      amount_minor: 1_000_000,
      currency: "IDR",
      created_at: "2026-12-01T00:00:00.000Z",
      updated_at: "2026-12-01T00:00:00.000Z",
    },
    {
      id: "b-usd",
      owner_id: OWNER,
      category_id: CAT_TRANS,
      month_key: "2026-12",
      amount_minor: 10_000,
      currency: "USD",
      created_at: "2026-12-01T00:00:00.000Z",
      updated_at: "2026-12-01T00:00:00.000Z",
    },
  ];

  const savingsGoals: SavingsGoal[] = [
    {
      id: "g-idr-active",
      owner_id: OWNER,
      name: "Emergency Fund",
      linked_account_id: ACC_BCA,
      target_amount_minor: 10_000_000,
      current_saved_minor: 3_000_000,
      target_date: null,
      currency: "IDR",
      status: "active",
      is_archived: false,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    },
    {
      id: "g-idr-arch",
      owner_id: OWNER,
      name: "Archived Goal",
      linked_account_id: null,
      target_amount_minor: 2_000_000,
      current_saved_minor: 2_000_000,
      target_date: null,
      currency: "IDR",
      status: "archived",
      is_archived: true,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    },
    {
      id: "g-usd-active",
      owner_id: OWNER,
      name: "Travel USD",
      linked_account_id: ACC_USD,
      target_amount_minor: 100_000,
      current_saved_minor: 25_000,
      target_date: null,
      currency: "USD",
      status: "active",
      is_archived: false,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    },
  ];

  const allTransactions: Transaction[] = [
    // Older history (2026-08) — outside prev/curr window!
    makeFullTx({ id: "h-inc", account_id: ACC_BCA, category_id: CAT_INC, type: "income", amount_minor: 5_000_000, local_date: "2026-08-05" }),
    makeFullTx({
      id: "h-split-null",
      account_id: ACC_BCA,
      category_id: CAT_ARCH, // MUST NOT be counted because transaction has splits!
      type: "expense",
      amount_minor: 200_000,
      local_date: "2026-08-12",
      splits: [
        { id: "s1", owner_id: OWNER, transaction_id: "h-split-null", category_id: CAT_FOOD, amount_minor: 120_000, description: "part1" },
        { id: "s2", owner_id: OWNER, transaction_id: "h-split-null", category_id: null, amount_minor: 80_000, description: "part2" },
      ],
    }),
    makeFullTx({ id: "h-draft", account_id: ACC_BCA, category_id: CAT_FOOD, type: "expense", status: "draft", amount_minor: 50_000, local_date: "2026-08-20" }),
    makeFullTx({ id: "h-usd", account_id: ACC_USD, category_id: CAT_TRANS, type: "expense", currency: "USD", amount_minor: 4_000, local_date: "2026-08-22" }),
    makeFullTx({ id: "h-deleted", account_id: ACC_BCA, category_id: CAT_ARCH, type: "expense", amount_minor: 99_000, local_date: "2026-07-01", deleted_at: "2026-07-02T00:00:00.000Z" }),
    // Previous month (2026-11)
    makeFullTx({ id: "p-inc", account_id: ACC_BCA, category_id: CAT_INC, type: "income", amount_minor: 4_000_000, local_date: "2026-11-01" }),
    makeFullTx({ id: "p-exp", account_id: ACC_CASH, category_id: CAT_FOOD, type: "expense", amount_minor: 100_000, local_date: "2026-11-15" }),
    makeFullTx({ id: "p-transfer", account_id: ACC_BCA, destination_account_id: ACC_CASH, category_id: CAT_FOOD, type: "transfer", amount_minor: 250_000, local_date: "2026-11-20" }),
    // Selected month (2026-12)
    makeFullTx({ id: "c-inc", account_id: ACC_BCA, category_id: CAT_INC, type: "income", amount_minor: 6_000_000, local_date: "2026-12-01" }),
    makeFullTx({ id: "c-exp-expected", account_id: ACC_BCA, category_id: CAT_INC, type: "income", is_expected: true, amount_minor: 1_500_000, local_date: "2026-12-25" }),
    makeFullTx({ id: "c-exp-refund", account_id: ACC_BCA, category_id: CAT_FOOD, type: "expense", is_refund: true, amount_minor: 40_000, local_date: "2026-12-05" }),
    makeFullTx({
      id: "c-split",
      account_id: ACC_BCA,
      category_id: CAT_FOOD,
      type: "expense",
      amount_minor: 350_000,
      local_date: "2026-12-07",
      splits: [
        { id: "s3", owner_id: OWNER, transaction_id: "c-split", category_id: CAT_FOOD, amount_minor: 200_000, description: "groceries" },
        { id: "s4", owner_id: OWNER, transaction_id: "c-split", category_id: CAT_TRANS, amount_minor: 150_000, description: "taxi" },
      ],
    }),
    makeFullTx({ id: "c-adj", account_id: ACC_ARCH, type: "adjustment", adjustment_direction: "credit", amount_minor: 50_000, local_date: "2026-12-08" }),
    makeFullTx({ id: "c-orig", account_id: ACC_BCA, category_id: CAT_TRANS, type: "expense", amount_minor: 75_000, local_date: "2026-12-09", voided_at: "2026-12-10T00:00:00.000Z", reversal_transaction_id: "c-rev" }),
    makeFullTx({ id: "c-rev", account_id: ACC_BCA, category_id: CAT_TRANS, type: "expense", amount_minor: 75_000, local_date: "2026-12-09", reverses_transaction_id: "c-orig" }),
    makeFullTx({ id: "c-draft-usd", account_id: ACC_USD, category_id: CAT_TRANS, type: "expense", currency: "USD", status: "draft", amount_minor: 1_200, local_date: "2026-12-15" }),
    makeFullTx({ id: "c-usd", account_id: ACC_USD, category_id: CAT_TRANS, type: "expense", currency: "USD", amount_minor: 2_500, local_date: "2026-12-16" }),
  ];

  const reconciliations: AccountReconciliation[] = [
    makeRec({ id: "r-post", account_id: ACC_BCA, status: "posted", difference_minor: 15_000 }),
    makeRec({ id: "r-draft", account_id: ACC_CASH, status: "draft", difference_minor: 800_000 }),
  ];

  it("deeply matches legacy computeMonthlyReport and per-currency summaries", () => {
    const balanceRows = allTransactions.map(toNarrowRow);
    const periodTransactions = allTransactions.filter(
      (t) => !t.deleted_at && t.local_date >= "2026-11-01" && t.local_date <= "2026-12-31"
    );
    const draftCount = balanceRows.filter((r) => !r.deleted_at && r.status === "draft").length;

    const legacy = computeMonthlyReport({
      monthKey: "2026-12",
      accounts,
      categories,
      transactions: allTransactions,
      budgets,
      savingsGoals,
      reconciliations,
    });
    const scoped = computeScopedMonthlyReport({
      monthKey: "2026-12",
      accounts,
      categories,
      balanceLedgerRows: balanceRows,
      periodTransactions,
      draftCount,
      budgets,
      savingsGoals,
      reconciliations,
    });
    expect(scoped).toEqual(legacy);

    // Per-currency summaries match independently filtered legacy calculations
    const byCurrency = computeMonthlySummariesByCurrency({
      monthKey: "2026-12",
      accounts,
      categories,
      balanceLedgerRows: balanceRows,
      periodTransactions,
      budgets,
      savingsGoals,
      reconciliations,
    });
    expect(Object.keys(byCurrency).sort()).toEqual(["IDR", "USD"]);

    for (const cur of ["IDR", "USD"] as const) {
      const legacyCur = computeMonthlyReport({
        monthKey: "2026-12",
        accounts: accounts.filter((a) => a.currency === cur),
        categories,
        transactions: allTransactions.filter((t) => t.currency === cur),
        budgets: budgets.filter((b) => b.currency === cur),
        savingsGoals: savingsGoals.filter((g) => g.currency === cur),
        reconciliations,
      });
      expect(byCurrency[cur]).toEqual(legacyCur);
    }
  });

  it("computes historical transaction_months and exact split-aware category_usage_counts", () => {
    const balanceRows = allTransactions.map(toNarrowRow);
    const splitRefs: SplitCategoryRef[] = allTransactions.flatMap((t) =>
      t.splits.map((s) => ({ transaction_id: t.id, category_id: s.category_id }))
    );

    expect(computeTransactionMonths(balanceRows)).toEqual(["2026-12", "2026-11", "2026-08"]);

    const usage = computeCategoryUsageCounts(balanceRows, splitRefs);
    // Transfers (p-transfer) & deleted (h-deleted) excluded
    // h-split-null has splits [CAT_FOOD, null] -> counts CAT_FOOD (+1), NOT CAT_ARCH!
    // c-split has splits [CAT_FOOD, CAT_TRANS] -> counts CAT_FOOD (+1), CAT_TRANS (+1), NOT main CAT_FOOD twice!
    expect(usage).toEqual({
      [CAT_INC]: 4, // h-inc, p-inc, c-inc, c-exp-expected
      [CAT_FOOD]: 5, // h-split-null(s1), h-draft, p-exp, c-exp-refund, c-split(s3)
      [CAT_TRANS]: 6, // h-usd, c-split(s4), c-orig, c-rev, c-draft-usd, c-usd
    });
    expect(usage[CAT_ARCH]).toBeUndefined();
  });
});
