import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cookieJar = new Map<string, string>();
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

import { resetLocalRepositoryCacheForTest } from "@/lib/data";
import { getAiConfigStore } from "@/lib/ai/config-store";
import { LocalLedgerRepository } from "@/lib/data/local-repository";
import { LOCAL_SESSION_COOKIE } from "@/lib/auth";
import { signSessionToken } from "@/lib/security";
import { GET as getSessionRoute, PATCH as patchSessionRoute } from "@/app/api/auth/session/route";
import {
  DELETE as deleteAiConfigRoute,
  GET as getAiConfigRoute,
  PUT as putAiConfigRoute,
} from "@/app/api/ai/config/route";
import { POST as testAiConfigRoute } from "@/app/api/ai/config/test/route";
import { POST as uploadReceiptRoute } from "@/app/api/receipts/upload/route";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-ai-cfg-"));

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

describe("AI Config API, Security Headers, Cross-User Isolation & DeepSeek Honesty", () => {
  let repo: LocalLedgerRepository;
  let userA: { id: string; email: string };
  let userB: { id: string; email: string };
  let testDir: string;
  let testIdx = 0;

  beforeEach(async () => {
    testIdx += 1;
    testDir = path.join(tmpRoot, `case-${testIdx}`);
    process.env.APP_ENV = "test";
    process.env.DATA_PROVIDER = "local";
    process.env.LOCAL_DATA_DIR = testDir;
    process.env.AI_CONFIG_TEST_MODE = "stub";
    process.env.AI_CONFIG_ENCRYPTION_KEY =
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    resetLocalRepositoryCacheForTest();
    cookieJar.clear();

    repo = new LocalLedgerRepository(testDir);
    userA = (await repo.registerUser("owner-a@example.com", "StrongPass123!", "Owner A"))!;
    userB = (await repo.registerUser("owner-b@example.com", "StrongPass123!", "Owner B"))!;
    await repo.createAccount(userA.id, {
      name: "Bank A",
      type: "bank",
      currency: "IDR",
      opening_balance_minor: 500_000,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.AI_CONFIG_TEST_MODE;
  });

  it("enforces private no-store headers on /api/auth/session and AI config routes and rejects unauthenticated callers", async () => {
    const sessUnauth = await getSessionRoute();
    expect(sessUnauth.status).toBe(200);
    expect(sessUnauth.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(sessUnauth.headers.get("pragma")).toBe("no-cache");
    const sessUnauthJson = await sessUnauth.json();
    expect(sessUnauthJson.authenticated).toBe(false);
    expect(sessUnauthJson.ai_configured).toBe(false);
    expect(sessUnauthJson.ai_key_hint).toBeNull();

    const getRes = await getAiConfigRoute();
    expect(getRes.status).toBe(401);
    expect(getRes.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(getRes.headers.get("pragma")).toBe("no-cache");

    const putRes = await putAiConfigRoute(
      jsonReq("http://127.0.0.1:3100/api/ai/config", "PUT", {
        provider: "gemini",
        model: "gemini-2.5-flash",
        api_key: "AIzaValidTestKey1234",
      })
    );
    expect(putRes.status).toBe(401);
    expect(putRes.headers.get("cache-control")).toBe("private, no-store, max-age=0");

    const testRes = await testAiConfigRoute(
      jsonReq("http://127.0.0.1:3100/api/ai/config/test", "POST", {
        provider: "gemini",
        model: "gemini-2.5-flash",
        api_key: "AIzaValidTestKey1234",
      })
    );
    expect(testRes.status).toBe(401);
    expect(testRes.headers.get("cache-control")).toBe("private, no-store, max-age=0");

    const patchSessUnauth = await patchSessionRoute(
      jsonReq("http://127.0.0.1:3100/api/auth/session", "PATCH", { display_name: "X" })
    );
    expect(patchSessUnauth.status).toBe(401);
    expect(patchSessUnauth.headers.get("cache-control")).toBe("private, no-store, max-age=0");
  });

  it("completes save, masked read, key replacement, delete, and keeps raw secrets out of responses & audit logs", async () => {
    loginAs(userA);

    const secret1 = "AIzaFirstValidSecretKey7890";
    const put1 = await putAiConfigRoute(
      jsonReq("http://127.0.0.1:3100/api/ai/config", "PUT", {
        provider: "gemini",
        model: "gemini-2.5-flash",
        api_key: secret1,
      })
    );
    expect(put1.status).toBe(200);
    expect(put1.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    const put1Text = await put1.text();
    expect(put1Text).not.toContain(secret1);
    expect(put1Text).not.toContain("encrypted_api_key");

    const get1 = await getAiConfigRoute();
    expect(get1.status).toBe(200);
    const get1Text = await get1.text();
    expect(get1Text).not.toContain(secret1);
    expect(get1Text).not.toContain("encrypted_api_key");
    const get1Json = JSON.parse(get1Text);
    expect(get1Json.config.configured).toBe(true);
    expect(get1Json.config.provider).toBe("gemini");
    expect(get1Json.config.key_hint).toBe("••••7890");
    expect(get1Json.config.capabilities.receipt_vision).toBe(true);

    // Replace key & switch provider to DeepSeek
    const secret2 = "sk-deepseek-replacement-4321";
    const put2 = await putAiConfigRoute(
      jsonReq("http://127.0.0.1:3100/api/ai/config", "PUT", {
        provider: "deepseek",
        model: "deepseek-chat",
        api_key: secret2,
      })
    );
    expect(put2.status).toBe(200);
    const put2Json = await put2.json();
    expect(put2Json.config.provider).toBe("deepseek");
    expect(put2Json.config.key_hint).toBe("••••4321");
    expect(put2Json.config.capabilities.receipt_vision).toBe(false);

    // Cross-user isolation: User B must not see User A's config
    loginAs(userB);
    const getB = await getAiConfigRoute();
    const getBJson = await getB.json();
    expect(getBJson.config.configured).toBe(false);
    expect(getBJson.config.key_hint).toBeNull();

    // User A deletes their config
    loginAs(userA);
    const delRes = await deleteAiConfigRoute(
      jsonReq("http://127.0.0.1:3100/api/ai/config", "DELETE")
    );
    expect(delRes.status).toBe(200);
    const delJson = await delRes.json();
    expect(delJson.deleted).toBe(true);
    expect(delJson.config.configured).toBe(false);

    // Audit logs must contain metadata events with zero secrets or ciphertexts
    const audits = await repo.listAuditLogs(userA.id, 50, {
      entityType: "ai_provider_config",
    });
    expect(audits.length).toBeGreaterThanOrEqual(3);
    const auditBlob = JSON.stringify(audits);
    expect(auditBlob).not.toContain(secret1);
    expect(auditBlob).not.toContain(secret2);
    expect(auditBlob).not.toContain("encrypted_api_key");
  });

  it("does not persist invalid API keys, blocks cross-origin mutations, and enforces rate limits", async () => {
    loginAs(userA);

    // Cross-origin rejected with 403
    const crossOriginRes = await putAiConfigRoute(
      jsonReq(
        "http://127.0.0.1:3100/api/ai/config",
        "PUT",
        {
          provider: "gemini",
          model: "gemini-2.5-flash",
          api_key: "AIzaCrossOriginAttempt1234",
        },
        { origin: "https://evil.example.com" }
      )
    );
    expect(crossOriginRes.status).toBe(403);

    // Invalid key test fails and does not save
    const badPut = await putAiConfigRoute(
      jsonReq("http://127.0.0.1:3100/api/ai/config", "PUT", {
        provider: "deepseek",
        model: "deepseek-chat",
        api_key: "sk-invalid-key-9999",
      })
    );
    expect(badPut.status).toBe(422);
    expect(await getAiConfigStore().getForOwner(userA.id)).toBeNull();

    // Rate limit on /api/ai/config/test (limit 12 / 60s)
    for (let i = 0; i < 12; i++) {
      const r = await testAiConfigRoute(
        jsonReq("http://127.0.0.1:3100/api/ai/config/test", "POST", {
          provider: "gemini",
          model: "gemini-2.5-flash",
          api_key: "AIzaValidLoopCheck1234",
        })
      );
      expect(r.status).toBe(200);
    }
    const throttled = await testAiConfigRoute(
      jsonReq("http://127.0.0.1:3100/api/ai/config/test", "POST", {
        provider: "gemini",
        model: "gemini-2.5-flash",
        api_key: "AIzaValidLoopCheck1234",
      })
    );
    expect(throttled.status).toBe(429);
  });

  it("blocks DeepSeek from sending receipt image bytes and returns honest receipt_vision_unsupported warning", async () => {
    loginAs(userA);
    const saveDs = await putAiConfigRoute(
      jsonReq("http://127.0.0.1:3100/api/ai/config", "PUT", {
        provider: "deepseek",
        model: "deepseek-chat",
        api_key: "sk-deepseek-valid-test-5678",
      })
    );
    expect(saveDs.status).toBe(200);

    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const png1x1 = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 1]);
    const fd = new FormData();
    fd.append("file", new File([png1x1], "struk-uji.png", { type: "image/png" }));
    fd.append("retention_policy", "keep");

    const uploadReq = new NextRequest("http://127.0.0.1:3100/api/receipts/upload", {
      method: "POST",
      body: fd,
    });
    const uploadRes = await uploadReceiptRoute(uploadReq);
    expect(uploadRes.status).toBe(201);
    const uploadJson = await uploadRes.json();
    expect(uploadJson.warning_code).toBe("receipt_vision_unsupported");
    expect(uploadJson.extracted).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
