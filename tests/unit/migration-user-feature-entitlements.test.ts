import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATION_PATH = path.resolve(
  __dirname,
  "../../supabase/migrations/202612290001_user_feature_entitlements.sql"
);

describe("Phase 5.4 — Migration 202612290001_user_feature_entitlements.sql", () => {
  const sql = fs.readFileSync(MIGRATION_PATH, "utf8");

  it("defines default-deny composite primary key schema with strict constraints", () => {
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS public\.user_feature_entitlements\s*\(/i);
    expect(sql).toMatch(
      /user_id\s+uuid\s+NOT NULL\s+REFERENCES\s+auth\.users\s*\(\s*id\s*\)\s+ON DELETE CASCADE/i
    );
    expect(sql).toMatch(
      /feature_key\s+text\s+NOT NULL\s+CHECK\s*\(\s*feature_key\s+IN\s*\(\s*'ai_receipt_scan'\s*\)\s*\)/i
    );
    expect(sql).toMatch(/enabled\s+boolean\s+NOT NULL\s+DEFAULT\s+false/i);
    expect(sql).toMatch(/granted_at\s+timestamptz\s+NULL/i);
    expect(sql).toMatch(/updated_at\s+timestamptz\s+NOT NULL\s+DEFAULT\s+now\(\)/i);
    expect(sql).toMatch(/PRIMARY KEY\s*\(\s*user_id\s*,\s*feature_key\s*\)/i);
  });

  it("is rerun-safe and enforces strict least-privilege RLS (SELECT own only, zero client writes)", () => {
    expect(sql).toMatch(/DROP TRIGGER IF EXISTS trg_user_feature_entitlements_updated_at/i);
    expect(sql).toMatch(/CREATE TRIGGER trg_user_feature_entitlements_updated_at/i);
    expect(sql).toMatch(/ALTER TABLE public\.user_feature_entitlements ENABLE ROW LEVEL SECURITY;/i);
    expect(sql).toMatch(/ALTER TABLE public\.user_feature_entitlements FORCE ROW LEVEL SECURITY;/i);
    expect(sql).toMatch(
      /REVOKE ALL ON TABLE public\.user_feature_entitlements FROM\s+PUBLIC,\s*anon,\s*authenticated;/i
    );
    expect(sql).toMatch(
      /GRANT SELECT ON TABLE public\.user_feature_entitlements TO\s+authenticated;/i
    );
    expect(sql).not.toMatch(
      /GRANT\s+(?:ALL|INSERT|UPDATE|DELETE)[\s\S]*?user_feature_entitlements[\s\S]*?(?:anon|authenticated|PUBLIC)/i
    );
    expect(sql).toMatch(/DROP POLICY IF EXISTS user_feature_entitlements_select_own/i);
    expect(sql).toMatch(/FOR SELECT\s+TO authenticated\s+USING\s*\(\s*\(select auth\.uid\(\)\)\s*=\s*user_id\s*\)/i);
  });

  it("does not modify financial tables or auto-grant entitlements", () => {
    expect(sql).not.toMatch(/INSERT\s+INTO/i);
    expect(sql).not.toMatch(/\b(transactions|accounts|categories|budgets|account_reconciliations)\b/i);
  });
});
