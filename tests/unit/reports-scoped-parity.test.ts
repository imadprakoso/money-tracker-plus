import { describe, expect, it } from "vitest";
import type {
  Account,
  AccountReconciliation,
  Budget,
  Category,
  CurrencyCode,
  SavingsGoal,
  Transaction,
} from "@/domain/types";
import type { BalanceLedgerRow } from "@/domain/ledger";
import {
  computeBucketPoints,
  computeCanonicalReport,
  computeScopedCanonicalReport,
  getPreviousInterval,
  type ReportFilter,
  type ReportGrain,
  type ReportSplitAmountRef,
} from "@/components/reports/report-engine";

const OWNER = "11111111-1111-4111-8111-111111111111";

const ACC_BCA = "aaaa1111-1111-4111-8111-111111111111";
const ACC_GOPAY = "aaaa2222-2222-4222-8222-222222222222";
const ACC_ARCHIVED = "aaaa3333-3333-4333-8333-333333333333";
const ACC_USD = "aaaa4444-4444-4444-8444-444444444444";
const ACC_SGD = "aaaa5555-5555-4555-8555-555555555555";
const ACC_JPY = "aaaa6666-6666-4666-8666-666666666666";

const CAT_FOOD = "cccc1111-1111-4111-8111-111111111111";
const CAT_TRANS = "cccc2222-2222-4222-8222-222222222222";
const CAT_SALARY = "cccc3333-3333-4333-8333-333333333333";
const CAT_ARCHIVED = "cccc4444-4444-4444-8444-444444444444";

