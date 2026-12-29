import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetLocalRepositoryCacheForTest } from "@/lib/data";
import { getAiConfigStore } from "@/lib/ai/config-store";
import { encryptAiSecret, formatKeyHint } from "@/lib/ai/crypto";
import { LocalLedgerRepository } from "@/lib/data/local-repository";
import { generatePersonalToken, MAX_RECEIPT_SIZE_BYTES } from "@/lib/security";
import { FEATURE_AI_RECEIPT_SCAN, setFeatureEntitlementForLocalTest } from "@/lib/entitlements";
import { POST as shortcutIngestRoute } from "@/app/api/shortcut/ingest/route";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-shortcut-img-"));

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

// Minimal valid synthetic JPEG header bytes
const JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
  0x00, 0x01, 0x00, 0x00, 0xff, 0xd9,
]);

function buildRawMultipart(params: {
  boundary: string;
  fields: Array<{ name: string; value: string }>;
  file?: { name: string; filename: string; contentType: string; bytes: Uint8Array };
}): ArrayBuffer {
  const chunks: Uint8Array[] = [];
  for (const field of params.fields) {
    chunks.push(
      Buffer.from(
        `--${params.boundary}\r\n` +
          `Content-Disposition: form-data; name="${field.name}"\r\n\r\n` +
          `${field.value}\r\n`,
        "utf8"
      )
    );
  }
  if (params.file) {
    chunks.push(
      Buffer.from(
        `--${params.boundary}\r\n` +
          `Content-Disposition: form-data; name="${params.file.name}"; filename="${params.file.filename}"\r\n` +
          `Content-Type: ${params.file.contentType}\r\n\r\n`,
        "utf8"
      )
    );
    chunks.push(params.file.bytes);
    chunks.push(Buffer.from("\r\n", "utf8"));
  }
  chunks.push(Buffer.from(`--${params.boundary}--\r\n`, "utf8"));
  const total = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const ab = new ArrayBuffer(total);
  const view = new Uint8Array(ab);
  let offset = 0;
  for (const c of chunks) {
    view.set(c, offset);
    offset += c.byteLength;
  }
  return ab;
}

