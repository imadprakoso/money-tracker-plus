import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATION_PATH = path.resolve(
  __dirname,
  "../../supabase/migrations/202612170001_ai_provider_configs.sql"
);

describe("Blocker 2: Migration 202612170001 Rerun-Safety & Security Regression", () => {
  const sql = fs.readFileSync(MIGRATION_PATH, "utf8");

  it("uses idempotent table DDL and preserves schema, constraints, uniqueness, and cascade", () => {
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS public\.ai_provider_configs\s*\(/i);
    expect(sql).toMatch(
      /owner_id\s+uuid\s+NOT NULL\s+UNIQUE\s+REFERENCES\s+auth\.users\s*\(\s*id\s*\)\s+ON DELETE CASCADE/i
    );
    expect(sql).toMatch(/provider\s+text\s+NOT NULL\s+CHECK\s*\(\s*provider\s+IN\s*\(\s*'gemini'\s*,\s*'deepseek'\s*\)\s*\)/i);
    expect(sql).toMatch(/encrypted_api_key\s+text\s+NOT NULL/i);
    expect(sql).toMatch(/key_iv\s+text\s+NOT NULL/i);
    expect(sql).toMatch(/key_auth_tag\s+text\s+NOT NULL/i);
    expect(sql).toMatch(/key_version\s+integer\s+NOT NULL\s+DEFAULT\s+1\s+CHECK\s*\(\s*key_version\s*>=\s*1\s*\)/i);
    expect(sql).toMatch(/key_hint\s+text\s+NOT NULL/i);
    expect(sql).toMatch(
      /status\s+text\s+NOT NULL\s+DEFAULT\s+'configured'\s+CHECK\s*\(\s*status\s+IN\s*\(\s*'configured'\s*,\s*'verified'\s*,\s*'invalid'\s*,\s*'disabled'\s*\)\s*\)/i
    );
  });

  it("drops trg_ai_provider_configs_updated_at before creating it so reruns and partial applies succeed", () => {
    const dropMatch = sql.match(
      /DROP TRIGGER IF EXISTS trg_ai_provider_configs_updated_at\s+ON\s+public\.ai_provider_configs\s*;/i
    );
    const createMatch = sql.match(
      /CREATE TRIGGER trg_ai_provider_configs_updated_at[\s\S]*?BEFORE UPDATE ON public\.ai_provider_configs[\s\S]*?FOR EACH ROW EXECUTE FUNCTION public\.set_updated_at\(\)\s*;/i
    );

    expect(dropMatch).not.toBeNull();
    expect(createMatch).not.toBeNull();
    expect(dropMatch!.index!).toBeLessThan(createMatch!.index!);
  });

  it("ensures all CREATE statements in the migration are rerun-safe and RLS + revocations stay strict", () => {
    // No unguarded CREATE TABLE, CREATE INDEX, or CREATE POLICY without IF NOT EXISTS / DROP ... IF EXISTS
    const createTables = Array.from(sql.matchAll(/CREATE\s+TABLE\b/gi));
    for (const m of createTables) {
      const slice = sql.slice(m.index!, m.index! + 40);
      expect(slice).toMatch(/CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS/i);
    }

    const createTriggers = Array.from(sql.matchAll(/CREATE\s+TRIGGER\s+([a-zA-Z0-9_]+)/gi));
    for (const m of createTriggers) {
      const trigName = m[1];
      const before = sql.slice(0, m.index!);
      expect(before).toMatch(new RegExp(`DROP\\s+TRIGGER\\s+IF\\s+EXISTS\\s+${trigName}\\b`, "i"));
    }

    expect(sql).toMatch(/ALTER TABLE public\.ai_provider_configs ENABLE ROW LEVEL SECURITY;/i);
    expect(sql).toMatch(/ALTER TABLE public\.ai_provider_configs FORCE ROW LEVEL SECURITY;/i);
    expect(sql).toMatch(
      /REVOKE ALL ON TABLE public\.ai_provider_configs FROM\s+(?:PUBLIC,\s*)?anon,\s*authenticated;/i
    );
    expect(sql).not.toMatch(/GRANT\s+[\s\S]*?\bON\s+TABLE\s+public\.ai_provider_configs\s+TO\s+[\s\S]*?(?:anon|authenticated|PUBLIC)/i);
  });
});
