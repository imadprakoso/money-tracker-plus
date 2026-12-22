import { describe, expect, it } from "vitest";
import { computeMonthlyReport } from "@/domain/ledger";
import type { Account, SavingsGoal, Transaction } from "@/domain/types";

const ownerId = "owner-1";
const nowIso = "2026-12-22T03:00:00.000Z";

function makeAccount(id: string, name: string, openingBalanceMinor: number): Account {
  return {
    id,
    owner_id: ownerId,
    name,
    type: "bank",
    currency: "IDR",
    opening_balance_minor: openingBalanceMinor,
    institution: name,
    icon: "landmark",
    color: "slate",
    is_archived: false,
    created_at: nowIso,
    updated_at: nowIso,
  };
}

function makeGoal(partial: Partial<SavingsGoal> & { id: string; name: string }): SavingsGoal {
  return {
    owner_id: ownerId,
    linked_account_id: null,
    target_amount_minor: 15_000_000,
    current_saved_minor: 0,
    target_date: null,
    currency: "IDR",
    status: "active",
    is_archived: false,
    created_at: nowIso,
    updated_at: nowIso,
    ...partial,
  };
}

function goalsPageFormula(g: Pick<SavingsGoal, "current_saved_minor" | "target_amount_minor">) {
  return {
    saved_minor: g.current_saved_minor,
    progress_ratio: g.target_amount_minor > 0 ? g.current_saved_minor / g.target_amount_minor : 0,
    reached: g.current_saved_minor >= g.target_amount_minor,
  };
}

describe("savings goal manual progress consistency", () => {
  const bca = makeAccount("acc-bca", "Bank Central Asia", 1_018_000);
  const txs: Transaction[] = [];

  it("1. reports saved=0 and progress_ratio=0 when current_saved_minor=0 even with a non-zero linked account balance", () => {
    const danaDarurat = makeGoal({
      id: "goal-dana-darurat",
      name: "Dana Darurat",
      linked_account_id: bca.id,
      target_amount_minor: 15_000_000,
      current_saved_minor: 0,
    });

    const report = computeMonthlyReport({
      monthKey: "2026-12",
      accounts: [bca],
      categories: [],
      transactions: txs,
      budgets: [],
      savingsGoals: [danaDarurat],
    });

    expect(report.savings_progress).toHaveLength(1);
    const item = report.savings_progress[0];
    expect(item.effective_saved_minor).toBe(0);
    expect(item.progress_ratio).toBe(0);
    expect(item.linked_account_id).toBe(bca.id);
    expect(report.account_balances[0].current_balance_minor).toBe(1_018_000);
  });

  it("2. does not double-count a linked account balance across multiple goals sharing the same account", () => {
    const danaDarurat = makeGoal({
      id: "goal-dana-darurat",
      name: "Dana Darurat",
      linked_account_id: bca.id,
      target_amount_minor: 15_000_000,
      current_saved_minor: 0,
    });
    const mobil = makeGoal({
      id: "goal-mobil",
      name: "Mobil",
      linked_account_id: bca.id,
      target_amount_minor: 2_000_000,
      current_saved_minor: 0,
    });

    const report = computeMonthlyReport({
      monthKey: "2026-12",
      accounts: [bca],
      categories: [],
      transactions: txs,
      budgets: [],
      savingsGoals: [danaDarurat, mobil],
    });

    expect(report.savings_progress.map((g) => ({
      name: g.name,
      effective_saved_minor: g.effective_saved_minor,
      progress_ratio: g.progress_ratio,
    }))).toEqual([
      { name: "Dana Darurat", effective_saved_minor: 0, progress_ratio: 0 },
      { name: "Mobil", effective_saved_minor: 0, progress_ratio: 0 },
    ]);
  });

  it("3. reports exact manual saved amount when smaller than linked account balance", () => {
    const goal = makeGoal({
      id: "goal-manual-partial",
      name: "Dana Darurat",
      linked_account_id: bca.id,
      target_amount_minor: 15_000_000,
      current_saved_minor: 500_000,
    });

    const report = computeMonthlyReport({
      monthKey: "2026-12",
      accounts: [bca],
      categories: [],
      transactions: txs,
      budgets: [],
      savingsGoals: [goal],
    });

    const item = report.savings_progress[0];
    expect(item.effective_saved_minor).toBe(500_000);
    expect(item.progress_ratio).toBe(500_000 / 15_000_000);
  });

  it("4. keeps existing manual behavior for goals without a linked account", () => {
    const goal = makeGoal({
      id: "goal-unlinked",
      name: "Liburan",
      linked_account_id: null,
      target_amount_minor: 1_500_000,
      current_saved_minor: 750_000,
    });

    const report = computeMonthlyReport({
      monthKey: "2026-12",
      accounts: [bca],
      categories: [],
      transactions: txs,
      budgets: [],
      savingsGoals: [goal],
    });

    const item = report.savings_progress[0];
    expect(item.effective_saved_minor).toBe(750_000);
    expect(item.progress_ratio).toBe(0.5);
  });

  it("5-6. matches Goals-page formula and derives reached state strictly from current_saved_minor", () => {
    const highBalanceAcc = makeAccount("acc-high", "High Balance", 25_000_000);
    const goals: SavingsGoal[] = [
      makeGoal({
        id: "g-unreached-high-acc",
        name: "Dana Darurat",
        linked_account_id: highBalanceAcc.id,
        target_amount_minor: 15_000_000,
        current_saved_minor: 0,
      }),
      makeGoal({
        id: "g-reached-manual",
        name: "Mobil",
        linked_account_id: highBalanceAcc.id,
        target_amount_minor: 2_000_000,
        current_saved_minor: 2_000_000,
      }),
      makeGoal({
        id: "g-zero-target",
        name: "Zero Target",
        linked_account_id: highBalanceAcc.id,
        target_amount_minor: 0,
        current_saved_minor: 0,
      }),
    ];

    const report = computeMonthlyReport({
      monthKey: "2026-12",
      accounts: [highBalanceAcc],
      categories: [],
      transactions: [],
      budgets: [],
      savingsGoals: goals,
    });

    for (const item of report.savings_progress) {
      const expected = goalsPageFormula(item);
      expect(item.effective_saved_minor).toBe(expected.saved_minor);
      expect(item.progress_ratio).toBe(expected.progress_ratio);
      expect(item.effective_saved_minor >= item.target_amount_minor).toBe(expected.reached);
    }

    expect(report.savings_progress[0].effective_saved_minor >= report.savings_progress[0].target_amount_minor).toBe(false);
    expect(report.savings_progress[1].effective_saved_minor >= report.savings_progress[1].target_amount_minor).toBe(true);
    expect(report.savings_progress[2].progress_ratio).toBe(0);
  });
});
