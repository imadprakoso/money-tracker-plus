import { describe, expect, it } from "vitest";
import {
  assertCanDeleteTransaction,
  assertCanEditTransaction,
  assertCanPostTransaction,
  assertCanVoidTransaction,
  buildReversalTransactionInput,
  computeAccountBalance,
  computeMonthlyReport,
  filterTransactions,
} from "@/domain/ledger";
import { assertValidUuid, ConflictError, isValidUuid, ValidationError } from "@/domain/errors";
import type { Account, Category, Transaction } from "@/domain/types";

function makeAccount(overrides: Partial<Account> = {}): Account {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    owner_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    name: "BCA",
    type: "bank",
    currency: "IDR",
    opening_balance_minor: 1_000_000,
    institution: "BCA",
    icon: "wallet",
    color: "#0f766e",
    is_archived: false,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

function makeTx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: "22222222-2222-4222-8222-222222222222",
    owner_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    occurred_at: "2026-12-10T05:00:00Z",
    local_date: "2026-12-10",
    type: "expense",
    status: "posted",
    is_expected: false,
    is_refund: false,
    adjustment_direction: null,
    account_id: "11111111-1111-4111-8111-111111111111",
    destination_account_id: null,
    transfer_group_id: null,
    amount_minor: 75_000,
    currency: "IDR",
    category_id: "33333333-3333-4333-8333-333333333333",
    category_name_snapshot: "Food",
    merchant: "Warung",
    description: "Makan siang",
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
    created_at: "2026-12-10T05:00:00Z",
    updated_at: "2026-12-10T05:00:00Z",
    ...overrides,
  };
}

describe("CRUD Foundation Domain Rules (Batch 1)", () => {
  it("validates UUIDs strictly", () => {
    expect(isValidUuid("11111111-1111-4111-8111-111111111111")).toBe(true);
    expect(isValidUuid("not-a-uuid")).toBe(false);
    expect(() => assertValidUuid("not-a-uuid", "tx_id")).toThrow(ValidationError);
  });

  it("enforces transaction state machine transitions (draft -> posted -> voided/reversal)", () => {
    const draft = makeTx({ status: "draft" });
    const posted = makeTx({ status: "posted" });
    const voided = makeTx({
      status: "posted",
      voided_at: "2026-12-11T00:00:00Z",
      reversal_transaction_id: "44444444-4444-4444-8444-444444444444",
    });
    const reversal = makeTx({
      id: "44444444-4444-4444-8444-444444444444",
      status: "posted",
      reverses_transaction_id: posted.id,
    });

    expect(() => assertCanEditTransaction(draft)).not.toThrow();
    expect(() => assertCanDeleteTransaction(draft)).not.toThrow();
    expect(() => assertCanPostTransaction(draft)).not.toThrow();
    expect(() => assertCanVoidTransaction(draft, "Salah catat")).toThrow(ConflictError);

    expect(() => assertCanEditTransaction(posted)).toThrow(ConflictError);
    expect(() => assertCanDeleteTransaction(posted)).toThrow(ConflictError);
    expect(() => assertCanVoidTransaction(posted, "   ")).toThrow(ValidationError);
    expect(() => assertCanVoidTransaction(posted, "Salah nominal")).not.toThrow();

    expect(() => assertCanEditTransaction(voided)).toThrow(ConflictError);
    expect(() => assertCanDeleteTransaction(voided)).toThrow(ConflictError);
    expect(() => assertCanPostTransaction(voided)).toThrow(ConflictError);
    expect(() => assertCanVoidTransaction(voided, "Ulangi")).toThrow(ConflictError);

    expect(() => assertCanEditTransaction(reversal)).toThrow(ConflictError);
    expect(() => assertCanDeleteTransaction(reversal)).toThrow(ConflictError);
    expect(() => assertCanPostTransaction(reversal)).toThrow(ConflictError);
    expect(() => assertCanVoidTransaction(reversal, "Void balik")).toThrow(ConflictError);
  });

  it("produces zero net balance & report delta across original + reversal for expense, income, and transfer", () => {
    const bca = makeAccount({ id: "acc-bca", opening_balance_minor: 1_000_000 });
    const gopay = makeAccount({ id: "acc-gopay", name: "GoPay", type: "ewallet", opening_balance_minor: 200_000 });
    const catFood: Category = {
      id: "cat-food",
      owner_id: bca.owner_id,
      name: "Food",
      kind: "expense",
      parent_id: null,
      icon: "tag",
      color: "#ea580c",
      is_archived: false,
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
    };

    const inc = makeTx({
      id: "tx-inc",
      type: "income",
      account_id: bca.id,
      amount_minor: 500_000,
      voided_at: "2026-12-10T06:00:00Z",
      reversal_transaction_id: "tx-inc-rev",
    });
    const incRev = makeTx({
      ...inc,
      ...buildReversalTransactionInput(inc, "Input ganda"),
      id: "tx-inc-rev",
    });

    const exp = makeTx({
      id: "tx-exp",
      type: "expense",
      account_id: bca.id,
      category_id: catFood.id,
      amount_minor: 75_000,
      voided_at: "2026-12-10T06:00:00Z",
      reversal_transaction_id: "tx-exp-rev",
    });
    const expRev = makeTx({
      ...exp,
      ...buildReversalTransactionInput(exp, "Salah akun"),
      id: "tx-exp-rev",
    });

    const xfer = makeTx({
      id: "tx-xfer",
      type: "transfer",
      account_id: bca.id,
      destination_account_id: gopay.id,
      transfer_group_id: "grp-1",
      category_id: null,
      amount_minor: 150_000,
      voided_at: "2026-12-10T06:00:00Z",
      reversal_transaction_id: "tx-xfer-rev",
    });
    const xferRevInput = buildReversalTransactionInput(xfer, "Transfer dibatalkan");
    expect(xferRevInput.account_id).toBe(gopay.id);
    expect(xferRevInput.destination_account_id).toBe(bca.id);

    const xferRev = makeTx({
      ...xfer,
      ...xferRevInput,
      id: "tx-xfer-rev",
    });

    const allTxs = [inc, incRev, exp, expRev, xfer, xferRev];
    expect(computeAccountBalance(bca, allTxs)).toBe(1_000_000);
    expect(computeAccountBalance(gopay, allTxs)).toBe(200_000);

    const report = computeMonthlyReport({
      monthKey: "2026-12",
      accounts: [bca, gopay],
      categories: [catFood],
      transactions: allTxs,
      budgets: [],
      savingsGoals: [],
    });

    expect(report.income_minor).toBe(0);
    expect(report.expense_minor).toBe(0);
    expect(report.net_cash_flow_minor).toBe(0);
    expect(report.transfer_volume_minor).toBe(0);
    expect(report.spending_by_category).toEqual([]);
    expect(filterTransactions(allTxs, { status: "voided" }).map((t) => t.id)).toEqual([
      "tx-inc",
      "tx-exp",
      "tx-xfer",
    ]);
  });
});
