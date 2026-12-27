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
import { GET as transactionsRoute } from "@/app/api/transactions/route";
import {
  DELETE as deleteTxRoute,
  PATCH as patchTxRoute,
} from "@/app/api/transactions/[id]/route";
import { POST as postDraftRoute } from "@/app/api/transactions/[id]/post/route";
import { POST as voidRoute } from "@/app/api/transactions/[id]/void/route";
import { POST as bulkPostRoute } from "@/app/api/transactions/drafts/bulk-post/route";
import { POST as bulkDeleteRoute } from "@/app/api/transactions/drafts/bulk-delete/route";
import { GET as accountsRoute } from "@/app/api/accounts/route";
import { GET as dashboardRoute } from "@/app/api/dashboard/route";
import { GET as exportCsvRoute } from "@/app/api/export/csv/route";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-draft-mgmt-"));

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

describe("Draft Transaction Management & Bulk Review API", () => {
  let repo: LocalLedgerRepository;
  let userA: { id: string; email: string };
  let userB: { id: string; email: string };
  let bcaAcc: { id: string };
  let briAcc: { id: string };
  let archivedAcc: { id: string };
  let otherAcc: { id: string };
  let foodCat: { id: string };
  let salaryCat: { id: string };
  let otherCat: { id: string };
  let testIdx = 0;

  beforeEach(async () => {
    testIdx += 1;
    const testDir = path.join(tmpRoot, `case-${testIdx}`);
    process.env.APP_ENV = "test";
    process.env.DATA_PROVIDER = "local";
    process.env.LOCAL_DATA_DIR = testDir;
    resetLocalRepositoryCacheForTest();

    repo = new LocalLedgerRepository(testDir);
    userA = (await repo.registerUser("draft-a@example.com", "StrongPass123!", "Draft A"))!;
    userB = (await repo.registerUser("draft-b@example.com", "StrongPass123!", "Draft B"))!;

    bcaAcc = await repo.createAccount(userA.id, {
      name: "BCA Mobile",
      type: "bank",
      currency: "IDR",
      opening_balance_minor: 1_000_000,
    });
    briAcc = await repo.createAccount(userA.id, {
      name: "BRI",
      type: "bank",
      currency: "IDR",
      opening_balance_minor: 500_000,
    });
    archivedAcc = await repo.createAccount(userA.id, {
      name: "Old Bank",
      type: "bank",
      currency: "IDR",
      opening_balance_minor: 0,
    });
    await repo.updateAccount(userA.id, archivedAcc.id, { is_archived: true });

    otherAcc = await repo.createAccount(userB.id, {
      name: "Other User Bank",
      type: "bank",
      currency: "IDR",
      opening_balance_minor: 200_000,
    });

    foodCat = await repo.createCategory(userA.id, { name: "Food", kind: "expense" });
    salaryCat = await repo.createCategory(userA.id, { name: "Salary", kind: "income" });
    otherCat = await repo.createCategory(userB.id, { name: "Secret B", kind: "expense" });

    loginAs(userA);
  });

  async function getBalances() {
    const res = await accountsRoute(new NextRequest("http://localhost/api/accounts"));
    const json = await res.json();
    return new Map<string, number>(
      (json.accounts as Array<{ id: string; current_balance_minor: number }>).map((a) => [
        a.id,
        a.current_balance_minor,
      ])
    );
  }

  it("isolates view=drafts, returns exact unfiltered draft_count, and excludes drafts from ledger/totals/CSV", async () => {
    await repo.createTransaction(userA.id, {
      local_date: "2026-12-20",
      type: "expense",
      status: "posted",
      account_id: bcaAcc.id,
      category_id: foodCat.id,
      amount_minor: 100_000,
      description: "POSTED_ROW",
    });
    await repo.createTransaction(userA.id, {
      local_date: "2026-12-21",
      type: "expense",
      status: "draft",
      account_id: bcaAcc.id,
      category_id: foodCat.id,
      amount_minor: 50_000,
      description: "DRAFT_KOPI",
      input_source: "shortcut_form",
    });
    await repo.createTransaction(userA.id, {
      local_date: "2026-12-22",
      type: "income",
      status: "draft",
      account_id: briAcc.id,
      category_id: salaryCat.id,
      amount_minor: 200_000,
      description: "DRAFT_BONUS",
      input_source: "shortcut_image",
    });

    // view=active excludes drafts and reports total draft_count = 2
    const activeRes = await (
      await transactionsRoute(
        new NextRequest("http://localhost/api/transactions?pagination=cursor&currency=IDR&view=active")
      )
    ).json();
    expect(activeRes.transactions).toHaveLength(1);
    expect(activeRes.transactions[0].description).toBe("POSTED_ROW");
    expect(activeRes.page.draft_count).toBe(2);

    // view=drafts with search filter returns 1 row while draft_count stays 2 (unfiltered total!)
    const filteredDrafts = await (
      await transactionsRoute(
        new NextRequest("http://localhost/api/transactions?pagination=cursor&currency=IDR&view=drafts&search=KOPI")
      )
    ).json();
    expect(filteredDrafts.transactions).toHaveLength(1);
    expect(filteredDrafts.transactions[0].description).toBe("DRAFT_KOPI");
    expect(filteredDrafts.page.total_count).toBe(1);
    expect(filteredDrafts.page.draft_count).toBe(2);

    // view=drafts with type filter
    const incomeDrafts = await (
      await transactionsRoute(
        new NextRequest("http://localhost/api/transactions?pagination=cursor&currency=IDR&view=drafts&type=income")
      )
    ).json();
    expect(incomeDrafts.transactions).toHaveLength(1);
    expect(incomeDrafts.transactions[0].description).toBe("DRAFT_BONUS");

    // Financial totals & posted CSV exclude pending drafts
    const bal = await getBalances();
    expect(bal.get(bcaAcc.id)).toBe(900_000);
    expect(bal.get(briAcc.id)).toBe(500_000);
    const dash = await (
      await dashboardRoute(new NextRequest("http://localhost/api/dashboard?month=2026-12"))
    ).json();
    expect(dash.summary.expense_minor).toBe(100_000);
    expect(dash.summary.income_minor).toBe(0);
    expect(dash.drafts).toHaveLength(2);

    const csv = await (
      await exportCsvRoute(new NextRequest("http://localhost/api/export/csv?currency=IDR&view=active"))
    ).text();
    expect(csv).toContain("POSTED_ROW");
    expect(csv).not.toContain("DRAFT_KOPI");
    expect(csv).not.toContain("DRAFT_BONUS");
  });

  it("edits drafts (type/account/dest/category/amount/notes) without posting while preserving source & receipt payload", async () => {
    const receipt = await repo.createReceiptUpload(userA.id, {
      mime_type: "image/jpeg",
      file_size_bytes: 16,
      original_filename: "r.jpg",
      retention_policy: "keep",
      bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
      status: "extracted",
      extracted_payload: {
        merchant: "Tokopedia",
        occurred_date: "2026-12-22",
        occurred_time: "10:00",
        total_minor: 50_000,
        tax_minor: 0,
        service_charge_minor: 0,
        discount_minor: 0,
        payment_method_hint: "BCA",
        currency: "IDR",
        receipt_number: null,
        suggested_category_name: "Food",
        line_items: [],
        field_confidence: {},
        unresolved_fields: [],
      },
    });
    const { transaction: draft } = await repo.createTransaction(userA.id, {
      local_date: "2026-12-22",
      type: "expense",
      status: "draft",
      account_id: bcaAcc.id,
      category_id: foodCat.id,
      amount_minor: 50_000,
      description: "Shortcut Draft",
      input_source: "shortcut_image",
      receipt_id: receipt.id,
    });

    // Reject same-account transfer & wrong category kind & cross-user refs
    expect(
      (
        await patchTxRoute(
          new NextRequest(`http://localhost/api/transactions/${draft.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              type: "transfer",
              account_id: bcaAcc.id,
              destination_account_id: bcaAcc.id,
            }),
          }),
          { params: Promise.resolve({ id: draft.id }) }
        )
      ).status
    ).toBe(400);

    expect(
      (
        await patchTxRoute(
          new NextRequest(`http://localhost/api/transactions/${draft.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ category_id: salaryCat.id }),
          }),
          { params: Promise.resolve({ id: draft.id }) }
        )
      ).status
    ).toBe(400);

    expect(
      (
        await patchTxRoute(
          new NextRequest(`http://localhost/api/transactions/${draft.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ account_id: otherAcc.id }),
          }),
          { params: Promise.resolve({ id: draft.id }) }
        )
      ).status
    ).toBe(400);

    expect(
      (
        await patchTxRoute(
          new NextRequest(`http://localhost/api/transactions/${draft.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ category_id: otherCat.id }),
          }),
          { params: Promise.resolve({ id: draft.id }) }
        )
      ).status
    ).toBe(400);

    // Valid draft edit to transfer -> stays draft, balances untouched, source & receipt preserved
    const patchRes = await patchTxRoute(
      new NextRequest(`http://localhost/api/transactions/${draft.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "transfer",
          account_id: bcaAcc.id,
          destination_account_id: briAcc.id,
          category_id: null,
          amount_minor: 75_000,
          description: "Moved to BRI",
          notes: "Checked receipt",
        }),
      }),
      { params: Promise.resolve({ id: draft.id }) }
    );
    expect(patchRes.status).toBe(200);
    const updated = (await patchRes.json()).transaction;
    expect(updated.status).toBe("draft");
    expect(updated.type).toBe("transfer");
    expect(updated.destination_account_id).toBe(briAcc.id);
    expect(updated.input_source).toBe("shortcut_image");
    expect(updated.receipt_id).toBe(receipt.id);
    expect(updated.notes).toBe("Checked receipt");

    const bal = await getBalances();
    expect(bal.get(bcaAcc.id)).toBe(1_000_000);
    expect(bal.get(briAcc.id)).toBe(500_000);

    const savedReceipt = await repo.getReceiptUpload(userA.id, receipt.id);
    expect(savedReceipt?.extracted_payload?.total_minor).toBe(50_000);
  });

  it("handles bulk post with partial failures, idempotency, concurrency, transfer P&L exclusion, and security guards", async () => {
    const dExp = (
      await repo.createTransaction(userA.id, {
        local_date: "2026-12-20",
        type: "expense",
        status: "draft",
        account_id: bcaAcc.id,
        category_id: foodCat.id,
        amount_minor: 100_000,
        description: "Valid Expense",
      })
    ).transaction;
    const dInc = (
      await repo.createTransaction(userA.id, {
        local_date: "2026-12-21",
        type: "income",
        status: "draft",
        account_id: briAcc.id,
        category_id: salaryCat.id,
        amount_minor: 300_000,
        description: "Valid Income",
      })
    ).transaction;
    const dTf = (
      await repo.createTransaction(userA.id, {
        local_date: "2026-12-22",
        type: "transfer",
        status: "draft",
        account_id: bcaAcc.id,
        destination_account_id: briAcc.id,
        amount_minor: 200_000,
        description: "Valid Transfer",
      })
    ).transaction;
    const dUnselected = (
      await repo.createTransaction(userA.id, {
        local_date: "2026-12-22",
        type: "expense",
        status: "draft",
        account_id: bcaAcc.id,
        category_id: foodCat.id,
        amount_minor: 50_000,
        description: "Unselected Draft",
      })
    ).transaction;
    const dArchived = (
      await repo.createTransaction(userA.id, {
        local_date: "2026-12-22",
        type: "expense",
        status: "draft",
        account_id: archivedAcc.id,
        category_id: foodCat.id,
        amount_minor: 25_000,
        description: "Archived Account Draft",
      })
    ).transaction;
    const dOtherUser = (
      await repo.createTransaction(userB.id, {
        local_date: "2026-12-22",
        type: "expense",
        status: "draft",
        account_id: otherAcc.id,
        category_id: otherCat.id,
        amount_minor: 10_000,
        description: "Other User Draft",
      })
    ).transaction;

    // Invalid UUIDs rejected with 400
    expect(
      (
        await bulkPostRoute(
          new NextRequest("http://localhost/api/transactions/drafts/bulk-post", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ids: ["not-a-uuid"] }),
          })
        )
      ).status
    ).toBe(400);

    // Concurrent duplicate bulk-post requests cannot double-post
    const reqPayload = JSON.stringify({
      ids: [dExp.id, dInc.id, dTf.id, dArchived.id, dOtherUser.id],
    });
    const [r1, r2] = await Promise.all([
      bulkPostRoute(
        new NextRequest("http://localhost/api/transactions/drafts/bulk-post", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: reqPayload,
        })
      ),
      bulkPostRoute(
        new NextRequest("http://localhost/api/transactions/drafts/bulk-post", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: reqPayload,
        })
      ),
    ]);
    const j1 = await r1.json();
    const j2 = await r2.json();
    expect(j1.posted_count + j2.posted_count).toBe(3);
    expect(j1.failed_count).toBe(2); // archived + cross-user
    expect(j2.failed_count).toBe(2);

    // Verify exact balances: BCA = 1,000,000 - 100,000 - 200,000 = 700,000; BRI = 500,000 + 300,000 + 200,000 = 1,000,000
    const bal = await getBalances();
    expect(bal.get(bcaAcc.id)).toBe(700_000);
    expect(bal.get(briAcc.id)).toBe(1_000_000);

    // Transfers excluded from income/expense totals
    const dash = await (
      await dashboardRoute(new NextRequest("http://localhost/api/dashboard?month=2026-12"))
    ).json();
    expect(dash.summary.income_minor).toBe(300_000);
    expect(dash.summary.expense_minor).toBe(100_000);

    // Unselected draft, archived draft, and other user's draft remain pending!
    expect((await repo.getTransaction(userA.id, dUnselected.id))?.status).toBe("draft");
    expect((await repo.getTransaction(userA.id, dArchived.id))?.status).toBe("draft");
    expect((await repo.getTransaction(userB.id, dOtherUser.id))?.status).toBe("draft");

    // Repeated single post is idempotent (no balance change)
    const repeat = await postDraftRoute(
      new NextRequest(`http://localhost/api/transactions/${dExp.id}/post`, { method: "POST" }),
      { params: Promise.resolve({ id: dExp.id }) }
    );
    expect(repeat.status).toBe(200);
    expect((await repeat.json()).already_posted).toBe(true);
    expect((await getBalances()).get(bcaAcc.id)).toBe(700_000);
  });

  it("handles bulk delete safely, rejecting posted, voided, reversal, and cross-user IDs without touching balances", async () => {
    const d1 = (
      await repo.createTransaction(userA.id, {
        local_date: "2026-12-20",
        type: "expense",
        status: "draft",
        account_id: bcaAcc.id,
        category_id: foodCat.id,
        amount_minor: 15_000,
        description: "Delete Me 1",
      })
    ).transaction;
    const d2 = (
      await repo.createTransaction(userA.id, {
        local_date: "2026-12-20",
        type: "expense",
        status: "draft",
        account_id: briAcc.id,
        category_id: foodCat.id,
        amount_minor: 20_000,
        description: "Delete Me 2",
      })
    ).transaction;
    const posted = (
      await repo.createTransaction(userA.id, {
        local_date: "2026-12-20",
        type: "expense",
        status: "posted",
        account_id: bcaAcc.id,
        category_id: foodCat.id,
        amount_minor: 40_000,
        description: "Keep Posted",
      })
    ).transaction;
    const toVoid = (
      await repo.createTransaction(userA.id, {
        local_date: "2026-12-20",
        type: "expense",
        status: "posted",
        account_id: bcaAcc.id,
        category_id: foodCat.id,
        amount_minor: 30_000,
        description: "Voided",
      })
    ).transaction;
    const voidRes = await (
      await voidRoute(
        new NextRequest(`http://localhost/api/transactions/${toVoid.id}/void`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason: "Dup" }),
        }),
        { params: Promise.resolve({ id: toVoid.id }) }
      )
    ).json();
    const dOther = (
      await repo.createTransaction(userB.id, {
        local_date: "2026-12-20",
        type: "expense",
        status: "draft",
        account_id: otherAcc.id,
        category_id: otherCat.id,
        amount_minor: 10_000,
        description: "Other B",
      })
    ).transaction;

    const delRes = await bulkDeleteRoute(
      new NextRequest("http://localhost/api/transactions/drafts/bulk-delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ids: [d1.id, d2.id, posted.id, toVoid.id, voidRes.reversal.id, dOther.id],
        }),
      })
    );
    expect(delRes.status).toBe(200);
    const delJson = await delRes.json();
    expect(delJson.deleted_count).toBe(2);
    expect(delJson.failed_count).toBe(4);

    // Deleted drafts gone; posted/voided/reversal/other intact; balances unchanged
    expect(await repo.getTransaction(userA.id, d1.id)).toBeNull();
    expect(await repo.getTransaction(userA.id, d2.id)).toBeNull();
    expect(await repo.getTransaction(userA.id, posted.id)).not.toBeNull();
    expect(await repo.getTransaction(userA.id, toVoid.id)).not.toBeNull();
    expect(await repo.getTransaction(userA.id, voidRes.reversal.id)).not.toBeNull();
    expect(await repo.getTransaction(userB.id, dOther.id)).not.toBeNull();

    // Single draft DELETE also rejects posted transactions
    expect(
      (
        await deleteTxRoute(
          new NextRequest(`http://localhost/api/transactions/${posted.id}`, {
            method: "DELETE",
          }),
          { params: Promise.resolve({ id: posted.id }) }
        )
      ).status
    ).toBe(409);

    const bal = await getBalances();
    expect(bal.get(bcaAcc.id)).toBe(960_000);
    expect(bal.get(briAcc.id)).toBe(500_000);
  });
});
