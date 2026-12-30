import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  cookieJar,
  createSupabaseServerClientMock,
  createSupabaseServiceClientMock,
  userClientFromMock,
  userClientRpcMock,
  adminClientFromMock,
  adminClientRpcMock,
} = vi.hoisted(() => ({
  cookieJar: new Map<string, string>(),
  createSupabaseServerClientMock: vi.fn(),
  createSupabaseServiceClientMock: vi.fn(),
  userClientFromMock: vi.fn(),
  userClientRpcMock: vi.fn(),
  adminClientFromMock: vi.fn(),
  adminClientRpcMock: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get(name: string) {
      const value = cookieJar.get(name);
      return value !== undefined ? { name, value } : undefined;
    },
    getAll() {
      return Array.from(cookieJar.entries()).map(([name, value]) => ({ name, value }));
    },
    set(name: string, value: string) {
      cookieJar.set(name, value);
    },
    delete(name: string) {
      cookieJar.delete(name);
    },
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: createSupabaseServerClientMock,
  createSupabaseServiceClient: createSupabaseServiceClientMock,
}));

import { getRepository, resetLocalRepositoryCacheForTest } from "@/lib/data";
import { LOCAL_SESSION_COOKIE } from "@/lib/auth";
import {
  FEATURE_AI_RECEIPT_SCAN,
  setFeatureEntitlementForLocalTest,
} from "@/lib/entitlements";
import { signSessionToken } from "@/lib/security";
import { LocalLedgerRepository } from "@/lib/data/local-repository";
import {
  DELETE as deleteAiConfigRoute,
  GET as getAiConfigRoute,
  PUT as putAiConfigRoute,
} from "@/app/api/ai/config/route";
import { POST as testAiConfigRoute } from "@/app/api/ai/config/test/route";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-priv-boundary-"));

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

