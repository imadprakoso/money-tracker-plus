import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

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
import { LOCAL_SESSION_COOKIE } from "@/lib/auth";
import { signSessionToken } from "@/lib/security";
import { LocalLedgerRepository } from "@/lib/data/local-repository";
import { GET as listReceiptsRoute } from "@/app/api/receipts/route";
import {
  DELETE as deleteReceiptRoute,
  GET as getReceiptRoute,
  PATCH as patchReceiptRoute,
} from "@/app/api/receipts/[id]/route";
import * as tokensRoute from "@/app/api/tokens/route";
import * as tokenIdRoute from "@/app/api/tokens/[id]/route";
import * as auditLogsRoute from "@/app/api/audit-logs/route";
import { POST as voidTxRoute } from "@/app/api/transactions/[id]/void/route";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-crud-b3-"));

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

function jsonReq(url: string, method: string, body?: unknown) {
  return new NextRequest(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

function loginAs(user: { id: string; email: string }) {
  cookieJar.clear();
  cookieJar.set(LOCAL_SESSION_COOKIE, signSessionToken({ userId: user.id, email: user.email }));
}

describe("Batch 3 Integration: Receipts, Tokens, and Read-only Audit Logs", () => {
  let repo: LocalLedgerRepository;
  let userA: { id: string; email: string };
  let userB: { id: string; email: string };
  let accAId: string;

  beforeEach(async () => {
    const dir = fs.mkdtempSync(path.join(tmpRoot, "run-"));
    process.env.APP_ENV = "test";
    process.env.DATA_PROVIDER = "local";
    process.env.LOCAL_DATA_DIR = dir;
    process.env.LOCAL_SESSION_SECRET = "test-crud-b3-secret";
    resetLocalRepositoryCacheForTest();
    cookieJar.clear();

    repo = new LocalLedgerRepository(dir);
    userA = await repo.registerUser("alice-b3@crud.local", "AlicePass123!", "Alice");
    userB = await repo.registerUser("bob-b3@crud.local", "BobPass123!", "Bob");
    accAId = (await repo.createAccount(userA.id, { name: "BCA Alice", type: "bank", opening_balance_minor: 500_000 })).id;
  });

  it("enforces receipt list, metadata update, referential integrity on delete, and zero orphan files/rows", async () => {
    loginAs(userA);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    const recPosted = await repo.createReceiptUpload(userA.id, {
      mime_type: "image/png",
      file_size_bytes: png.byteLength,
      original_filename: "posted-receipt.png",
      retention_policy: "keep",
      bytes: png,
      status: "extracted",
      extracted_payload: null,
    });
    const { transaction: postedTx } = await repo.createTransaction(userA.id, {
      local_date: "2026-12-15",
      type: "expense",
      status: "posted",
      account_id: accAId,
      amount_minor: 45_000,
      description: "Receipt posted",
      receipt_id: recPosted.id,
    });

    const recDraft = await repo.createReceiptUpload(userA.id, {
      mime_type: "image/png",
      file_size_bytes: png.byteLength,
      original_filename: "draft-receipt.png",
      retention_policy: "keep",
      bytes: png,
      status: "extracted",
      extracted_payload: null,
    });
    const { transaction: draftTx } = await repo.createTransaction(userA.id, {
      local_date: "2026-12-15",
      type: "expense",
      status: "draft",
      account_id: accAId,
      amount_minor: 30_000,
      description: "Receipt draft",
      receipt_id: recDraft.id,
    });

    // List receipts includes linked transaction refs and NEVER leaks internal storage_path
    const listRes = await listReceiptsRoute();
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    const postedItem = listJson.receipts.find((r: { id: string }) => r.id === recPosted.id);
    expect(postedItem.linked_transaction_id).toBe(postedTx.id);
    expect(postedItem.linked_transaction_status).toBe("posted");
    expect(postedItem.storage_path).toBeNull();

    // Get metadata mode & non-financial metadata patch never leak storage_path
    const metaRes = await getReceiptRoute(
      new NextRequest(`http://localhost/api/receipts/${recPosted.id}?mode=metadata`),
      { params: Promise.resolve({ id: recPosted.id }) }
    );
    expect(metaRes.status).toBe(200);
    const metaJson = await metaRes.json();
    expect(metaJson.receipt.linked_transaction_id).toBe(postedTx.id);
    expect(metaJson.receipt.storage_path).toBeNull();

    const patchRes = await patchReceiptRoute(
      jsonReq(`http://localhost/api/receipts/${recPosted.id}`, "PATCH", {
        original_filename: "kopi-struk-renamed.png",
        retention_policy: "delete_after_confirm",
      }),
      { params: Promise.resolve({ id: recPosted.id }) }
    );
    expect(patchRes.status).toBe(200);
    const patchJson = await patchRes.json();
    expect(patchJson.receipt.original_filename).toBe("kopi-struk-renamed.png");
    expect(patchJson.receipt.storage_path).toBeNull();

    // Deleting receipt linked to posted transaction -> 409 Conflict
    const delPostedRec = await deleteReceiptRoute(
      new NextRequest(`http://localhost/api/receipts/${recPosted.id}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: recPosted.id }) }
    );
    expect(delPostedRec.status).toBe(409);

    // Deleting receipt linked to draft -> 200, unlinks draft receipt_id and leaves zero binary/row orphan
    const delDraftRec = await deleteReceiptRoute(
      new NextRequest(`http://localhost/api/receipts/${recDraft.id}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: recDraft.id }) }
    );
    expect(delDraftRec.status).toBe(200);
    expect((await repo.getTransaction(userA.id, draftTx.id))?.receipt_id).toBeNull();
    expect(await repo.readReceiptBytes(userA.id, recDraft.id)).toBeNull();
    expect(await repo.getReceiptUpload(userA.id, recDraft.id)).toBeNull();

    // Cross-user rejected & malformed UUID -> 400
    expect(
      (
        await getReceiptRoute(new NextRequest("http://localhost/api/receipts/not-a-uuid?mode=metadata"), {
          params: Promise.resolve({ id: "not-a-uuid" }),
        })
      ).status
    ).toBe(400);

    loginAs(userB);
    expect(
      (
        await getReceiptRoute(new NextRequest(`http://localhost/api/receipts/${recPosted.id}?mode=metadata`), {
          params: Promise.resolve({ id: recPosted.id }),
        })
      ).status
    ).toBe(404);
    expect(
      (
        await patchReceiptRoute(
          jsonReq(`http://localhost/api/receipts/${recPosted.id}`, "PATCH", { original_filename: "hack.png" }),
          { params: Promise.resolve({ id: recPosted.id }) }
        )
      ).status
    ).toBe(404);
    expect(
      (
        await deleteReceiptRoute(
          new NextRequest(`http://localhost/api/receipts/${recPosted.id}`, { method: "DELETE" }),
          { params: Promise.resolve({ id: recPosted.id }) }
        )
      ).status
    ).toBe(404);

    // Token rotate_token_id must reject malformed UUIDs
    loginAs(userA);
    expect(
      (
        await tokensRoute.POST(
          jsonReq("http://localhost/api/tokens", "POST", { label: "x", rotate_token_id: "not-a-uuid" })
        )
      ).status
    ).toBe(400);

    // Path traversal storage_path rejected during deleteReceiptSafe / deleteReceiptBinary
    const traversalRec = await repo.createReceiptUpload(userA.id, {
      mime_type: "image/png",
      file_size_bytes: png.byteLength,
      original_filename: "trav.png",
      retention_policy: "keep",
      bytes: png,
      status: "extracted",
      extracted_payload: null,
    });
    const storeFile = fs
      .readdirSync(process.env.LOCAL_DATA_DIR!)
      .find((f) => f.endsWith(".json"))!;
    const storePath = path.join(process.env.LOCAL_DATA_DIR!, storeFile);
    const rawStore = JSON.parse(fs.readFileSync(storePath, "utf8"));
    const targetRec = rawStore.receipt_uploads.find((r: { id: string }) => r.id === traversalRec.id);
    targetRec.storage_path = "../../outside.png";
    fs.writeFileSync(storePath, JSON.stringify(rawStore), "utf8");
    await expect(repo.deleteReceiptSafe(userA.id, traversalRec.id)).rejects.toThrow();
    await expect(repo.deleteReceiptBinary(userA.id, traversalRec.id)).rejects.toThrow();
  });

  it("preserves create -> list metadata -> revoke token lifecycle and exposes read-only audit logs with void references", async () => {
    loginAs(userA);

    // Create token (raw token returned ONCE)
    const createTok = await tokensRoute.POST(
      jsonReq("http://localhost/api/tokens", "POST", { label: "iPhone 15" })
    );
    expect(createTok.status).toBe(201);
    const createdTokJson = await createTok.json();
    expect(createdTokJson.raw_token).toMatch(/^mtp_live_/);

    // List metadata never contains raw_token or token_hash; no PATCH/PUT on token [id]
    const listTokJson = await (await tokensRoute.GET()).json();
    expect(JSON.stringify(listTokJson)).not.toContain(createdTokJson.raw_token);
    expect("PATCH" in tokenIdRoute).toBe(false);
    expect("PUT" in tokenIdRoute).toBe(false);

    // Malformed UUID -> 400, cross-user revoke -> 404, owner revoke -> 200
    expect(
      (
        await tokenIdRoute.DELETE(new NextRequest("http://localhost/api/tokens/bad-uuid", { method: "DELETE" }), {
          params: Promise.resolve({ id: "bad-uuid" }),
        })
      ).status
    ).toBe(400);

    loginAs(userB);
    expect(
      (
        await tokenIdRoute.DELETE(
          new NextRequest(`http://localhost/api/tokens/${createdTokJson.token.id}`, { method: "DELETE" }),
          { params: Promise.resolve({ id: createdTokJson.token.id }) }
        )
      ).status
    ).toBe(404);

    loginAs(userA);
    expect(
      (
        await tokenIdRoute.DELETE(
          new NextRequest(`http://localhost/api/tokens/${createdTokJson.token.id}`, { method: "DELETE" }),
          { params: Promise.resolve({ id: createdTokJson.token.id }) }
        )
      ).status
    ).toBe(200);

    // Void transaction creates audit log with reason & references, readable read-only via GET /api/audit-logs
    const { transaction: tx } = await repo.createTransaction(userA.id, {
      local_date: "2026-12-15",
      type: "expense",
      status: "posted",
      account_id: accAId,
      amount_minor: 50_000,
      description: "Test audit void",
    });
    await voidTxRoute(
      jsonReq(`http://localhost/api/transactions/${tx.id}/void`, "POST", { reason: "Kesalahan entri" }),
      { params: Promise.resolve({ id: tx.id }) }
    );

    const auditRes = await auditLogsRoute.GET(new NextRequest("http://localhost/api/audit-logs?limit=20"));
    expect(auditRes.status).toBe(200);
    const auditJson = await auditRes.json();
    const voidEntry = auditJson.audit_logs.find(
      (l: { entity_id: string; action: string }) => l.entity_id === tx.id && l.action === "void"
    );
    expect(voidEntry).toBeDefined();
    expect(voidEntry.reason).toBe("Kesalahan entri");
    expect(voidEntry.metadata.original_transaction_id).toBe(tx.id);
    expect(voidEntry.metadata.reversal_transaction_id).toBeTruthy();

    // No POST/PATCH/DELETE handlers exported on /api/audit-logs
    expect("POST" in auditLogsRoute).toBe(false);
    expect("PATCH" in auditLogsRoute).toBe(false);
    expect("DELETE" in auditLogsRoute).toBe(false);

    // User B sees none of User A's audit logs
    loginAs(userB);
    const bobAudits = await (
      await auditLogsRoute.GET(new NextRequest("http://localhost/api/audit-logs?limit=50"))
    ).json();
    expect(
      bobAudits.audit_logs.some((l: { entity_id: string }) => l.entity_id === tx.id)
    ).toBe(false);
  });
});
