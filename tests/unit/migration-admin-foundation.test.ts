import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { INITIAL_OWNER_ADMIN_UUID } from "@/lib/admin/types";

describe("Migration 202612300001_admin_foundation_v1.sql invariants", () => {
  const sql = fs.readFileSync(
    path.join(
      process.cwd(),
      "supabase/migrations/202612300001_admin_foundation_v1.sql"
    ),
    "utf8"
  );

  it("creates user_account_controls with default member/active, checks, FORCE RLS, and owner-only SELECT policy", () => {
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.user_account_controls");
    expect(sql).toContain("DEFAULT 'member' CHECK (role IN ('admin', 'member'))");
    expect(sql).toContain("DEFAULT 'active' CHECK (status IN ('active', 'suspended'))");
    expect(sql).toContain("must_change_password boolean NOT NULL DEFAULT false");
    expect(sql).toContain("ALTER TABLE public.user_account_controls ENABLE ROW LEVEL SECURITY");
    expect(sql).toContain("ALTER TABLE public.user_account_controls FORCE ROW LEVEL SECURITY");
    expect(sql).toContain(
      "REVOKE ALL ON TABLE public.user_account_controls FROM PUBLIC, anon, authenticated"
    );
    expect(sql).toContain(
      "GRANT SELECT ON TABLE public.user_account_controls TO authenticated"
    );
    expect(sql).toContain("FOR SELECT");
    expect(sql).toContain("TO authenticated");
    expect(sql).toContain("USING ((select auth.uid()) = user_id)");
    expect(sql).not.toMatch(/GRANT\s+(INSERT|UPDATE|DELETE|ALL)\s+ON\s+TABLE\s+public\.user_account_controls\s+TO\s+(PUBLIC|anon|authenticated)/i);
  });

  it("bootstraps and protects the exact verified initial owner UUID", () => {
    expect(sql).toContain(INITIAL_OWNER_ADMIN_UUID);
    expect(sql).toContain("enforce_admin_control_invariants");
    expect(sql).toContain("Initial owner admin control record cannot be deleted");
    expect(sql).toContain("Initial owner admin role cannot be revoked");
    expect(sql).toContain("Initial owner admin account cannot be suspended");
    expect(sql).toContain("ON CONFLICT (user_id) DO UPDATE");
  });

  it("creates strictly isolated append-only admin_audit_logs with zero client grants", () => {
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.admin_audit_logs");
    expect(sql).toContain("target_user_id uuid NULL,");
    expect(sql).not.toMatch(
      /target_user_id\s+uuid\s+NULL\s+REFERENCES\s+auth\.users\(id\)\s+ON\s+DELETE\s+SET\s+NULL/i
    );
    for (const action of [
      "USER_CREATED",
      "USER_SUSPENDED",
      "USER_REACTIVATED",
      "PASSWORD_RESET_REQUESTED",
      "FEATURE_ACCESS_GRANTED",
      "FEATURE_ACCESS_REVOKED",
    ]) {
      expect(sql).toContain(`'${action}'`);
    }
    expect(sql).toContain("prevent_admin_audit_log_mutation");
    expect(sql).toContain("admin_audit_logs is append-only");
    expect(sql).toContain("ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY");
    expect(sql).toContain("ALTER TABLE public.admin_audit_logs FORCE ROW LEVEL SECURITY");
    expect(sql).toContain(
      "REVOKE ALL ON TABLE public.admin_audit_logs FROM PUBLIC, anon, authenticated"
    );
    expect(sql).not.toMatch(/GRANT\s+.*admin_audit_logs/i);
  });

  it("is strictly additive and never touches financial tables or entitlements schema", () => {
    expect(sql).not.toMatch(/ALTER\s+TABLE\s+public\.(transactions|accounts|categories|receipt_uploads|audit_logs|user_feature_entitlements|ai_provider_configs)/i);
    expect(sql).not.toMatch(/DROP\s+TABLE/i);
    expect(sql).not.toMatch(/TRUNCATE/i);
  });
});
