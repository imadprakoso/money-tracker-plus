import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  classifySupabaseKey,
  getSupabasePublishableKey,
  getSupabaseSecretKey,
  inspectHostedEnvReadiness,
} from "@/lib/supabase/env";
import { loadLocalEnvFile } from "@/lib/supabase/env-loader";
import {
  ConfigurationError,
  requireServiceRoleConfigured,
  resolveDataProvider,
} from "@/lib/config";
import {
  cleanupSyntheticUsers,
  formatSanitizedAuthError,
  generateSyntheticUserIdentity,
  redactSensitiveText,
} from "../../scripts/lib/commissioning-utils";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-env-test-"));

afterAll(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("Safe .env.local loading & hosted key compatibility", () => {
  it("loads missing keys from env file without overwriting explicit env vars", () => {
    const envPath = path.join(tmpDir, ".env.local");
    fs.writeFileSync(
      envPath,
      [
        "# comment",
        'NEXT_PUBLIC_SUPABASE_URL="https://example.supabase.co"',
        "NEXT_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_fake_12345",
        "SUPABASE_SERVICE_ROLE_KEY=sb_secret_fake_67890",
        "DATA_PROVIDER=supabase",
      ].join("\n"),
      { mode: 0o600 }
    );

    const targetEnv: Record<string, string | undefined> = {
      DATA_PROVIDER: "local", // Explicitly supplied; must NOT be overwritten
    };

    const res = loadLocalEnvFile(envPath, targetEnv);
    expect(res.exists).toBe(true);
    expect(res.restrictivePermissions).toBe(true);
    expect(targetEnv.NEXT_PUBLIC_SUPABASE_URL).toBe("https://example.supabase.co");
    expect(targetEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY).toBe("sb_publishable_fake_12345");
    expect(targetEnv.SUPABASE_SERVICE_ROLE_KEY).toBe("sb_secret_fake_67890");
    expect(targetEnv.DATA_PROVIDER).toBe("local");
  });

  it("supports both legacy variable names with new sb_publishable_/sb_secret_ keys and new variable names", () => {
    const legacyNamed = {
      NODE_ENV: "production",
      DATA_PROVIDER: "supabase",
      NEXT_PUBLIC_SUPABASE_URL: "https://proj.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "sb_publishable_abc123",
      SUPABASE_SERVICE_ROLE_KEY: "sb_secret_xyz789",
    } as unknown as NodeJS.ProcessEnv;

    expect(resolveDataProvider(legacyNamed)).toBe("supabase");
    expect(() => requireServiceRoleConfigured(legacyNamed)).not.toThrow();
    const r1 = inspectHostedEnvReadiness(legacyNamed);
    expect(r1.ready).toBe(true);
    expect(r1.publishable_key_format).toBe("sb_publishable_");
    expect(r1.secret_key_format).toBe("sb_secret_");
    expect(JSON.stringify(r1)).not.toContain("abc123");
    expect(JSON.stringify(r1)).not.toContain("xyz789");

    const newNamed = {
      NODE_ENV: "production",
      NEXT_PUBLIC_SUPABASE_URL: "https://proj.supabase.co",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_new123",
      SUPABASE_SECRET_KEY: "sb_secret_new456",
    } as unknown as NodeJS.ProcessEnv;

    expect(getSupabasePublishableKey(newNamed)).toBe("sb_publishable_new123");
    expect(getSupabaseSecretKey(newNamed)).toBe("sb_secret_new456");
    expect(resolveDataProvider(newNamed)).toBe("supabase");
    expect(() => requireServiceRoleConfigured(newNamed)).not.toThrow();
    expect(classifySupabaseKey("eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.a.b")).toBe("legacy_jwt");
  });

  it("reports missing hosted variables cleanly without leaking values", () => {
    const incomplete = {
      NODE_ENV: "production",
      NEXT_PUBLIC_SUPABASE_URL: "https://proj.supabase.co",
    } as unknown as NodeJS.ProcessEnv;

    const readiness = inspectHostedEnvReadiness(incomplete);
    expect(readiness.ready).toBe(false);
    expect(readiness.missing_variables.length).toBe(2);
    expect(() => resolveDataProvider(incomplete)).toThrow(ConfigurationError);
  });
});

describe("Sanitized error reporting, secret redaction, identities & partial cleanup", () => {
  it("redacts emails, keys, tokens, JWTs, headers, and passwords from error diagnostics", () => {
    const dirtyError = {
      status: 500,
      code: "unexpected_failure",
      name: "AuthApiError",
      message:
        "Failed for alice@example.com Authorization: Bearer sb_secret_superSecretValue123 password=MySecret99 url=https://user:pass@db.supabase.co jwt=eyJhbGciOiJIUzI1NiJ9.payload12345.sig12345678 mtp_live_tok123 sb_publishable_pub123",
      headers: { authorization: "Bearer should-never-appear" },
      requestBody: { password: "should-never-appear" },
    };

    const sanitized = formatSanitizedAuthError("create_user_a", dirtyError);
    const serialized = JSON.stringify(sanitized);

    expect(sanitized.operation).toBe("create_user_a");
    expect(sanitized.status).toBe(500);
    expect(sanitized.code).toBe("unexpected_failure");
    expect(sanitized.name).toBe("AuthApiError");
    expect(serialized).not.toContain("alice@example.com");
    expect(serialized).not.toContain("sb_secret_");
    expect(serialized).not.toContain("sb_publishable_");
    expect(serialized).not.toContain("mtp_live_");
    expect(serialized).not.toContain("MySecret99");
    expect(serialized).not.toContain("eyJhbGci");
    expect(serialized).not.toContain("should-never-appear");
    expect(redactSensitiveText("Authorization: Bearer topsecret")).not.toContain("topsecret");
  });

  it("generates unique per-run synthetic identities with strong passwords", () => {
    const id1 = generateSyntheticUserIdentity("a");
    const id2 = generateSyntheticUserIdentity("a");
    expect(id1.email).not.toBe(id2.email);
    expect(id1.password.length).toBeGreaterThanOrEqual(16);
    expect(id1.password).toMatch(/[A-Z]/);
    expect(id1.password).toMatch(/[0-9]/);
    expect(id1.password).toMatch(/[!#]/);
  });

  it("handles cleanup safely across 0 users, only User A, both users, and delete failures", async () => {
    const deleted: string[] = [];

    const c0 = await cleanupSyntheticUsers(
      async (id) => {
        deleted.push(id);
      },
      [undefined, ""]
    );
    expect(c0.deletedUserIds).toEqual([]);
    expect(c0.failedUserIds).toEqual([]);

    const c1 = await cleanupSyntheticUsers(
      async (id) => {
        deleted.push(id);
      },
      ["user-a-only", ""]
    );
    expect(c1.deletedUserIds).toEqual(["user-a-only"]);

    const c2 = await cleanupSyntheticUsers(
      async (id) => {
        if (id === "user-a-fail") {
          return { error: { status: 500, message: "boom for user@example.com" } };
        }
        deleted.push(id);
        return {};
      },
      ["user-a-fail", "user-b-ok"]
    );
    expect(c2.deletedUserIds).toContain("user-b-ok");
    expect(c2.failedUserIds.length).toBe(1);
    expect(c2.failedUserIds[0].userId).toBe("user-a-fail");
    expect(c2.failedUserIds[0].reason).not.toContain("user@example.com");
  });
});
