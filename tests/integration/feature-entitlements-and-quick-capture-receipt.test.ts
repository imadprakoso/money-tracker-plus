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
import { encryptAiSecret, formatKeyHint } from "@/lib/ai/crypto";
import {
  FEATURE_AI_RECEIPT_SCAN,
  hasFeatureEntitlement,
  setFeatureEntitlementForLocalTest,
} from "@/lib/entitlements";
import { LocalLedgerRepository } from "@/lib/data/local-repository";
import { LOCAL_SESSION_COOKIE } from "@/lib/auth";
import { generatePersonalToken, signSessionToken } from "@/lib/security";
import { POST as quickCaptureReceiptRoute } from "@/app/api/quick-capture/receipt/route";
import { POST as uploadReceiptRoute } from "@/app/api/receipts/upload/route";
import { GET as listReceiptsRoute } from "@/app/api/receipts/route";
import { POST as shortcutIngestRoute } from "@/app/api/shortcut/ingest/route";
import { GET as getAiConfigRoute, PUT as putAiConfigRoute } from "@/app/api/ai/config/route";
import { POST as testAiConfigRoute } from "@/app/api/ai/config/test/route";
import { GET as getSessionRoute } from "@/app/api/auth/session/route";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-p54-entitlements-"));
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 1]);

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

function loginAs(user: { id: string; email: string }) {
  cookieJar.clear();
  cookieJar.set(
    LOCAL_SESSION_COOKIE,
    signSessionToken({ userId: user.id, email: user.email })
  );
}

function makeReceiptFormReq(
  url: string,
  opts: {
    accountId?: string;
    idempotencyKey?: string;
    note?: string;
    filename?: string;
    bytes?: Uint8Array;
    mimeType?: string;
  }
) {
  const fd = new FormData();
  fd.append(
    "file",
    new File([Buffer.from(opts.bytes ?? PNG_BYTES)], opts.filename ?? "receipt.png", {
      type: opts.mimeType ?? "image/png",
    })
  );
  if (opts.accountId) fd.append("account_id", opts.accountId);
  if (opts.idempotencyKey) fd.append("idempotency_key", opts.idempotencyKey);
  if (opts.note) fd.append("note", opts.note);
  return new NextRequest(url, {
    method: "POST",
    headers: {
      Host: "127.0.0.1:3100",
      Origin: "http://127.0.0.1:3100",
    },
    body: fd,
  });
}

