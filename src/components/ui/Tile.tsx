"use client";

import React from "react";
import type { LucideIcon } from "lucide-react";
import type { PaletteColor } from "@/components/categories/category-icons";

export function Tile({
  icon: Icon,
  color = "primary",
  circle = false,
  plain = false,
  testId,
}: {
  icon: LucideIcon;
  color?: PaletteColor | string;
  circle?: boolean;
  plain?: boolean;
  testId?: string;
}) {
  return (
    <span
      data-testid={testId}
      data-color={plain ? "plain" : color}
      className={`grid size-11 shrink-0 place-items-center sm:size-12 ${
        plain ? "text-secondary" : circle ? "rounded-full" : "rounded-2xl"
      }`}
      style={
        plain
          ? undefined
          : {
              color: `var(--${color})`,
              backgroundColor: "color-mix(in srgb, currentColor 12%, var(--card))",
            }
      }
    >
      <Icon size={22} aria-hidden="true" />
    </span>
  );
}
