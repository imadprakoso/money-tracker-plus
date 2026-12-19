import { describe, expect, it } from "vitest";
import type { Account, Budget, Category, SavingsGoal, Transaction } from "@/domain/types";
import { computeAccountBalance, computeMonthlyReport } from "@/domain/ledger";
import {
  buildReportDetailCsv,
  buildReportSummaryCsv,
  computeBucketPoints,
  computeCanonicalReport,
  getAutoGrain,
  getPreviousInterval,
} from "@/components/reports/report-engine";
import {
  escapeCsvCell,
  formatCurrencyMinor,
  parseAmountInputToMinor,
} from "@/components/ui/formatters";
import { translate } from "@/components/i18n/translations";
import { resolveCategoryVisual } from "@/components/categories/category-icons";

const owner = "user-1";

function acc(partial: Partial<Account> & { id: string; name: string }): Account {
  return {
    owner_id: owner,
    type: "bank",
    currency: "IDR",
    opening_balance_minor: 0,
    institution: null,
    icon: "bank",
    color: "primary",
    is_archived: false,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...partial,
  };
}

function cat(partial: Partial<Category> & { id: string; name: string }): Category {
  return {
    owner_id: owner,
    kind: "expense",
    parent_id: null,
    icon: "Lainnya",
    color: "primary",
    is_archived: false,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...partial,
  };
}

function tx(
  partial: Partial<Transaction> & {
    id: string;
    type: Transaction["type"];
    amount_minor: number;
  }
): Transaction {
  return {
    owner_id: owner,
    occurred_at: "2026-12-10T06:00:00Z",
    local_date: "2026-12-10",
    status: "posted",
    is_expected: false,
    is_refund: false,
    adjustment_direction: null,
    account_id: "a-bca",
    destination_account_id: null,
    transfer_group_id: null,
    currency: "IDR",
    category_id: null,
    category_name_snapshot: null,
    merchant: null,
    description: "",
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
    created_at: "2026-12-10T06:00:00Z",
    updated_at: "2026-12-10T06:00:00Z",
    ...partial,
  };
}