describe("Phase 5.4 — Feature Entitlements & Quick Capture AI Receipt Enforcement", () => {
  let repo: LocalLedgerRepository;
  let userA: { id: string; email: string };
  let userB: { id: string; email: string };
  let briAId: string;
  let tokpedAId: string;
  let bankBId: string;
  let tokenA: string;
  let testIdx = 0;

  beforeEach(async () => {
    testIdx += 1;
    const testDir = path.join(tmpRoot, `case-${testIdx}`);
    process.env.APP_ENV = "test";
    process.env.DATA_PROVIDER = "local";
    process.env.LOCAL_DATA_DIR = testDir;
    process.env.AI_CONFIG_ENCRYPTION_KEY =
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    delete process.env.AI_CONFIG_TEST_MODE;
    resetLocalRepositoryCacheForTest();
    cookieJar.clear();

    repo = new LocalLedgerRepository(testDir);
    userA = (await repo.registerUser("ent-a@example.com", "StrongPass123!", "User A"))!;
    userB = (await repo.registerUser("ent-b@example.com", "StrongPass123!", "User B"))!;
    briAId = (
      await repo.createAccount(userA.id, {
        name: "BRI",
        type: "bank",
        currency: "IDR",
        opening_balance_minor: 500_000,
      })
    ).id;
    tokpedAId = (
      await repo.createAccount(userA.id, {
        name: "Tokopedia Card",
        type: "credit_card",
        currency: "IDR",
        opening_balance_minor: 0,
      })
    ).id;
    bankBId = (
      await repo.createAccount(userB.id, {
        name: "Bank B",
        type: "bank",
        currency: "IDR",
        opening_balance_minor: 1_000_000,
      })
    ).id;
    const tok = generatePersonalToken();
    tokenA = tok.rawToken;
    await repo.createPersonalToken(userA.id, {
      label: "iPhone A",
      token_hash: tok.tokenHash,
      token_prefix: tok.tokenPrefix,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cookieJar.clear();
  });

  async function saveGeminiKey(ownerId: string, apiKey = "AIzaTestKeyForEntitlement12345") {
    const enc = encryptAiSecret(apiKey);
    await getAiConfigStore().upsertForOwner(ownerId, {
      provider: "gemini",
      model: "gemini-2.5-flash",
      ...enc,
      key_hint: formatKeyHint(apiKey),
      status: "verified",
      last_tested_at: new Date().toISOString(),
      last_error_code: null,
    });
  }

  function mockGeminiReceipt(payload: Record<string, unknown>) {
    return vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: JSON.stringify(payload) }],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
  }

  it("denies new accounts by default and rejects every AI endpoint BEFORE calling Gemini, persisting receipts, or creating drafts", async () => {
    expect(await hasFeatureEntitlement(userA.id, FEATURE_AI_RECEIPT_SCAN)).toBe(false);
    expect(await hasFeatureEntitlement(userB.id, FEATURE_AI_RECEIPT_SCAN)).toBe(false);

    // Even if userA already has an encrypted Gemini API key stored, entitlement revocation/absence denies access without deleting the key!
    await saveGeminiKey(userA.id);
    const fetchSpy = mockGeminiReceipt({
      merchant: "Should Never Run",
      occurred_date: "2026-12-29",
      occurred_time: "09:15",
      total_minor: 50000,
      tax_minor: 0,
      service_charge_minor: 0,
      discount_minor: 0,
      payment_method_hint: "BRI",
      currency: "IDR",
      receipt_number: null,
      suggested_category_name: null,
      line_items: [],
      field_confidence: { total_minor: 0.99 },
      unresolved_fields: [],
    });

    loginAs(userA);

    // Session payload redacts AI details when unentitled
    const sessJson = await (await getSessionRoute()).json();
    expect(sessJson.entitlements).toEqual({ ai_receipt_scan: false });
    expect(sessJson.ai_configured).toBe(false);
    expect(sessJson.ai_key_hint).toBeNull();

    // GET /api/ai/config redacts saved key_hint & model
    const getCfgJson = await (await getAiConfigRoute()).json();
    expect(getCfgJson.entitled).toBe(false);
    expect(getCfgJson.config.key_hint).toBeNull();
    expect(getCfgJson.config.model).toBeNull();

    // PUT /api/ai/config -> 403 feature_not_enabled
    const putCfgRes = await putAiConfigRoute(
      new NextRequest("http://127.0.0.1:3100/api/ai/config", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Host: "127.0.0.1:3100",
          Origin: "http://127.0.0.1:3100",
        },
        body: JSON.stringify({
          provider: "gemini",
          model: "gemini-2.5-flash",
          api_key: "AIzaAttemptSelfEnable123456",
        }),
      })
    );
    expect(putCfgRes.status).toBe(403);
    expect((await putCfgRes.json()).code).toBe("feature_not_enabled");

    // POST /api/ai/config/test -> 403 feature_not_enabled
    const testCfgRes = await testAiConfigRoute(
      new NextRequest("http://127.0.0.1:3100/api/ai/config/test", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Host: "127.0.0.1:3100",
          Origin: "http://127.0.0.1:3100",
        },
        body: JSON.stringify({
          provider: "gemini",
          model: "gemini-2.5-flash",
        }),
      })
    );
    expect(testCfgRes.status).toBe(403);
    expect((await testCfgRes.json()).code).toBe("feature_not_enabled");

    // POST /api/quick-capture/receipt -> 403 feature_not_enabled
    const qcRes = await quickCaptureReceiptRoute(
      makeReceiptFormReq("http://127.0.0.1:3100/api/quick-capture/receipt", {
        accountId: briAId,
        idempotencyKey: "qc_unauth_001",
      })
    );
    expect(qcRes.status).toBe(403);
    expect((await qcRes.json()).code).toBe("feature_not_enabled");

    // POST /api/receipts/upload -> 403 feature_not_enabled
    const upRes = await uploadReceiptRoute(
      makeReceiptFormReq("http://127.0.0.1:3100/api/receipts/upload", {})
    );
    expect(upRes.status).toBe(403);
    expect((await upRes.json()).code).toBe("feature_not_enabled");

    // POST /api/shortcut/ingest mode=shortcut_image -> 403 feature_not_enabled
    const fd = new FormData();
    fd.append("mode", "shortcut_image");
    fd.append("idempotency_key", "sc_img_unauth_001");
    fd.append("file", new File([PNG_BYTES], "sc.png", { type: "image/png" }));
    const scImgRes = await shortcutIngestRoute(
      new NextRequest("http://127.0.0.1:3100/api/shortcut/ingest", {
        method: "POST",
        headers: { Authorization: `Bearer ${tokenA}` },
        body: fd,
      })
    );
    expect(scImgRes.status).toBe(403);
    expect((await scImgRes.json()).code).toBe("feature_not_enabled");

    // Zero Gemini calls, zero receipts stored, zero drafts created, saved API key preserved!
    expect(fetchSpy).toHaveBeenCalledTimes(0);
    expect(await repo.listReceiptUploads(userA.id)).toHaveLength(0);
    expect(
      (await repo.listTransactions(userA.id)).filter((t) => t.status === "draft")
    ).toHaveLength(0);
    const preservedCfg = await getAiConfigStore().getForOwner(userA.id);
    expect(preservedCfg).not.toBeNull();
    expect(preservedCfg?.status).toBe("verified");
  });

  it("preserves manual Apple Shortcut ingestion and historical receipt viewing when ai_receipt_scan is denied", async () => {
    // Manual expense, income, and transfer via Apple Shortcut MUST succeed for unentitled users
    for (const [idx, payload] of [
      {
        mode: "shortcut_form",
        type: "expense",
        amount_minor: 25000,
        account_id: briAId,
        text: "Makan siang",
        idempotency_key: "sc_manual_exp_001",
      },
      {
        mode: "shortcut_form",
        type: "income",
        amount_minor: 100000,
        account_id: briAId,
        text: "Bonus",
        idempotency_key: "sc_manual_inc_001",
      },
      {
        mode: "shortcut_form",
        type: "transfer",
        amount_minor: 50000,
        account_id: briAId,
        destination_account_id: tokpedAId,
        text: "Bayar kartu",
        idempotency_key: "sc_manual_trf_001",
      },
    ].entries()) {
      const res = await shortcutIngestRoute(
        new NextRequest("http://127.0.0.1:3100/api/shortcut/ingest", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${tokenA}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        })
      );
      expect(res.status, `manual shortcut case ${idx}`).toBe(201);
    }

    // Create a historical receipt while entitled, then revoke and verify GET /api/receipts still works
    await setFeatureEntitlementForLocalTest(userA.id, FEATURE_AI_RECEIPT_SCAN, true);
    await repo.createReceiptUpload(userA.id, {
      mime_type: "image/png",
      file_size_bytes: PNG_BYTES.byteLength,
      original_filename: "historical.png",
      retention_policy: "keep",
      bytes: PNG_BYTES,
      status: "extracted",
      extracted_payload: null,
    });
    await setFeatureEntitlementForLocalTest(userA.id, FEATURE_AI_RECEIPT_SCAN, false);

    loginAs(userA);
    const listRes = await listReceiptsRoute();
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.receipts).toHaveLength(1);
    expect(listJson.receipts[0].original_filename).toBe("historical.png");
  });

  it("enforces explicit account precedence, draft balance integrity, idempotent retry, cross-user isolation, and mid-workflow revocation on /api/quick-capture/receipt", async () => {
    await setFeatureEntitlementForLocalTest(userA.id, FEATURE_AI_RECEIPT_SCAN, true);
    await saveGeminiKey(userA.id);

    const fetchSpy = mockGeminiReceipt({
      merchant: "Kopi Nusantara",
      occurred_date: "2026-12-29",
      occurred_time: "11:30",
      total_minor: 45000,
      tax_minor: 0,
      service_charge_minor: 0,
      discount_minor: 0,
      payment_method_hint: "Tokopedia Card", // MUST be overridden by explicit BRI account_id
      currency: "IDR",
      receipt_number: null,
      suggested_category_name: "Makan",
      line_items: [{ name: "Kopi", quantity: 1, amount_minor: 45000 }],
      field_confidence: { merchant: 0.95, total_minor: 0.99 },
      unresolved_fields: [],
    });

    // Cross-user isolation: userB remains denied even though userA is enabled
    expect(await hasFeatureEntitlement(userB.id, FEATURE_AI_RECEIPT_SCAN)).toBe(false);

    loginAs(userA);

    // Cross-user account_id rejected
    const crossAccRes = await quickCaptureReceiptRoute(
      makeReceiptFormReq("http://127.0.0.1:3100/api/quick-capture/receipt", {
        accountId: bankBId,
        idempotencyKey: "qc_cross_acc_001",
      })
    );
    expect(crossAccRes.status).toBe(400);
    expect((await crossAccRes.json()).code).toBe("invalid_account");
    expect(fetchSpy).toHaveBeenCalledTimes(0);

    // Authorized scan with explicit BRI while AI hints Tokopedia Card -> BRI wins!
    const okRes = await quickCaptureReceiptRoute(
      makeReceiptFormReq("http://127.0.0.1:3100/api/quick-capture/receipt", {
        accountId: briAId,
        idempotencyKey: "qc_ok_bri_001",
        note: "Kopi pagi",
      })
    );
    expect(okRes.status).toBe(201);
    const okJson = await okRes.json();
    expect(okJson.transaction.status).toBe("draft");
    expect(okJson.transaction.account_id).toBe(briAId);
    expect(okJson.transaction.amount_minor).toBe(45000);
    expect(okJson.transaction.receipt_id).toBe(okJson.receipt_id);
    expect(okJson.account_name).toBe("BRI");
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Balance remains unchanged (no posted tx created)
    const postedTxs = (await repo.listTransactions(userA.id)).filter(
      (t) => t.status === "posted"
    );
    expect(postedTxs).toHaveLength(0);

    // Retrying with same idempotency_key returns 200 deduplicated WITHOUT calling Gemini again
    const retryRes = await quickCaptureReceiptRoute(
      makeReceiptFormReq("http://127.0.0.1:3100/api/quick-capture/receipt", {
        accountId: briAId,
        idempotencyKey: "qc_ok_bri_001",
        note: "Kopi pagi",
      })
    );
    expect(retryRes.status).toBe(200);
    const retryJson = await retryRes.json();
    expect(retryJson.deduplicated).toBe(true);
    expect(retryJson.transaction.id).toBe(okJson.transaction.id);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Mid-workflow revocation denies subsequent scan with 403 and zero Gemini calls
    await setFeatureEntitlementForLocalTest(userA.id, FEATURE_AI_RECEIPT_SCAN, false);
    const revokedRes = await quickCaptureReceiptRoute(
      makeReceiptFormReq("http://127.0.0.1:3100/api/quick-capture/receipt", {
        accountId: briAId,
        idempotencyKey: "qc_after_revoke_001",
      })
    );
    expect(revokedRes.status).toBe(403);
    expect((await revokedRes.json()).code).toBe("feature_not_enabled");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("returns 422 unreadable_receipt when AI returns null total_minor without fabricating values", async () => {
    await setFeatureEntitlementForLocalTest(userA.id, FEATURE_AI_RECEIPT_SCAN, true);
    await saveGeminiKey(userA.id);
    mockGeminiReceipt({
      merchant: "Struk Buram",
      occurred_date: null,
      occurred_time: null,
      total_minor: null,
      tax_minor: null,
      service_charge_minor: null,
      discount_minor: null,
      payment_method_hint: null,
      currency: "IDR",
      receipt_number: null,
      suggested_category_name: null,
      line_items: [],
      field_confidence: {},
      unresolved_fields: ["total_minor"],
    });

    loginAs(userA);
    const res = await quickCaptureReceiptRoute(
      makeReceiptFormReq("http://127.0.0.1:3100/api/quick-capture/receipt", {
        accountId: briAId,
        idempotencyKey: "qc_unreadable_001",
      })
    );
    expect(res.status).toBe(422);
    expect((await res.json()).code).toBe("unreadable_receipt");
    expect(await repo.listReceiptUploads(userA.id)).toHaveLength(0);
    expect(await repo.listTransactions(userA.id)).toHaveLength(0);
  });
});