describe("POST /api/shortcut/ingest image upload parsing & security regressions", () => {
  let repo: LocalLedgerRepository;
  let userAId: string;
  let tokenA: string;
  let userBId: string;
  let tokenB: string;
  let revokedToken: string;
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
    const uA = (await repo.registerUser("user-a@example.com", "StrongPass123!", "User A"))!;
    userAId = uA.id;
    await setFeatureEntitlementForLocalTest(userAId, FEATURE_AI_RECEIPT_SCAN, true);
    await repo.createAccount(userAId, {
      name: "BCA A",
      type: "bank",
      currency: "IDR",
      opening_balance_minor: 1_000_000,
    });
    const tA = generatePersonalToken();
    tokenA = tA.rawToken;
    await repo.createPersonalToken(userAId, {
      label: "iPhone A",
      token_hash: tA.tokenHash,
      token_prefix: tA.tokenPrefix,
    });

    const tRev = generatePersonalToken();
    revokedToken = tRev.rawToken;
    const createdRev = await repo.createPersonalToken(userAId, {
      label: "Revoked Token",
      token_hash: tRev.tokenHash,
      token_prefix: tRev.tokenPrefix,
    });
    await repo.revokePersonalToken(userAId, createdRev.id);

    const uB = (await repo.registerUser("user-b@example.com", "StrongPass123!", "User B"))!;
    userBId = uB.id;
    await setFeatureEntitlementForLocalTest(userBId, FEATURE_AI_RECEIPT_SCAN, true);
    await repo.createAccount(userBId, {
      name: "BCA B",
      type: "bank",
      currency: "IDR",
      opening_balance_minor: 2_000_000,
    });
    const tB = generatePersonalToken();
    tokenB = tB.rawToken;
    await repo.createPersonalToken(userBId, {
      label: "iPhone B",
      token_hash: tB.tokenHash,
      token_prefix: tB.tokenPrefix,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function saveDeepSeekFlash(ownerId: string) {
    const key = "sk-shortcut-img-key-1234";
    const enc = encryptAiSecret(key);
    await getAiConfigStore().upsertForOwner(ownerId, {
      provider: "deepseek",
      model: "deepseek-flash",
      ...enc,
      key_hint: formatKeyHint(key),
      status: "verified",
      last_tested_at: new Date().toISOString(),
      last_error_code: null,
    });
  }

  function mockReceiptVision(
    merchant = "Indomaret Struk",
    totalMinor = 42500,
    options?: {
      payment_method_hint?: string | null;
      suggested_category_name?: string | null;
    }
  ) {
    return vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  merchant,
                  occurred_date: "2026-12-25",
                  occurred_time: "09:10",
                  total_minor: totalMinor,
                  tax_minor: 0,
                  service_charge_minor: 0,
                  discount_minor: 0,
                  payment_method_hint: options?.payment_method_hint ?? null,
                  currency: "IDR",
                  receipt_number: null,
                  suggested_category_name: options?.suggested_category_name ?? null,
                  line_items: [{ name: "Snack", quantity: 1, amount_minor: totalMinor }],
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

  it("handles valid JSON manual shortcut_form transaction", async () => {
    const res = await shortcutIngestRoute(
      new NextRequest("http://127.0.0.1:3100/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "manual-json-1",
        },
        body: JSON.stringify({
          mode: "shortcut_form",
          type: "expense",
          amount_minor: 15000,
          account: "BCA A",
          text: "Parkir manual",
        }),
      })
    );
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.code).toBe("draft_created");
    expect(json.status).toBe("draft");
    expect(json.amount_minor).toBe(15000);
  });

  it("accepts valid multipart JPEG receipt (normal & mixed-case Content-Type) with and without notes", async () => {
    await saveDeepSeekFlash(userAId);
    const fetchSpy = mockReceiptVision();

    // Standard multipart with optional note
    const fd1 = new FormData();
    fd1.append("mode", "shortcut_image");
    fd1.append("text", "Struk makan siang");
    fd1.append("file", new File([JPEG_BYTES], "camera.jpg", { type: "image/jpeg" }));
    const res1 = await shortcutIngestRoute(
      new NextRequest("http://127.0.0.1:3100/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Idempotency-Key": "mp-jpeg-note-1",
        },
        body: fd1,
      })
    );
    expect(res1.status).toBe(201);
    const json1 = await res1.json();
    expect(json1.status).toBe("draft");
    expect(json1.amount_minor).toBe(42500);

    // Mixed-case Multipart/Form-Data without optional note
    const boundary = "----ShortcutMixedCase123";
    const rawBody = buildRawMultipart({
      boundary,
      fields: [{ name: "mode", value: "shortcut_image" }],
      file: {
        name: "file",
        filename: "gallery.jpeg",
        contentType: "image/jpeg",
        bytes: JPEG_BYTES,
      },
    });
    const res2 = await shortcutIngestRoute(
      new NextRequest("http://127.0.0.1:3100/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Content-Type": `Multipart/Form-Data; boundary=${boundary}`,
          "Idempotency-Key": "mp-jpeg-nonote-2",
        },
        body: rawBody,
      })
    );
    expect(res2.status).toBe(201);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const txs = await repo.listTransactions(userAId);
    expect(txs).toHaveLength(2);
    expect(txs.find((t) => t.id === json1.transaction_id)?.description).toBe("Struk makan siang");
  });

  it("recovers camera/gallery multipart JPEG body even when client sends conflicting Content-Type: application/json", async () => {
    await saveDeepSeekFlash(userAId);
    mockReceiptVision("Camera Override Test", 55000);

    const boundary = "----WebKitFormBoundaryShortcutOverride";
    const rawBody = buildRawMultipart({
      boundary,
      fields: [
        { name: "mode", value: "shortcut_image" },
        { name: "text", value: "Dari kamera iPhone" },
      ],
      file: {
        name: "file",
        filename: "converted.jpg",
        contentType: "image/jpeg",
        bytes: JPEG_BYTES,
      },
    });

    const res = await shortcutIngestRoute(
      new NextRequest("http://127.0.0.1:3100/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "mp-override-json-1",
        },
        body: rawBody,
      })
    );
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.status).toBe("draft");
    expect(json.amount_minor).toBe(55000);
  });

  it("normalizes image/jpg and application/octet-stream JPEG uploads while still rejecting spoofed MIME", async () => {
    await saveDeepSeekFlash(userAId);
    mockReceiptVision("Gallery Octet", 18000);

    const boundary = "----ShortcutMimeTest";
    const jpgAliasBody = buildRawMultipart({
      boundary,
      fields: [{ name: "mode", value: "shortcut_image" }],
      file: {
        name: "file",
        filename: "photo.jpg",
        contentType: "image/jpg",
        bytes: JPEG_BYTES,
      },
    });
    const res1 = await shortcutIngestRoute(
      new NextRequest("http://127.0.0.1:3100/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Content-Type": `multipart/form-data; boundary=${boundary}`,
          "Idempotency-Key": "mime-jpg-1",
        },
        body: jpgAliasBody,
      })
    );
    expect(res1.status).toBe(201);

    const octetBody = buildRawMultipart({
      boundary,
      fields: [{ name: "mode", value: "shortcut_image" }],
      file: {
        name: "file",
        filename: "photo.bin",
        contentType: "application/octet-stream",
        bytes: JPEG_BYTES,
      },
    });
    const res2 = await shortcutIngestRoute(
      new NextRequest("http://127.0.0.1:3100/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Content-Type": `multipart/form-data; boundary=${boundary}`,
          "Idempotency-Key": "mime-octet-1",
        },
        body: octetBody,
      })
    );
    expect(res2.status).toBe(201);

    // Spoofed explicit image/png with JPEG magic bytes MUST still be rejected
    const spoofBody = buildRawMultipart({
      boundary,
      fields: [{ name: "mode", value: "shortcut_image" }],
      file: {
        name: "file",
        filename: "spoof.png",
        contentType: "image/png",
        bytes: JPEG_BYTES,
      },
    });
    const resSpoof = await shortcutIngestRoute(
      new NextRequest("http://127.0.0.1:3100/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Content-Type": `multipart/form-data; boundary=${boundary}`,
          "Idempotency-Key": "mime-spoof-1",
        },
        body: spoofBody,
      })
    );
    expect(resSpoof.status).toBe(400);
    expect((await resSpoof.json()).code).toBe("extraction_failed");
  });

  it("supports urlencoded shortcut_form and returns clear non-JSON error for urlencoded shortcut_image", async () => {
    const manualRes = await shortcutIngestRoute(
      new NextRequest("http://127.0.0.1:3100/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Content-Type": "application/x-www-form-urlencoded",
          "Idempotency-Key": "urlenc-form-1",
        },
        body: new URLSearchParams({
          mode: "shortcut_form",
          type: "expense",
          amount_minor: "21000",
          account: "BCA A",
          text: "Form urlencoded manual",
        }).toString(),
      })
    );
    expect(manualRes.status).toBe(201);
    expect((await manualRes.json()).amount_minor).toBe(21000);

    const imgUrlEncRes = await shortcutIngestRoute(
      new NextRequest("http://127.0.0.1:3100/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Content-Type": "application/x-www-form-urlencoded",
          "Idempotency-Key": "urlenc-img-1",
        },
        body: new URLSearchParams({
          mode: "shortcut_image",
          text: "Struk",
          file: "IMG_1234.jpg",
        }).toString(),
      })
    );
    expect(imgUrlEncRes.status).toBe(400);
    const json = await imgUrlEncRes.json();
    expect(json.code).toBe("missing_information");
    expect(json.message).not.toBe("Invalid JSON payload.");
    expect(json.message).toMatch(/multipart\/form-data/i);
    expect(json.message).toMatch(/File/i);
  });

  it("rejects missing image in shortcut_image mode with 400 and zero mutation/OCR call", async () => {
    await saveDeepSeekFlash(userAId);
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const fd = new FormData();
    fd.append("mode", "shortcut_image");
    fd.append("text", "Struk lupa dilampirkan");
    const resMp = await shortcutIngestRoute(
      new NextRequest("http://127.0.0.1:3100/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Idempotency-Key": "missing-img-mp",
        },
        body: fd,
      })
    );
    expect(resMp.status).toBe(400);
    expect((await resMp.json()).code).toBe("missing_information");

    const resFileAsText = await shortcutIngestRoute(
      new NextRequest("http://127.0.0.1:3100/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "missing-img-json",
        },
        body: JSON.stringify({
          mode: "shortcut_image",
          text: "Not a file",
          file: "IMG_1234.jpg",
        }),
      })
    );
    expect(resFileAsText.status).toBe(400);
    expect((await resFileAsText.json()).code).toBe("missing_information");

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await repo.listReceiptUploads(userAId)).toHaveLength(0);
    expect(await repo.listTransactions(userAId)).toHaveLength(0);
  });

  it("rejects missing, invalid, and revoked Bearer API tokens with 401", async () => {
    for (const header of [undefined, "Bearer wrong_token", `Bearer ${revokedToken}`]) {
      const headers: Record<string, string> = { "Idempotency-Key": "auth-check" };
      if (header) headers.Authorization = header;
      const res = await shortcutIngestRoute(
        new NextRequest("http://127.0.0.1:3100/api/shortcut/ingest", {
          method: "POST",
          headers,
          body: JSON.stringify({ mode: "shortcut_form", amount_minor: 10000 }),
        })
      );
      expect(res.status).toBe(401);
      expect((await res.json()).code).toBe("authentication_failed");
    }
  });

  it("deduplicates duplicate Idempotency-Key on multipart JPEG and isolates cross-user tenants", async () => {
    await saveDeepSeekFlash(userAId);
    await saveDeepSeekFlash(userBId);
    const fetchSpy = mockReceiptVision("Shared Key Struk", 30000);

    const makeReq = (tok: string) => {
      const fd = new FormData();
      fd.append("mode", "shortcut_image");
      fd.append("file", new File([JPEG_BYTES], "receipt.jpg", { type: "image/jpeg" }));
      return new NextRequest("http://127.0.0.1:3100/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tok}`,
          "Idempotency-Key": "shared-idem-key-1",
        },
        body: fd,
      });
    };

    const a1 = await shortcutIngestRoute(makeReq(tokenA));
    expect(a1.status).toBe(201);
    const a1Json = await a1.json();

    const a2 = await shortcutIngestRoute(makeReq(tokenA));
    expect(a2.status).toBe(200);
    const a2Json = await a2.json();
    expect(a2Json.duplicate_retry).toBe(true);
    expect(a2Json.transaction_id).toBe(a1Json.transaction_id);

    // Same Idempotency-Key for User B must create User B's own isolated draft
    const b1 = await shortcutIngestRoute(makeReq(tokenB));
    expect(b1.status).toBe(201);
    const b1Json = await b1.json();
    expect(b1Json.transaction_id).not.toBe(a1Json.transaction_id);

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(await repo.listTransactions(userAId)).toHaveLength(1);
    expect(await repo.listTransactions(userBId)).toHaveLength(1);
    expect((await repo.listTransactions(userAId))[0].owner_id).toBe(userAId);
    expect((await repo.listTransactions(userBId))[0].owner_id).toBe(userBId);
  });

  it("rejects malformed JSON, empty body, malformed multipart, and oversized files with zero mutation", async () => {
    const badJson = await shortcutIngestRoute(
      new NextRequest("http://127.0.0.1:3100/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "mal-json-1",
        },
        body: "{not-json",
      })
    );
    expect(badJson.status).toBe(400);
    expect((await badJson.json()).message).toBe("Invalid JSON payload.");

    const emptyBody = await shortcutIngestRoute(
      new NextRequest("http://127.0.0.1:3100/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Idempotency-Key": "mal-empty-1",
        },
      })
    );
    expect(emptyBody.status).toBe(400);

    const badMp = await shortcutIngestRoute(
      new NextRequest("http://127.0.0.1:3100/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Content-Type": "multipart/form-data; boundary=broken",
          "Idempotency-Key": "mal-mp-1",
        },
        body: "not really multipart",
      })
    );
    expect(badMp.status).toBe(400);

    const oversizedBytes = new Uint8Array(MAX_RECEIPT_SIZE_BYTES + 10);
    oversizedBytes.set(JPEG_BYTES.slice(0, 4), 0);
    const fdBig = new FormData();
    fdBig.append("mode", "shortcut_image");
    fdBig.append("file", new File([oversizedBytes], "huge.jpg", { type: "image/jpeg" }));
    const bigRes = await shortcutIngestRoute(
      new NextRequest("http://127.0.0.1:3100/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA}`,
          "Idempotency-Key": "mal-big-1",
        },
        body: fdBig,
      })
    );
    expect(bigRes.status).toBe(413);
    expect((await bigRes.json()).code).toBe("file_too_large");

    expect(await repo.listTransactions(userAId)).toHaveLength(0);
    expect(await repo.listReceiptUploads(userAId)).toHaveLength(0);
  });

  describe("explicit account_id and category_id precedence over AI receipt hints", () => {
    async function setupMultiAccountUser() {
      const tokopediaAccount = await repo.createAccount(userAId, {
        name: "Tokopedia Card",
        type: "credit_card",
        currency: "IDR",
        opening_balance_minor: 0,
      });
      const briAccount = await repo.createAccount(userAId, {
        name: "BRI",
        type: "bank",
        currency: "IDR",
        opening_balance_minor: 500_000,
      });
      const foodCategory = await repo.createCategory(userAId, {
        name: "Explicit Food",
        kind: "expense",
      });
      const shoppingCategory = await repo.createCategory(userAId, {
        name: "AI Shopping",
        kind: "expense",
      });
      const userBAccount = (await repo.listAccounts(userBId, false))[0];
      await saveDeepSeekFlash(userAId);
      return { tokopediaAccount, briAccount, foodCategory, shoppingCategory, userBAccount };
    }

    function makeImageReq(params: {
      token?: string;
      idempotencyKey: string;
      fields?: Record<string, string>;
    }) {
      const fd = new FormData();
      fd.append("mode", "shortcut_image");
      fd.append("file", new File([JPEG_BYTES], "receipt.jpg", { type: "image/jpeg" }));
      for (const [k, v] of Object.entries(params.fields ?? {})) {
        fd.append(k, v);
      }
      return new NextRequest("http://127.0.0.1:3100/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${params.token ?? tokenA}`,
          "Idempotency-Key": params.idempotencyKey,
        },
        body: fd,
      });
    }

    it("lets explicit BRI account_id and explicit category_id win over conflicting AI hints", async () => {
      const { briAccount, foodCategory, shoppingCategory } = await setupMultiAccountUser();
      mockReceiptVision("Tokopedia Merchant", 75000, {
        payment_method_hint: "Tokopedia Card",
        suggested_category_name: shoppingCategory.name,
      });

      const res = await shortcutIngestRoute(
        makeImageReq({
          idempotencyKey: "explicit-bri-beats-ai-1",
          fields: {
            account_id: briAccount.id,
            category_id: foodCategory.id,
          },
        })
      );
      expect(res.status).toBe(201);
      const json = await res.json();
      expect(json.status).toBe("draft");
      expect(json.amount_minor).toBe(75000);

      const saved = (await repo.listTransactions(userAId)).find(
        (t) => t.id === json.transaction_id
      );
      expect(saved?.account_id).toBe(briAccount.id);
      expect(saved?.category_id).toBe(foodCategory.id);

      const receipts = await repo.listReceiptUploads(userAId);
      expect(receipts).toHaveLength(1);
      expect(receipts[0].extracted_payload?.payment_method_hint).toBe("Tokopedia Card");
      expect(receipts[0].extracted_payload?.suggested_category_name).toBe(shoppingCategory.name);
    });

    it("keeps explicit account_id when AI returns no payment_method_hint", async () => {
      const { briAccount } = await setupMultiAccountUser();
      mockReceiptVision("Warung Makan", 32000, { payment_method_hint: null });

      const res = await shortcutIngestRoute(
        makeImageReq({
          idempotencyKey: "explicit-bri-no-ai-hint-1",
          fields: { account_id: briAccount.id },
        })
      );
      expect(res.status).toBe(201);
      const json = await res.json();
      const saved = (await repo.listTransactions(userAId)).find(
        (t) => t.id === json.transaction_id
      );
      expect(saved?.account_id).toBe(briAccount.id);
    });

    it("preserves AI account inference and default fallback when account_id is absent", async () => {
      const { tokopediaAccount } = await setupMultiAccountUser();
      const defaultAccount = (await repo.listAccounts(userAId, false))[0];
      mockReceiptVision("Tokopedia Online", 99000, {
        payment_method_hint: "Tokopedia Card",
      });

      const resAi = await shortcutIngestRoute(
        makeImageReq({ idempotencyKey: "no-explicit-ai-infer-1" })
      );
      expect(resAi.status).toBe(201);
      const aiJson = await resAi.json();
      const aiSaved = (await repo.listTransactions(userAId)).find(
        (t) => t.id === aiJson.transaction_id
      );
      expect(aiSaved?.account_id).toBe(tokopediaAccount.id);

      vi.restoreAllMocks();
      mockReceiptVision("Toko Tanpa Hint", 45000, {
        payment_method_hint: null,
      });
      const resFallback = await shortcutIngestRoute(
        makeImageReq({ idempotencyKey: "no-explicit-fallback-1" })
      );
      expect(resFallback.status).toBe(201);
      const fbJson = await resFallback.json();
      const fbSaved = (await repo.listTransactions(userAId)).find(
        (t) => t.id === fbJson.transaction_id
      );
      expect(fbSaved?.account_id).toBe(defaultAccount.id);
    });

    it("rejects explicitly conflicting client-supplied account_id and account name", async () => {
      const { briAccount } = await setupMultiAccountUser();
      mockReceiptVision("Conflict Test", 50000, { payment_method_hint: "BRI" });

      const res = await shortcutIngestRoute(
        makeImageReq({
          idempotencyKey: "explicit-client-conflict-1",
          fields: {
            account_id: briAccount.id,
            account: "Tokopedia Card",
          },
        })
      );
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.code).toBe("conflicting_reference");
      expect(await repo.listTransactions(userAId)).toHaveLength(0);
      expect(await repo.listReceiptUploads(userAId)).toHaveLength(0);
    });

    it("rejects malformed and nonexistent account_id even when AI returns a valid account hint", async () => {
      await setupMultiAccountUser();
      mockReceiptVision("Invalid ID Test", 25000, {
        payment_method_hint: "Tokopedia Card",
      });

      const malformedRes = await shortcutIngestRoute(
        makeImageReq({
          idempotencyKey: "invalid-malformed-id-1",
          fields: { account_id: "not-a-uuid" },
        })
      );
      expect(malformedRes.status).toBe(400);
      expect((await malformedRes.json()).code).toBe("invalid_reference");

      const missingRes = await shortcutIngestRoute(
        makeImageReq({
          idempotencyKey: "invalid-missing-id-1",
          fields: { account_id: "00000000-0000-4000-8000-000000000099" },
        })
      );
      expect(missingRes.status).toBe(400);
      expect((await missingRes.json()).code).toBe("invalid_reference");

      expect(await repo.listTransactions(userAId)).toHaveLength(0);
      expect(await repo.listReceiptUploads(userAId)).toHaveLength(0);
    });

    it("rejects cross-user account_id even when AI returns a valid account hint", async () => {
      const { userBAccount } = await setupMultiAccountUser();
      mockReceiptVision("Cross User Test", 60000, {
        payment_method_hint: "Tokopedia Card",
      });

      const res = await shortcutIngestRoute(
        makeImageReq({
          idempotencyKey: "cross-user-id-1",
          fields: { account_id: userBAccount.id },
        })
      );
      expect(res.status).toBe(400);
      expect((await res.json()).code).toBe("invalid_reference");
      expect(await repo.listTransactions(userAId)).toHaveLength(0);
      expect(await repo.listTransactions(userBId)).toHaveLength(0);
      expect(await repo.listReceiptUploads(userAId)).toHaveLength(0);
    });

    it("preserves idempotency deduplication on shortcut_image with explicit account_id", async () => {
      const { briAccount } = await setupMultiAccountUser();
      const fetchSpy = mockReceiptVision("Idem BRI Test", 88000, {
        payment_method_hint: "Tokopedia Card",
      });

      const res1 = await shortcutIngestRoute(
        makeImageReq({
          idempotencyKey: "explicit-bri-idem-1",
          fields: { account_id: briAccount.id },
        })
      );
      expect(res1.status).toBe(201);
      const j1 = await res1.json();

      const res2 = await shortcutIngestRoute(
        makeImageReq({
          idempotencyKey: "explicit-bri-idem-1",
          fields: { account_id: briAccount.id },
        })
      );
      expect(res2.status).toBe(200);
      const j2 = await res2.json();
      expect(j2.duplicate_retry).toBe(true);
      expect(j2.transaction_id).toBe(j1.transaction_id);

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const txs = await repo.listTransactions(userAId);
      expect(txs).toHaveLength(1);
      expect(txs[0].account_id).toBe(briAccount.id);
    });
  });
});
