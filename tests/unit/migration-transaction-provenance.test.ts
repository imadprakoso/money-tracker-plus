import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ValidationError } from "@/domain/errors";
import {
  hasProvenanceFields,
  normalizeTransactionProvenance,
} from "@/domain/provenance";

const MIGRATION_PATH = path.resolve(
  process.cwd(),
  "supabase/migrations/202612210001_transaction_import_provenance.sql"
);

const VALID_SHA256 = "a".repeat(64);

describe("migration 202612210001_transaction_import_provenance contract", () => {
  it("adds nullable provenance columns, strict checksum constraints, and owner-scoped partial indexes", () => {
    const sql = readFileSync(MIGRATION_PATH, "utf8");

    expect(sql).toMatch(/alter table\s+public\.transactions/i);
    for (const col of [
      "source_system",
      "source_external_id",
      "migration_batch_id",
      "source_checksum",
    ]) {
      expect(sql).toMatch(new RegExp(`add column if not exists\\s+${col}\\s+text\\b`, "i"));
      expect(sql).not.toMatch(
        new RegExp(`add column if not exists\\s+${col}\\s+text\\s+not null`, "i")
      );
    }

    expect(sql).toMatch(
      /drop constraint if exists\s+chk_transactions_provenance_pair[\s\S]*?add constraint\s+chk_transactions_provenance_pair[\s\S]*?\(source_system is null\)\s*=\s*\(source_external_id is null\)/i
    );
    expect(sql).toMatch(
      /drop constraint if exists\s+chk_transactions_provenance_checksum_required[\s\S]*?add constraint\s+chk_transactions_provenance_checksum_required[\s\S]*?source_system is null and source_external_id is null and source_checksum is null[\s\S]*?source_system is not null and source_external_id is not null and source_checksum is not null/i
    );
    expect(sql).toMatch(
      /drop constraint if exists\s+chk_transactions_source_checksum_format[\s\S]*?source_checksum\s*~\s*'\^\[0-9a-f\]\{64\}\$'/i
    );
    expect(sql).toMatch(
      /drop constraint if exists\s+chk_transactions_provenance_metadata_requires_source[\s\S]*?migration_batch_id is null[\s\S]*?source_system is not null and source_external_id is not null and source_checksum is not null/i
    );

    expect(sql).toMatch(
      /create unique index if not exists\s+uq_transactions_owner_source_provenance[\s\S]*?on public\.transactions\s*\(\s*owner_id,\s*source_system,\s*source_external_id\s*\)[\s\S]*?where\s+source_system is not null[\s\S]*?source_external_id is not null[\s\S]*?deleted_at is null/i
    );
    expect(sql).toMatch(
      /create index if not exists\s+idx_transactions_owner_migration_batch[\s\S]*?on public\.transactions\s*\(\s*owner_id,\s*migration_batch_id\s*\)[\s\S]*?where\s+migration_batch_id is not null[\s\S]*?deleted_at is null/i
    );
  });

  it("protects all 4 provenance columns under posted immutability and uses null-safe checksum comparison in both RPC paths", () => {
    const sql = readFileSync(MIGRATION_PATH, "utf8");

    for (const col of [
      "source_system",
      "source_external_id",
      "migration_batch_id",
      "source_checksum",
    ]) {
      expect(sql).toMatch(
        new RegExp(`NEW\\.${col}\\s+IS DISTINCT FROM\\s+OLD\\.${col}`, "i")
      );
    }

    expect(sql).toMatch(/create or replace function public\.guard_posted_transaction_mutation/i);
    expect(sql).toMatch(/create or replace function public\.create_transaction_atomic/i);
    expect(sql).toMatch(/PROVENANCE_PAIR_REQUIRED/);
    expect(sql).toMatch(/PROVENANCE_REQUIRED/);
    expect(sql).toMatch(/PROVENANCE_CHECKSUM_REQUIRED/);
    expect(sql).toMatch(/PROVENANCE_CHECKSUM_INVALID/);
    expect(sql).toMatch(/PROVENANCE_CHECKSUM_MISMATCH/);
    expect(sql).toMatch(/EXCEPTION WHEN unique_violation/i);
    expect(sql).toMatch(/SET search_path = public, auth/i);

    const nullSafeMatches =
      sql.match(/v_existing_checksum\s+IS DISTINCT FROM\s+v_source_checksum/gi) ?? [];
    expect(nullSafeMatches).toHaveLength(2);
  });

  it("enforces database-layer provenance trust boundary in RPC, trigger INSERT/UPDATE, and explicit RPC privileges", () => {
    const sql = readFileSync(MIGRATION_PATH, "utf8");

    const triggerStart = sql.indexOf("CREATE OR REPLACE FUNCTION public.guard_posted_transaction_mutation()");
    const rpcStart = sql.indexOf("CREATE OR REPLACE FUNCTION public.create_transaction_atomic(");
    expect(triggerStart).toBeGreaterThan(-1);
    expect(rpcStart).toBeGreaterThan(triggerStart);

    const triggerSql = sql.slice(triggerStart, rpcStart);
    const rpcSql = sql.slice(rpcStart);

    // End-user JWT/role predicate present in both trigger and RPC
    expect(triggerSql).toMatch(/auth\.jwt\(\)\s*->>\s*'role'/i);
    expect(triggerSql).toMatch(/auth\.uid\(\)\s+IS NOT NULL/i);
    expect(triggerSql).toMatch(/service_role/i);
    expect(rpcSql).toMatch(/auth\.jwt\(\)\s*->>\s*'role'/i);
    expect(rpcSql).toMatch(/auth\.uid\(\)\s+IS NOT NULL/i);
    expect(rpcSql).toMatch(/service_role/i);

    // Trigger INSERT blocks any non-NULL provenance field under end-user context
    expect(triggerSql).toMatch(
      /IF TG_OP = 'INSERT' THEN[\s\S]*?IF v_is_end_user_context AND \([\s\S]*?NEW\.source_system IS NOT NULL[\s\S]*?NEW\.source_external_id IS NOT NULL[\s\S]*?NEW\.migration_batch_id IS NOT NULL[\s\S]*?NEW\.source_checksum IS NOT NULL[\s\S]*?RAISE EXCEPTION 'PROVENANCE_WRITE_FORBIDDEN:/i
    );

    // Trigger UPDATE blocks setting/changing/clearing any provenance field under end-user context
    expect(triggerSql).toMatch(
      /IF v_is_end_user_context AND \([\s\S]*?NEW\.source_system IS DISTINCT FROM OLD\.source_system[\s\S]*?NEW\.source_external_id IS DISTINCT FROM OLD\.source_external_id[\s\S]*?NEW\.migration_batch_id IS DISTINCT FROM OLD\.migration_batch_id[\s\S]*?NEW\.source_checksum IS DISTINCT FROM OLD\.source_checksum[\s\S]*?RAISE EXCEPTION 'PROVENANCE_WRITE_FORBIDDEN:/i
    );

    // RPC blocks end-user provenance BEFORE provenance lookup or INSERT
    const rpcAuthPos = rpcSql.indexOf("IF v_has_provenance AND v_is_end_user_context THEN");
    const rpcLookupPos = rpcSql.indexOf("SELECT id, source_checksum INTO v_tx_id");
    const rpcInsertPos = rpcSql.indexOf("INSERT INTO public.transactions");
    expect(rpcAuthPos).toBeGreaterThan(-1);
    expect(rpcAuthPos).toBeLessThan(rpcLookupPos);
    expect(rpcAuthPos).toBeLessThan(rpcInsertPos);
    expect(rpcSql).toMatch(/PROVENANCE_WRITE_FORBIDDEN:/);

    // Explicit rerun-safe RPC privileges for exact function signature
    expect(sql).toMatch(
      /REVOKE ALL ON FUNCTION public\.create_transaction_atomic\(jsonb,\s*jsonb\) FROM PUBLIC;/i
    );
    expect(sql).toMatch(
      /REVOKE ALL ON FUNCTION public\.create_transaction_atomic\(jsonb,\s*jsonb\) FROM anon;/i
    );
    expect(sql).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.create_transaction_atomic\(jsonb,\s*jsonb\) TO authenticated;/i
    );
    expect(sql).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.create_transaction_atomic\(jsonb,\s*jsonb\) TO service_role;/i
    );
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

describe("normalizeTransactionProvenance", () => {
  it("returns all nulls when no provenance fields are supplied", () => {
    expect(normalizeTransactionProvenance({})).toEqual({
      source_system: null,
      source_external_id: null,
      migration_batch_id: null,
      source_checksum: null,
    });
  });

  it("trims strings and lowercases valid SHA-256 checksums for complete provenance", () => {
    expect(
      normalizeTransactionProvenance({
        source_system: "  notion  ",
        source_external_id: "  2903513cea8581f79c2be23ac6b1be5c  ",
        migration_batch_id: "  batch-2026-12-21  ",
        source_checksum: `  ${VALID_SHA256.toUpperCase()}  `,
      })
    ).toEqual({
      source_system: "notion",
      source_external_id: "2903513cea8581f79c2be23ac6b1be5c",
      migration_batch_id: "batch-2026-12-21",
      source_checksum: VALID_SHA256,
    });
  });

  it("rejects source pair without checksum, unpaired identity, orphan metadata, oversized values, and invalid checksums", () => {
    expect(() =>
      normalizeTransactionProvenance({
        source_system: "notion",
        source_external_id: "page-1",
      })
    ).toThrow(ValidationError);

    expect(() =>
      normalizeTransactionProvenance({
        source_system: "notion",
        source_external_id: "page-1",
        source_checksum: "   ",
      })
    ).toThrow(ValidationError);

    expect(() =>
      normalizeTransactionProvenance({ source_system: "notion" })
    ).toThrow(ValidationError);

    expect(() =>
      normalizeTransactionProvenance({ source_external_id: "page-1" })
    ).toThrow(ValidationError);

    expect(() =>
      normalizeTransactionProvenance({ migration_batch_id: "batch-1" })
    ).toThrow(ValidationError);

    expect(() =>
      normalizeTransactionProvenance({ source_checksum: VALID_SHA256 })
    ).toThrow(ValidationError);

    expect(() =>
      normalizeTransactionProvenance({
        source_system: "a".repeat(65),
        source_external_id: "page-1",
        source_checksum: VALID_SHA256,
      })
    ).toThrow(ValidationError);

    expect(() =>
      normalizeTransactionProvenance({
        source_system: "notion",
        source_external_id: "x".repeat(256),
        source_checksum: VALID_SHA256,
      })
    ).toThrow(ValidationError);

    expect(() =>
      normalizeTransactionProvenance({
        source_system: "notion",
        source_external_id: "page-1",
        migration_batch_id: "b".repeat(129),
        source_checksum: VALID_SHA256,
      })
    ).toThrow(ValidationError);

    expect(() =>
      normalizeTransactionProvenance({
        source_system: "notion",
        source_external_id: "page-1",
        source_checksum: "not-a-sha256",
      })
    ).toThrow(ValidationError);
  });
});

describe("hasProvenanceFields", () => {
  it("detects any provenance key on raw object payloads", () => {
    expect(hasProvenanceFields(null)).toBe(false);
    expect(hasProvenanceFields([])).toBe(false);
    expect(hasProvenanceFields({ amount_minor: 1000 })).toBe(false);
    expect(hasProvenanceFields({ source_system: "notion" })).toBe(true);
    expect(hasProvenanceFields({ source_external_id: null })).toBe(true);
    expect(hasProvenanceFields({ migration_batch_id: "batch-1" })).toBe(true);
    expect(hasProvenanceFields({ source_checksum: VALID_SHA256 })).toBe(true);
  });
});
