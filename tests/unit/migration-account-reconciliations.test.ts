import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATION_PATH = path.resolve(
  __dirname,
  "../../supabase/migrations/202612220001_account_reconciliations.sql"
);

describe("Migration 202612220001_account_reconciliations.sql supplementary static checks", () => {
  it("defines hardened table constraints, deferrable NO ACTION FKs, and uniqueness indexes", () => {
    expect(fs.existsSync(MIGRATION_PATH)).toBe(true);
    const sql = fs.readFileSync(MIGRATION_PATH, "utf8");

    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.account_reconciliations");
    expect(sql).toContain("difference_minor = real_balance_minor - ledger_balance_minor");
    expect(sql).toContain("chk_account_reconciliations_reason_vs_reversal");
    expect(sql).toContain("chk_account_reconciliations_actor_lifecycle");
    expect(sql).toContain("ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED");
    expect(sql).not.toMatch(/ON DELETE RESTRICT/i);
    expect(sql).toContain("uq_account_reconciliations_active_cutoff");
    expect(sql).toContain("uq_account_reconciliations_reversal_of");
    expect(sql).toContain("uq_account_reconciliations_reversed_by");
  });

  it("enables and forces RLS with owner-scoped SELECT only and no direct DML grants for authenticated", () => {
    const sql = fs.readFileSync(MIGRATION_PATH, "utf8");

    expect(sql).toContain("ALTER TABLE public.account_reconciliations ENABLE ROW LEVEL SECURITY");
    expect(sql).toContain("ALTER TABLE public.account_reconciliations FORCE ROW LEVEL SECURITY");
    expect(sql).toContain("account_reconciliations_select_own");
    expect(sql).not.toMatch(/CREATE POLICY\s+["']?account_reconciliations_insert/i);
    expect(sql).not.toMatch(/CREATE POLICY\s+["']?account_reconciliations_update/i);
    expect(sql).not.toMatch(/CREATE POLICY\s+["']?account_reconciliations_delete/i);
    expect(sql).toContain("REVOKE ALL ON TABLE public.account_reconciliations FROM PUBLIC, anon, authenticated");
    expect(sql).toContain("GRANT SELECT ON TABLE public.account_reconciliations TO authenticated");
  });

  it("hardens SECURITY DEFINER RPCs, revokes PUBLIC on triggers, avoids spoofable JWT claim GUC, and enforces global lock order", () => {
    const sql = fs.readFileSync(MIGRATION_PATH, "utf8");

    expect(sql).not.toContain("request.jwt.claim.role");
    expect(sql).toContain("current_setting('role', true)");
    expect(sql).toContain("GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME");
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.guard_account_reconciliation_mutation() FROM PUBLIC, anon, authenticated");
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.audit_reconciliation_change() FROM PUBLIC, anon, authenticated");

    for (const fn of [
      "create_reconciliation_draft_atomic",
      "post_reconciliation_atomic",
      "reverse_reconciliation_atomic",
    ]) {
      expect(sql).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}\\([^)]*\\) FROM PUBLIC, anon, service_role`, "i"));
      expect(sql).toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${fn}\\([^)]*\\) TO authenticated;`, "i"));
    }
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.compute_account_cutoff_state(uuid, timestamptz, text, timestamptz, uuid) TO authenticated, service_role;");
    expect(sql).not.toContain("DROP TRIGGER IF EXISTS trg_transactions_posted_immutable");
    expect(sql).not.toContain("DROP TRIGGER IF EXISTS trg_savings_goals_lifecycle_guard");
  });

  it("serializes every transaction ledger mutation with reconciliation through deterministic account row locks", () => {
    const sql = fs.readFileSync(MIGRATION_PATH, "utf8");

    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.lock_transaction_ledger_accounts()");
    expect(sql).toContain("BEFORE INSERT OR UPDATE OR DELETE ON public.transactions");
    expect(sql).toContain("EXECUTE FUNCTION public.lock_transaction_ledger_accounts()");
    expect(sql).toContain("ARRAY[NEW.account_id, NEW.destination_account_id]");
    expect(sql).toContain(
      "ARRAY[OLD.account_id, OLD.destination_account_id, NEW.account_id, NEW.destination_account_id]"
    );
    expect(sql).toMatch(/FROM public\.accounts[\s\S]*?ORDER BY id[\s\S]*?FOR UPDATE/i);
    expect(sql).toContain(
      "REVOKE ALL ON FUNCTION public.lock_transaction_ledger_accounts() FROM PUBLIC, anon, authenticated"
    );
  });

  it("does not reference hardcoded secrets or mutate production rows", () => {
    const sql = fs.readFileSync(MIGRATION_PATH, "utf8");
    expect(sql).not.toMatch(/INSERT INTO public\.transactions/i);
    expect(sql).not.toMatch(/UPDATE public\.accounts/i);
    expect(sql).not.toMatch(/DELETE FROM public\.transactions/i);
    expect(sql).not.toMatch(/sb_secret_|sbp_/i);
  });
});
