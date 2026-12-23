import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type {
  Account,
  AccountReconciliation,
  Budget,
  Category,
  SavingsGoal,
  Transaction,
} from "@/domain/types";
import {
  assertCanPostReconciliation,
  assertCanReverseReconciliation,
  buildReconciliationPreview,
  computeAccountCutoffState,
  DEFAULT_BUSINESS_TIMEZONE,
  detectBackdatedReconciliationWarning,
  getReconciliationDeltaMinor,
  isLiabilityAccount,
  parseBusinessCutoffToIso,
  sha256Hex,
} from "@/domain/reconciliation";
import {
  computeAccountBalance,
  computeAllAccountBalances,
  computeMonthlyReport,
} from "@/domain/ledger";
import { computeCanonicalReport } from "@/components/reports/report-engine";

function makeAccount(overrides: Partial<Account> = {}): Account {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    owner_id: "00000000-0000-4000-8000-000000000001",
    name: "BCA Mobile",
    type: "bank",
    currency: "IDR",
    opening_balance_minor: 0,
    institution: "BCA",
    icon: "building-2",
    color: "azure",
    is_archived: false,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeTx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    owner_id: "00000000-0000-4000-8000-000000000001",
    occurred_at: "2026-12-22T09:00:00.000Z",
    local_date: "2026-12-22",
    type: "expense",
    status: "posted",
    is_expected: false,
    is_refund: false,
    adjustment_direction: null,
    account_id: "11111111-1111-4111-8111-111111111111",
    destination_account_id: null,
    transfer_group_id: null,
    amount_minor: 100_000,
    currency: "IDR",
    category_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    category_name_snapshot: "Food",
    merchant: "Kopi",
    description: "Kopi",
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
    created_at: "2026-12-22T09:00:00.000Z",
    updated_at: "2026-12-22T09:00:00.000Z",
    ...overrides,
  };
}

function makeRec(overrides: Partial<AccountReconciliation> = {}): AccountReconciliation {
  return {
    id: "99999999-9999-4999-8999-999999999901",
    owner_id: "00000000-0000-4000-8000-000000000001",
    account_id: "11111111-1111-4111-8111-111111111111",
    cutoff_at: "2026-12-22T10:00:00.000Z",
    business_timezone: "Asia/Jakarta",
    ledger_balance_minor: 0,
    real_balance_minor: 50_000,
    difference_minor: 50_000,
    ledger_transaction_count: 1,
    ledger_fingerprint: "abc",
    status: "posted",
    reason_code: "statement_sync",
    note: "",
    version: 1,
    created_at: "2026-12-22T10:05:00.000Z",
    updated_at: "2026-12-22T10:05:00.000Z",
    posted_at: "2026-12-22T10:05:00.000Z",
    reversed_at: null,
    reversal_of: null,
    reversed_by_id: null,
    created_by: "00000000-0000-4000-8000-000000000001",
    posted_by: "00000000-0000-4000-8000-000000000001",
    reversed_by: null,
    ...overrides,
  };
}