function jsonReq(url: string, method: string, body?: unknown, headers?: Record<string, string>) {
  return new NextRequest(url, {
    method,
    headers: { "Content-Type": "application/json", ...(headers ?? {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

function loginAs(user: { id: string; email: string }) {
  cookieJar.clear();
  cookieJar.set(LOCAL_SESSION_COOKIE, signSessionToken({ userId: user.id, email: user.email }));
}

describe("Blocker 1: User-Scoped Repository Boundary & Dedicated AI Config Store", () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    cookieJar.clear();
    resetLocalRepositoryCacheForTest();

    userClientFromMock.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data: [{ id: "cat-1" }], error: null }),
      insert: vi.fn().mockResolvedValue({ error: null }),
      maybeSingle: vi.fn().mockResolvedValue({
        data: { id: "11111111-1111-4111-8111-111111111111" },
        error: null,
      }),
    });
    userClientRpcMock.mockResolvedValue({ data: true, error: null });
    createSupabaseServerClientMock.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "11111111-1111-4111-8111-111111111111", email: "alice@example.com" } },
        }),
      },
      from: userClientFromMock,
      rpc: userClientRpcMock,
    });

    adminClientFromMock.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
      upsert: vi.fn().mockReturnThis(),
      update: vi.fn().mockReturnThis(),
      delete: vi.fn().mockReturnThis(),
      insert: vi.fn().mockResolvedValue({ error: null }),
      single: vi.fn().mockResolvedValue({ data: null, error: null }),
    });
    adminClientRpcMock.mockResolvedValue({ data: true, error: null });
    createSupabaseServiceClientMock.mockReturnValue({
      from: adminClientFromMock,
      rpc: adminClientRpcMock,
    });
  });

  afterEach(() => {
    process.env = { ...savedEnv };
    resetLocalRepositoryCacheForTest();
  });

  it("ensures getRepository() in Supabase mode never instantiates a service-role client or exposes AI config methods", async () => {
    process.env.APP_ENV = "production";
    process.env.DATA_PROVIDER = "supabase";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_dummy";
    process.env.SUPABASE_SECRET_KEY = "sb_secret_dummy_never_used_in_getRepository";
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    const repo = await getRepository();
    expect(repo.mode).toBe("supabase");
    expect(createSupabaseServerClientMock).toHaveBeenCalledTimes(1);
    expect(createSupabaseServiceClientMock).not.toHaveBeenCalled();

    // Ordinary repository must NOT expose privileged AI-config methods or optional service helper
    expect("getOptionalServiceClient" in repo).toBe(false);
    expect("getAiProviderConfig" in repo).toBe(false);
    expect("upsertAiProviderConfig" in repo).toBe(false);
    expect("updateAiProviderTestStatus" in repo).toBe(false);
    expect("deleteAiProviderConfig" in repo).toBe(false);
    expect("logAiConfigAudit" in repo).toBe(false);

    // Rate limit on user-scoped repository must fail closed without creating a service client
    await expect(repo.checkAndIncrementRateLimit("rl:test", 5, 60)).rejects.toThrow(
      /Service client required/i
    );
    expect(createSupabaseServiceClientMock).not.toHaveBeenCalled();
  });

  it("dedicated server-only AI config store fails closed when service-role config is unavailable without leaking secrets", async () => {
    process.env.APP_ENV = "production";
    process.env.DATA_PROVIDER = "supabase";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_dummy";
    process.env.AI_CONFIG_ENCRYPTION_KEY =
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    delete process.env.SUPABASE_SECRET_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    const configStoreMod = await import("@/lib/ai/config-store");
    const store = configStoreMod.getAiConfigStore();
    const userId = "11111111-1111-4111-8111-111111111111";

    await expect(store.getForOwner(userId)).rejects.toMatchObject({
      code: "AI_CONFIG_STORAGE_UNAVAILABLE",
      statusCode: 503,
    });
    await expect(
      store.upsertForOwner(userId, {
        provider: "gemini",
        model: "gemini-2.5-flash",
        encrypted_api_key: "cipher",
        key_iv: "iv",
        key_auth_tag: "tag",
        key_version: 1,
        key_hint: "••••1234",
        status: "verified",
        last_tested_at: new Date().toISOString(),
        last_error_code: null,
      })
    ).rejects.toMatchObject({
      code: "AI_CONFIG_STORAGE_UNAVAILABLE",
      statusCode: 503,
    });
    await expect(store.checkRateLimit(`ai-cfg:${userId}`, 10, 60)).rejects.toMatchObject({
      statusCode: 503,
    });

    // API endpoints fail closed without leaking secret material:
    // GET redacts config when entitlement storage is unavailable; PUT/test reject 403 feature_not_enabled; DELETE still returns 503 from AI config store
    const getRes = await getAiConfigRoute();
    expect(getRes.status).toBe(200);
    const getText = await getRes.text();
    expect(getText).not.toMatch(/sb_secret_|AIza|service_role/i);
    const getJson = JSON.parse(getText);
    expect(getJson.entitled).toBe(false);
    expect(getJson.config.configured).toBe(false);
    expect(getJson.config.key_hint).toBeNull();

    const putRes = await putAiConfigRoute(
      jsonReq("https://example.com/api/ai/config", "PUT", {
        provider: "gemini",
        model: "gemini-2.5-flash",
        api_key: "AIzaValidKey12345678",
      })
    );
    expect(putRes.status).toBe(403);
    const putText = await putRes.text();
    expect(putText).toContain("feature_not_enabled");
    expect(putText).not.toMatch(/sb_secret_|AIza|service_role/i);

    const testRes = await testAiConfigRoute(
      jsonReq("https://example.com/api/ai/config/test", "POST", {
        provider: "gemini",
        model: "gemini-2.5-flash",
        api_key: "AIzaValidKey12345678",
      })
    );
    expect(testRes.status).toBe(403);
    const testText = await testRes.text();
    expect(testText).toContain("feature_not_enabled");
    expect(testText).not.toMatch(/sb_secret_|AIza|service_role/i);

    const delRes = await deleteAiConfigRoute(
      jsonReq("https://example.com/api/ai/config", "DELETE")
    );
    expect(delRes.status).toBe(503);
    expect(await delRes.text()).not.toMatch(/sb_secret_|AIza|service_role/i);
  });

  it("isolates cross-user AI config for GET/PUT/POST-test/DELETE, ignores/rejects client owner_id, and keeps secrets & ciphertexts out of responses and audit logs", async () => {
    const dir = fs.mkdtempSync(path.join(tmpRoot, "local-run-"));
    process.env.APP_ENV = "test";
    process.env.DATA_PROVIDER = "local";
    process.env.LOCAL_DATA_DIR = dir;
    process.env.AI_CONFIG_TEST_MODE = "stub";
    process.env.AI_CONFIG_ENCRYPTION_KEY =
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    resetLocalRepositoryCacheForTest();

    const repo = new LocalLedgerRepository(dir);
    const userA = await repo.registerUser("alice-priv@example.com", "PassStrong123!", "Alice");
    const userB = await repo.registerUser("bob-priv@example.com", "PassStrong123!", "Bob");
    await setFeatureEntitlementForLocalTest(userA.id, FEATURE_AI_RECEIPT_SCAN, true);
    await setFeatureEntitlementForLocalTest(userB.id, FEATURE_AI_RECEIPT_SCAN, true);

    loginAs(userA);
    const secretA = "AIzaAliceSecretPrivilege9988";
    const putA = await putAiConfigRoute(
      jsonReq("http://127.0.0.1:3100/api/ai/config", "PUT", {
        provider: "gemini",
        model: "gemini-2.5-flash",
        api_key: secretA,
      })
    );
    expect(putA.status).toBe(200);

    // User B tries to read, test, overwrite, or delete User A's config using query params & headers
    loginAs(userB);

    const getBWithQuery = await getAiConfigRoute();
    const getBJson = await getBWithQuery.json();
    expect(getBJson.config.configured).toBe(false);
    expect(getBJson.config.key_hint).toBeNull();

    // Testing stored key as User B (without api_key) must NOT test User A's key
    const testB = await testAiConfigRoute(
      jsonReq(
        `http://127.0.0.1:3100/api/ai/config/test?owner_id=${userA.id}`,
        "POST",
        { provider: "gemini", model: "gemini-2.5-flash" },
        { "x-owner-id": userA.id }
      )
    );
    expect(testB.status).toBe(400);

    // Supplying owner_id / user_id in PUT or POST body must be rejected (400 strict schema)
    const putSpoofBody = await putAiConfigRoute(
      jsonReq("http://127.0.0.1:3100/api/ai/config", "PUT", {
        provider: "gemini",
        model: "gemini-2.5-flash",
        api_key: "AIzaBobAttemptSpoof1234",
        owner_id: userA.id,
      })
    );
    expect(putSpoofBody.status).toBe(400);

    const testSpoofBody = await testAiConfigRoute(
      jsonReq("http://127.0.0.1:3100/api/ai/config/test", "POST", {
        provider: "gemini",
        model: "gemini-2.5-flash",
        api_key: "AIzaBobAttemptSpoof1234",
        owner_id: userA.id,
      })
    );
    expect(testSpoofBody.status).toBe(400);

    // Delete as User B with spoofed query/header must NOT delete User A's config
    const delB = await deleteAiConfigRoute(
      jsonReq(`http://127.0.0.1:3100/api/ai/config?owner_id=${userA.id}`, "DELETE", undefined, {
        "x-owner-id": userA.id,
      })
    );
    expect(delB.status).toBe(200);
    expect((await delB.json()).deleted).toBe(false);

    // User A's config is completely intact
    loginAs(userA);
    const getAAgain = await getAiConfigRoute();
    const getAAgainText = await getAAgain.text();
    const getAAgainJson = JSON.parse(getAAgainText);
    expect(getAAgainJson.config.configured).toBe(true);
    expect(getAAgainJson.config.key_hint).toBe("••••9988");

    // Zero secret/ciphertext/tag leakage in API response or audit logs
    expect(getAAgainText).not.toContain(secretA);
    expect(getAAgainText).not.toMatch(/encrypted_api_key|key_iv|key_auth_tag|sb_secret_/);

    const audits = await repo.listAuditLogs(userA.id, 50, {
      entityType: "ai_provider_config",
    });
    const auditText = JSON.stringify(audits);
    expect(audits.length).toBeGreaterThanOrEqual(1);
    expect(auditText).not.toContain(secretA);
    expect(auditText).not.toMatch(/encrypted_api_key|key_iv|key_auth_tag|sb_secret_/);
  });

  it("Slice G: handles audit_logs insert errors with a bounded sanitized diagnostic without failing committed writes or leaking secrets", async () => {
    process.env.APP_ENV = "test";
    process.env.DATA_PROVIDER = "supabase";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_dummy";
    process.env.SUPABASE_SECRET_KEY = "sb_secret_dummy_test_audit";
    process.env.AI_CONFIG_TEST_MODE = "stub";
    process.env.AI_CONFIG_ENCRYPTION_KEY =
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    let savedRecord: Record<string, unknown> | null = null;
    let auditResult: { error: { code: string; message: string } | null } = {
      error: {
        code: "42501",
        message:
          "permission denied AIzaSecretLeak12345678 encrypted_api_key=AAA key_iv=BBB key_auth_tag=CCC",
      },
    };

    adminClientFromMock.mockImplementation((table: string) => {
      if (table === "user_feature_entitlements") {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({
            data: { enabled: true },
            error: null,
          }),
        };
      }
      if (table === "ai_provider_configs") {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockImplementation(async () => ({
            data: savedRecord,
            error: null,
          })),
          upsert: vi.fn((payload: Record<string, unknown>) => {
            savedRecord = {
              id: "22222222-2222-4222-8222-222222222222",
              created_at: "2026-12-19T00:00:00Z",
              updated_at: "2026-12-19T00:00:00Z",
              ...payload,
            };
            return {
              select: vi.fn().mockReturnValue({
                single: vi.fn().mockResolvedValue({ data: savedRecord, error: null }),
              }),
            };
          }),
        };
      }
      if (table === "user_account_controls") {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
        };
      }
      if (table === "audit_logs") {
        return {
          insert: vi.fn().mockImplementation(async () => auditResult),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const secret = "AIzaSecretLeak12345678";
      const res = await putAiConfigRoute(
        jsonReq(
          "https://example.com/api/ai/config",
          "PUT",
          {
            provider: "gemini",
            model: "gemini-2.5-flash",
            api_key: secret,
          },
          { Origin: "https://example.com" }
        )
      );
      expect(res.status).toBe(200);
      const bodyText = await res.text();
      expect(bodyText).not.toContain(secret);
      expect(bodyText).not.toMatch(/encrypted_api_key|key_iv|key_auth_tag|permission denied/i);

      expect(warnSpy).toHaveBeenCalledTimes(1);
      const diagText = String(warnSpy.mock.calls[0]?.[0] ?? "");
      const diag = JSON.parse(diagText) as Record<string, unknown>;
      expect(diag.event).toBe("ai_config.audit_insert_failed");
      expect(diag.action).toBe("create");
      expect(diag.provider).toBe("gemini");
      expect(diag.error_code).toBe("42501");
      expect(diagText).not.toContain(secret);
      expect(diagText).not.toMatch(/encrypted_api_key|key_iv|key_auth_tag|permission denied/i);
      expect(diagText).not.toContain("11111111-1111-4111-8111-111111111111");
      expect(diagText).not.toContain("5678");

      // Normal success path must not emit a warning
      warnSpy.mockClear();
      auditResult = { error: null };
      const okRes = await putAiConfigRoute(
        jsonReq(
          "https://example.com/api/ai/config",
          "PUT",
          {
            provider: "gemini",
            model: "gemini-2.5-flash",
            api_key: secret,
          },
          { Origin: "https://example.com" }
        )
      );
      expect(okRes.status).toBe(200);
      expect(warnSpy).not.toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });
});
