import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CircleEllipsis, Coffee } from "lucide-react";
import type { BudgetUsageItem } from "@/domain/ledger";
import type { Category } from "@/domain/types";

let mockHidden = false;
let mockLanguage: "id" | "en" = "id";

vi.mock("@/components/Providers", () => ({
  useApp: () => ({
    hidden: mockHidden,
    language: mockLanguage,
    currency: "IDR",
    t: (s: string) => s,
    formatMoney: (minor: number) => `Rp${minor.toLocaleString("id-ID")}`,
  }),
}));

import {
  getBudgetProgressPresentation,
  resolveBudgetVisual,
} from "@/components/budgets/budget-visuals";
import { BudgetCategoryPreview } from "@/components/budgets/BudgetCategoryPreview";
import { PlansPanel } from "@/components/dashboard/DashboardInsights";

const COFFEE_CAT: Category = {
  id: "11111111-1111-4111-8111-111111111111",
  owner_id: "user-1",
  name: "Kopi",
  kind: "expense",
  parent_id: null,
  icon: "Kopi",
  color: "pine",
  is_archived: false,
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

describe("Slice 1: Budget visual inheritance & progress presentation", () => {
  it("resolves valid linked Category icon and color for Budget", () => {
    const visual = resolveBudgetVisual(COFFEE_CAT, COFFEE_CAT.name);
    expect(visual.iconKey).toBe("Kopi");
    expect(visual.icon).toBe(Coffee);
    expect(visual.color).toBe("pine");
  });

  it("falls back deterministically for legacy, invalid, or missing Category visuals without throwing", () => {
    const legacy = resolveBudgetVisual(
      { icon: "NoSuchIcon", color: "#ff0000", name: "Makanan" },
      "Makanan"
    );
    expect(legacy.iconKey).toBe("Makanan");
    expect(legacy.color).toBe("ochre");

    const missing = resolveBudgetVisual(null, null);
    expect(missing.iconKey).toBe("Lainnya");
    expect(missing.icon).toBe(CircleEllipsis);
    expect(missing.color).toBe("primary");
  });

  it("reflects Category visual updates immediately without mutating the Budget object", () => {
    const budget = Object.freeze({
      id: "b-1",
      category_id: COFFEE_CAT.id,
      month_key: "2026-12",
      amount_minor: 300_000,
      currency: "IDR" as const,
    });

    const before = resolveBudgetVisual(COFFEE_CAT, COFFEE_CAT.name);
    const updatedCategory: Category = {
      ...COFFEE_CAT,
      icon: "Pesawat",
      color: "berry",
    };
    const after = resolveBudgetVisual(updatedCategory, updatedCategory.name);

    expect(before.iconKey).toBe("Kopi");
    expect(before.color).toBe("pine");
    expect(after.iconKey).toBe("Pesawat");
    expect(after.color).toBe("berry");
    expect(budget).toEqual({
      id: "b-1",
      category_id: COFFEE_CAT.id,
      month_key: "2026-12",
      amount_minor: 300_000,
      currency: "IDR",
    });
  });

  it("computes bounded, finite progress states for 0%, near-limit, 100%, >100%, hidden, and invalid denominators", () => {
    const zero = getBudgetProgressPresentation({
      spentMinor: 0,
      limitMinor: 100_000,
      hidden: false,
    });
    expect(zero.status).toBe("normal");
    expect(zero.barTone).toBe("category");
    expect(zero.isOverBudget).toBe(false);
    expect(zero.barPercent).toBe(0);
    expect(zero.displayPercentText).toBe("0%");

    const near = getBudgetProgressPresentation({
      spentMinor: 80_000,
      limitMinor: 100_000,
      hidden: false,
    });
    expect(near.status).toBe("near");
    expect(near.isNearLimit).toBe(true);
    expect(near.isOverBudget).toBe(false);
    expect(near.barTone).toBe("category");
    expect(near.barPercent).toBe(80);
    expect(near.displayPercentText).toBe("80%");

    const exact = getBudgetProgressPresentation({
      spentMinor: 100_000,
      limitMinor: 100_000,
      hidden: false,
    });
    expect(exact.status).toBe("near");
    expect(exact.isOverBudget).toBe(false);
    expect(exact.barPercent).toBe(100);
    expect(exact.displayPercentText).toBe("100%");

    const over = getBudgetProgressPresentation({
      spentMinor: 500_000,
      limitMinor: 100_000,
      hidden: false,
    });
    expect(over.status).toBe("over");
    expect(over.isOverBudget).toBe(true);
    expect(over.barTone).toBe("expense");
    expect(over.barPercent).toBe(100);
    expect(over.displayPercent).toBe(500);
    expect(over.displayPercentText).toBe("500%");

    const masked = getBudgetProgressPresentation({
      spentMinor: 125_000,
      limitMinor: 100_000,
      hidden: true,
    });
    expect(masked.isOverBudget).toBe(true);
    expect(masked.barPercent).toBe(0);
    expect(masked.displayPercentText).toBe("—");

    for (const [spent, limit] of [
      [1000, 0],
      [Number.NaN, 1000],
      [1000, Number.POSITIVE_INFINITY],
    ]) {
      const safe = getBudgetProgressPresentation({
        spentMinor: spent,
        limitMinor: limit,
        hidden: false,
      });
      expect(Number.isFinite(safe.ratio)).toBe(true);
      expect(Number.isFinite(safe.barPercent)).toBe(true);
      expect(safe.barPercent).toBeGreaterThanOrEqual(0);
      expect(safe.barPercent).toBeLessThanOrEqual(100);
    }
  });

  it("renders BudgetCategoryPreview with canonical visual attributes, month context, and aria-hidden icon", () => {
    mockHidden = false;
    mockLanguage = "id";
    const html = renderToStaticMarkup(
      React.createElement(BudgetCategoryPreview, {
        category: COFFEE_CAT,
        monthLabel: "Desember 2026",
        helperText: "Ikon & warna mengikuti kategori",
        testId: "budget-category-preview",
        live: true,
      })
    );

    expect(html).toContain('data-testid="budget-category-preview"');
    expect(html).toContain(`data-budget-category-id="${COFFEE_CAT.id}"`);
    expect(html).toContain('data-color="pine"');
    expect(html).toContain('data-icon="Kopi"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("Kopi");
    expect(html).toContain("Desember 2026");
    expect(html).toContain("Ikon &amp; warna mengikuti kategori");
  });

  it("renders PlansPanel budgets with Category visual, danger-dominant over-budget state, and hidden masking", () => {
    const normalBudget: BudgetUsageItem = {
      budget_id: "bud-normal",
      category_id: COFFEE_CAT.id,
      category_name: "Kopi",
      budget_minor: 500_000,
      spent_minor: 200_000,
      remaining_minor: 300_000,
      ratio: 0.4,
    };
    const overBudget: BudgetUsageItem = {
      budget_id: "bud-over",
      category_id: COFFEE_CAT.id,
      category_name: "Kopi",
      budget_minor: 100_000,
      spent_minor: 150_000,
      remaining_minor: -50_000,
      ratio: 1.5,
    };
    const catsById = new Map<string, Category>([[COFFEE_CAT.id, COFFEE_CAT]]);

    mockHidden = false;
    const html = renderToStaticMarkup(
      React.createElement(PlansPanel, {
        budgets: [normalBudget, overBudget],
        goals: [],
        bookCurrency: "IDR",
        categoriesById: catsById,
      })
    );

    expect(html).toContain('data-budget-id="bud-normal"');
    expect(html).toContain('data-budget-status="normal"');
    expect(html).toContain('data-budget-id="bud-over"');
    expect(html).toContain('data-budget-status="over"');
    expect(html).toContain(`data-budget-category-id="${COFFEE_CAT.id}"`);
    expect(html).toContain('data-color="pine"');
    expect(html).toContain('data-icon="Kopi"');
    expect(html).toContain("bg-expense");
    expect(html).toContain("Melebihi anggaran");
    expect(html).toContain("var(--pine)");
    expect(html).toContain('role="progressbar"');

    mockHidden = true;
    const maskedHtml = renderToStaticMarkup(
      React.createElement(PlansPanel, {
        budgets: [overBudget],
        goals: [],
        bookCurrency: "IDR",
        categoriesById: catsById,
      })
    );
    expect(maskedHtml).not.toContain("150%");
    expect(maskedHtml).not.toContain("150.000");
    expect(maskedHtml).not.toContain("50.000");
    mockHidden = false;
  });
});
