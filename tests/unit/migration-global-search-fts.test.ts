import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATION_PATH = path.join(
  process.cwd(),
  "supabase/migrations/202612240001_global_search_fts.sql"
);

describe("Migration 202612240001_global_search_fts.sql contract", () => {
  it("adds additive pg_trgm, generated search_vector, GIN indexes, and RLS-respecting SECURITY INVOKER RPC", () => {
    expect(fs.existsSync(MIGRATION_PATH)).toBe(true);
    const sql = fs.readFileSync(MIGRATION_PATH, "utf8");

    expect(sql).toMatch(/CREATE EXTENSION IF NOT EXISTS pg_trgm/i);
    expect(sql).toMatch(
      /ALTER TABLE public\.transactions[\s\S]*ADD COLUMN IF NOT EXISTS search_vector tsvector[\s\S]*GENERATED ALWAYS AS/i
    );
    expect(sql).toMatch(/to_tsvector\(\s*'simple'/i);
    expect(sql).toMatch(/coalesce\(merchant,\s*''\)/i);
    expect(sql).toMatch(/coalesce\(notes,\s*''\)/i);
    expect(sql).toMatch(/coalesce\(description,\s*''\)/i);
    expect(sql).toMatch(/coalesce\(category_name_snapshot,\s*''\)/i);
    expect(sql).toMatch(/\)\s*STORED/i);

    expect(sql).toMatch(/CREATE INDEX IF NOT EXISTS idx_transactions_search_vector/i);
    expect(sql).toMatch(/CREATE INDEX IF NOT EXISTS idx_transactions_merchant_trgm/i);
    expect(sql).toMatch(/CREATE INDEX IF NOT EXISTS idx_transactions_description_trgm/i);
    expect(sql).toMatch(/CREATE INDEX IF NOT EXISTS idx_accounts_name_trgm/i);
    expect(sql).toMatch(/CREATE INDEX IF NOT EXISTS idx_categories_name_trgm/i);

    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.global_search_ledger/i);
    expect(sql).toMatch(/SECURITY INVOKER/i);
    expect(sql).not.toMatch(/SECURITY DEFINER/i);
    expect(sql).toMatch(/SET search_path = public, extensions/i);
    expect(sql).toMatch(/auth\.uid\(\)/i);
    expect(sql).toMatch(/deleted_at IS NULL/i);
    expect(sql).toMatch(/is_archived = false/i);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.global_search_ledger[\s\S]*FROM PUBLIC, anon/i);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.global_search_ledger[\s\S]*TO authenticated/i);
  });
});
