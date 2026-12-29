import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetLocalRepositoryCacheForTest } from "@/lib/data";
import { getAiConfigStore } from "@/lib/ai/config-store";
import { encryptAiSecret, formatKeyHint } from "@/lib/ai/crypto";
import { LocalLedgerRepository } from "@/lib/data/local-repository";
import { generatePersonalToken } from "@/lib/security";
import { FEATURE_AI_RECEIPT_SCAN, setFeatureEntitlementForLocalTest } from "@/lib/entitlements";
import { toLocalDate } from "@/domain/dates";

const hoisted = vi.hoisted(() => ({
  userId: "",
}));

vi.mock("@/lib/auth", () => ({
  requireSessionUser: vi.fn(async () => ({
    user: { id: hoisted.userId, email: "time-ingest@example.com" },
  })),
}));

vi.mock("@/lib/rate-limit/server", () => ({
  enforceServerRateLimit: vi.fn(async () => null),
}));

import { POST as shortcutIngestRoute } from "@/app/api/shortcut/ingest/route";
import { POST as receiptUploadRoute } from "@/app/api/receipts/upload/route";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-ingest-time-"));
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 1]);

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe("Shortcut & Receipt ingest real Jakarta timestamp preservation", () => {
  let repo: LocalLedgerRepository;
  let userId: string;
  let rawToken: string;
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

    repo = new LocalLedgerRepository(testDir);
    const user = (await repo.registerUser("time-ingest@example.com", "StrongPass123!", "Time QA"))!;
    userId = user.id;
    hoisted.userId = userId;
    await setFeatureEntitlementForLocalTest(userId, FEATURE_AI_RECEIPT_SCAN, true);
    await repo.createAccount(userId, {
      name: "BCA Mobile",
      type: "bank",
      currency: "IDR",
      opening_balance_minor: 5_000_000,
    });
    const tok = generatePersonalToken();
    rawToken = tok.rawToken;
    await repo.createPersonalToken(userId, {
      label: "iPhone Shortcut QA",
      token_hash: tok.tokenHash,
      token_prefix: tok.tokenPrefix,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function saveDeepSeekFlash() {
    const key = "sk-shortcut-time-key-1234";
    const enc = encryptAiSecret(key);
    await getAiConfigStore().upsertForOwner(userId, {
      provider: "deepseek",
      model: "deepseek-flash",
      ...enc,
      key_hint: formatKeyHint(key),
      status: "verified",
      last_tested_at: new Date().toISOString(),
      last_error_code: null,
    });
  }

  function mockReceiptResponse(payload: { occurred_date: string | null; occurred_time: string | null }) {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  merchant: "Kopi Pagi",
                  occurred_date: payload.occurred_date,
                  occurred_time: payload.occurred_time,
                  total_minor: 35000,
                  tax_minor: 0,
                  service_charge_minor: 0,
                  discount_minor: 0,
                  payment_method_hint: "BCA Mobile",
                  currency: "IDR",
                  receipt_number: null,
                  suggested_category_name: null,
                  line_items: [{ name: "Latte", quantity: 1, amount_minor: 35000 }],
                  field_confidence: { merchant: 0.9, total_minor: 0.95 },
                  unresolved_fields: [],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
  }

  it("uses real current instant for shortcut_form today when occurred_at is omitted", async () => {
    const before = Date.now();
    const res = await shortcutIngestRoute(
      new NextRequest("http://127.0.0.1:3100/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${rawToken}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "sc-today-1",
        },
        body: JSON.stringify({
          mode: "shortcut_form",
          type: "expense",
          amount_minor: 34000,
          account: "BCA Mobile",
          text: "Icip Buah Perumnas Pisang",
        }),
      })
    );
    expect(res.status).toBe(201);
    const { transaction_id } = await res.json();
    const tx = await repo.getTransaction(userId, transaction_id);
    expect(tx).not.toBeNull();
    expect(Math.abs(Date.parse(tx!.occurred_at) - before)).toBeLessThan(15_000);
  });

  it("accepts explicit valid occurred_at and rejects invalid or mismatched occurred_at on shortcut ingest", async () => {
    const okRes = await shortcutIngestRoute(
      new NextRequest("http://127.0.0.1:3100/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${rawToken}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "sc-explicit-1",
        },
        body: JSON.stringify({
          mode: "shortcut_form",
          type: "expense",
          amount_minor: 25000,
          account: "BCA Mobile",
          local_date: "2026-12-24",
          occurred_at: "2026-12-24T19:08:00+07:00",
          text: "Kopi 19.08",
        }),
      })
    );
    expect(okRes.status).toBe(201);
    const okTx = await repo.getTransaction(userId, (await okRes.json()).transaction_id);
    expect(okTx!.occurred_at).toBe("2026-12-24T12:08:00.000Z");

    const badRes = await shortcutIngestRoute(
      new NextRequest("http://127.0.0.1:3100/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${rawToken}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "sc-bad-1",
        },
        body: JSON.stringify({
          mode: "shortcut_form",
          type: "expense",
          amount_minor: 25000,
          account: "BCA Mobile",
          local_date: "2026-12-24",
          occurred_at: "2026-12-24T18:00:00Z", // 2026-12-25 01:00 WIB mismatch
          text: "Mismatch",
        }),
      })
    );
    expect(badRes.status).toBe(400);

    const offsetLessRes = await shortcutIngestRoute(
      new NextRequest("http://127.0.0.1:3100/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${rawToken}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "sc-offsetless-1",
        },
        body: JSON.stringify({
          mode: "shortcut_form",
          type: "expense",
          amount_minor: 25000,
          account: "BCA Mobile",
          local_date: "2026-12-24",
          occurred_at: "2026-12-24T19:08:00",
          text: "No offset",
        }),
      })
    );
    expect(offsetLessRes.status).toBe(400);
  });

  it("keeps safe Jakarta noon anchor for past shortcut_form local_date without occurred_at", async () => {
    const res = await shortcutIngestRoute(
      new NextRequest("http://127.0.0.1:3100/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${rawToken}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "sc-past-1",
        },
        body: JSON.stringify({
          mode: "shortcut_form",
          type: "expense",
          amount_minor: 15000,
          account: "BCA Mobile",
          local_date: "2026-12-10",
          text: "Old note",
        }),
      })
    );
    expect(res.status).toBe(201);
    const tx = await repo.getTransaction(userId, (await res.json()).transaction_id);
    expect(tx!.occurred_at).toBe("2026-12-10T05:00:00.000Z");
  });

  it("uses extracted receipt occurred_time on shortcut_image instead of 12.00 WIB", async () => {
    await saveDeepSeekFlash();
    mockReceiptResponse({ occurred_date: "2026-12-20", occurred_time: "09:15" });

    const fd = new FormData();
    fd.append("mode", "shortcut_image");
    fd.append("idempotency_key", "sc-img-time-1");
    fd.append("file", new File([PNG_BYTES], "receipt.png", { type: "image/png" }));

    const res = await shortcutIngestRoute(
      new NextRequest("http://127.0.0.1:3100/api/shortcut/ingest", {
        method: "POST",
        headers: { Authorization: `Bearer ${rawToken}` },
        body: fd,
      })
    );
    expect(res.status).toBe(201);
    const tx = await repo.getTransaction(userId, (await res.json()).transaction_id);
    expect(tx!.local_date).toBe("2026-12-20");
    expect(tx!.occurred_at).toBe("2026-12-20T02:15:00.000Z");
  });

  it("preserves extracted occurred_time and today real-time fallback on /api/receipts/upload", async () => {
    await saveDeepSeekFlash();

    mockReceiptResponse({ occurred_date: "2026-12-20", occurred_time: "08:45" });
    const fd1 = new FormData();
    fd1.append("create_draft", "true");
    fd1.append("file", new File([PNG_BYTES], "r1.png", { type: "image/png" }));
    const res1 = await receiptUploadRoute(
      new NextRequest("http://127.0.0.1:3100/api/receipts/upload", {
        method: "POST",
        body: fd1,
      })
    );
    expect(res1.status).toBe(201);
    const tx1 = await repo.getTransaction(userId, (await res1.json()).draft_transaction_id);
    expect(tx1!.occurred_at).toBe("2026-12-20T01:45:00.000Z");

    const before = Date.now();
    const today = toLocalDate(new Date());
    mockReceiptResponse({ occurred_date: today, occurred_time: null });
    const fd2 = new FormData();
    fd2.append("create_draft", "true");
    fd2.append("file", new File([PNG_BYTES], "r2.png", { type: "image/png" }));
    const res2 = await receiptUploadRoute(
      new NextRequest("http://127.0.0.1:3100/api/receipts/upload", {
        method: "POST",
        body: fd2,
      })
    );
    expect(res2.status).toBe(201);
    const tx2 = await repo.getTransaction(userId, (await res2.json()).draft_transaction_id);
    expect(Math.abs(Date.parse(tx2!.occurred_at) - before)).toBeLessThan(15_000);
  });
});
