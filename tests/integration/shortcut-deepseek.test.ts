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
import { POST as shortcutIngestRoute } from "@/app/api/shortcut/ingest/route";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-shortcut-ds-"));

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 1]);
const PDF_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a]);

function receiptFormReq(
  rawToken: string,
  opts: {
    file: File;
    idempotencyKey: string;
    text?: string;
    mode?: string;
  }
) {
  const fd = new FormData();
  fd.append("mode", opts.mode ?? "shortcut_image");
  fd.append("idempotency_key", opts.idempotencyKey);
  if (opts.text) fd.append("text", opts.text);
  fd.append("file", opts.file);
  return new NextRequest("http://127.0.0.1:3100/api/shortcut/ingest", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${rawToken}`,
    },
    body: fd,
  });
}

describe("POST /api/shortcut/ingest DeepSeek Flash safety & draft-only invariants", () => {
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
    const user = (await repo.registerUser("shortcut@example.com", "StrongPass123!", "Shortcut QA"))!;
    userId = user.id;
    await setFeatureEntitlementForLocalTest(userId, FEATURE_AI_RECEIPT_SCAN, true);
    await repo.createAccount(userId, {
      name: "Bank Shortcut",
      type: "bank",
      currency: "IDR",
      opening_balance_minor: 500_000,
    });
    const tok = generatePersonalToken();
    rawToken = tok.rawToken;
    await repo.createPersonalToken(userId, {
      label: "Shortcut QA",
      token_hash: tok.tokenHash,
      token_prefix: tok.tokenPrefix,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.env.APP_ENV = "test";
  });

  async function saveDeepSeekModel(model: "deepseek-flash" | "deepseek-chat") {
    const key = "sk-shortcut-deepseek-key-1234";
    const enc = encryptAiSecret(key);
    await getAiConfigStore().upsertForOwner(userId, {
      provider: "deepseek",
      model,
      ...enc,
      key_hint: formatKeyHint(key),
      status: "verified",
      last_tested_at: new Date().toISOString(),
      last_error_code: null,
    });
  }

  it("extracts deepseek-flash PNG into 1 receipt + 1 draft transaction and stays idempotent on retry", async () => {
    await saveDeepSeekModel("deepseek-flash");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  merchant: "Kopi Shortcut",
                  occurred_date: "2026-12-20",
                  occurred_time: "09:00",
                  total_minor: 35000,
                  tax_minor: 3468,
                  service_charge_minor: 0,
                  discount_minor: 0,
                  payment_method_hint: "Bank Shortcut",
                  currency: "IDR",
                  receipt_number: null,
                  suggested_category_name: null,
                  line_items: [{ name: "Americano", quantity: 1, amount_minor: 31532 }],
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

    const req1 = receiptFormReq(rawToken, {
      file: new File([PNG_BYTES], "kopi.png", { type: "image/png" }),
      idempotencyKey: "sc-flash-ok-1",
    });
    const res1 = await shortcutIngestRoute(req1);
    expect(res1.status).toBe(201);
    const json1 = await res1.json();
    expect(json1.status).toBe("draft");
    expect(json1.amount_minor).toBe(35000);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const receipts = await repo.listReceiptUploads(userId);
    const txs = await repo.listTransactions(userId);
    expect(receipts).toHaveLength(1);
    expect(txs).toHaveLength(1);
    expect(txs[0].status).toBe("draft");
    expect(txs[0].merchant).toBe("Kopi Shortcut");
    expect(txs[0].description).toBe("");
    expect(txs[0].description).not.toMatch(/^Struk[: (]/i);
    expect(txs[0].receipt_id).toBe(receipts[0].id);

    // Retry with same idempotency key returns duplicate_retry without calling provider or duplicating
    const req2 = receiptFormReq(rawToken, {
      file: new File([PNG_BYTES], "kopi.png", { type: "image/png" }),
      idempotencyKey: "sc-flash-ok-1",
    });
    const res2 = await shortcutIngestRoute(req2);
    expect(res2.status).toBe(200);
    const json2 = await res2.json();
    expect(json2.duplicate_retry).toBe(true);
    expect(json2.transaction_id).toBe(json1.transaction_id);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(await repo.listReceiptUploads(userId)).toHaveLength(1);
    expect(await repo.listTransactions(userId)).toHaveLength(1);
  });

  it("preserves user-supplied Shortcut text alongside extracted merchant as draft", async () => {
    await saveDeepSeekModel("deepseek-flash");
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  merchant: "Kopi Shortcut",
                  occurred_date: "2026-12-20",
                  occurred_time: "09:00",
                  total_minor: 35000,
                  tax_minor: 3468,
                  service_charge_minor: 0,
                  discount_minor: 0,
                  payment_method_hint: "Bank Shortcut",
                  currency: "IDR",
                  receipt_number: null,
                  suggested_category_name: null,
                  line_items: [{ name: "Americano", quantity: 1, amount_minor: 31532 }],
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

    const res = await shortcutIngestRoute(
      receiptFormReq(rawToken, {
        file: new File([PNG_BYTES], "kopi.png", { type: "image/png" }),
        idempotencyKey: "sc-flash-text-1",
        text: "Kopi pagi dengan tim",
      })
    );
    expect(res.status).toBe(201);

    const txs = await repo.listTransactions(userId);
    expect(txs).toHaveLength(1);
    expect(txs[0].status).toBe("draft");
    expect(txs[0].merchant).toBe("Kopi Shortcut");
    expect(txs[0].description).toBe("Kopi pagi dengan tim");
  });

  it("rejects deepseek-flash PDF and legacy deepseek-chat image before fetch with zero mutation", async () => {
    await saveDeepSeekModel("deepseek-flash");
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const pdfRes = await shortcutIngestRoute(
      receiptFormReq(rawToken, {
        file: new File([PDF_BYTES], "struk.pdf", { type: "application/pdf" }),
        idempotencyKey: "sc-flash-pdf-1",
      })
    );
    expect(pdfRes.status).toBe(422);
    const pdfJson = await pdfRes.json();
    expect(pdfJson.code).toBe("receipt_pdf_unsupported");
    expect(pdfJson.message).not.toMatch(/\bgif\b/i);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await repo.listReceiptUploads(userId)).toHaveLength(0);
    expect(await repo.listTransactions(userId)).toHaveLength(0);

    await saveDeepSeekModel("deepseek-chat");
    const legacyRes = await shortcutIngestRoute(
      receiptFormReq(rawToken, {
        file: new File([PNG_BYTES], "struk.png", { type: "image/png" }),
        idempotencyKey: "sc-legacy-img-1",
      })
    );
    expect(legacyRes.status).toBe(422);
    expect((await legacyRes.json()).code).toBe("receipt_vision_unsupported");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await repo.listReceiptUploads(userId)).toHaveLength(0);
    expect(await repo.listTransactions(userId)).toHaveLength(0);
  });

  it("persists zero receipt/transaction on extraction failure or fallback NLP failure", async () => {
    await saveDeepSeekModel("deepseek-flash");

    // 1. Direct extraction failure (500 from upstream)
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("Upstream error", { status: 500 })
    );
    const failRes = await shortcutIngestRoute(
      receiptFormReq(rawToken, {
        file: new File([PNG_BYTES], "fail.png", { type: "image/png" }),
        idempotencyKey: "sc-extract-fail-1",
      })
    );
    expect(failRes.status).toBe(422);
    expect((await failRes.json()).code).toBe("extraction_failed");
    expect(await repo.listReceiptUploads(userId)).toHaveLength(0);
    expect(await repo.listTransactions(userId)).toHaveLength(0);

    // 2. Blurry image returns total_minor: null, fallback text NLP fails -> zero receipt persisted!
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    merchant: null,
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
                    unresolved_fields: ["total_minor", "merchant"],
                  }),
                },
              },
            ],
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(new Response("NLP upstream failure", { status: 500 }));

    const nlpFailRes = await shortcutIngestRoute(
      receiptFormReq(rawToken, {
        file: new File([PNG_BYTES], "blurry.png", { type: "image/png" }),
        text: "Beli makan tadi siang",
        idempotencyKey: "sc-nlp-fail-1",
      })
    );
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(nlpFailRes.status).toBe(422);
    expect((await nlpFailRes.json()).code).toBe("extraction_failed");
    expect(await repo.listReceiptUploads(userId)).toHaveLength(0);
    expect(await repo.listTransactions(userId)).toHaveLength(0);
  });

  it("handles ConfigurationError safely without uncaught 500 or mutation", async () => {
    await saveDeepSeekModel("deepseek-flash");
    process.env.AI_CONFIG_ENCRYPTION_KEY = "malformed-short-key";

    const res = await shortcutIngestRoute(
      receiptFormReq(rawToken, {
        file: new File([PNG_BYTES], "cfg.png", { type: "image/png" }),
        idempotencyKey: "sc-cfg-err-1",
      })
    );
    expect(res.status).toBe(503);
    const json = await res.json();
    expect(json.code).toBe("AI_ENCRYPTION_KEY_INVALID");
    expect(await repo.listReceiptUploads(userId)).toHaveLength(0);
    expect(await repo.listTransactions(userId)).toHaveLength(0);
  });
});
