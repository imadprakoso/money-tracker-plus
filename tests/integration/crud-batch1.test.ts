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
import { GET as listTxRoute, POST as createTxRoute } from "@/app/api/transactions/route";
import {
  DELETE as deleteTxRoute,
  GET as getTxRoute,
  PATCH as patchTxRoute,
} from "@/app/api/transactions/[id]/route";
import { POST as postDraftRoute } from "@/app/api/transactions/[id]/post/route";
import { POST as voidTxRoute } from "@/app/api/transactions/[id]/void/route";
import { GET as listAccountsRoute, POST as createAccountRoute } from "@/app/api/accounts/route";
import {
  DELETE as deleteAccountRoute,
  GET as getAccountRoute,
  PATCH as patchAccountRoute,
} from "@/app/api/accounts/[id]/route";
import { GET as listCategoriesRoute, POST as createCategoryRoute } from "@/app/api/categories/route";
import {
  DELETE as deleteCategoryRoute,
  GET as getCategoryRoute,
  PATCH as patchCategoryRoute,
} from "@/app/api/categories/[id]/route";
import { LocalLedgerRepository } from "@/lib/data/local-repository";
import { computeAccountBalance } from "@/domain/ledger";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-crud-b1-"));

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

function rawReq(url: string, method: string, rawBody: string) {
  return new NextRequest(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: rawBody,
  });
}

function loginAs(user: { id: string; email: string }) {
  cookieJar.clear();
  cookieJar.set(LOCAL_SESSION_COOKIE, signSessionToken({ userId: user.id, email: user.email }));
}

