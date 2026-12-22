import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATION_PATH = path.resolve(
  __dirname,
  "../../supabase/migrations/202612220001_account_reconciliations.sql"
);

describe("Migration 202612220001_account_reconciliations.sql static security & invariant checks", () => {
  it("defines table, integer difference check, status invariants, and uniqueness indexes", () => {
    expect(fs.existsSync(MIGRATION_PATH)).toBe(true);
    const sql = fs.readFileSync(MIGRATION_PATH, "utf8");

    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.account_reconciliations");
    expect(sql).toContain("difference_minor = real_balance_minor - ledger_balance_minor");
    expect(sql).toContain("status IN ('draft', 'posted', 'reversed')");
    expect(sql).toContain("uq_account_reconciliations_active_cutoff");
    expect(sql).toContain("uq_account_reconciliations_reversal_of");
    expect(sql).toContain("uq_account_reconciliations_reversed_by");
    expect(sql).toContain("business_timezone text NOT NULL DEFAULT 'Asia/Jakarta'");
    expect(sql).toContain("ledger_fingerprint text NOT NULL");
    expect(sql).toContain("version integer NOT NULL DEFAULT 1");
  });

  it("enables RLS with owner-scoped SELECT/draft-INSERT/draft-UPDATE and NO DELETE policy", () => {
    const sql = fs.readFileSync(MIGRATION_PATH, "utf8");

    expect(sql).toContain("ALTER TABLE public.account_reconciliations ENABLE ROW LEVEL SECURITY");
    expect(sql).toContain("account_reconciliations_select_own");
    expect(sql).toContain("account_reconciliations_insert_own_draft");
    expect(sql).toContain("account_reconciliations_update_own_draft");
    expect(sql).not.toMatch(/CREATE POLICY\s+["']?account_reconciliations_delete/i);
  });

  it("creates immutability and audit triggers without altering existing transaction/goal guards", () => {
    const sql = fs.readFileSync(MIGRATION_PATH, "utf8");

    expect(sql).toContain("trg_account_reconciliations_guard");
    expect(sql).toContain("trg_audit_account_reconciliations");
    expect(sql).not.toContain("DROP TRIGGER IF EXISTS trg_transactions_posted_immutable");
    expect(sql).not.toContain("DROP TRIGGER IF EXISTS trg_savings_goals_lifecycle_guard");
    expect(sql).not.toContain("DISABLE TRIGGER");
  });

  it("defines SECURITY DEFINER RPCs with explicit search_path and least-privilege grants", () => {
    const sql = fs.readFileSync(MIGRATION_PATH, "utf8");

    for (const fn of [
      "compute_account_cutoff_state",
      "create_reconciliation_draft_atomic",
      "post_reconciliation_atomic",
      "reverse_reconciliation_atomic",
    ]) {
      expect(sql).toContain(`CREATE OR REPLACE FUNCTION public.${fn}`);
      expect(sql).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}\\([^)]*\\) FROM PUBLIC`, "i"));
      expect(sql).toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${fn}\\([^)]*\\) TO authenticated, service_role`, "i"));
    }

    expect(sql).toContain("SET search_path = public, auth");
    expect(sql).toContain("RECONCILIATION_STALE_PREVIEW");
    expect(sql).toContain("RECONCILIATION_DUPLICATE_CUTOFF");
    expect(sql).toContain("RECONCILIATION_ALREADY_REVERSED");
    expect(sql).toContain("RECONCILIATION_REASON_REQUIRED");
  });

  it("does not reference hardcoded secrets or mutate production rows", () => {
    const sql = fs.readFileSync(MIGRATION_PATH, "utf8");
    expect(sql).not.toMatch(/INSERT INTO public\.transactions/i);
    expect(sql).not.toMatch(/UPDATE public\.accounts/i);
    expect(sql).not.toMatch(/DELETE FROM public\.transactions/i);
    expect(sql).not.toMatch(/sb_secret_|sbp_/i);
  });
});