describe("Canonical Reports Engine Reconciliation", () => {
  const bca = acc({ id: "a-bca", name: "BCA", opening_balance_minor: 1_000_000 });
  const gopay = acc({
    id: "a-gopay",
    name: "GoPay",
    type: "ewallet",
    opening_balance_minor: 200_000,
  });
  const usdAcc = acc({
    id: "a-usd",
    name: "USD Wise",
    currency: "USD",
    opening_balance_minor: 50_000, // $500.00
  });
  const foodCat = cat({ id: "c-food", name: "Makanan", icon: "Makanan", color: "ochre" });
  const salaryCat = cat({ id: "c-sal", name: "Gaji", kind: "income", icon: "Gaji", color: "pine" });

  it("excludes drafts, deleted, and expected income; excludes transfers from income/expense; nets void+reversal to zero", () => {
    const txs: Transaction[] = [
      // Prior month posted income (+500k) -> raises opening balance at Dec 1 to 1.5M
      tx({
        id: "t-prior",
        type: "income",
        amount_minor: 500_000,
        local_date: "2026-11-20",
        category_id: "c-sal",
      }),
      // Dec income (+2.0M)
      tx({
        id: "t-inc",
        type: "income",
        amount_minor: 2_000_000,
        local_date: "2026-12-05",
        category_id: "c-sal",
      }),
      // Dec expense (-300k)
      tx({
        id: "t-exp",
        type: "expense",
        amount_minor: 300_000,
        local_date: "2026-12-06",
        category_id: "c-food",
      }),
      // Voided expense + Reversal pair (150k) -> MUST net to 0!
      tx({
        id: "t-voided",
        type: "expense",
        amount_minor: 150_000,
        local_date: "2026-12-07",
        category_id: "c-food",
        voided_at: "2026-12-08T00:00:00Z",
        void_reason: "Double entry",
        reversal_transaction_id: "t-rev",
      }),
      tx({
        id: "t-rev",
        type: "expense",
        amount_minor: 150_000,
        local_date: "2026-12-07",
        category_id: "c-food",
        reverses_transaction_id: "t-voided",
      }),
      // Internal transfer (400k BCA -> GoPay)
      tx({
        id: "t-trf",
        type: "transfer",
        amount_minor: 400_000,
        local_date: "2026-12-09",
        account_id: "a-bca",
        destination_account_id: "a-gopay",
      }),
      // Draft & Expected -> excluded!
      tx({ id: "t-draft", type: "expense", status: "draft", amount_minor: 999_000 }),
      tx({ id: "t-expct", type: "income", is_expected: true, amount_minor: 777_000 }),
      tx({
        id: "t-del",
        type: "expense",
        amount_minor: 888_000,
        deleted_at: "2026-12-10T00:00:00Z",
      }),
      // Separate USD book tx -> must not leak into IDR report
      tx({
        id: "t-usd",
        type: "income",
        account_id: "a-usd",
        currency: "USD",
        amount_minor: 10_000,
      }),
    ];

    const budgets: Budget[] = [
      {
        id: "b-1",
        owner_id: owner,
        category_id: "c-food",
        month_key: "2026-12",
        amount_minor: 500_000,
        currency: "IDR",
        created_at: "2026-12-01T00:00:00Z",
        updated_at: "2026-12-01T00:00:00Z",
      },
    ];
    const goals: SavingsGoal[] = [];

    const rep = computeCanonicalReport({
      accounts: [bca, gopay, usdAcc],
      categories: [foodCat, salaryCat],
      transactions: txs,
      budgets,
      savingsGoals: goals,
      filter: {
        start: "2026-12-01",
        end: "2026-12-31",
        accountId: "",
        categoryId: "",
        type: "",
      },
      currency: "IDR",
    });

    const ledgerRef = computeMonthlyReport({
      monthKey: "2026-12",
      accounts: [bca, gopay],
      categories: [foodCat, salaryCat],
      transactions: txs.filter((t) => t.currency === "IDR"),
      budgets,
      savingsGoals: goals,
    });

    expect(rep.incomeMinor).toBe(2_000_000);
    expect(rep.expensesMinor).toBe(300_000);
    expect(rep.netMinor).toBe(1_700_000);
    expect(rep.rate).toBeCloseTo((1_700_000 / 2_000_000) * 100, 5);
    expect(rep.incomeMinor).toBe(ledgerRef.income_minor);
    expect(rep.expensesMinor).toBe(ledgerRef.expense_minor);
    expect(rep.netMinor).toBe(ledgerRef.net_cash_flow_minor);

    // Check account movement identity & exact reconciliation with computeAccountBalance
    for (const accRow of rep.accounts) {
      expect(accRow.closingMinor).toBe(
        accRow.openingMinor +
          accRow.incomeMinor -
          accRow.expensesMinor +
          accRow.transferInMinor -
          accRow.transferOutMinor +
          accRow.adjustmentMinor
      );
    }
    const bcaMov = rep.accounts.find((a) => a.id === "a-bca")!;
    expect(bcaMov.openingMinor).toBe(1_500_000);
    expect(bcaMov.closingMinor).toBe(computeAccountBalance(bca, txs));
    const gopayMov = rep.accounts.find((a) => a.id === "a-gopay")!;
    expect(gopayMov.closingMinor).toBe(computeAccountBalance(gopay, txs));
    expect(rep.accounts.some((a) => a.id === "a-usd")).toBe(false);

    // CSV Summary & Detail formula injection protection
    const summaryCsv = buildReportSummaryCsv({
      filter: {
        start: "2026-12-01",
        end: "2026-12-31",
        accountId: "",
        categoryId: "",
        type: "",
      },
      report: rep,
      t: (s) => s,
    });
    expect(summaryCsv.startsWith("\uFEFF")).toBe(true);
    expect(summaryCsv).toContain('"income","2000000"');

    const dangerousTx = tx({
      id: "t-inj",
      type: "expense",
      amount_minor: 5000,
      description: "=CMD|'/C calc'!A0",
    });
    const detailCsv = buildReportDetailCsv({
      rows: [dangerousTx],
      accounts: [bca],
      categories: [foodCat],
      t: (s) => s,
    });
    expect(detailCsv).toContain(`"'=CMD|'/C calc'!A0"`);
  });

  it("returns savings rate null when income is zero and computes correct buckets & intervals", () => {
    const txs = [
      tx({ id: "t1", type: "expense", amount_minor: 100_000, local_date: "2026-12-02" }),
    ];
    const rep = computeCanonicalReport({
      accounts: [bca],
      categories: [foodCat],
      transactions: txs,
      budgets: [],
      savingsGoals: [],
      filter: {
        start: "2026-12-01",
        end: "2026-12-31",
        accountId: "",
        categoryId: "",
        type: "",
      },
      currency: "IDR",
    });
    expect(rep.rate).toBeNull();
    expect(getAutoGrain({ start: "2026-12-01", end: "2026-12-31" })).toBe("day");
    expect(getAutoGrain({ start: "2026-11-01", end: "2026-12-31" })).toBe("week");
    expect(getAutoGrain({ start: "2026-01-01", end: "2026-12-31" })).toBe("month");
    expect(getPreviousInterval({ start: "2026-12-01", end: "2026-12-31" })).toEqual({
      start: "2026-11-01",
      end: "2026-11-30",
    });
    const pts = computeBucketPoints(
      txs,
      { start: "2026-12-01", end: "2026-12-31" },
      "day"
    );
    expect(pts).toHaveLength(1);
    expect(pts[0].expensesMinor).toBe(100_000);
    expect(pts[0].netMinor).toBe(-100_000);
  });

  it("Slice A: allocates only matching split amounts when filtering Reports by categoryId", () => {
    const catA = cat({ id: "c-a", name: "Cat A" });
    const catB = cat({ id: "c-b", name: "Cat B" });
    const catC = cat({ id: "c-c", name: "Cat C" });
    const budgetA: Budget = {
      id: "b-a",
      owner_id: owner,
      category_id: catA.id,
      month_key: "2026-12",
      amount_minor: 100_000,
      currency: "IDR",
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
    };

    const splitExpense = tx({
      id: "t-split",
      type: "expense",
      amount_minor: 100_000,
      local_date: "2026-12-12",
      category_id: catA.id,
      splits: [
        {
          id: "s-a",
          transaction_id: "t-split",
          owner_id: owner,
          category_id: catA.id,
          category_name_snapshot: "Cat A",
          amount_minor: 60_000,
          description: "Portion A",
        },
        {
          id: "s-b",
          transaction_id: "t-split",
          owner_id: owner,
          category_id: catB.id,
          category_name_snapshot: "Cat B",
          amount_minor: 40_000,
          description: "Portion B",
        },
      ],
    });

    const unsplitExpenseA = tx({
      id: "t-unsplit-a",
      type: "expense",
      amount_minor: 80_000,
      local_date: "2026-12-13",
      category_id: catA.id,
    });

    const incomeA = tx({
      id: "t-inc-a",
      type: "income",
      amount_minor: 200_000,
      local_date: "2026-12-11",
      category_id: catA.id,
    });

    // 1. Split expense filtered by Cat A (with zero income in filter) -> 60_000
    const repSplitA = computeCanonicalReport({
      accounts: [bca],
      categories: [catA, catB, catC],
      transactions: [splitExpense],
      budgets: [budgetA],
      savingsGoals: [],
      filter: {
        start: "2026-12-01",
        end: "2026-12-31",
        accountId: "",
        categoryId: catA.id,
        type: "",
      },
      currency: "IDR",
    });
    expect(repSplitA.expensesMinor).toBe(60_000);
    expect(repSplitA.netMinor).toBe(-60_000);
    expect(repSplitA.rate).toBeNull();
    expect(repSplitA.categories).toEqual([
      { categoryId: catA.id, categoryName: "Cat A", amountMinor: 60_000, transactionCount: 1 },
    ]);
    expect(repSplitA.budgets[0].spentMinor).toBe(60_000);
    expect(repSplitA.budgets[0].percent).toBe(60);

    // 1b. With matching income 200_000 + split expense 60_000 -> net 140_000, rate 70%
    const repSplitAWithInc = computeCanonicalReport({
      accounts: [bca],
      categories: [catA, catB, catC],
      transactions: [incomeA, splitExpense],
      budgets: [budgetA],
      savingsGoals: [],
      filter: {
        start: "2026-12-01",
        end: "2026-12-31",
        accountId: "",
        categoryId: catA.id,
        type: "",
      },
      currency: "IDR",
    });
    expect(repSplitAWithInc.incomeMinor).toBe(200_000);
    expect(repSplitAWithInc.expensesMinor).toBe(60_000);
    expect(repSplitAWithInc.netMinor).toBe(140_000);
    expect(repSplitAWithInc.rate).toBeCloseTo(70, 5);

    // 2. Same split expense filtered by Cat B -> 40_000
    const repSplitB = computeCanonicalReport({
      accounts: [bca],
      categories: [catA, catB, catC],
      transactions: [splitExpense],
      budgets: [],
      savingsGoals: [],
      filter: {
        start: "2026-12-01",
        end: "2026-12-31",
        accountId: "",
        categoryId: catB.id,
        type: "",
      },
      currency: "IDR",
    });
    expect(repSplitB.expensesMinor).toBe(40_000);
    expect(repSplitB.netMinor).toBe(-40_000);
    expect(repSplitB.categories).toEqual([
      { categoryId: catB.id, categoryName: "Cat B", amountMinor: 40_000, transactionCount: 1 },
    ]);

    // 3. Same split expense filtered by unrelated Cat C -> excluded / 0
    const repSplitC = computeCanonicalReport({
      accounts: [bca],
      categories: [catA, catB, catC],
      transactions: [splitExpense],
      budgets: [],
      savingsGoals: [],
      filter: {
        start: "2026-12-01",
        end: "2026-12-31",
        accountId: "",
        categoryId: catC.id,
        type: "",
      },
      currency: "IDR",
    });
    expect(repSplitC.expensesMinor).toBe(0);
    expect(repSplitC.rows).toHaveLength(0);
    expect(repSplitC.categories).toHaveLength(0);

    // 4. Unsplit expense in Cat A -> full 80_000 for Cat A, excluded for Cat B
    const repUnsplitA = computeCanonicalReport({
      accounts: [bca],
      categories: [catA, catB],
      transactions: [unsplitExpenseA],
      budgets: [],
      savingsGoals: [],
      filter: {
        start: "2026-12-01",
        end: "2026-12-31",
        accountId: "",
        categoryId: catA.id,
        type: "",
      },
      currency: "IDR",
    });
    expect(repUnsplitA.expensesMinor).toBe(80_000);
    const repUnsplitB = computeCanonicalReport({
      accounts: [bca],
      categories: [catA, catB],
      transactions: [unsplitExpenseA],
      budgets: [],
      savingsGoals: [],
      filter: {
        start: "2026-12-01",
        end: "2026-12-31",
        accountId: "",
        categoryId: catB.id,
        type: "",
      },
      currency: "IDR",
    });
    expect(repUnsplitB.expensesMinor).toBe(0);
    expect(repUnsplitB.rows).toHaveLength(0);

    // 5. No category filter -> full 100_000 exactly once (no double counting)
    const repUnfiltered = computeCanonicalReport({
      accounts: [bca],
      categories: [catA, catB],
      transactions: [splitExpense],
      budgets: [],
      savingsGoals: [],
      filter: {
        start: "2026-12-01",
        end: "2026-12-31",
        accountId: "",
        categoryId: "",
        type: "",
      },
      currency: "IDR",
    });
    expect(repUnfiltered.expensesMinor).toBe(100_000);
    expect(repUnfiltered.categories.reduce((s, c) => s + c.amountMinor, 0)).toBe(100_000);
  });

  it("Slice B: allocates only matching split amounts in computeBucketPoints trend buckets", () => {
    const catA = cat({ id: "c-a", name: "Cat A" });
    const catB = cat({ id: "c-b", name: "Cat B" });
    const splitExpense = tx({
      id: "t-split-b",
      type: "expense",
      amount_minor: 100_000,
      local_date: "2026-12-12",
      category_id: catA.id,
      splits: [
        {
          id: "sb-a",
          transaction_id: "t-split-b",
          owner_id: owner,
          category_id: catA.id,
          category_name_snapshot: "Cat A",
          amount_minor: 60_000,
          description: "A",
        },
        {
          id: "sb-b",
          transaction_id: "t-split-b",
          owner_id: owner,
          category_id: catB.id,
          category_name_snapshot: "Cat B",
          amount_minor: 40_000,
          description: "B",
        },
      ],
    });
    const outOfRangeSplit = tx({
      id: "t-split-oor",
      type: "expense",
      amount_minor: 50_000,
      local_date: "2026-11-30",
      category_id: catA.id,
      splits: [
        {
          id: "sb-oor",
          transaction_id: "t-split-oor",
          owner_id: owner,
          category_id: catA.id,
          category_name_snapshot: "Cat A",
          amount_minor: 50_000,
          description: "Prior",
        },
      ],
    });

    const filterCatA = {
      start: "2026-12-01",
      end: "2026-12-31",
      accountId: "",
      categoryId: catA.id,
      type: "" as const,
    };

    const rep = computeCanonicalReport({
      accounts: [bca],
      categories: [catA, catB],
      transactions: [splitExpense, outOfRangeSplit],
      budgets: [],
      savingsGoals: [],
      filter: filterCatA,
      currency: "IDR",
    });

    const bucketsFromFilter = computeBucketPoints(rep.rows, filterCatA, "day");
    expect(bucketsFromFilter).toHaveLength(1);
    expect(bucketsFromFilter[0].start).toBe("2026-12-12");
    expect(bucketsFromFilter[0].expensesMinor).toBe(60_000);
    expect(bucketsFromFilter[0].netMinor).toBe(-60_000);

    const bucketsExplicit = computeBucketPoints(
      rep.rows,
      { start: "2026-12-01", end: "2026-12-31" },
      "day",
      catA.id
    );
    expect(bucketsExplicit).toHaveLength(1);
    expect(bucketsExplicit[0].expensesMinor).toBe(60_000);
    expect(bucketsExplicit[0].netMinor).toBe(-60_000);
  });

  it("Slice C: reconciles accountMovements using only matching split amounts, including prior period, void+reversal, and transfer exclusion", () => {
    const catA = cat({ id: "c-a", name: "Cat A" });
    const catB = cat({ id: "c-b", name: "Cat B" });

    const priorSplit = tx({
      id: "t-prior-split",
      type: "expense",
      amount_minor: 50_000,
      local_date: "2026-11-25",
      category_id: catA.id,
      splits: [
        {
          id: "sp-a",
          transaction_id: "t-prior-split",
          owner_id: owner,
          category_id: catA.id,
          category_name_snapshot: "Cat A",
          amount_minor: 20_000,
          description: "Prior A",
        },
        {
          id: "sp-b",
          transaction_id: "t-prior-split",
          owner_id: owner,
          category_id: catB.id,
          category_name_snapshot: "Cat B",
          amount_minor: 30_000,
          description: "Prior B",
        },
      ],
    });

    const decSplit = tx({
      id: "t-dec-split",
      type: "expense",
      amount_minor: 100_000,
      local_date: "2026-12-12",
      category_id: catA.id,
      splits: [
        {
          id: "sd-a",
          transaction_id: "t-dec-split",
          owner_id: owner,
          category_id: catA.id,
          category_name_snapshot: "Cat A",
          amount_minor: 60_000,
          description: "Dec A",
        },
        {
          id: "sd-b",
          transaction_id: "t-dec-split",
          owner_id: owner,
          category_id: catB.id,
          category_name_snapshot: "Cat B",
          amount_minor: 40_000,
          description: "Dec B",
        },
      ],
    });

    const voidedSplit = tx({
      id: "t-v-split",
      type: "expense",
      amount_minor: 70_000,
      local_date: "2026-12-14",
      category_id: catA.id,
      voided_at: "2026-12-15T00:00:00Z",
      reversal_transaction_id: "t-v-split-rev",
      splits: [
        {
          id: "sv-a",
          transaction_id: "t-v-split",
          owner_id: owner,
          category_id: catA.id,
          category_name_snapshot: "Cat A",
          amount_minor: 50_000,
          description: "Void A",
        },
        {
          id: "sv-b",
          transaction_id: "t-v-split",
          owner_id: owner,
          category_id: catB.id,
          category_name_snapshot: "Cat B",
          amount_minor: 20_000,
          description: "Void B",
        },
      ],
    });

    const voidedSplitRev = tx({
      id: "t-v-split-rev",
      type: "expense",
      amount_minor: 70_000,
      local_date: "2026-12-14",
      category_id: catA.id,
      reverses_transaction_id: "t-v-split",
      splits: [
        {
          id: "svr-a",
          transaction_id: "t-v-split-rev",
          owner_id: owner,
          category_id: catA.id,
          category_name_snapshot: "Cat A",
          amount_minor: 50_000,
          description: "Rev A",
        },
        {
          id: "svr-b",
          transaction_id: "t-v-split-rev",
          owner_id: owner,
          category_id: catB.id,
          category_name_snapshot: "Cat B",
          amount_minor: 20_000,
          description: "Rev B",
        },
      ],
    });

    const transferTx = tx({
      id: "t-trf-c",
      type: "transfer",
      amount_minor: 250_000,
      local_date: "2026-12-10",
      account_id: "a-bca",
      destination_account_id: "a-gopay",
    });

    const rep = computeCanonicalReport({
      accounts: [bca, gopay],
      categories: [catA, catB],
      transactions: [priorSplit, decSplit, voidedSplit, voidedSplitRev, transferTx],
      budgets: [],
      savingsGoals: [],
      filter: {
        start: "2026-12-01",
        end: "2026-12-31",
        accountId: "",
        categoryId: catA.id,
        type: "",
      },
      currency: "IDR",
    });

    const bcaMove = rep.accounts.find((a) => a.id === bca.id)!;
    expect(bcaMove.openingMinor).toBe(-20_000);
    expect(bcaMove.expensesMinor).toBe(60_000);
    expect(bcaMove.transferInMinor).toBe(0);
    expect(bcaMove.transferOutMinor).toBe(0);
    expect(bcaMove.closingMinor).toBe(-80_000);

    const gopayMove = rep.accounts.find((a) => a.id === gopay.id)!;
    expect(gopayMove.openingMinor).toBe(0);
    expect(gopayMove.expensesMinor).toBe(0);
    expect(gopayMove.transferInMinor).toBe(0);
    expect(gopayMove.closingMinor).toBe(0);
  });

  it("Slice D: reconciles Summary CSV and all report outputs identically for category-filtered split expenses", () => {
    const catA = cat({ id: "c-a", name: "Cat A" });
    const catB = cat({ id: "c-b", name: "Cat B" });
    const budgetA: Budget = {
      id: "b-a-d",
      owner_id: owner,
      category_id: catA.id,
      month_key: "2026-12",
      amount_minor: 100_000,
      currency: "IDR",
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
    };

    const splitExpense = tx({
      id: "t-split-d",
      type: "expense",
      amount_minor: 100_000,
      local_date: "2026-12-12",
      category_id: catA.id,
      splits: [
        {
          id: "sd-a-1",
          transaction_id: "t-split-d",
          owner_id: owner,
          category_id: catA.id,
          category_name_snapshot: "Cat A",
          amount_minor: 60_000,
          description: "A",
        },
        {
          id: "sd-b-1",
          transaction_id: "t-split-d",
          owner_id: owner,
          category_id: catB.id,
          category_name_snapshot: "Cat B",
          amount_minor: 40_000,
          description: "B",
        },
      ],
    });

    const filterCatA = {
      start: "2026-12-01",
      end: "2026-12-31",
      accountId: "",
      categoryId: catA.id,
      type: "" as const,
    };

    const repA = computeCanonicalReport({
      accounts: [bca],
      categories: [catA, catB],
      transactions: [splitExpense],
      budgets: [budgetA],
      savingsGoals: [],
      filter: filterCatA,
      currency: "IDR",
    });
    const bucketsA = computeBucketPoints(repA.rows, filterCatA, "day", catA.id);
    const csvA = buildReportSummaryCsv({ filter: filterCatA, report: repA, t: (s) => s });

    expect(csvA).toContain(`"expenses","60000",""`);
    expect(csvA).toContain(`"net","'-60000",""`);
    expect(csvA).toContain(`"Cat A","60000",""`);
    expect(csvA).toContain(`"BCA","0","0","60000","0","0","0","'-60000"`);
    expect(csvA).toContain(`"Cat A","100000","60000"`);

    const sumCategories = repA.categories.reduce((s, c) => s + c.amountMinor, 0);
    const sumBuckets = bucketsA.reduce((s, b) => s + b.expensesMinor, 0);
    const sumAccounts = repA.accounts.reduce((s, a) => s + a.expensesMinor, 0);
    const csvExpLine = csvA.split("\r\n").find((l) => l.startsWith(`"expenses",`))!;
    const csvExpVal = Number(csvExpLine.split(",")[1].replace(/"/g, ""));

    expect(repA.expensesMinor).toBe(60_000);
    expect(sumCategories).toBe(60_000);
    expect(sumBuckets).toBe(60_000);
    expect(sumAccounts).toBe(60_000);
    expect(csvExpVal).toBe(60_000);

    // Filter Cat B -> 40_000
    const filterCatB = { ...filterCatA, categoryId: catB.id };
    const repB = computeCanonicalReport({
      accounts: [bca],
      categories: [catA, catB],
      transactions: [splitExpense],
      budgets: [],
      savingsGoals: [],
      filter: filterCatB,
      currency: "IDR",
    });
    const csvB = buildReportSummaryCsv({ filter: filterCatB, report: repB, t: (s) => s });
    expect(csvB).toContain(`"expenses","40000",""`);

    // Unfiltered -> 100_000
    const filterAll = { ...filterCatA, categoryId: "" };
    const repAll = computeCanonicalReport({
      accounts: [bca],
      categories: [catA, catB],
      transactions: [splitExpense],
      budgets: [],
      savingsGoals: [],
      filter: filterAll,
      currency: "IDR",
    });
    const csvAll = buildReportSummaryCsv({ filter: filterAll, report: repAll, t: (s) => s });
    expect(csvAll).toContain(`"expenses","100000",""`);
  });
});

describe("Currency formatters, parsers, CSV safety, i18n, and category fallback", () => {
  it("parses and formats IDR integers and USD cents cleanly without FX", () => {
    expect(parseAmountInputToMinor("45 ribu", "IDR")).toBe(45_000);
    expect(parseAmountInputToMinor("12.34", "USD")).toBe(1234);
    expect(parseAmountInputToMinor("$1,250.5", "USD")).toBe(125_050);
    expect(parseAmountInputToMinor("12.345", "USD")).toBeNull();

    expect(formatCurrencyMinor(1234, "USD", "en")).toBe("$12.34");
    expect(formatCurrencyMinor(45000, "IDR", "id")).toBe("Rp 45.000");
    expect(formatCurrencyMinor(-1234, "USD", "en")).toBe("-$12.34");
  });

  it("escapes dangerous spreadsheet prefixes including leading whitespace", () => {
    expect(escapeCsvCell("=SUM(A1:A2)")).toBe(`"'=SUM(A1:A2)"`);
    expect(escapeCsvCell(" +123")).toBe(`"' +123"`);
    expect(escapeCsvCell("Kopi Tuku")).toBe(`"Kopi Tuku"`);
  });

  it("translates ID to EN and resolves unknown category icons safely to Lainnya", () => {
    expect(translate("Rasio tabungan", "en")).toBe("Savings rate");
    expect(translate("Batalkan transaksi", "en")).toBe("Void transaction");
    const fallback = resolveCategoryVisual("not-an-icon", "not-a-color");
    expect(fallback.iconKey).toBe("Lainnya");
    expect(fallback.color).toBe("primary");
  });
});
