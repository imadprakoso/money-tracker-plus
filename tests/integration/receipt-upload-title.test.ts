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
import { LocalLedgerRepository } from "@/lib/data/local-repository";
import { LOCAL_SESSION_COOKIE } from "@/lib/auth";
import { signSessionToken } from "@/lib/security";
import { FEATURE_AI_RECEIPT_SCAN, setFeatureEntitlementForLocalTest } from "@/lib/entitlements";
import { POST as uploadReceiptRoute } from "@/app/api/receipts/upload/route";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-receipt-title-"));

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 1]);

function uploadReq(filename: string) {
  const fd = new FormData();
  fd.append("file", new File([PNG_BYTES], filename, { type: "image/png" }));
  fd.append("create_draft", "true");
  fd.append("retention_policy", "keep");
  return new NextRequest("http://127.0.0.1:3100/api/receipts/upload", {
    method: "POST",
    headers: {
      Origin: "http://127.0.0.1:3100",
    },
    body: fd,
  });
}

describe("POST /api/receipts/upload draft title cleanup (Slice B)", () => {
  let repo: LocalLedgerRepository;
  let userId: string;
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
    const user = (await repo.registerUser("receipt-title@example.com", "StrongPass123!", "Receipt QA"))!;
    userId = user.id;
    await setFeatureEntitlementForLocalTest(userId, FEATURE_AI_RECEIPT_SCAN, true);
    await repo.createAccount(userId, {
      name: "BCA QA",
      type: "bank",
      currency: "IDR",
      opening_balance_minor: 500_000,
    });
    cookieJar.clear();
    cookieJar.set(
      LOCAL_SESSION_COOKIE,
      signSessionToken({ userId: user.id, email: user.email })
    );

    const key = "sk-upload-deepseek-key-1234";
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
  });

  afterEach(() => {
    vi.restoreAllMocks();
    cookieJar.clear();
  });

  it("stores empty description with merchant when extraction identifies a merchant", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  merchant: "KA Coffeeshop & Roastery",
                  occurred_date: "2026-12-20",
                  occurred_time: "10:15",
                  total_minor: 45000,
                  tax_minor: 4091,
                  service_charge_minor: 0,
                  discount_minor: 0,
                  payment_method_hint: "BCA QA",
                  currency: "IDR",
                  receipt_number: null,
                  suggested_category_name: null,
                  line_items: [{ name: "Latte", quantity: 1, amount_minor: 40909 }],
                  field_confidence: { merchant: 0.96, total_minor: 0.98 },
                  unresolved_fields: ["receipt_number"],
                }),
              },
            },
          ],
        }),
        { status: 200 }
      )
    );

    const res = await uploadReceiptRoute(uploadReq("ka-coffee.png"));
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.draft_transaction_id).toBeTruthy();

    const txs = await repo.listTransactions(userId);
    expect(txs).toHaveLength(1);
    expect(txs[0].merchant).toBe("KA Coffeeshop & Roastery");
    expect(txs[0].description).toBe("");
    expect(txs[0].description).not.toMatch(/^Struk[: (]/i);
    expect(txs[0].input_source).toBe("receipt");
    expect(txs[0].status).toBe("draft");
  });

  it("stores original filename without Struk wrapper when merchant is absent", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  merchant: null,
                  occurred_date: "2026-12-20",
                  occurred_time: "10:15",
                  total_minor: 30000,
                  tax_minor: 0,
                  service_charge_minor: 0,
                  discount_minor: 0,
                  payment_method_hint: "BCA QA",
                  currency: "IDR",
                  receipt_number: null,
                  suggested_category_name: null,
                  line_items: [],
                  field_confidence: { total_minor: 0.9 },
                  unresolved_fields: ["merchant", "receipt_number"],
                }),
              },
            },
          ],
        }),
        { status: 200 }
      )
    );

    const res = await uploadReceiptRoute(uploadReq("kopi-tanpa-merchant.png"));
    expect(res.status).toBe(201);

    const txs = await repo.listTransactions(userId);
    expect(txs).toHaveLength(1);
    expect(txs[0].merchant).toBeNull();
    expect(txs[0].description).toBe("kopi-tanpa-merchant.png");
    expect(txs[0].description).not.toMatch(/^Struk[: (]/i);
    expect(txs[0].input_source).toBe("receipt");
    expect(txs[0].status).toBe("draft");
  });
});
