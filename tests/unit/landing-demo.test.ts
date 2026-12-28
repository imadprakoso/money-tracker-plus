import { describe, expect, it } from "vitest";
import {
  INITIAL_DEMO_BALANCE_MINOR,
  applyDemoTransaction,
  createInitialDemoState,
  formatDemoIdr,
  validateDemoInput,
} from "@/lib/landing/demo-data";
import {
  OFFICIAL_APPLE_SHORTCUT_URL,
  OFFICIAL_APPLE_SHORTCUT_VERSION,
} from "@/lib/shortcuts/official-shortcut";

describe("Landing interactive demo domain logic", () => {
  it("initializes with Rp5.000.000 balance, zero totals, and empty history", () => {
    const state = createInitialDemoState();
    expect(state.balanceMinor).toBe(INITIAL_DEMO_BALANCE_MINOR);
    expect(state.incomeMinor).toBe(0);
    expect(state.expenseMinor).toBe(0);
    expect(state.transactions).toEqual([]);
  });

  it("validates formatted positive IDR amounts and rejects invalid inputs", () => {
    expect(validateDemoInput("28000", "Kopi pagi")).toEqual({
      ok: true,
      amountMinor: 28_000,
      description: "Kopi pagi",
    });
    expect(validateDemoInput("Rp 5.000.000", "Gaji bulanan")).toEqual({
      ok: true,
      amountMinor: 5_000_000,
      description: "Gaji bulanan",
    });
    expect(validateDemoInput("28000", "   ")).toEqual({
      ok: false,
      code: "empty_description",
    });
    expect(validateDemoInput("0", "Zero")).toEqual({
      ok: false,
      code: "non_positive_amount",
    });
    expect(validateDemoInput("-5000", "Negative")).toEqual({
      ok: false,
      code: "non_positive_amount",
    });
    expect(validateDemoInput("abc", "Invalid")).toEqual({
      ok: false,
      code: "invalid_amount",
    });
    expect(validateDemoInput("999999999999999", "Too large")).toEqual({
      ok: false,
      code: "amount_too_large",
    });
  });

  it("applies expense and income transactions immutably and prepends newest-first", () => {
    const initial = createInitialDemoState();
    const afterExpense = applyDemoTransaction(initial, {
      id: "t1",
      type: "expense",
      description: "Kopi pagi",
      amountMinor: 28_000,
    });

    expect(initial.balanceMinor).toBe(5_000_000);
    expect(initial.transactions).toHaveLength(0);
    expect(afterExpense.balanceMinor).toBe(4_972_000);
    expect(afterExpense.expenseMinor).toBe(28_000);
    expect(afterExpense.incomeMinor).toBe(0);

    const afterIncome = applyDemoTransaction(afterExpense, {
      id: "t2",
      type: "income",
      description: "Gaji bulanan",
      amountMinor: 5_000_000,
    });

    expect(afterIncome.balanceMinor).toBe(9_972_000);
    expect(afterIncome.incomeMinor).toBe(5_000_000);
    expect(afterIncome.expenseMinor).toBe(28_000);
    expect(afterIncome.transactions.map((t) => t.id)).toEqual(["t2", "t1"]);
  });

  it("formats IDR demo values cleanly", () => {
    expect(formatDemoIdr(5_000_000)).toBe("Rp5.000.000");
    expect(formatDemoIdr(5_000_000, { signed: true })).toBe("+Rp5.000.000");
    expect(formatDemoIdr(-28_000, { signed: true })).toBe("-Rp28.000");
  });

  it("preserves official Apple Shortcut release URL and version", () => {
    expect(OFFICIAL_APPLE_SHORTCUT_URL).toBe(
      "https://www.icloud.com/shortcuts/6caaa0b2d2e64ddf81bbf4c11ac1c93d"
    );
    expect(OFFICIAL_APPLE_SHORTCUT_VERSION).toBe("v1.1");
  });
});
