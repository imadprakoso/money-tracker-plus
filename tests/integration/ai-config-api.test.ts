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
import { FEATURE_AI_RECEIPT_SCAN, setFeatureEntitlementForLocalTest } from "@/lib/entitlements";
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
    await setFeatureEntitlementForLocalTest(userA.id, FEATURE_AI_RECEIPT_SCAN, true);
    await setFeatureEntitlementForLocalTest(userB.id, FEATURE_AI_RECEIPT_SCAN, true);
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

  it("blocks legacy DeepSeek text-only models from sending receipt image bytes and returns honest receipt_vision_unsupported warning", async () => {
    loginAs(userA);
    const saveDs = await putAiConfigRoute(
      jsonReq("http://127.0.0.1:3100/api/ai/config", "PUT", {
        provider: "deepseek",
        model: "deepseek-chat",
        api_key: "sk-deepseek-valid-test-5678",
      })
    );
    expect(saveDs.status).toBe(200);
    const saveJson = await saveDs.json();
    expect(saveJson.config.model).toBe("deepseek-chat");
    expect(saveJson.config.capabilities).toEqual({ text: true, receipt_vision: false });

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

  it("reports model-specific capabilities, allows switching saved DeepSeek model without new key, extracts image to draft-only, and rejects PDF honestly", async () => {
    loginAs(userA);
    const secret = "sk-deepseek-flash-api-7777";

    // Start with legacy text-only DeepSeek model
    const saveLegacy = await putAiConfigRoute(
      jsonReq("http://127.0.0.1:3100/api/ai/config", "PUT", {
        provider: "deepseek",
        model: "deepseek-chat",
        api_key: secret,
      })
    );
    expect(saveLegacy.status).toBe(200);
    const legacyTest = await testAiConfigRoute(
      jsonReq("http://127.0.0.1:3100/api/ai/config/test", "POST", {
        provider: "deepseek",
        model: "deepseek-chat",
      })
    );
    expect(legacyTest.status).toBe(200);
    expect((await legacyTest.json()).capabilities).toEqual({
      text: true,
      receipt_vision: false,
    });

    // Switch saved DeepSeek config to deepseek-flash WITHOUT re-sending api_key
    const switchFlash = await putAiConfigRoute(
      jsonReq("http://127.0.0.1:3100/api/ai/config", "PUT", {
        provider: "deepseek",
        model: "deepseek-flash",
      })
    );
    expect(switchFlash.status).toBe(200);
    const switchText = await switchFlash.text();
    expect(switchText).not.toContain(secret);
    const switchJson = JSON.parse(switchText);
    expect(switchJson.config.model).toBe("deepseek-flash");
    expect(switchJson.config.key_hint).toBe("••••7777");
    expect(switchJson.config.capabilities).toEqual({ text: true, receipt_vision: true });

    // GET /api/ai/config and /api/auth/session agree on model-specific capability
    const cfgJson = await (await getAiConfigRoute()).json();
    expect(cfgJson.config.model).toBe("deepseek-flash");
    expect(cfgJson.config.capabilities).toEqual({ text: true, receipt_vision: true });
    const sessJson = await (await getSessionRoute()).json();
    expect(sessJson.ai_model).toBe("deepseek-flash");
    expect(sessJson.ai_capabilities).toEqual({ text: true, receipt_vision: true });

    // POST /api/ai/config/test returns model-specific capability for deepseek-flash
    const flashTest = await testAiConfigRoute(
      jsonReq("http://127.0.0.1:3100/api/ai/config/test", "POST", {
        provider: "deepseek",
        model: "deepseek-flash",
      })
    );
    expect(flashTest.status).toBe(200);
    expect((await flashTest.json()).capabilities).toEqual({
      text: true,
      receipt_vision: true,
    });

    // PDF upload while deepseek-flash is active fails honestly BEFORE fetch or persistence
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a]);
    const pdfFd = new FormData();
    pdfFd.append("file", new File([pdfBytes], "struk.pdf", { type: "application/pdf" }));
    const pdfRes = await uploadReceiptRoute(
      new NextRequest("http://127.0.0.1:3100/api/receipts/upload", {
        method: "POST",
        body: pdfFd,
      })
    );
    expect(pdfRes.status).toBe(422);
    const pdfJson = await pdfRes.json();
    expect(pdfJson.code).toBe("receipt_pdf_unsupported");
    expect(pdfJson.error).not.toMatch(/\bgif\b/i);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await repo.listReceiptUploads(userA.id)).toHaveLength(0);
    expect(await repo.listTransactions(userA.id)).toHaveLength(0);

    // GIF upload is rejected honestly at the app boundary (zero fetch, zero persistence)
    const gif89aBytes = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0]);
    const gifFd = new FormData();
    gifFd.append("file", new File([gif89aBytes], "struk.gif", { type: "image/gif" }));
    const gifRes = await uploadReceiptRoute(
      new NextRequest("http://127.0.0.1:3100/api/receipts/upload", {
        method: "POST",
        body: gifFd,
      })
    );
    expect(gifRes.status).toBe(400);
    expect((await gifRes.json()).code).toBe("invalid_file_type");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await repo.listReceiptUploads(userA.id)).toHaveLength(0);
    expect(await repo.listTransactions(userA.id)).toHaveLength(0);

    // Image upload with deepseek-flash succeeds and creates DRAFT ONLY
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 1]);
    const pngB64 = Buffer.from(pngBytes).toString("base64");
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  merchant: "Kopi Flash Uji",
                  occurred_date: "2026-12-20",
                  occurred_time: "08:30",
                  total_minor: 52000,
                  tax_minor: 5153,
                  service_charge_minor: 0,
                  discount_minor: 0,
                  payment_method_hint: "Bank A",
                  currency: "IDR",
                  receipt_number: null,
                  suggested_category_name: null,
                  line_items: [{ name: "Latte", quantity: 1, amount_minor: 46847 }],
                  field_confidence: { merchant: 0.9, total_minor: 0.95 },
                  unresolved_fields: ["receipt_number"],
                }),
              },
            },
          ],
        }),
        { status: 200 }
      )
    );
    const pngFd = new FormData();
    pngFd.append("file", new File([pngBytes], "struk-flash.png", { type: "image/png" }));
    pngFd.append("retention_policy", "keep");
    const pngRes = await uploadReceiptRoute(
      new NextRequest("http://127.0.0.1:3100/api/receipts/upload", {
        method: "POST",
        body: pngFd,
      })
    );
    expect(pngRes.status).toBe(201);
    const pngText = await pngRes.text();
    expect(pngText).not.toContain(secret);
    expect(pngText).not.toContain(pngB64);
    const pngJson = JSON.parse(pngText);
    expect(pngJson.receipt.storage_path).toBeNull();
    expect(pngJson.draft_transaction_id).toBeTruthy();

    const txsAfter = await repo.listTransactions(userA.id);
    expect(txsAfter).toHaveLength(1);
    expect(txsAfter[0].status).toBe("draft");
    expect(txsAfter[0].amount_minor).toBe(52000);

    // Failed provider extraction returns 422 and creates NO transaction/receipt
    fetchSpy.mockResolvedValueOnce(new Response("Upstream error", { status: 500 }));
    const failFd = new FormData();
    failFd.append("file", new File([pngBytes], "struk-fail.png", { type: "image/png" }));
    const failRes = await uploadReceiptRoute(
      new NextRequest("http://127.0.0.1:3100/api/receipts/upload", {
        method: "POST",
        body: failFd,
      })
    );
    expect(failRes.status).toBe(422);
    expect((await failRes.json()).code).toBe("extraction_failed");
    expect(await repo.listTransactions(userA.id)).toHaveLength(1);

    // Audit logs never contain raw secret or base64 payload
    const audits = await repo.listAuditLogs(userA.id, 50);
    const auditBlob = JSON.stringify(audits);
    expect(auditBlob).not.toContain(secret);
    expect(auditBlob).not.toContain(pngB64);
  });

  it("does not mutate persisted config status when testing an unsaved same-provider model and rejects cross-provider blank-key test", async () => {
    loginAs(userA);
    const secret = "sk-deepseek-saved-model-3333";

    const saveLegacy = await putAiConfigRoute(
      jsonReq("http://127.0.0.1:3100/api/ai/config", "PUT", {
        provider: "deepseek",
        model: "deepseek-chat",
        api_key: secret,
      })
    );
    expect(saveLegacy.status).toBe(200);
    const beforeRow = await getAiConfigStore().getForOwner(userA.id);
    expect(beforeRow?.model).toBe("deepseek-chat");
    expect(beforeRow?.status).toBe("verified");
    const beforeAudits = await repo.listAuditLogs(userA.id, 50, {
      entityType: "ai_provider_config",
    });

    // Test unsaved deepseek-flash using saved DeepSeek key (success) -> must NOT mutate saved row or audit
    const testUnsavedOk = await testAiConfigRoute(
      jsonReq("http://127.0.0.1:3100/api/ai/config/test", "POST", {
        provider: "deepseek",
        model: "deepseek-flash",
      })
    );
    expect(testUnsavedOk.status).toBe(200);
    const testUnsavedOkJson = await testUnsavedOk.json();
    expect(testUnsavedOkJson.ok).toBe(true);
    expect(testUnsavedOkJson.model).toBe("deepseek-flash");
    expect(testUnsavedOkJson.capabilities).toEqual({
      text: true,
      receipt_vision: true,
    });

    const afterOkRow = await getAiConfigStore().getForOwner(userA.id);
    expect(afterOkRow?.model).toBe("deepseek-chat");
    expect(afterOkRow?.status).toBe("verified");
    expect(afterOkRow?.last_tested_at).toBe(beforeRow?.last_tested_at);
    expect(afterOkRow?.last_error_code).toBeNull();
    const afterOkAudits = await repo.listAuditLogs(userA.id, 50, {
      entityType: "ai_provider_config",
    });
    expect(afterOkAudits).toHaveLength(beforeAudits.length);

    // Test unsaved deepseek-flash when provider returns 503 (disable stub momentarily) -> saved deepseek-chat MUST stay verified!
    delete process.env.AI_CONFIG_TEST_MODE;
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("Service Unavailable", { status: 503 }));
    const testUnsavedFail = await testAiConfigRoute(
      jsonReq("http://127.0.0.1:3100/api/ai/config/test", "POST", {
        provider: "deepseek",
        model: "deepseek-flash",
      })
    );
    expect(testUnsavedFail.status).toBe(200);
    const failJson = await testUnsavedFail.json();
    expect(failJson.ok).toBe(false);
    expect(failJson.error_code).toBe("provider_unavailable");
    fetchSpy.mockRestore();

    const afterFailRow = await getAiConfigStore().getForOwner(userA.id);
    expect(afterFailRow?.model).toBe("deepseek-chat");
    expect(afterFailRow?.status).toBe("verified");
    expect(afterFailRow?.last_error_code).toBeNull();
    expect(afterFailRow?.last_tested_at).toBe(beforeRow?.last_tested_at);

    // Exact saved model test DOES persist test status & audit log
    const exactFailSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("Service Unavailable", { status: 503 }));
    const exactFailRes = await testAiConfigRoute(
      jsonReq("http://127.0.0.1:3100/api/ai/config/test", "POST", {
        provider: "deepseek",
        model: "deepseek-chat",
      })
    );
    expect(exactFailRes.status).toBe(200);
    exactFailSpy.mockRestore();
    const afterExactRow = await getAiConfigStore().getForOwner(userA.id);
    expect(afterExactRow?.status).toBe("invalid");
    expect(afterExactRow?.last_error_code).toBe("provider_unavailable");

    // Cross-provider blank-key test is rejected with api_key_required
    process.env.AI_CONFIG_TEST_MODE = "stub";
    const crossProviderRes = await testAiConfigRoute(
      jsonReq("http://127.0.0.1:3100/api/ai/config/test", "POST", {
        provider: "gemini",
        model: "gemini-2.5-flash",
      })
    );
    expect(crossProviderRes.status).toBe(400);
    expect((await crossProviderRes.json()).error_code).toBe("api_key_required");
  });

  it("reports unknown/retired persisted model as configured but unavailable without silently rewriting it", async () => {
    loginAs(userA);
    await getAiConfigStore().upsertForOwner(userA.id, {
      provider: "deepseek",
      model: "deepseek-v4-flash-vision-exp",
      encrypted_api_key: "dGVzdC1jaXBoZXJ0ZXh0",
      key_iv: "dGVzdC1pdi0xMjM0",
      key_auth_tag: "dGVzdC10YWctMTIzNDU2Nzg=",
      key_version: 1,
      key_hint: "••••9999",
      status: "verified",
      last_tested_at: "2026-12-20T00:00:00.000Z",
      last_error_code: null,
    });

    const getRes = await getAiConfigRoute();
    expect(getRes.status).toBe(200);
    const json = await getRes.json();
    expect(json.config.configured).toBe(true);
    expect(json.config.available).toBe(false);
    expect(json.config.model).toBe("deepseek-v4-flash-vision-exp");
    expect(json.config.capabilities).toEqual({
      text: false,
      receipt_vision: false,
    });

    const rowAfter = await getAiConfigStore().getForOwner(userA.id);
    expect(rowAfter?.model).toBe("deepseek-v4-flash-vision-exp");
  });
});
