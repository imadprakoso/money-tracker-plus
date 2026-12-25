import { describe, expect, it } from "vitest";
import type { Account, Category, Transaction } from "@/domain/types";
import {
  computeAccountBalance,
  computeMonthlyReport,
  filterTransactions,
} from "@/domain/ledger";
import {
  groupAuditTransactions,
  isActivePostedTransaction,
  isAuditTrailTransaction,
} from "@/domain/transaction-visibility";

const OWNER_ID = "00000000-0000-4000-8000-000000000001";
const ACC_A = "00000000-0000-4000-8000-000000000101";
const ACC_B = "00000000-0000-4000-8000-000000000102";
const CAT_FOOD = "00000000-0000-4000-8000-000000000201";

function makeTx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: "00000000-0000-4000-8000-000000001001",
    owner_id: OWNER_ID,
    occurred_at: "2026-12-20T05:00:00.000Z",
    local_date: "2026-12-20",
    type: "expense",
    status: "posted",
    is_expected: false,
    is_refund: false,
    adjustment_direction: null,
    account_id: ACC_A,
    destination_account_id: null,
    transfer_group_id: null,
    amount_minor: 50_000,
    currency: "IDR",
    category_id: CAT_FOOD,
    category_name_snapshot: "Food",
    merchant: "Warung",
    description: "Lunch",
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
    voided_by: null,
    void_reason: null,
    reversal_transaction_id: null,
    reverses_transaction_id: null,
    created_at: "2026-12-20T05:00:00.000Z",
    updated_at: "2026-12-20T05:00:00.000Z",
    ...overrides,
  };
}

const accounts: Account[] = [
  {
    id: ACC_A,
    owner_id: OWNER_ID,
    name: "BCA",
    type: "bank",
    currency: "IDR",
    opening_balance_minor: 1_000_000,
    institution: null,
    color: "#334155",
    icon: "landmark",
    is_archived: false,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
  },
  {
    id: ACC_B,
    owner_id: OWNER_ID,
    name: "OVO",
    type: "ewallet",
    currency: "IDR",
    opening_balance_minor: 200_000,
    institution: null,
    color: "#334155",
    icon: "landmark",
    is_archived: false,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
  },
];

const categories: Category[] = [
  {
    id: CAT_FOOD,
    owner_id: OWNER_ID,
    name: "Food",
    kind: "expense",
    color: "#64748b",
    icon: "utensils",
    parent_id: null,
    is_archived: false,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
  },
];