describe("Account reconciliation domain — SHA-256, timezone & cutoff parsing", () => {
  it("pure-TS sha256Hex matches node:crypto byte-for-byte", () => {
    for (const sample of [
      "",
      "abc",
      "v1|acct=1111|open=0|cutoff=1797933600000",
      "tx-1:-50000\ntx-2:125000\nunicode-☕-Rp100.000",
      "x".repeat(1200),
    ]) {
      const expected = createHash("sha256").update(sample, "utf8").digest("hex");
      expect(sha256Hex(sample)).toBe(expected);
    }
  });

  it("parses business cutoff time in Asia/Jakarta accurately", () => {
    expect(DEFAULT_BUSINESS_TIMEZONE).toBe("Asia/Jakarta");
    expect(parseBusinessCutoffToIso("2026-12-22 17:00")).toBe("2026-12-22T10:00:00.000Z");
    expect(parseBusinessCutoffToIso("2026-12-22T17:00")).toBe("2026-12-22T10:00:00.000Z");
    expect(parseBusinessCutoffToIso("2026-12-22T17:00:00+07:00")).toBe("2026-12-22T10:00:00.000Z");
    expect(parseBusinessCutoffToIso("2026-12-22T10:00:00Z")).toBe("2026-12-22T10:00:00.000Z");
    expect(() => parseBusinessCutoffToIso("not-a-date")).toThrow();
    expect(() => parseBusinessCutoffToIso("2026-13-45 17:00")).toThrow();
  });

  it("identifies liability accounts for sign explanation without altering signed ledger math", () => {
    expect(isLiabilityAccount(makeAccount({ type: "bank", name: "BCA Mobile" }))).toBe(false);
    expect(isLiabilityAccount(makeAccount({ type: "savings", name: "BRI" }))).toBe(false);
    expect(isLiabilityAccount(makeAccount({ type: "credit_card", name: "Tokopedia Card" }))).toBe(true);
    expect(isLiabilityAccount(makeAccount({ type: "other", name: "SPaylater" }))).toBe(true);
    expect(isLiabilityAccount(makeAccount({ type: "other", name: "Shopee PayLater" }))).toBe(true);
    expect(isLiabilityAccount(makeAccount({ type: "other", name: "Kas Kecil" }))).toBe(false);
  });
});

