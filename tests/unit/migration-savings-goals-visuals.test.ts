import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  CANONICAL_ICON_IDS,
  CANONICAL_PALETTE_COLORS,
} from "@/lib/visual-catalog";

const MIGRATION_PATH = path.resolve(
  process.cwd(),
  "supabase/migrations/202612180001_savings_goals_icon_color.sql"
);

function extractInList(sql: string, constraintName: string): string[] {
  const escaped = constraintName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(
    `ADD CONSTRAINT ${escaped}[\\s\\S]*?IN\\s*\\(([\\s\\S]*?)\\)`,
    "i"
  );
  const match = sql.match(pattern);
  if (!match) {
    throw new Error(`Could not find IN (...) list for ${constraintName}`);
  }
  return Array.from(match[1].matchAll(/'([^']+)'/g), (m) => m[1]);
}

describe("migration 202612180001_savings_goals_icon_color contract", () => {
  it("adds nullable icon and color columns with rerun-safe canonical CHECK constraints", () => {
    const sql = readFileSync(MIGRATION_PATH, "utf8");

    expect(sql).toMatch(/alter table\s+public\.savings_goals/i);
    expect(sql).toMatch(/add column if not exists\s+icon\s+text\b/i);
    expect(sql).toMatch(/add column if not exists\s+color\s+text\b/i);
    expect(sql).not.toMatch(/add column if not exists\s+icon\s+text\s+not null/i);
    expect(sql).not.toMatch(/add column if not exists\s+color\s+text\s+not null/i);

    expect(sql).toMatch(
      /drop constraint if exists\s+savings_goals_icon_check[\s\S]*?add constraint\s+savings_goals_icon_check\s+check\s*\(\s*icon is null or icon in/i
    );
    expect(sql).toMatch(
      /drop constraint if exists\s+savings_goals_color_check[\s\S]*?add constraint\s+savings_goals_color_check\s+check\s*\(\s*color is null or color in/i
    );

    const sqlIcons = extractInList(sql, "savings_goals_icon_check");
    const sqlColors = extractInList(sql, "savings_goals_color_check");

    expect(sqlIcons).toHaveLength(CANONICAL_ICON_IDS.length);
    expect(new Set(sqlIcons)).toEqual(new Set(CANONICAL_ICON_IDS));

    expect(sqlColors).toHaveLength(CANONICAL_PALETTE_COLORS.length);
    expect(new Set(sqlColors)).toEqual(new Set(CANONICAL_PALETTE_COLORS));
  });

  it("contains no destructive operations, RLS weakening, or broad grants", () => {
    const sql = readFileSync(MIGRATION_PATH, "utf8");

    expect(sql).not.toMatch(/\bdrop table\b/i);
    expect(sql).not.toMatch(/\btruncate\b/i);
    expect(sql).not.toMatch(/\bdelete\s+from\b/i);
    expect(sql).not.toMatch(/\bdrop\s+column\b/i);
    expect(sql).not.toMatch(/\bdisable\s+row\s+level\s+security\b/i);
    expect(sql).not.toMatch(/\bgrant\b[\s\S]*?\bto\s+(anon|public)\b/i);
  });
});
