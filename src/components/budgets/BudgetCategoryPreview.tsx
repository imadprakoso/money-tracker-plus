"use client";

import React from "react";
import type { Category } from "@/domain/types";
import { useApp } from "@/components/Providers";
import { Tile } from "@/components/ui/Tile";
import { resolveBudgetVisual } from "./budget-visuals";

export function BudgetCategoryPreview({
  category,
  fallbackName,
  monthLabel,
  helperText,
  testId,
  live = false,
}: {
  category?: Pick<Category, "id" | "name" | "icon" | "color"> | null;
  fallbackName?: string | null;
  monthLabel?: string | null;
  helperText?: string | null;
  testId?: string;
  live?: boolean;
}) {
  const { t } = useApp();
  const visual = resolveBudgetVisual(category, fallbackName);
  const label = t(category?.name ?? fallbackName ?? "Lainnya");

  return (
    <div
      data-testid={testId}
      data-budget-category-id={category?.id ?? ""}
      data-color={visual.color}
      data-icon={visual.iconKey}
      aria-live={live ? "polite" : undefined}
      className="flex min-w-0 items-center gap-3 rounded-2xl border p-3"
      style={{
        borderColor: "color-mix(in srgb, var(--card-border) 55%, transparent)",
      }}
    >
      <Tile circle icon={visual.icon} color={visual.color} />
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="break-words font-medium text-foreground">{label}</p>
        {monthLabel && <p className="text-xs text-secondary">{monthLabel}</p>}
        {helperText && <p className="text-xs text-secondary">{helperText}</p>}
      </div>
    </div>
  );
}