describe("Account reconciliation domain — cutoff formula, drafts, reversals & integer guards", () => {
  it("enforces exact cutoff inclusivity (occurred_at <= cutoff_at) and excludes drafts/expected/deleted", () => {
    const account = makeAccount({ opening_balance_minor: 1_000_000 });
    const txs = [
      makeTx({ id: "t1", type: "income", amount_minor: 500_000, occurred_at: "2026-12-22T09:59:59.000Z" }),
      makeTx({ id: "t2", type: "expense", amount_minor: 100_000, occurred_at: "2026-12-22T10:00:00.000Z" }), // exact cutoff INCLUDED
      makeTx({ id: "t3", type: "expense", amount_minor: 200_000, occurred_at: "2026-12-22T10:00:00.001Z" }), // after cutoff EXCLUDED
      makeTx({ id: "t4", type: "expense", amount_minor: 50_000, status: "draft", occurred_at: "2026-12-22T08:00:00.000Z" }),
      makeTx({ id: "t5", type: "income", amount_minor: 99_000, is_expected: true, occurred_at: "2026-12-22T08:00:00.000Z" }),
      makeTx({ id: "t6", type: "expense", amount_minor: 77_000, deleted_at: "2026-12-22T08:30:00.000Z", occurred_at: "2026-12-22T08:00:00.000Z" }),
      makeTx({ id: "t7", type: "transfer", amount_minor: 250_000, account_id: account.id, destination_account_id: "22222222-2222-4222-8222-222222222222", occurred_at: "2026-12-22T09:30:00.000Z" }),
      makeTx({ id: "t8", type: "transfer", amount_minor: 75_000, account_id: "22222222-2222-4222-8222-222222222222", destination_account_id: account.id, occurred_at: "2026-12-22T09:45:00.000Z" }),
    ];

    const state = computeAccountCutoffState({
      account,
      transactions: txs,
      reconciliations: [],
      cutoffAtIso: "2026-12-22T10:00:00.000Z",
    });

    // 1_000_000 + 500_000 - 100_000 - 250_000 + 75_000 = 1_225_000
    expect(state.ledger_balance_minor).toBe(1_225_000);
    expect(state.ledger_transaction_count).toBe(4);
    expect(state.reconciliation_adjustment_minor).toBe(0);
    expect(state.ledger_fingerprint).toMatch(/^v1\|acct=/);
  });

  it("excludes draft reconciliations and nets reversed original + reversal to exact zero", () => {
    const account = makeAccount({ opening_balance_minor: 500_000 });
    const draft = makeRec({ id: "r-draft", status: "draft", difference_minor: 999_999, real_balance_minor: 1_499_999, posted_at: null });
    const orig = makeRec({
      id: "r-orig",
      status: "reversed",
      cutoff_at: "2026-12-20T10:00:00.000Z",
      difference_minor: 120_000,
      reversed_at: "2026-12-21T10:00:00.000Z",
      reversed_by_id: "r-rev",
    });
    const rev = makeRec({
      id: "r-rev",
      status: "posted",
      cutoff_at: "2026-12-20T10:00:00.000Z",
      difference_minor: -120_000,
      ledger_balance_minor: 620_000,
      real_balance_minor: 500_000,
      reason_code: "reversal",
      reversal_of: "r-orig",
      posted_at: "2026-12-21T10:00:00.000Z",
    });

    expect(getReconciliationDeltaMinor(draft, account.id)).toBe(0);
    expect(getReconciliationDeltaMinor(orig, account.id) + getReconciliationDeltaMinor(rev, account.id)).toBe(0);
    expect(computeAccountBalance(account, [], [draft])).toBe(500_000);
    expect(computeAccountBalance(account, [], [orig, rev])).toBe(500_000);
    expect(computeAccountBalance(account, [], [orig])).toBe(620_000); // historical before reversal
  });

  it("rejects floating-point or unsafe integer real balance inputs", () => {
    const account = makeAccount();
    expect(() =>
      buildReconciliationPreview({
        account,
        transactions: [],
        reconciliations: [],
        cutoffInput: "2026-12-22 17:00",
        realBalanceMinor: 100.5,
      })
    ).toThrow();
    expect(() =>
      buildReconciliationPreview({
        account,
        transactions: [],
        reconciliations: [],
        cutoffInput: "2026-12-22 17:00",
        realBalanceMinor: Number.MAX_SAFE_INTEGER + 10,
      })
    ).toThrow();
  });

  it("supports zero-difference reconciliation and enforces post/reverse guards", () => {
    const account = makeAccount({ opening_balance_minor: 250_000 });
    const preview = buildReconciliationPreview({
      account,
      transactions: [],
      reconciliations: [],
      cutoffInput: "2026-12-22 17:00",
      realBalanceMinor: 250_000,
    });
    expect(preview.difference_minor).toBe(0);
    expect(preview.effect_summary).toMatch(/cocok|tidak berubah/i);

    const draft = makeRec({ status: "draft", difference_minor: 0, ledger_balance_minor: 250_000, real_balance_minor: 250_000, posted_at: null });
    expect(() => assertCanPostReconciliation(draft)).not.toThrow();

    const posted = makeRec({ status: "posted" });
    expect(() => assertCanPostReconciliation(posted)).toThrow();
    expect(() => assertCanReverseReconciliation(posted, "   ")).toThrow();
    expect(() => assertCanReverseReconciliation(posted, "Input awal salah")).not.toThrow();

    const reversed = makeRec({ status: "reversed", reversed_at: "2026-12-22T11:00:00.000Z", reversed_by_id: "r2" });
    expect(() => assertCanReverseReconciliation(reversed, "Double reverse")).toThrow();

    const reversalRow = makeRec({ status: "posted", reversal_of: "r1" });
    expect(() => assertCanReverseReconciliation(reversalRow, "Reverse reversal")).toThrow();
  });

  it("detects backdated transaction drift from live state without silent rewrite", () => {
    const account = makeAccount({ opening_balance_minor: 1_000_000 });
    const tx1 = makeTx({ id: "t1", type: "expense", amount_minor: 100_000, occurred_at: "2026-12-20T09:00:00.000Z" });
    const baseline = computeAccountCutoffState({
      account,
      transactions: [tx1],
      reconciliations: [],
      cutoffAtIso: "2026-12-22T10:00:00.000Z",
    });

    const posted = makeRec({
      account_id: account.id,
      cutoff_at: "2026-12-22T10:00:00.000Z",
      ledger_balance_minor: baseline.ledger_balance_minor,
      real_balance_minor: 950_000,
      difference_minor: 50_000,
      ledger_transaction_count: baseline.ledger_transaction_count,
      ledger_fingerprint: baseline.ledger_fingerprint,
      status: "posted",
      posted_at: "2026-12-22T10:05:00.000Z",
    });

    const clean = detectBackdatedReconciliationWarning({
      reconciliation: posted,
      account,
      transactions: [tx1],
      reconciliations: [posted],
    });
    expect(clean.is_stale).toBe(false);
    expect(clean.stale_delta_minor).toBe(0);

    // Backdated transaction inserted after posting
    const backdated = makeTx({ id: "t2", type: "expense", amount_minor: 35_000, occurred_at: "2026-12-19T09:00:00.000Z" });
    const drifted = detectBackdatedReconciliationWarning({
      reconciliation: posted,
      account,
      transactions: [tx1, backdated],
      reconciliations: [posted],
    });
    expect(drifted.is_stale).toBe(true);
    expect(drifted.stale_delta_minor).toBe(-35_000);
    expect(drifted.stale_tx_count_delta).toBe(1);
    expect(drifted.current_ledger_balance_minor).toBe(865_000);
  });

  it("matches exact owner 4-account acceptance snapshot at 2026-12-22 17:00 Asia/Jakarta", () => {
    const accounts = [
      makeAccount({ id: "e96ad435-f602-421b-a897-def10f25040d", name: "BCA Mobile", type: "bank", opening_balance_minor: -116_059_336 }),
      makeAccount({ id: "9c38d62d-eec9-4ca4-a9d0-ac167907f99c", name: "BRI", type: "savings", opening_balance_minor: 123_728 }),
      makeAccount({ id: "09ff9122-58bf-4464-98ac-09af70d1c3a4", name: "SPaylater", type: "other", opening_balance_minor: -1_261_080 }),
      makeAccount({ id: "19f2beba-3854-4848-8868-86a5dec8b22b", name: "Tokopedia Card", type: "credit_card", opening_balance_minor: -18_288_120 }),
    ];
    const realBalances: Record<string, number> = {
      "BCA Mobile": 13_461_240,
      BRI: 117_728,
      SPaylater: -11_282_180,
      "Tokopedia Card": -18_422_444,
    };

    const previews = accounts.map((acc) =>
      buildReconciliationPreview({
        account: acc,
        transactions: [],
        reconciliations: [],
        cutoffInput: "2026-12-22 17:00",
        realBalanceMinor: realBalances[acc.name],
      })
    );

    const byName = Object.fromEntries(previews.map((p) => [p.account_name, p]));
    expect(byName["BCA Mobile"].cutoff_at).toBe("2026-12-22T10:00:00.000Z");
    expect(byName["BCA Mobile"].difference_minor).toBe(129_520_576);
    expect(byName["BRI"].difference_minor).toBe(-6_000);
    expect(byName["SPaylater"].difference_minor).toBe(-10_021_100);
    expect(byName["SPaylater"].is_liability).toBe(true);
    expect(byName["SPaylater"].effect_summary.toLowerCase()).toMatch(/kewajiban|utang|bertambah/);
    expect(byName["Tokopedia Card"].difference_minor).toBe(-134_324);
    expect(byName["Tokopedia Card"].is_liability).toBe(true);
    expect(byName["Tokopedia Card"].effect_summary.toLowerCase()).toMatch(/kewajiban|utang|bertambah/);

    const totalLedger = previews.reduce((s, p) => s + p.ledger_balance_minor, 0);
    const totalReal = previews.reduce((s, p) => s + p.real_balance_minor, 0);
    const totalDiff = previews.reduce((s, p) => s + p.difference_minor, 0);
    expect(totalLedger).toBe(-135_484_808);
    expect(totalReal).toBe(-16_125_656);
    expect(totalDiff).toBe(119_359_152);
  });

  it("changes account balances in monthly and canonical reports WITHOUT altering P&L, categories, transfers, or savings goals", () => {
    const account = makeAccount({ opening_balance_minor: 1_000_000 });
    const category: Category = {
      id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      owner_id: account.owner_id,
      name: "Food",
      kind: "expense",
      parent_id: null,
      icon: "Makanan",
      color: "ochre",
      is_archived: false,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    };
    const budget: Budget = {
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      owner_id: account.owner_id,
      category_id: category.id,
      month_key: "2026-12",
      amount_minor: 500_000,
      currency: "IDR",
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    };
    const goal: SavingsGoal = {
      id: "gggggggg-gggg-4ggg-8ggg-gggggggggggg",
      owner_id: account.owner_id,
      name: "Dana Darurat",
      linked_account_id: account.id,
      target_amount_minor: 5_000_000,
      current_saved_minor: 200_000,
      target_date: null,
      currency: "IDR",
      status: "active",
      is_archived: false,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    };
    const txs = [
      makeTx({ id: "t1", type: "income", category_id: null, amount_minor: 800_000, local_date: "2026-12-05", occurred_at: "2026-12-05T05:00:00.000Z" }),
      makeTx({ id: "t2", type: "expense", category_id: category.id, amount_minor: 200_000, local_date: "2026-12-10", occurred_at: "2026-12-10T05:00:00.000Z" }),
    ];
    const rec = makeRec({
      account_id: account.id,
      cutoff_at: "2026-12-15T10:00:00.000Z",
      ledger_balance_minor: 1_600_000,
      real_balance_minor: 1_750_000,
      difference_minor: 150_000,
      status: "posted",
    });

    const beforeMonthly = computeMonthlyReport({
      monthKey: "2026-12",
      accounts: [account],
      categories: [category],
      transactions: txs,
      budgets: [budget],
      savingsGoals: [goal],
    });
    const afterMonthly = computeMonthlyReport({
      monthKey: "2026-12",
      accounts: [account],
      categories: [category],
      transactions: txs,
      budgets: [budget],
      savingsGoals: [goal],
      reconciliations: [rec],
    });

    expect(afterMonthly.total_active_balance_minor).toBe(beforeMonthly.total_active_balance_minor + 150_000);
    expect(afterMonthly.total_net_worth_minor).toBe(beforeMonthly.total_net_worth_minor + 150_000);
    expect(afterMonthly.income_minor).toBe(beforeMonthly.income_minor);
    expect(afterMonthly.expense_minor).toBe(beforeMonthly.expense_minor);
    expect(afterMonthly.transfer_volume_minor).toBe(beforeMonthly.transfer_volume_minor);
    expect(afterMonthly.spending_by_category).toEqual(beforeMonthly.spending_by_category);
    expect(afterMonthly.budget_usage).toEqual(beforeMonthly.budget_usage);
    expect(afterMonthly.savings_progress).toEqual(beforeMonthly.savings_progress);

    const beforeCanon = computeCanonicalReport({
      accounts: [account],
      categories: [category],
      transactions: txs,
      budgets: [budget],
      savingsGoals: [goal],
      filter: { start: "2026-12-01", end: "2026-12-31", accountId: "", categoryId: "", type: "" },
      currency: "IDR",
    });
    const afterCanon = computeCanonicalReport({
      accounts: [account],
      categories: [category],
      transactions: txs,
      budgets: [budget],
      savingsGoals: [goal],
      filter: { start: "2026-12-01", end: "2026-12-31", accountId: "", categoryId: "", type: "" },
      currency: "IDR",
      reconciliations: [rec],
    });

    expect(afterCanon.endingMinor).toBe(beforeCanon.endingMinor + 150_000);
    expect(afterCanon.accounts[0].adjustmentMinor).toBe(beforeCanon.accounts[0].adjustmentMinor + 150_000);
    expect(afterCanon.accounts[0].closingMinor).toBe(beforeCanon.accounts[0].closingMinor + 150_000);
    expect(afterCanon.incomeMinor).toBe(beforeCanon.incomeMinor);
    expect(afterCanon.expensesMinor).toBe(beforeCanon.expensesMinor);
    expect(afterCanon.netMinor).toBe(beforeCanon.netMinor);
    expect(afterCanon.transferVolumeMinor).toBe(beforeCanon.transferVolumeMinor);
    expect(afterCanon.categories).toEqual(beforeCanon.categories);
    expect(afterCanon.budgets).toEqual(beforeCanon.budgets);
    expect(afterCanon.postedCount).toBe(beforeCanon.postedCount);
    expect(afterCanon.rows).toEqual(beforeCanon.rows);
    expect(computeAllAccountBalances([account], txs, [rec])[0].current_balance_minor).toBe(1_750_000);
  });

  it("rejects calendar-overflow offset-bearing ISO timestamps (e.g. 2026-02-31T10:00:00Z)", () => {
    expect(() => parseBusinessCutoffToIso("2026-02-31T10:00:00Z")).toThrow(/tidak valid/i);
    expect(() => parseBusinessCutoffToIso("2026-02-31T10:00:00+07:00")).toThrow(/tidak valid/i);
  });

  it("includes linked reversal of a pre-cutoff voided transaction so post-cutoff void never double-counts", () => {
    const account = makeAccount({ id: "acc-void", opening_balance_minor: 1_000_000 });
    const orig = makeTx({
      id: "tx-orig",
      account_id: "acc-void",
      type: "expense",
      amount_minor: 120_000,
      occurred_at: "2026-12-19T08:00:00.000Z",
      local_date: "2026-12-19",
      voided_at: "2026-12-23T01:00:00.000Z",
      reversal_transaction_id: "tx-rev",
    });
    const rev = makeTx({
      id: "tx-rev",
      account_id: "acc-void",
      type: "expense",
      amount_minor: 120_000,
      occurred_at: "2026-12-23T01:00:00.000Z",
      local_date: "2026-12-19",
      reverses_transaction_id: "tx-orig",
    });

    const state = computeAccountCutoffState({
      account,
      transactions: [orig, rev],
      reconciliations: [],
      cutoffAtIso: "2026-12-22T10:00:00.000Z",
    });
    expect(state.ledger_balance_minor).toBe(1_000_000);
    expect(state.ledger_transaction_count).toBe(2);
  });

  it("detects stale warning when an earlier reconciliation included at cutoff is later reversed", () => {
    const account = makeAccount({ id: "acc-rev-chain", opening_balance_minor: 1_000_000 });
    const r1 = {
      id: "rec-1",
      owner_id: "u1",
      account_id: "acc-rev-chain",
      cutoff_at: "2026-12-10T10:00:00.000Z",
      business_timezone: "Asia/Jakarta",
      ledger_balance_minor: 1_000_000,
      real_balance_minor: 1_050_000,
      difference_minor: 50_000,
      ledger_transaction_count: 0,
      ledger_fingerprint: "fp-1",
      status: "reversed" as const,
      reason_code: "statement_sync" as const,
      note: "",
      version: 2,
      created_at: "2026-12-10T10:00:00.000Z",
      updated_at: "2026-12-21T10:00:00.000Z",
      posted_at: "2026-12-10T10:05:00.000Z",
      reversed_at: "2026-12-21T10:00:00.000Z",
      reversal_of: null,
      reversed_by_id: "rec-1-rev",
      created_by: "u1",
      posted_by: "u1",
      reversed_by: "u1",
    };
    const r1Rev = {
      ...r1,
      id: "rec-1-rev",
      ledger_balance_minor: 1_050_000,
      real_balance_minor: 1_000_000,
      difference_minor: -50_000,
      status: "posted" as const,
      reason_code: "reversal" as const,
      posted_at: "2026-12-21T10:00:00.000Z",
      reversed_at: null,
      reversal_of: "rec-1",
      reversed_by_id: null,
      reversed_by: null,
    };
    // R2 was posted on Dec 20 when R1 (+50k) was active (so snapshot ledger was 1,050,000)
    const r2 = {
      ...r1,
      id: "rec-2",
      cutoff_at: "2026-12-20T10:00:00.000Z",
      ledger_balance_minor: 1_050_000,
      real_balance_minor: 1_050_000,
      difference_minor: 0,
      status: "posted" as const,
      posted_at: "2026-12-20T10:05:00.000Z",
      reversed_at: null,
      reversed_by_id: null,
      reversed_by: null,
    };
    const warning = detectBackdatedReconciliationWarning({
      reconciliation: r2,
      account,
      transactions: [],
      reconciliations: [r1, r1Rev, r2],
    });
    expect(warning.is_stale).toBe(true);
    expect(warning.stale_delta_minor).toBe(-50_000);
  });
});