describe("transaction-visibility domain helpers", () => {
  it("classifies valid active posted transactions strictly by status and reversal/void fields", () => {
    expect(isActivePostedTransaction(makeTx({ type: "income" }))).toBe(true);
    expect(isActivePostedTransaction(makeTx({ type: "expense" }))).toBe(true);
    expect(
      isActivePostedTransaction(
        makeTx({ type: "transfer", destination_account_id: ACC_B, category_id: null })
      )
    ).toBe(true);
    expect(
      isActivePostedTransaction(
        makeTx({ type: "adjustment", adjustment_direction: "credit", category_id: null })
      )
    ).toBe(true);
    expect(isActivePostedTransaction(makeTx({ type: "expense", is_refund: true }))).toBe(true);
    expect(
      isActivePostedTransaction(
        makeTx({ description: "Reversal: Refund from merchant (void test)" })
      )
    ).toBe(true);

    expect(isActivePostedTransaction(makeTx({ status: "draft" }))).toBe(false);
    expect(isActivePostedTransaction(makeTx({ deleted_at: "2026-12-20T06:00:00.000Z" }))).toBe(
      false
    );
    expect(isActivePostedTransaction(makeTx({ voided_at: "2026-12-20T06:00:00.000Z" }))).toBe(
      false
    );
    expect(
      isActivePostedTransaction(
        makeTx({ reverses_transaction_id: "00000000-0000-4000-8000-000000009999" })
      )
    ).toBe(false);
  });

  it("classifies voided and system reversal transactions into audit trail without misclassifying active rows", () => {
    expect(isAuditTrailTransaction(makeTx({ voided_at: "2026-12-20T06:00:00.000Z" }))).toBe(true);
    expect(
      isAuditTrailTransaction(
        makeTx({ reverses_transaction_id: "00000000-0000-4000-8000-000000009999" })
      )
    ).toBe(true);
    expect(
      isAuditTrailTransaction(
        makeTx({ status: "draft", voided_at: "2026-12-20T06:00:00.000Z" })
      )
    ).toBe(true);

    expect(isAuditTrailTransaction(makeTx())).toBe(false);
    expect(isAuditTrailTransaction(makeTx({ description: "Reversal: manual note" }))).toBe(false);
    expect(isAuditTrailTransaction(makeTx({ status: "draft" }))).toBe(false);
    expect(
      isAuditTrailTransaction(
        makeTx({
          voided_at: "2026-12-20T06:00:00.000Z",
          deleted_at: "2026-12-20T07:00:00.000Z",
        })
      )
    ).toBe(false);
  });

  it("filters transactions by view mode inside filterTransactions", () => {
    const active = makeTx({ id: "00000000-0000-4000-8000-000000000010", description: "Active" });
    const refund = makeTx({
      id: "00000000-0000-4000-8000-000000000011",
      is_refund: true,
      description: "Refund",
    });
    const draft = makeTx({
      id: "00000000-0000-4000-8000-000000000012",
      status: "draft",
      description: "Draft",
    });
    const voided = makeTx({
      id: "00000000-0000-4000-8000-000000000013",
      voided_at: "2026-12-20T06:00:00.000Z",
      reversal_transaction_id: "00000000-0000-4000-8000-000000000014",
      description: "Voided",
    });
    const reversal = makeTx({
      id: "00000000-0000-4000-8000-000000000014",
      reverses_transaction_id: "00000000-0000-4000-8000-000000000013",
      description: "Reversal: Voided",
    });
    const dataset = [active, refund, draft, voided, reversal];

    expect(filterTransactions(dataset, { view: "active" }).map((t) => t.id).sort()).toEqual([
      active.id,
      refund.id,
    ]);
    expect(filterTransactions(dataset, { view: "audit" }).map((t) => t.id).sort()).toEqual([
      voided.id,
      reversal.id,
    ]);
    expect(filterTransactions(dataset, {}).length).toBe(5);
  });

  it("groups explicitly linked reversal pairs and accurately computes zero and non-zero net impact", () => {
    const orig = makeTx({
      id: "00000000-0000-4000-8000-000000000021",
      local_date: "2026-11-30",
      occurred_at: "2026-11-30T10:00:00.000Z",
      amount_minor: 80_000,
      voided_at: "2026-12-02T10:00:00.000Z",
      void_reason: "Duplicate entry",
      reversal_transaction_id: "00000000-0000-4000-8000-000000000022",
      description: "Coffee",
    });
    const rev = makeTx({
      id: "00000000-0000-4000-8000-000000000022",
      local_date: "2026-12-02",
      occurred_at: "2026-12-02T10:00:00.000Z",
      amount_minor: 80_000,
      reverses_transaction_id: orig.id,
      description: "Reversal: Coffee",
    });

    const mismatchedOrig = makeTx({
      id: "00000000-0000-4000-8000-000000000023",
      local_date: "2026-12-10",
      occurred_at: "2026-12-10T10:00:00.000Z",
      amount_minor: 100_000,
      voided_at: "2026-12-11T10:00:00.000Z",
      reversal_transaction_id: "00000000-0000-4000-8000-000000000024",
      description: "Partial corr",
    });
    const mismatchedRev = makeTx({
      id: "00000000-0000-4000-8000-000000000024",
      local_date: "2026-12-11",
      occurred_at: "2026-12-11T10:00:00.000Z",
      amount_minor: 90_000,
      reverses_transaction_id: mismatchedOrig.id,
      description: "Reversal: Partial corr",
    });

    const groups = groupAuditTransactions([orig, rev, mismatchedOrig, mismatchedRev]);
    expect(groups).toHaveLength(2);
    // Newest first (2026-12-11 before 2026-12-02)
    expect(groups[0].kind).toBe("paired");
    expect(groups[0].original?.id).toBe(mismatchedOrig.id);
    expect(groups[0].reversal?.id).toBe(mismatchedRev.id);
    expect(groups[0].net_impact).toEqual({
      calculable: true,
      currency: "IDR",
      by_account: [{ account_id: ACC_A, delta_minor: -10_000 }],
      is_zero: false,
    });

    expect(groups[1].kind).toBe("paired");
    expect(groups[1].original?.id).toBe(orig.id);
    expect(groups[1].reversal?.id).toBe(rev.id);
    expect(groups[1].reason).toBe("Duplicate entry");
    expect(groups[1].net_impact).toEqual({
      calculable: true,
      currency: "IDR",
      by_account: [{ account_id: ACC_A, delta_minor: 0 }],
      is_zero: true,
    });
  });

  it("handles transfer reversal pairs with swapped accounts as exact zero net impact on both accounts", () => {
    const orig = makeTx({
      id: "00000000-0000-4000-8000-000000000031",
      type: "transfer",
      account_id: ACC_A,
      destination_account_id: ACC_B,
      category_id: null,
      amount_minor: 250_000,
      voided_at: "2026-12-20T06:00:00.000Z",
      reversal_transaction_id: "00000000-0000-4000-8000-000000000032",
      description: "Top up OVO",
    });
    const rev = makeTx({
      id: "00000000-0000-4000-8000-000000000032",
      type: "transfer",
      account_id: ACC_B,
      destination_account_id: ACC_A,
      category_id: null,
      amount_minor: 250_000,
      reverses_transaction_id: orig.id,
      description: "Reversal: Top up OVO",
    });
    const [group] = groupAuditTransactions([orig, rev]);
    expect(group.kind).toBe("paired");
    expect(group.net_impact.calculable).toBe(true);
    expect(group.net_impact.is_zero).toBe(true);
    expect(group.net_impact.by_account).toEqual([
      { account_id: ACC_A, delta_minor: 0 },
      { account_id: ACC_B, delta_minor: 0 },
    ]);
  });

  it("never fabricates pairs by description/amount and marks unpaired entries as non-calculable", () => {
    const voidedNoLink = makeTx({
      id: "00000000-0000-4000-8000-000000000041",
      description: "Identical Meal",
      amount_minor: 45_000,
      voided_at: "2026-12-20T06:00:00.000Z",
      reversal_transaction_id: null,
      reverses_transaction_id: null,
    });
    const reversalNoLink = makeTx({
      id: "00000000-0000-4000-8000-000000000042",
      description: "Identical Meal",
      amount_minor: 45_000,
      reverses_transaction_id: "00000000-0000-4000-8000-000000009999",
    });

    const groups = groupAuditTransactions([voidedNoLink, reversalNoLink]);
    expect(groups).toHaveLength(2);
    expect(groups.map((g) => g.kind).sort()).toEqual([
      "unpaired_reversal",
      "unpaired_voided",
    ]);
    for (const g of groups) {
      expect(g.net_impact.calculable).toBe(false);
    }
  });

  it("preserves cross-period balance and report accounting semantics unchanged", () => {
    const novOrig = makeTx({
      id: "00000000-0000-4000-8000-000000000051",
      local_date: "2026-11-28",
      occurred_at: "2026-11-28T09:00:00.000Z",
      amount_minor: 150_000,
      voided_at: "2026-12-03T09:00:00.000Z",
      reversal_transaction_id: "00000000-0000-4000-8000-000000000052",
    });
    const decRev = makeTx({
      id: "00000000-0000-4000-8000-000000000052",
      local_date: "2026-12-03",
      occurred_at: "2026-12-03T09:00:00.000Z",
      amount_minor: 150_000,
      reverses_transaction_id: novOrig.id,
    });
    const validDec = makeTx({
      id: "00000000-0000-4000-8000-000000000053",
      local_date: "2026-12-10",
      occurred_at: "2026-12-10T09:00:00.000Z",
      amount_minor: 75_000,
    });
    const all = [novOrig, decRev, validDec];

    expect(computeAccountBalance(accounts[0], all)).toBe(1_000_000 - 75_000);
    const decReport = computeMonthlyReport({
      monthKey: "2026-12",
      accounts,
      categories,
      transactions: all,
      budgets: [],
      savingsGoals: [],
    });
    // Cross-period reversal nets -150,000 + 75,000 = -75,000 in December, unchanged by UI visibility
    expect(decReport.expense_minor).toBe(-75_000);
    expect(decReport.previous_period.expense_minor).toBe(150_000);
  });
});
