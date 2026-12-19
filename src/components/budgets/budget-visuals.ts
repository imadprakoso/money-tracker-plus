import type { Category } from "@/domain/types";
import {
  resolveCategoryVisual,
  type CanonicalIconId,
  type PaletteColor,
} from "@/components/categories/category-icons";
import type { LucideIcon } from "lucide-react";

export type BudgetVisualStatus = "normal" | "near" | "over";

export interface ResolvedBudgetVisual {
  iconKey: CanonicalIconId;
  icon: LucideIcon;
  color: PaletteColor;
}

export interface BudgetProgressPresentation {
  ratio: number;
  displayPercent: number;
  displayPercentText: string;
  barPercent: number;
  isOverBudget: boolean;
  isNearLimit: boolean;
  status: BudgetVisualStatus;
  barTone: "expense" | "category";
}

export function resolveBudgetVisual(
  category?: Pick<Category, "icon" | "color" | "name"> | null,
  fallbackName?: string | null
): ResolvedBudgetVisual {
  return resolveCategoryVisual(
    category?.icon,
    category?.color,
    category?.name ?? fallbackName
  );
}

export function getBudgetProgressPresentation({
  spentMinor,
  limitMinor,
  hidden = false,
}: {
  spentMinor: number;
  limitMinor: number;
  hidden?: boolean;
}): BudgetProgressPresentation {
  const validInputs =
    Number.isFinite(spentMinor) &&
    Number.isFinite(limitMinor) &&
    limitMinor > 0;
  const safeSpent = validInputs ? Math.max(0, spentMinor) : 0;
  const ratio = validInputs ? safeSpent / limitMinor : 0;
  const rawPercent = Math.round(ratio * 100);
  const displayPercent = Number.isFinite(rawPercent) ? Math.max(0, rawPercent) : 0;
  const isOverBudget = validInputs && safeSpent > limitMinor;
  const isNearLimit = !isOverBudget && displayPercent >= 80;
  const status: BudgetVisualStatus = isOverBudget
    ? "over"
    : isNearLimit
      ? "near"
      : "normal";

  return {
    ratio,
    displayPercent,
    displayPercentText: hidden ? "—" : `${displayPercent}%`,
    barPercent: hidden ? 0 : Math.max(0, Math.min(100, displayPercent)),
    isOverBudget,
    isNearLimit,
    status,
    barTone: isOverBudget ? "expense" : "category",
  };
}
