import { describe, expect, it } from "vitest";
import {
  assertCanCorrectTransaction,
  computeCorrectionFinancialImpact,
  extractCorrectionHistoryFromAuditLogs,
  isCorrectablePostedTransaction,
  planTransactionCorrection,
  type AccountBalanceCandidate,
} from "@/domain/transaction-correction";
import { ConflictError, ValidationError } from "@/domain/errors";
import type { AuditLog, Category, Transaction } from "@/domain/types";

const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

const TOKOPEDIA: AccountBalanceCandidate = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  owner_id: OWNER,
  name: "Tokopedia Card",
  type: "credit_card",
  currency: "IDR",
  opening_balance_minor: 0,
  current_balance_minor: -27_000,
  institution: "BRI",
  icon: "credit-card",
  color: "rose",
  is_archived: false,
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: "2026-12-01T00:00:00.000Z",
};

const BRI: AccountBalanceCandidate = {
  id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  owner_id: OWNER,
  name: "BRI",
  type: "bank",
  currency: "IDR",
  opening_balance_minor: 500_000,
  current_balance_minor: 500_000,
  institution: "BRI",
  icon: "landmark",
  color: "blue",
  is_archived: false,
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: "2026-12-01T00:00:00.000Z",
};

const BCA: AccountBalanceCandidate = {
  id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  owner_id: OWNER,
  name: "BCA Mobile",
  type: "bank",
  currency: "IDR",
  opening_balance_minor: 1_000_000,
  current_balance_minor: 1_000_000,
  institution: "BCA",
  icon: "landmark",
  color: "blue",
  is_archived: false,
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: "2026-12-01T00:00:00.000Z",
};

const USD_ACC: AccountBalanceCandidate = {
  id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  owner_id: OWNER,
  name: "USD Wallet",
  type: "cash",
  currency: "USD",
  opening_balance_minor: 10_000,
  current_balance_minor: 10_000,
  institution: null,
  icon: "wallet",
  color: "green",
  is_archived: false,
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: "2026-12-01T00:00:00.000Z",
};

const CAT_FOOD: Category = {
  id: "e1111111-1111-4111-8111-111111111111",
  owner_id: OWNER,
  name: "Food",
  kind: "expense",
  parent_id: null,
  icon: "utensils",
  color: "amber",
  is_archived: false,
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: "2026-12-01T00:00:00.000Z",
};

const CAT_TRANSPORT: Category = {
  id: "e2222222-2222-4222-8222-222222222222",
  owner_id: OWNER,
  name: "Transport",
  kind: "expense",
  parent_id: null,
  icon: "car",
  color: "blue",
  is_archived: false,
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: "2026-12-01T00:00:00.000Z",
};

const CAT_SALARY: Category = {
  id: "e3333333-3333-4333-8333-333333333333",
  owner_id: OWNER,
  name: "Salary",
  kind: "income",
  parent_id: null,
  icon: "briefcase",
  color: "green",
  is_archived: false,
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: "2026-12-01T00:00:00.000Z",
};

function makePostedExpense(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: "99999999-9999-4999-8999-999999999999",
    owner_id: OWNER,
    occurred_at: "2026-12-20T03:15:00.000Z", // 10:15 WIB
    local_date: "2026-12-20",
    type: "expense",
    status: "posted",
    is_expected: false,
    is_refund: false,
    adjustment_direction: null,
    account_id: TOKOPEDIA.id,
    destination_account_id: null,
    transfer_group_id: null,
    amount_minor: 27_000,
    currency: "IDR",
    category_id: CAT_FOOD.id,
    category_name_snapshot: "Food",
    merchant: "Kopi Kenangan",
    description: "Kopi susu",
    notes: "",
    input_source: "shortcut_image",
    ai_confidence: 0.92,
    ai_field_confidence: null,
    receipt_id: null,
    external_id: null,
    idempotency_key: "orig-idem",
    tags: [],
    splits: [],
    deleted_at: null,
    voided_at: null,
    voided_by: null,
    void_reason: null,
    reversal_transaction_id: null,
    reverses_transaction_id: null,
    edited_at: null,
    edited_by: null,
    edit_count: 0,
    created_at: "2026-12-20T03:15:00.000Z",
    updated_at: "2026-12-20T03:15:00.000Z",
    ...overrides,
  };
}

