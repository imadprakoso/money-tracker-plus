import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationPath = path.join(
  process.cwd(),
  "supabase/migrations/202612260001_transaction_correction_engine.sql"
);

describe("migration 202612260001_transaction_correction_engine.sql contract", () => {
  const sql = fs.readFileSync(migrationPath, "utf8");

  it("is strictly additive and non-destructive to existing transaction rows", () => {
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS edited_at timestamptz/i);
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS edited_by uuid/i);
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS edit_count integer NOT NULL DEFAULT 0/i);
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS last_correction_key text/i);
    expect(sql).not.toMatch(/\bDROP TABLE\b/i);
    expect(sql).not.toMatch(/\bTRUNCATE\b/i);
    expect(sql).not.toMatch(/\bDELETE FROM public\.transactions\b/i);
    expect(sql).not.toContain("DROP TRIGGER IF EXISTS trg_transactions_posted_immutable");
    expect(sql).not.toContain("DROP TRIGGER IF EXISTS trg_transactions_ledger_lock");
  });

  it("preserves POSTED_IMMUTABLE for direct updates and locks immutable fields during correction", () => {
    expect(sql).toContain("POSTED_IMMUTABLE: Posted transactions are strictly immutable");
    expect(sql).toContain("CORRECTION_DIRECT_MUTATION_FORBIDDEN");
    expect(sql).toContain("IMMUTABLE_FIELD_FORBIDDEN");
    expect(sql).toContain("CORRECTION_INVARIANT_VIOLATION");
    expect(sql).toContain("NEW.type IS DISTINCT FROM OLD.type");
    expect(sql).toContain("NEW.currency IS DISTINCT FROM OLD.currency");
    expect(sql).toContain("NEW.input_source IS DISTINCT FROM OLD.input_source");
    expect(sql).toContain("NEW.receipt_id IS DISTINCT FROM OLD.receipt_id");
    expect(sql).toContain("NEW.source_system IS DISTINCT FROM OLD.source_system");
    expect(sql).toContain("NEW.created_at IS DISTINCT FROM OLD.created_at");
    expect(sql).toContain("NEW.edit_count IS DISTINCT FROM (OLD.edit_count + 1)");
  });

  it("defines correct_transaction_atomic as SECURITY INVOKER granted only to authenticated", () => {
    const fnStart = sql.indexOf("CREATE OR REPLACE FUNCTION public.correct_transaction_atomic(");
    expect(fnStart).toBeGreaterThan(-1);
    const fnBody = sql.slice(fnStart);

    expect(fnBody).toMatch(/SECURITY INVOKER/i);
    expect(fnBody).toMatch(/SET search_path = public, auth/i);
    expect(fnBody).toContain("FOR UPDATE");
    expect(fnBody).toContain("CONCURRENT_EDIT_CONFLICT");
    expect(fnBody).toContain("correction_idempotency_key");
    expect(fnBody).toContain("REVOKE ALL ON FUNCTION public.correct_transaction_atomic(uuid, jsonb, integer, text, text) FROM PUBLIC, anon, service_role;");
    expect(fnBody).toContain("GRANT EXECUTE ON FUNCTION public.correct_transaction_atomic(uuid, jsonb, integer, text, text) TO authenticated;");
  });
});
