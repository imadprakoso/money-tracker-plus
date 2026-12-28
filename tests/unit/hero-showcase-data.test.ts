import { describe, expect, it } from "vitest";
import {
  SHOWCASE_ACCOUNTS,
  SHOWCASE_MONTHLY_EXPENSE_MINOR,
  SHOWCASE_MONTHLY_INCOME_MINOR,
  SHOWCASE_NET_CASHFLOW_MINOR,
  SHOWCASE_PENDING_DRAFTS,
  SHOWCASE_RECENT_TRANSACTIONS,
  SHOWCASE_REPORT_SERIES,
  SHOWCASE_TOP_CATEGORIES,
  SHOWCASE_TOTAL_BALANCE_MINOR,
  getShowcaseAccountSum,
  getShowcaseCategoryTotal,
  getShowcaseNetCashFlow,
  getShowcasePendingDraftTotal,
} from "@/components/landing/showcase/showcase-data";

describe("Phase 3 Hero & Multi-Device Showcase dataset", () => {
  it("reconciles account balances exactly to the displayed Total Balance", () => {
    expect(SHOWCASE_ACCOUNTS).toHaveLength(3);
    expect(getShowcaseAccountSum()).toBe(SHOWCASE_TOTAL_BALANCE_MINOR);
    expect(SHOWCASE_TOTAL_BALANCE_MINOR).toBe(18_450_000);
  });

  it("reconciles monthly income minus expense to net cash flow", () => {
    expect(SHOWCASE_MONTHLY_INCOME_MINOR).toBe(9_500_000);
    expect(SHOWCASE_MONTHLY_EXPENSE_MINOR).toBe(5_150_000);
    expect(getShowcaseNetCashFlow()).toBe(SHOWCASE_NET_CASHFLOW_MINOR);
    expect(SHOWCASE_NET_CASHFLOW_MINOR).toBe(4_350_000);
  });

  it("keeps pending drafts strictly excluded from posted Total Balance", () => {
    const draftTotal = getShowcasePendingDraftTotal();
    expect(draftTotal).toBe(75_000);
    expect(getShowcaseAccountSum()).toBe(SHOWCASE_TOTAL_BALANCE_MINOR);
    expect(SHOWCASE_PENDING_DRAFTS.map((d) => d.title.id)).toEqual([
      "Coffee House",
      "Parkir kantor",
    ]);
  });

  it("treats internal account transfer as neutral (neither income nor expense)", () => {
    const transfer = SHOWCASE_RECENT_TRANSACTIONS.find((tx) => tx.id === "tx-transfer");
    expect(transfer).toBeDefined();
    expect(transfer?.type).toBe("transfer");
    expect(transfer?.amountMinor).toBe(1_500_000);
  });

  it("aligns December report series and top category totals with monthly summary", () => {
    const dec = SHOWCASE_REPORT_SERIES[SHOWCASE_REPORT_SERIES.length - 1];
    expect(dec.month.en).toBe("Dec");
    expect(dec.incomeMinor).toBe(SHOWCASE_MONTHLY_INCOME_MINOR);
    expect(dec.expenseMinor).toBe(SHOWCASE_MONTHLY_EXPENSE_MINOR);
    expect(getShowcaseCategoryTotal()).toBe(SHOWCASE_MONTHLY_EXPENSE_MINOR);
    expect(SHOWCASE_TOP_CATEGORIES.reduce((sum, c) => sum + c.share, 0)).toBe(100);
  });
});