describe("transaction correction domain engine", () => {
  it("checks eligibility strictly by lifecycle, status, reversal, and type", () => {
    expect(isCorrectablePostedTransaction(makePostedExpense())).toBe(true);
    expect(isCorrectablePostedTransaction(makePostedExpense({ type: "income" }))).toBe(true);
    expect(isCorrectablePostedTransaction(makePostedExpense({ type: "transfer" }))).toBe(true);

    expect(isCorrectablePostedTransaction(makePostedExpense({ status: "draft" }))).toBe(false);
    expect(
      isCorrectablePostedTransaction(makePostedExpense({ voided_at: "2026-12-21T00:00:00Z" }))
    ).toBe(false);
    expect(
      isCorrectablePostedTransaction(makePostedExpense({ reverses_transaction_id: "x" }))
    ).toBe(false);
    expect(isCorrectablePostedTransaction(makePostedExpense({ type: "adjustment" }))).toBe(false);

    expect(() =>
      assertCanCorrectTransaction(makePostedExpense({ reverses_transaction_id: "x" }))
    ).toThrow(ConflictError);
    expect(() =>
      assertCanCorrectTransaction(makePostedExpense({ voided_at: "2026-12-21T00:00:00Z" }))
    ).toThrow(ConflictError);
    expect(() =>
      assertCanCorrectTransaction(makePostedExpense({ status: "draft" }))
    ).toThrow(ConflictError);
    expect(() =>
      assertCanCorrectTransaction(makePostedExpense({ type: "adjustment" }))
    ).toThrow(ConflictError);
  });

  it("computes exact financial impact preview for credit-card -> bank expense account swap", () => {
    const tx = makePostedExpense({ account_id: TOKOPEDIA.id, amount_minor: 27_000 });
    const impact = computeCorrectionFinancialImpact(
      tx,
      {
        amount_minor: 27_000,
        account_id: BRI.id,
        destination_account_id: null,
        local_date: tx.local_date,
      },
      [TOKOPEDIA, BRI]
    );

    expect(impact.has_financial_impact).toBe(true);
    expect(impact.period_changed).toBe(false);
    expect(impact.accounts).toEqual([
      expect.objectContaining({
        account_id: TOKOPEDIA.id,
        account_name: "Tokopedia Card",
        is_liability: true,
        delta_minor: 27_000,
        current_balance_minor: -27_000,
        projected_balance_minor: 0,
      }),
      expect.objectContaining({
        account_id: BRI.id,
        account_name: "BRI",
        is_liability: false,
        delta_minor: -27_000,
        current_balance_minor: 500_000,
        projected_balance_minor: 473_000,
      }),
    ]);
  });

  it("plans metadata-only edits without financial impact and detects no-op edits", () => {
    const tx = makePostedExpense();
    const metaPlan = planTransactionCorrection({
      original: tx,
      input: { description: "Kopi sore", category_id: CAT_TRANSPORT.id },
      accounts: [TOKOPEDIA, BRI],
      categories: [CAT_FOOD, CAT_TRANSPORT, CAT_SALARY],
    });
    expect(metaPlan.no_op).toBe(false);
    expect(metaPlan.strategy).toBe("metadata_only");
    expect(metaPlan.financial_impact.has_financial_impact).toBe(false);
    expect(metaPlan.changed_fields).toEqual(["category_id", "description"]);
    expect(metaPlan.next_values.category_name_snapshot).toBe("Transport");

    const noOpPlan = planTransactionCorrection({
      original: tx,
      input: {
        amount_minor: tx.amount_minor,
        account_id: tx.account_id,
        category_id: tx.category_id,
        description: tx.description,
        local_date: tx.local_date,
        occurred_at: "2026-12-20T10:15:00+07:00", // same instant in WIB
      },
      accounts: [TOKOPEDIA, BRI],
      categories: [CAT_FOOD, CAT_TRANSPORT, CAT_SALARY],
    });
    expect(noOpPlan.no_op).toBe(true);
    expect(noOpPlan.changed_fields).toEqual([]);
  });

  it("preserves Asia/Jakarta wall time when only local_date changes", () => {
    const tx = makePostedExpense({
      local_date: "2026-11-30",
      occurred_at: "2026-11-30T03:15:00.000Z", // 10:15 WIB
    });
    const plan = planTransactionCorrection({
      original: tx,
      input: { local_date: "2026-12-01" },
      accounts: [TOKOPEDIA, BRI],
      categories: [CAT_FOOD, CAT_TRANSPORT],
    });
    expect(plan.strategy).toBe("in_place_financial_correction");
    expect(plan.financial_impact.period_changed).toBe(true);
    expect(plan.next_values.occurred_at).toBe("2026-12-01T03:15:00.000Z"); // 10:15 WIB
  });

  it("validates transfer rules, category kind, currency mismatch, cross-user ownership, and split guards", () => {
    const transfer = makePostedExpense({
      type: "transfer",
      account_id: BCA.id,
      destination_account_id: BRI.id,
      category_id: null,
      category_name_snapshot: null,
    });

    expect(() =>
      planTransactionCorrection({
        original: transfer,
        input: { account_id: BRI.id, destination_account_id: BRI.id },
        accounts: [BCA, BRI],
        categories: [CAT_FOOD],
      })
    ).toThrow(ValidationError);

    expect(() =>
      planTransactionCorrection({
        original: transfer,
        input: { category_id: CAT_FOOD.id },
        accounts: [BCA, BRI],
        categories: [CAT_FOOD],
      })
    ).toThrow(ValidationError);

    const tx = makePostedExpense();
    expect(() =>
      planTransactionCorrection({
        original: tx,
        input: { category_id: CAT_SALARY.id },
        accounts: [TOKOPEDIA, BRI],
        categories: [CAT_FOOD, CAT_SALARY],
      })
    ).toThrow(ValidationError);

    expect(() =>
      planTransactionCorrection({
        original: tx,
        input: { account_id: USD_ACC.id },
        accounts: [TOKOPEDIA, USD_ACC],
        categories: [CAT_FOOD],
      })
    ).toThrow(ValidationError);

    const foreignAcc: AccountBalanceCandidate = {
      ...BRI,
      id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
      owner_id: OTHER,
    };
    expect(() =>
      planTransactionCorrection({
        original: tx,
        input: { account_id: foreignAcc.id },
        accounts: [TOKOPEDIA, foreignAcc],
        categories: [CAT_FOOD],
      })
    ).toThrow(ValidationError);

    const splitTx = makePostedExpense({
      splits: [
        {
          id: "s1",
          owner_id: OWNER,
          transaction_id: tx.id,
          category_id: CAT_FOOD.id,
          amount_minor: 27_000,
          description: "Split",
        },
      ],
    });
    expect(() =>
      planTransactionCorrection({
        original: splitTx,
        input: { amount_minor: 30_000 },
        accounts: [TOKOPEDIA, BRI],
        categories: [CAT_FOOD],
      })
    ).toThrow(ValidationError);
    expect(() =>
      planTransactionCorrection({
        original: splitTx,
        input: { description: "Allowed split metadata edit" },
        accounts: [TOKOPEDIA, BRI],
        categories: [CAT_FOOD],
      })
    ).not.toThrow();
  });

  it("extracts normalized correction history newest-first from audit logs", () => {
    const txId = "99999999-9999-4999-8999-999999999999";
    const logs: AuditLog[] = [
      {
        id: "log-1",
        owner_id: OWNER,
        entity_type: "transactions",
        entity_id: txId,
        action: "edit",
        actor: OWNER,
        reason: "Salah akun",
        before_state: { account_id: TOKOPEDIA.id },
        after_state: { account_id: BRI.id, edit_count: 1 },
        metadata: {
          correction_strategy: "in_place_financial_correction",
          changed_fields: ["account_id"],
          before_values: { account_id: TOKOPEDIA.id },
          after_values: { account_id: BRI.id },
          financial_impact: [
            { account_id: TOKOPEDIA.id, delta_minor: 27_000 },
            { account_id: BRI.id, delta_minor: -27_000 },
          ],
          edit_version: 1,
        },
        created_at: "2026-12-26T05:00:00.000Z",
      },
      {
        id: "log-2",
        owner_id: OWNER,
        entity_type: "transactions",
        entity_id: txId,
        action: "edit",
        actor: OWNER,
        reason: null,
        before_state: { description: "Kopi" },
        after_state: { description: "Kopi pagi", edit_count: 2 },
        metadata: {
          correction_strategy: "metadata_only",
          changed_fields: ["description"],
          before_values: { description: "Kopi" },
          after_values: { description: "Kopi pagi" },
          financial_impact: [],
          edit_version: 2,
        },
        created_at: "2026-12-26T06:00:00.000Z",
      },
      {
        id: "log-post",
        owner_id: OWNER,
        entity_type: "transactions",
        entity_id: txId,
        action: "post",
        actor: OWNER,
        metadata: {},
        created_at: "2026-12-20T03:15:00.000Z",
      },
    ];

    const history = extractCorrectionHistoryFromAuditLogs(txId, logs);
    expect(history).toHaveLength(2);
    expect(history[0].id).toBe("log-2");
    expect(history[0].strategy).toBe("metadata_only");
    expect(history[1].id).toBe("log-1");
    expect(history[1].reason).toBe("Salah akun");
    expect(history[1].financial_impact).toHaveLength(2);
  });
});