describe("Batch 1 Integration: Transactions, Accounts, Categories CRUD + Invariants", () => {
  let repo: LocalLedgerRepository;
  let userA: { id: string; email: string };
  let userB: { id: string; email: string };
  let accAId: string;
  let accA2Id: string;
  let catExpenseId: string;

  beforeEach(async () => {
    const dir = fs.mkdtempSync(path.join(tmpRoot, "run-"));
    process.env.APP_ENV = "test";
    process.env.DATA_PROVIDER = "local";
    process.env.LOCAL_DATA_DIR = dir;
    process.env.LOCAL_SESSION_SECRET = "test-crud-foundation-secret";
    resetLocalRepositoryCacheForTest();
    cookieJar.clear();

    repo = new LocalLedgerRepository(dir);
    userA = await repo.registerUser("alice@crud.local", "AlicePass123!", "Alice");
    userB = await repo.registerUser("bob@crud.local", "BobPass123!", "Bob");

    const acc1 = await repo.createAccount(userA.id, {
      name: "BCA Alice",
      type: "bank",
      opening_balance_minor: 1_000_000,
    });
    const acc2 = await repo.createAccount(userA.id, {
      name: "GoPay Alice",
      type: "ewallet",
      opening_balance_minor: 300_000,
    });
    accAId = acc1.id;
    accA2Id = acc2.id;
    const cats = await repo.listCategories(userA.id);
    catExpenseId = cats.find((c) => c.kind === "expense")!.id;
  });

  it("rejects unauthorized requests, malformed UUIDs, malformed JSON bodies, and non-integer amounts", async () => {
    // 1. Unauthorized -> 401
    cookieJar.clear();
    const unauth = await listTxRoute(new NextRequest("http://localhost/api/transactions"));
    expect(unauth.status).toBe(401);

    // 2. Malformed UUID -> 400
    loginAs(userA);
    const badIdGet = await getTxRoute(new NextRequest("http://localhost/api/transactions/bad-uuid"), {
      params: Promise.resolve({ id: "bad-uuid" }),
    });
    expect(badIdGet.status).toBe(400);

    const badVoidId = await voidTxRoute(
      jsonReq("http://localhost/api/transactions/not-uuid/void", "POST", { reason: "test" }),
      { params: Promise.resolve({ id: "not-uuid" }) }
    );
    expect(badVoidId.status).toBe(400);

    // 3. Malformed JSON body -> 400
    const badJson = await createTxRoute(
      rawReq("http://localhost/api/transactions", "POST", "{not-json")
    );
    expect(badJson.status).toBe(400);

    // 4. Float minor unit -> 400
    const floatRes = await createTxRoute(
      jsonReq("http://localhost/api/transactions", "POST", {
        local_date: "2026-12-15",
        type: "expense",
        status: "draft",
        account_id: accAId,
        amount_minor: 1234.56,
        description: "Float invalid",
      })
    );
    expect(floatRes.status).toBe(400);

    // 5. Transfer source === destination -> 400
    const sameTransferRes = await createTxRoute(
      jsonReq("http://localhost/api/transactions", "POST", {
        local_date: "2026-12-15",
        type: "transfer",
        status: "posted",
        account_id: accAId,
        destination_account_id: accAId,
        amount_minor: 50_000,
      })
    );
    expect(sameTransferRes.status).toBe(400);
  });

  it("allows editing and soft-deleting drafts while rejecting posted delete & financial edits with 409 Conflict", async () => {
    loginAs(userA);

    // Create receipt linked to draft and verify draft delete cleans orphan receipt cleanly
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const receipt = await repo.createReceiptUpload(userA.id, {
      mime_type: "image/png",
      file_size_bytes: png.byteLength,
      original_filename: "draft-struk.png",
      retention_policy: "keep",
      bytes: png,
      status: "extracted",
      extracted_payload: null,
    });

    const createDraft = await createTxRoute(
      jsonReq("http://localhost/api/transactions", "POST", {
        local_date: "2026-12-15",
        type: "expense",
        status: "draft",
        account_id: accAId,
        category_id: catExpenseId,
        amount_minor: 25_000,
        description: "Kopi awal",
        receipt_id: receipt.id,
      })
    );
    expect(createDraft.status).toBe(201);
    const { transaction: draft } = await createDraft.json();

    // Edit draft financial fields -> 200
    const editDraft = await patchTxRoute(
      jsonReq(`http://localhost/api/transactions/${draft.id}`, "PATCH", {
        amount_minor: 35_000,
        description: "Kopi edited",
      }),
      { params: Promise.resolve({ id: draft.id }) }
    );
    expect(editDraft.status).toBe(200);
    const editJson = await editDraft.json();
    expect(editJson.transaction.amount_minor).toBe(35_000);
    expect(editJson.transaction.description).toBe("Kopi edited");

    // Delete draft -> 200, receipt unlinked & cleaned cleanly (no orphan binary)
    const delDraft = await deleteTxRoute(
      new NextRequest(`http://localhost/api/transactions/${draft.id}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: draft.id }) }
    );
    expect(delDraft.status).toBe(200);
    expect(await repo.readReceiptBytes(userA.id, receipt.id)).toBeNull();

    // Create another draft -> post twice idempotently via POST /post
    const createDraft2 = await createTxRoute(
      jsonReq("http://localhost/api/transactions", "POST", {
        local_date: "2026-12-15",
        type: "expense",
        status: "draft",
        account_id: accAId,
        category_id: catExpenseId,
        amount_minor: 100_000,
        description: "Makan siang",
      })
    );
    const { transaction: draft2 } = await createDraft2.json();

    const [post1, post2] = await Promise.all([
      postDraftRoute(new NextRequest(`http://localhost/api/transactions/${draft2.id}/post`, { method: "POST" }), {
        params: Promise.resolve({ id: draft2.id }),
      }),
      postDraftRoute(new NextRequest(`http://localhost/api/transactions/${draft2.id}/post`, { method: "POST" }), {
        params: Promise.resolve({ id: draft2.id }),
      }),
    ]);
    expect(post1.status).toBe(200);
    expect(post2.status).toBe(200);
    expect(computeAccountBalance((await repo.getAccount(userA.id, accAId))!, await repo.listTransactions(userA.id))).toBe(
      900_000
    );

    // Hard/soft delete on posted -> 409 Conflict, balance untouched!
    const delPosted = await deleteTxRoute(
      new NextRequest(`http://localhost/api/transactions/${draft2.id}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: draft2.id }) }
    );
    expect(delPosted.status).toBe(409);

    // Edit posted financial field -> 409 Conflict!
    const patchPosted = await patchTxRoute(
      jsonReq(`http://localhost/api/transactions/${draft2.id}`, "PATCH", { amount_minor: 500_000 }),
      { params: Promise.resolve({ id: draft2.id }) }
    );
    expect(patchPosted.status).toBe(409);

    // Attempt invalid posted -> draft transition -> 409 Conflict!
    const revertPosted = await patchTxRoute(
      jsonReq(`http://localhost/api/transactions/${draft2.id}`, "PATCH", { status: "draft" }),
      { params: Promise.resolve({ id: draft2.id }) }
    );
    expect(revertPosted.status).toBe(409);
  });

  it("voids posted expenses and transfers atomically with required reason, prevents double void & reversal edits, and rejects cross-user access", async () => {
    loginAs(userA);

    // Create posted transfer BCA -> GoPay 200_000
    const xferRes = await createTxRoute(
      jsonReq("http://localhost/api/transactions", "POST", {
        local_date: "2026-12-15",
        type: "transfer",
        status: "posted",
        account_id: accAId,
        destination_account_id: accA2Id,
        amount_minor: 200_000,
        description: "Topup GoPay",
      })
    );
    expect(xferRes.status).toBe(201);
    const { transaction: xfer } = await xferRes.json();

    // Missing / whitespace reason -> 400
    const blankReason = await voidTxRoute(
      jsonReq(`http://localhost/api/transactions/${xfer.id}/void`, "POST", { reason: "   " }),
      { params: Promise.resolve({ id: xfer.id }) }
    );
    expect(blankReason.status).toBe(400);

    // Cross-user void / get / patch / delete denied (404)
    loginAs(userB);
    expect(
      (
        await getTxRoute(new NextRequest(`http://localhost/api/transactions/${xfer.id}`), {
          params: Promise.resolve({ id: xfer.id }),
        })
      ).status
    ).toBe(404);
    expect(
      (
        await voidTxRoute(
          jsonReq(`http://localhost/api/transactions/${xfer.id}/void`, "POST", { reason: "Hack" }),
          { params: Promise.resolve({ id: xfer.id }) }
        )
      ).status
    ).toBe(404);

    // Concurrent voids by owner -> exactly ONE succeeds (201) and second gets 409 Conflict (already_voided)
    loginAs(userA);
    const [v1, v2] = await Promise.all([
      voidTxRoute(
        jsonReq(`http://localhost/api/transactions/${xfer.id}/void`, "POST", { reason: "Salah kirim" }),
        { params: Promise.resolve({ id: xfer.id }) }
      ),
      voidTxRoute(
        jsonReq(`http://localhost/api/transactions/${xfer.id}/void`, "POST", { reason: "Salah kirim" }),
        { params: Promise.resolve({ id: xfer.id }) }
      ),
    ]);
    const statuses = [v1.status, v2.status].sort();
    expect(statuses).toEqual([201, 409]);

    const successJson = await (v1.status === 201 ? v1 : v2).json();
    const { transaction: origAfter, reversal } = successJson;
    expect(origAfter.voided_at).toBeTruthy();
    expect(origAfter.void_reason).toBe("Salah kirim");
    expect(origAfter.reversal_transaction_id).toBe(reversal.id);
    expect(reversal.reverses_transaction_id).toBe(xfer.id);
    expect(reversal.account_id).toBe(accA2Id);
    expect(reversal.destination_account_id).toBe(accAId);

    // Balances restored to opening balances
    const txs = await repo.listTransactions(userA.id);
    expect(computeAccountBalance((await repo.getAccount(userA.id, accAId))!, txs)).toBe(1_000_000);
    expect(computeAccountBalance((await repo.getAccount(userA.id, accA2Id))!, txs)).toBe(300_000);

    // Reversal cannot be voided, edited, or deleted
    const voidRev = await voidTxRoute(
      jsonReq(`http://localhost/api/transactions/${reversal.id}/void`, "POST", { reason: "Cancel rev" }),
      { params: Promise.resolve({ id: reversal.id }) }
    );
    expect(voidRev.status).toBe(409);

    const delRev = await deleteTxRoute(
      new NextRequest(`http://localhost/api/transactions/${reversal.id}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: reversal.id }) }
    );
    expect(delRev.status).toBe(409);

    const patchRev = await patchTxRoute(
      jsonReq(`http://localhost/api/transactions/${reversal.id}`, "PATCH", { amount_minor: 1000 }),
      { params: Promise.resolve({ id: reversal.id }) }
    );
    expect(patchRev.status).toBe(409);

    const postRev = await postDraftRoute(
      new NextRequest(`http://localhost/api/transactions/${reversal.id}/post`, { method: "POST" }),
      { params: Promise.resolve({ id: reversal.id }) }
    );
    expect(postRev.status).toBe(409);

    // Malformed FK UUIDs in request bodies return 400 (never unhandled 500)
    const badFkTx = await createTxRoute(
      jsonReq("http://localhost/api/transactions", "POST", {
        local_date: "2026-12-15",
        type: "expense",
        status: "draft",
        account_id: "not-a-uuid",
        amount_minor: 10_000,
      })
    );
    expect(badFkTx.status).toBe(400);

    const badParentCat = await createCategoryRoute(
      jsonReq("http://localhost/api/categories", "POST", {
        name: "Orphan Child",
        kind: "expense",
        parent_id: "99999999-9999-4999-8999-999999999999",
      })
    );
    expect(badParentCat.status).toBe(400);

    // Cross-user PATCH & DELETE on account & category return 404
    loginAs(userB);
    expect(
      (
        await patchAccountRoute(
          jsonReq(`http://localhost/api/accounts/${xfer.account_id}`, "PATCH", { name: "Stolen" }),
          { params: Promise.resolve({ id: xfer.account_id }) }
        )
      ).status
    ).toBe(404);
    expect(
      (
        await deleteAccountRoute(
          new NextRequest(`http://localhost/api/accounts/${xfer.account_id}`, { method: "DELETE" }),
          { params: Promise.resolve({ id: xfer.account_id }) }
        )
      ).status
    ).toBe(404);
    loginAs(userA);

    // Void audit log recorded with reason & references
    const audits = await repo.listAuditLogs(userA.id);
    const voidAudit = audits.find((a) => a.entity_id === xfer.id && a.action === "void");
    expect(voidAudit).toBeDefined();
    expect(voidAudit?.reason).toBe("Salah kirim");
  });

  it("enforces account & category lifecycle invariants (archive preserves history, last-active guard, used delete denied, explicit opening balance reason, category kind guard)", async () => {
    loginAs(userA);

    // Create posted expense using accAId and catExpenseId
    const txRes = await createTxRoute(
      jsonReq("http://localhost/api/transactions", "POST", {
        local_date: "2026-12-15",
        type: "expense",
        status: "posted",
        account_id: accAId,
        category_id: catExpenseId,
        amount_minor: 50_000,
        description: "Makan",
      })
    );
    expect(txRes.status).toBe(201);

    // Account detail & update metadata
    const accDetail = await getAccountRoute(new NextRequest(`http://localhost/api/accounts/${accAId}`), {
      params: Promise.resolve({ id: accAId }),
    });
    expect(accDetail.status).toBe(200);
    const accJson = await accDetail.json();
    expect(accJson.account.current_balance_minor).toBe(950_000);
    expect(accJson.account.usage_count).toBeGreaterThanOrEqual(1);

    // Opening balance change WITHOUT reason -> 400
    const badOpening = await patchAccountRoute(
      jsonReq(`http://localhost/api/accounts/${accAId}`, "PATCH", { opening_balance_minor: 1_200_000 }),
      { params: Promise.resolve({ id: accAId }) }
    );
    expect(badOpening.status).toBe(400);

    // Opening balance change WITH reason -> 200 + audited
    const okOpening = await patchAccountRoute(
      jsonReq(`http://localhost/api/accounts/${accAId}`, "PATCH", {
        name: "BCA Utama",
        opening_balance_minor: 1_200_000,
        opening_balance_reason: "Koreksi saldo awal rekening",
      }),
      { params: Promise.resolve({ id: accAId }) }
    );
    expect(okOpening.status).toBe(200);
    const okOpeningJson = await okOpening.json();
    expect(okOpeningJson.account.name).toBe("BCA Utama");
    expect(okOpeningJson.account.opening_balance_minor).toBe(1_200_000);

    // Hard-delete used account -> 409 Conflict
    const delUsedAcc = await deleteAccountRoute(
      new NextRequest(`http://localhost/api/accounts/${accAId}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: accAId }) }
    );
    expect(delUsedAcc.status).toBe(409);

    // Archive accAId succeeds because accA2Id is still active, and keeps tx history
    const archAcc = await patchAccountRoute(
      jsonReq(`http://localhost/api/accounts/${accAId}`, "PATCH", { is_archived: true }),
      { params: Promise.resolve({ id: accAId }) }
    );
    expect(archAcc.status).toBe(200);
    expect(
      (
        await (
          await listTxRoute(new NextRequest(`http://localhost/api/transactions?accountId=${accAId}`))
        ).json()
      ).transactions.length
    ).toBe(1);

    // Archiving LAST active account (accA2Id) -> 409 Conflict
    const archLastAcc = await patchAccountRoute(
      jsonReq(`http://localhost/api/accounts/${accA2Id}`, "PATCH", { is_archived: true }),
      { params: Promise.resolve({ id: accA2Id }) }
    );
    expect(archLastAcc.status).toBe(409);

    // Unused temporary account CAN be deleted
    const unusedAccRes = await createAccountRoute(
      jsonReq("http://localhost/api/accounts", "POST", { name: "Temp", type: "cash" })
    );
    const { account: unusedAcc } = await unusedAccRes.json();
    const delUnused = await deleteAccountRoute(
      new NextRequest(`http://localhost/api/accounts/${unusedAcc.id}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: unusedAcc.id }) }
    );
    expect(delUnused.status).toBe(200);

    // Categories: detail + rename works, changing kind when used -> 409, deleting used -> 409, unused deleted -> 200
    expect(
      (
        await getCategoryRoute(new NextRequest(`http://localhost/api/categories/${catExpenseId}`), {
          params: Promise.resolve({ id: catExpenseId }),
        })
      ).status
    ).toBe(200);

    const changeUsedKind = await patchCategoryRoute(
      jsonReq(`http://localhost/api/categories/${catExpenseId}`, "PATCH", { kind: "income" }),
      { params: Promise.resolve({ id: catExpenseId }) }
    );
    expect(changeUsedKind.status).toBe(409);

    const delUsedCat = await deleteCategoryRoute(
      new NextRequest(`http://localhost/api/categories/${catExpenseId}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: catExpenseId }) }
    );
    expect(delUsedCat.status).toBe(409);

    const archCat = await patchCategoryRoute(
      jsonReq(`http://localhost/api/categories/${catExpenseId}`, "PATCH", { is_archived: true }),
      { params: Promise.resolve({ id: catExpenseId }) }
    );
    expect(archCat.status).toBe(200);

    const unusedCatRes = await createCategoryRoute(
      jsonReq("http://localhost/api/categories", "POST", { name: "Unused", kind: "expense" })
    );
    const { category: unusedCat } = await unusedCatRes.json();
    expect(
      (
        await patchCategoryRoute(
          jsonReq(`http://localhost/api/categories/${unusedCat.id}`, "PATCH", {
            name: "Unused Income",
            kind: "income",
          }),
          { params: Promise.resolve({ id: unusedCat.id }) }
        )
      ).status
    ).toBe(200);
    expect(
      (
        await deleteCategoryRoute(
          new NextRequest(`http://localhost/api/categories/${unusedCat.id}`, { method: "DELETE" }),
          { params: Promise.resolve({ id: unusedCat.id }) }
        )
      ).status
    ).toBe(200);
  });
});