function makeAccount(overrides: Partial<Account> & Pick<Account, "id" | "name" | "currency">): Account {
  return {
    owner_id: OWNER,
    type: "bank",
    opening_balance_minor: 0,
    institution: null,
    icon: "Landmark",
    color: "pine",
    is_archived: false,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeTx(
  overrides: Partial<Transaction> & Pick<Transaction, "id" | "local_date" | "type" | "account_id" | "amount_minor">
): Transaction {
  return {
    owner_id: OWNER,
    occurred_at: `${overrides.local_date}T10:00:00.000Z`,
    status: "posted",
    is_expected: false,
    is_refund: false,
    adjustment_direction: null,
    destination_account_id: null,
    transfer_group_id: null,
    currency: "IDR",
    category_id: null,
    category_name_snapshot: null,
    merchant: null,
    description: overrides.id,
    notes: "",
    input_source: "manual",
    ai_confidence: null,
    ai_field_confidence: null,
    receipt_id: null,
    external_id: null,
    idempotency_key: null,
    reverses_transaction_id: null,
    reversal_transaction_id: null,
    voided_at: null,
    void_reason: null,
    created_at: `${overrides.local_date}T10:00:00.000Z`,
    updated_at: `${overrides.local_date}T10:00:00.000Z`,
    deleted_at: null,
    tags: [],
    splits: [],
    ...overrides,
  };
}

function toBalanceLedgerRow(tx: Transaction): BalanceLedgerRow {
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
    reverses_transaction_id: tx.reverses_transaction_id,
    category_id: tx.category_id,
    deleted_at: tx.deleted_at,
  };
}

function toSplitAmountRefs(txs: Transaction[]): ReportSplitAmountRef[] {
  return txs.flatMap((tx) =>
    tx.splits.map((s) => ({
      transaction_id: tx.id,
      category_id: s.category_id,
      amount_minor: s.amount_minor,
    }))
  );
}

const accounts: Account[] = [
  makeAccount({ id: ACC_BCA, name: "BCA", currency: "IDR", opening_balance_minor: 5_000_000 }),
  makeAccount({ id: ACC_GOPAY, name: "GoPay", currency: "IDR", type: "ewallet", opening_balance_minor: 500_000 }),
  makeAccount({ id: ACC_ARCHIVED, name: "Old Bank", currency: "IDR", is_archived: true, opening_balance_minor: 200_000 }),
  makeAccount({ id: ACC_USD, name: "USD Wallet", currency: "USD", opening_balance_minor: 100_00 }),
  makeAccount({ id: ACC_SGD, name: "SGD Wallet", currency: "SGD", opening_balance_minor: 200_00 }),
  makeAccount({ id: ACC_JPY, name: "JPY Cash", currency: "JPY", type: "cash", opening_balance_minor: 50_000 }),
];

const categories: Category[] = [
  { id: CAT_FOOD, owner_id: OWNER, name: "Makan", kind: "expense", parent_id: null, icon: "Utensils", color: "pine", is_archived: false, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" },
  { id: CAT_TRANS, owner_id: OWNER, name: "Transport", kind: "expense", parent_id: null, icon: "Bus", color: "azure", is_archived: false, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" },
  { id: CAT_SALARY, owner_id: OWNER, name: "Gaji", kind: "income", parent_id: null, icon: "Briefcase", color: "pine", is_archived: false, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" },
  { id: CAT_ARCHIVED, owner_id: OWNER, name: "Arsip", kind: "expense", parent_id: null, icon: "Tag", color: "ochre", is_archived: true, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" },
];

const budgets: Budget[] = [
  { id: "b1", owner_id: OWNER, category_id: CAT_FOOD, month_key: "2026-12", amount_minor: 1_000_000, currency: "IDR", created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" },
  { id: "b2", owner_id: OWNER, category_id: CAT_TRANS, month_key: "2026-12", amount_minor: 300_000, currency: "IDR", created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" },
  { id: "b3", owner_id: OWNER, category_id: CAT_FOOD, month_key: "2026-12", amount_minor: 250_00, currency: "USD", created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" },
];

const savingsGoals: SavingsGoal[] = [
  { id: "g1", owner_id: OWNER, name: "Dana Darurat", linked_account_id: null, target_amount_minor: 10_000_000, current_saved_minor: 4_000_000, target_date: null, currency: "IDR", status: "active", is_archived: false, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" },
  { id: "g2", owner_id: OWNER, name: "Archived Goal", linked_account_id: null, target_amount_minor: 5_000_000, current_saved_minor: 1_000_000, target_date: null, currency: "IDR", status: "active", is_archived: true, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" },
  { id: "g3", owner_id: OWNER, name: "USD Goal", linked_account_id: null, target_amount_minor: 2_000_00, current_saved_minor: 500_00, target_date: null, currency: "USD", status: "active", is_archived: false, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" },
];

const reconciliations: AccountReconciliation[] = [
  {
    id: "r1",
    owner_id: OWNER,
    account_id: ACC_BCA,
    cutoff_at: "2026-06-15T12:00:00.000Z",
    business_timezone: "Asia/Jakarta",
    ledger_balance_minor: 4_900_000,
    real_balance_minor: 4_950_000,
    difference_minor: 50_000,
    ledger_transaction_count: 1,
    ledger_fingerprint: "fp1",
    status: "posted",
    reason_code: "bank_fee_or_interest",
    note: "",
    version: 1,
    created_at: "2026-06-15T12:00:00.000Z",
    updated_at: "2026-06-15T12:05:00.000Z",
    posted_at: "2026-06-15T12:05:00.000Z",
    reversed_at: null,
    reversal_of: null,
    reversed_by_id: null,
    created_by: OWNER,
    posted_by: OWNER,
    reversed_by: null,
  },
  {
    id: "r2",
    owner_id: OWNER,
    account_id: ACC_BCA,
    cutoff_at: "2026-11-20T12:00:00.000Z",
    business_timezone: "Asia/Jakarta",
    ledger_balance_minor: 6_000_000,
    real_balance_minor: 5_975_000,
    difference_minor: -25_000,
    ledger_transaction_count: 5,
    ledger_fingerprint: "fp2",
    status: "posted",
    reason_code: "statement_sync",
    note: "",
    version: 1,
    created_at: "2026-11-20T12:00:00.000Z",
    updated_at: "2026-11-20T12:05:00.000Z",
    posted_at: "2026-11-20T12:05:00.000Z",
    reversed_at: null,
    reversal_of: null,
    reversed_by_id: null,
    created_by: OWNER,
    posted_by: OWNER,
    reversed_by: null,
  },
  {
    id: "r3",
    owner_id: OWNER,
    account_id: ACC_GOPAY,
    cutoff_at: "2026-12-10T12:00:00.000Z",
    business_timezone: "Asia/Jakarta",
    ledger_balance_minor: 500_000,
    real_balance_minor: 520_000,
    difference_minor: 20_000,
    ledger_transaction_count: 2,
    ledger_fingerprint: "fp3",
    status: "reversed",
    reason_code: "other",
    note: "",
    version: 2,
    created_at: "2026-12-10T12:00:00.000Z",
    updated_at: "2026-12-11T12:00:00.000Z",
    posted_at: "2026-12-10T12:05:00.000Z",
    reversed_at: "2026-12-11T12:00:00.000Z",
    reversal_of: null,
    reversed_by_id: "r4",
    created_by: OWNER,
    posted_by: OWNER,
    reversed_by: OWNER,
  },
  {
    id: "r5",
    owner_id: OWNER,
    account_id: ACC_BCA,
    cutoff_at: "2026-12-05T12:00:00.000Z",
    business_timezone: "Asia/Jakarta",
    ledger_balance_minor: 5_000_000,
    real_balance_minor: 9_999_999,
    difference_minor: 4_999_999,
    ledger_transaction_count: 1,
    ledger_fingerprint: "fp5",
    status: "draft",
    reason_code: "other",
    note: "",
    version: 1,
    created_at: "2026-12-05T12:00:00.000Z",
    updated_at: "2026-12-05T12:00:00.000Z",
    posted_at: null,
    reversed_at: null,
    reversal_of: null,
    reversed_by_id: null,
    created_by: OWNER,
    posted_by: null,
    reversed_by: null,
  },
];

const allTransactions: Transaction[] = [
  // Historical prior-period rows (must NOT need to be in period_transactions!)
  makeTx({ id: "h-income", local_date: "2026-05-01", type: "income", account_id: ACC_BCA, category_id: CAT_SALARY, amount_minor: 8_000_000 }),
  makeTx({ id: "h-expense-plain", local_date: "2026-05-02", type: "expense", account_id: ACC_BCA, category_id: CAT_FOOD, amount_minor: 150_000 }),
  // Split expense where top-level category_id is CAT_FOOD, but splits allocate to CAT_FOOD + CAT_TRANS
  makeTx({
    id: "h-expense-split",
    local_date: "2026-05-03",
    type: "expense",
    account_id: ACC_BCA,
    category_id: CAT_FOOD,
    amount_minor: 300_000,
    splits: [
      { id: "s1", transaction_id: "h-expense-split", owner_id: OWNER, category_id: CAT_FOOD, amount_minor: 180_000, description: "Makan" },
      { id: "s2", transaction_id: "h-expense-split", owner_id: OWNER, category_id: CAT_TRANS, amount_minor: 120_000, description: "Ojek" },
    ],
  }),
  // Split expense where top-level category_id is CAT_FOOD, yet splits only have CAT_TRANS (split overrides parent category_id!)
  makeTx({
    id: "h-expense-split-override",
    local_date: "2026-05-04",
    type: "expense",
    account_id: ACC_BCA,
    category_id: CAT_FOOD,
    amount_minor: 90_000,
    splits: [
      { id: "s3", transaction_id: "h-expense-split-override", owner_id: OWNER, category_id: CAT_TRANS, amount_minor: 90_000, description: "Grab" },
    ],
  }),
  // Split expense where TWO splits match the same category on one transaction (summed cleanly)
  makeTx({
    id: "h-expense-split-dup-cat",
    local_date: "2026-05-05",
    type: "expense",
    account_id: ACC_BCA,
    category_id: CAT_FOOD,
    amount_minor: 110_000,
    splits: [
      { id: "sd1", transaction_id: "h-expense-split-dup-cat", owner_id: OWNER, category_id: CAT_FOOD, amount_minor: 40_000, description: "Snack" },
      { id: "sd2", transaction_id: "h-expense-split-dup-cat", owner_id: OWNER, category_id: CAT_FOOD, amount_minor: 70_000, description: "Drink" },
    ],
  }),
  makeTx({ id: "h-transfer", local_date: "2026-05-05", type: "transfer", account_id: ACC_BCA, destination_account_id: ACC_GOPAY, amount_minor: 400_000 }),
  makeTx({ id: "h-refund", local_date: "2026-05-06", type: "expense", is_refund: true, account_id: ACC_BCA, category_id: CAT_FOOD, amount_minor: 50_000 }),
  makeTx({ id: "h-adj-debit", local_date: "2026-05-07", type: "adjustment", adjustment_direction: "debit", account_id: ACC_BCA, amount_minor: 20_000 }),
  makeTx({ id: "h-adj-credit", local_date: "2026-05-08", type: "adjustment", adjustment_direction: "credit", account_id: ACC_GOPAY, amount_minor: 15_000 }),
  makeTx({ id: "h-archived-acc", local_date: "2026-05-09", type: "expense", account_id: ACC_ARCHIVED, category_id: CAT_ARCHIVED, amount_minor: 100_000 }),
  makeTx({ id: "h-draft", local_date: "2026-05-10", status: "draft", type: "expense", account_id: ACC_BCA, category_id: CAT_FOOD, amount_minor: 777_000 }),
  makeTx({ id: "h-expected", local_date: "2026-05-11", is_expected: true, type: "expense", account_id: ACC_BCA, category_id: CAT_FOOD, amount_minor: 666_000 }),
  makeTx({ id: "h-deleted", local_date: "2026-05-12", deleted_at: "2026-05-13T00:00:00.000Z", type: "expense", account_id: ACC_BCA, category_id: CAT_FOOD, amount_minor: 555_000 }),
  // Cross-period original (historical) reversed in current period
  makeTx({ id: "h-orig-voided", local_date: "2026-05-15", type: "expense", account_id: ACC_BCA, category_id: CAT_FOOD, amount_minor: 222_000, voided_at: "2026-11-02T00:00:00.000Z", reversal_transaction_id: "c-rev-cross" }),

  // Previous comparison period (2026-07..2026-09)
  makeTx({ id: "p-income", local_date: "2026-08-01", type: "income", account_id: ACC_BCA, category_id: CAT_SALARY, amount_minor: 7_000_000 }),
  makeTx({ id: "p-expense", local_date: "2026-08-05", type: "expense", account_id: ACC_GOPAY, category_id: CAT_FOOD, amount_minor: 250_000 }),
  makeTx({
    id: "p-split",
    local_date: "2026-08-10",
    type: "expense",
    account_id: ACC_BCA,
    category_id: CAT_FOOD,
    amount_minor: 500_000,
    splits: [
      { id: "ps1", transaction_id: "p-split", owner_id: OWNER, category_id: CAT_FOOD, amount_minor: 350_000, description: "Resto" },
      { id: "ps2", transaction_id: "p-split", owner_id: OWNER, category_id: CAT_TRANS, amount_minor: 150_000, description: "Tol" },
    ],
  }),

  // Current period (2026-10..2026-12)
  makeTx({ id: "c-income", local_date: "2026-10-15", type: "income", account_id: ACC_BCA, category_id: CAT_SALARY, amount_minor: 9_000_000 }),
  makeTx({ id: "c-expense-food", local_date: "2026-11-01", type: "expense", account_id: ACC_BCA, category_id: CAT_FOOD, amount_minor: 400_000 }),
  makeTx({ id: "c-rev-cross", local_date: "2026-11-02", type: "expense", account_id: ACC_BCA, category_id: CAT_FOOD, amount_minor: 222_000, reverses_transaction_id: "h-orig-voided" }),
  makeTx({
    id: "c-split",
    local_date: "2026-11-15",
    type: "expense",
    account_id: ACC_GOPAY,
    category_id: CAT_FOOD,
    amount_minor: 260_000,
    splits: [
      { id: "cs1", transaction_id: "c-split", owner_id: OWNER, category_id: CAT_FOOD, amount_minor: 160_000, description: "Kopi" },
      { id: "cs2", transaction_id: "c-split", owner_id: OWNER, category_id: CAT_TRANS, amount_minor: 100_000, description: "MRT" },
    ],
  }),
  makeTx({ id: "c-transfer", local_date: "2026-12-01", type: "transfer", account_id: ACC_BCA, destination_account_id: ACC_GOPAY, amount_minor: 1_000_000 }),
  makeTx({ id: "c-transfer-rev", local_date: "2026-12-02", type: "transfer", account_id: ACC_GOPAY, destination_account_id: ACC_BCA, amount_minor: 1_000_000, reverses_transaction_id: "c-transfer" }),
  makeTx({ id: "c-refund-income", local_date: "2026-12-05", type: "income", is_refund: true, account_id: ACC_BCA, category_id: CAT_FOOD, amount_minor: 75_000 }),
  makeTx({ id: "c-adj-credit", local_date: "2026-12-06", type: "adjustment", adjustment_direction: "credit", account_id: ACC_BCA, amount_minor: 30_000 }),
  makeTx({ id: "c-adj-debit", local_date: "2026-12-07", type: "adjustment", adjustment_direction: "debit", account_id: ACC_GOPAY, amount_minor: 10_000 }),
  makeTx({ id: "c-voided-orig", local_date: "2026-12-08", type: "expense", account_id: ACC_BCA, category_id: CAT_TRANS, amount_minor: 80_000, voided_at: "2026-12-09T00:00:00.000Z", reversal_transaction_id: "c-voided-rev" }),
  makeTx({ id: "c-voided-rev", local_date: "2026-12-09", type: "expense", account_id: ACC_BCA, category_id: CAT_TRANS, amount_minor: 80_000, reverses_transaction_id: "c-voided-orig" }),

  // Multi-currency rows (USD, SGD, JPY)
  makeTx({ id: "u-prior", local_date: "2026-06-01", type: "income", currency: "USD", account_id: ACC_USD, category_id: CAT_SALARY, amount_minor: 500_00 }),
  makeTx({ id: "u-curr", local_date: "2026-11-10", type: "expense", currency: "USD", account_id: ACC_USD, category_id: CAT_FOOD, amount_minor: 45_50 }),
  makeTx({ id: "s-prior", local_date: "2026-06-01", type: "income", currency: "SGD", account_id: ACC_SGD, category_id: CAT_SALARY, amount_minor: 300_00 }),
  makeTx({ id: "s-curr", local_date: "2026-11-11", type: "expense", currency: "SGD", account_id: ACC_SGD, category_id: CAT_TRANS, amount_minor: 20_00 }),
  makeTx({ id: "j-prior", local_date: "2026-06-01", type: "income", currency: "JPY", account_id: ACC_JPY, category_id: CAT_SALARY, amount_minor: 10_000 }),
  makeTx({ id: "j-curr", local_date: "2026-11-12", type: "expense", currency: "JPY", account_id: ACC_JPY, category_id: CAT_FOOD, amount_minor: 1_200 }),
];

describe("P0-C3 Slice 1 — computeScopedCanonicalReport golden parity vs computeCanonicalReport", () => {
  const baseFilter: ReportFilter = {
    start: "2026-10-01",
    end: "2026-12-31",
    accountId: "",
    categoryId: "",
    type: "",
  };

  const cases: Array<{ name: string; currency: CurrencyCode; filter: ReportFilter }> = [
    { name: "IDR unfiltered 3-month", currency: "IDR", filter: baseFilter },
    { name: "IDR accountId source/dest BCA", currency: "IDR", filter: { ...baseFilter, accountId: ACC_BCA } },
    { name: "IDR accountId destination GoPay", currency: "IDR", filter: { ...baseFilter, accountId: ACC_GOPAY } },
    { name: "IDR categoryId CAT_FOOD (plain + split + override)", currency: "IDR", filter: { ...baseFilter, categoryId: CAT_FOOD } },
    { name: "IDR categoryId CAT_TRANS (split-only + override)", currency: "IDR", filter: { ...baseFilter, categoryId: CAT_TRANS } },
    { name: "IDR type=expense", currency: "IDR", filter: { ...baseFilter, type: "expense" } },
    { name: "IDR type=income", currency: "IDR", filter: { ...baseFilter, type: "income" } },
    { name: "IDR type=transfer", currency: "IDR", filter: { ...baseFilter, type: "transfer" } },
    { name: "IDR type=adjustment", currency: "IDR", filter: { ...baseFilter, type: "adjustment" } },
    { name: "IDR combined account + category + type", currency: "IDR", filter: { ...baseFilter, accountId: ACC_BCA, categoryId: CAT_TRANS, type: "expense" } },
    { name: "IDR archived account", currency: "IDR", filter: { ...baseFilter, accountId: ACC_ARCHIVED } },
    { name: "USD unfiltered", currency: "USD", filter: baseFilter },
    { name: "SGD unfiltered", currency: "SGD", filter: baseFilter },
    { name: "JPY unfiltered", currency: "JPY", filter: baseFilter },
  ];

  for (const tc of cases) {
    it(`matches legacy oracle exactly for ${tc.name} (current + previous intervals & all grains)`, () => {
      const prevInterval = getPreviousInterval(tc.filter);
      const balanceLedgerRows = allTransactions.map(toBalanceLedgerRow);
      const splitAmountRefs = tc.filter.categoryId ? toSplitAmountRefs(allTransactions) : [];
      const periodTransactions = allTransactions.filter(
        (tx) => tx.local_date >= prevInterval.start && tx.local_date <= tc.filter.end
      );

      for (const interval of [tc.filter, { ...tc.filter, ...prevInterval }]) {
        const legacy = computeCanonicalReport({
          accounts,
          categories,
          transactions: allTransactions,
          budgets,
          savingsGoals,
          filter: interval,
          currency: tc.currency,
          reconciliations,
        });
        const scoped = computeScopedCanonicalReport({
          accounts,
          categories,
          balanceLedgerRows,
          splitAmountRefs,
          periodTransactions,
          budgets,
          savingsGoals,
          filter: interval,
          currency: tc.currency,
          reconciliations,
        });

        expect(scoped).toEqual(legacy);

        for (const grain of ["day", "week", "month"] as ReportGrain[]) {
          expect(computeBucketPoints(scoped.rows, interval, grain, interval.categoryId)).toEqual(
            computeBucketPoints(legacy.rows, interval, grain, interval.categoryId)
          );
        }
      }
    });
  }
});
