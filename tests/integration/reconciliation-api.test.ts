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
import { GET as listReconciliationsRoute, POST as createReconciliationRoute } from "@/app/api/reconciliations/route";
import { POST as previewReconciliationRoute } from "@/app/api/reconciliations/preview/route";
import { POST as postReconciliationRoute } from "@/app/api/reconciliations/[id]/post/route";
import { POST as reverseReconciliationRoute } from "@/app/api/reconciliations/[id]/reverse/route";
import { GET as listAccountsRoute } from "@/app/api/accounts/route";
import { GET as dashboardRoute } from "@/app/api/dashboard/route";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-reconcil-api-"));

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

describe("Account Reconciliation API & Repository Integration", () => {
  let repo: LocalLedgerRepository;
  let userA: { id: string; email: string };
  let userB: { id: string; email: string };
  let accAId: string;
  let accACardId: string;
  let catExpenseId: string;

  beforeEach(async () => {
    const dir = fs.mkdtempSync(path.join(tmpRoot, "run-"));
    process.env.APP_ENV = "test";
    process.env.DATA_PROVIDER = "local";
    process.env.LOCAL_DATA_DIR = dir;
    process.env.SESSION_SECRET = "test-session-secret-key-for-reconcil-123456";
    resetLocalRepositoryCacheForTest();
    cookieJar.clear();

    repo = new LocalLedgerRepository(dir);
    userA = await repo.registerUser("alice@example.com", "Password123!", "Alice");
    userB = await repo.registerUser("bob@example.com", "Password123!", "Bob");
    const accA = await repo.createAccount(userA.id, {
      name: "BCA Mobile",
      type: "bank",
      currency: "IDR",
      opening_balance_minor: 1_000_000,
    });
    accAId = accA.id;
    const accCard = await repo.createAccount(userA.id, {
      name: "Tokopedia Card",
      type: "credit_card",
      currency: "IDR",
      opening_balance_minor: -500_000,
    });
    accACardId = accCard.id;
    const cat = await repo.createCategory(userA.id, { name: "Makan", kind: "expense" });
    catExpenseId = cat.id;

    await repo.createTransaction(userA.id, {
      account_id: accAId,
      category_id: catExpenseId,
      type: "expense",
      status: "posted",
      local_date: "2026-12-20",
      occurred_at: "2026-12-20T09:00:00.000Z",
      amount_minor: 200_000,
      description: "Makan siang",
    });
  });

  it("denies unauthenticated requests with 401 and no-store cache header", async () => {
    const r1 = await listReconciliationsRoute(new NextRequest("http://localhost/api/reconciliations"));
    expect(r1.status).toBe(401);
    expect(r1.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    const r2 = await previewReconciliationRoute(
      jsonReq("http://localhost/api/reconciliations/preview", "POST", {
        account_id: accAId,
        cutoff_at: "2026-12-22 17:00",
        real_balance_minor: 800_000,
      })
    );
    expect(r2.status).toBe(401);
    expect(r2.headers.get("cache-control")).toBe("private, no-store, max-age=0");
  });

  it("rejects cross-origin POST requests with 403 no-store on all 4 reconciliation endpoints", async () => {
    loginAs(userA);
    const crossHeaders = {
      "Content-Type": "application/json",
      origin: "https://evil.example",
      host: "localhost",
    };
    const rPreview = await previewReconciliationRoute(
      new NextRequest("http://localhost/api/reconciliations/preview", {
        method: "POST",
        headers: crossHeaders,
        body: JSON.stringify({ account_id: accAId, cutoff_at: "2026-12-22 17:00", real_balance_minor: 800_000 }),
      })
    );
    const rCreate = await createReconciliationRoute(
      new NextRequest("http://localhost/api/reconciliations", {
        method: "POST",
        headers: crossHeaders,
        body: JSON.stringify({ account_id: accAId, cutoff_at: "2026-12-22 17:00", real_balance_minor: 800_000, reason_code: "statement_sync" }),
      })
    );
    const rPost = await postReconciliationRoute(
      new NextRequest(`http://localhost/api/reconciliations/${accAId}/post`, {
        method: "POST",
        headers: crossHeaders,
        body: JSON.stringify({ expected_ledger_balance_minor: 0, expected_real_balance_minor: 0, expected_version: 1, expected_fingerprint: "x" }),
      }),
      { params: Promise.resolve({ id: accAId }) }
    );
    const rRev = await reverseReconciliationRoute(
      new NextRequest(`http://localhost/api/reconciliations/${accAId}/reverse`, {
        method: "POST",
        headers: crossHeaders,
        body: JSON.stringify({ reason: "csrf" }),
      }),
      { params: Promise.resolve({ id: accAId }) }
    );
    for (const r of [rPreview, rCreate, rPost, rRev]) {
      expect(r.status).toBe(403);
      expect(r.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    }
  });

  it("sets private no-store headers on /api/accounts and prevents deleting local account with reconciliation history", async () => {
    loginAs(userA);
    const accRes = await listAccountsRoute(new NextRequest("http://localhost/api/accounts"));
    expect(accRes.status).toBe(200);
    expect(accRes.headers.get("cache-control")).toBe("private, no-store, max-age=0");

    // Create a clean account with NO transactions, only a reconciliation draft
    const cleanAcc = await repo.createAccount(userA.id, {
      name: "Clean Rec Acc",
      type: "bank",
      currency: "IDR",
      opening_balance_minor: 0,
    });
    await repo.createReconciliationDraft(userA.id, {
      account_id: cleanAcc.id,
      cutoff_at: "2026-12-22 17:00",
      real_balance_minor: 0,
      reason_code: "statement_sync",
    });
    await expect(repo.deleteAccount(userA.id, cleanAcc.id)).rejects.toThrow(/rekonsiliasi|dihapus|arsip/i);
  });

  it("computes server-authoritative preview ignoring spoofed fields and denies cross-user access", async () => {
    loginAs(userA);
    const res = await previewReconciliationRoute(
      jsonReq("http://localhost/api/reconciliations/preview", "POST", {
        user_id: userB.id,
        account_id: accAId,
        cutoff_at: "2026-12-22 17:00",
        real_balance_minor: 950_000,
        ledger_balance_minor: 0, // spoofed
        difference_minor: 950_000, // spoofed
      })
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    const { preview } = await res.json();
    expect(preview.ledger_balance_minor).toBe(800_000);
    expect(preview.real_balance_minor).toBe(950_000);
    expect(preview.difference_minor).toBe(150_000);
    expect(preview.cutoff_at).toBe("2026-12-22T10:00:00.000Z");

    // Cross-user denial
    loginAs(userB);
    const deny = await previewReconciliationRoute(
      jsonReq("http://localhost/api/reconciliations/preview", "POST", {
        account_id: accAId,
        cutoff_at: "2026-12-22 17:00",
        real_balance_minor: 950_000,
      })
    );
    expect(deny.status).toBe(404);
  });

  it("keeps draft out of account balances, rejects stale/tampered post, posts atomically, and isolates P&L", async () => {
    loginAs(userA);
    const draftRes = await createReconciliationRoute(
      jsonReq("http://localhost/api/reconciliations", "POST", {
        account_id: accAId,
        cutoff_at: "2026-12-22 17:00",
        real_balance_minor: 950_000,
        reason_code: "statement_sync",
        note: "Cocokkan mutasi bank",
      })
    );
    expect(draftRes.status).toBe(201);
    const { reconciliation: draft } = await draftRes.json();
    expect(draft.status).toBe("draft");
    expect(draft.difference_minor).toBe(150_000);

    // Draft MUST NOT change account balance
    const accBefore = await (await listAccountsRoute(new NextRequest("http://localhost/api/accounts"))).json();
    const bcaBefore = accBefore.accounts.find((a: { id: string }) => a.id === accAId);
    expect(bcaBefore.current_balance_minor).toBe(800_000);

    const dashBefore = await (await dashboardRoute(new NextRequest("http://localhost/api/dashboard?month=2026-12"))).json();
    const txCountBefore = (await repo.listTransactions(userA.id)).length;
    expect(dashBefore.response_version).toBe(2);
    expect("transactions" in dashBefore).toBe(false);

    // Tampered expected balance MUST be rejected (409)
    const tampered = await postReconciliationRoute(
      jsonReq(`http://localhost/api/reconciliations/${draft.id}/post`, "POST", {
        expected_ledger_balance_minor: 999_999,
        expected_real_balance_minor: draft.real_balance_minor,
        expected_version: draft.version,
        expected_fingerprint: draft.ledger_fingerprint,
      }),
      { params: Promise.resolve({ id: draft.id }) }
    );
    expect(tampered.status).toBe(409);

    // Insert backdated tx -> post MUST fail with 409 stale preview!
    await repo.createTransaction(userA.id, {
      account_id: accAId,
      category_id: catExpenseId,
      type: "expense",
      status: "posted",
      local_date: "2026-12-21",
      occurred_at: "2026-12-21T09:00:00.000Z",
      amount_minor: 50_000,
      description: "Parkir backdated",
    });

    const stale = await postReconciliationRoute(
      jsonReq(`http://localhost/api/reconciliations/${draft.id}/post`, "POST", {
        expected_ledger_balance_minor: draft.ledger_balance_minor,
        expected_real_balance_minor: draft.real_balance_minor,
        expected_version: draft.version,
        expected_fingerprint: draft.ledger_fingerprint,
      }),
      { params: Promise.resolve({ id: draft.id }) }
    );
    expect(stale.status).toBe(409);

    // Create fresh draft reflecting 750_000 ledger balance -> real 950_000 => diff +200_000
    const freshDraftRes = await createReconciliationRoute(
      jsonReq("http://localhost/api/reconciliations", "POST", {
        account_id: accAId,
        cutoff_at: "2026-12-22 17:00",
        real_balance_minor: 950_000,
        reason_code: "statement_sync",
        note: "Setelah parkir dicatat",
      })
    );
    const { reconciliation: freshDraft } = await freshDraftRes.json();
    expect(freshDraft.ledger_balance_minor).toBe(750_000);
    expect(freshDraft.difference_minor).toBe(200_000);

    const dashPrePost = await (await dashboardRoute(new NextRequest("http://localhost/api/dashboard?month=2026-12"))).json();
    const txCountPrePost = (await repo.listTransactions(userA.id)).length;

    const postRes = await postReconciliationRoute(
      jsonReq(`http://localhost/api/reconciliations/${freshDraft.id}/post`, "POST", {
        expected_ledger_balance_minor: freshDraft.ledger_balance_minor,
        expected_real_balance_minor: freshDraft.real_balance_minor,
        expected_version: freshDraft.version,
        expected_fingerprint: freshDraft.ledger_fingerprint,
      }),
      { params: Promise.resolve({ id: freshDraft.id }) }
    );
    expect(postRes.status).toBe(200);
    const { reconciliation: posted } = await postRes.json();
    expect(posted.status).toBe("posted");

    // Duplicate post MUST fail (409)
    const dupPost = await postReconciliationRoute(
      jsonReq(`http://localhost/api/reconciliations/${freshDraft.id}/post`, "POST", {
        expected_ledger_balance_minor: freshDraft.ledger_balance_minor,
        expected_real_balance_minor: freshDraft.real_balance_minor,
        expected_version: freshDraft.version,
        expected_fingerprint: freshDraft.ledger_fingerprint,
      }),
      { params: Promise.resolve({ id: freshDraft.id }) }
    );
    expect(dupPost.status).toBe(409);

    // Account balance updated to 950_000; P&L, categories, transfers & transaction count unchanged!
    const accAfter = await (await listAccountsRoute(new NextRequest("http://localhost/api/accounts"))).json();
    const bcaAfter = accAfter.accounts.find((a: { id: string }) => a.id === accAId);
    expect(bcaAfter.current_balance_minor).toBe(950_000);

    const dashPost = await (await dashboardRoute(new NextRequest("http://localhost/api/dashboard?month=2026-12"))).json();
    const txCountPost = (await repo.listTransactions(userA.id)).length;
    expect(dashPost.response_version).toBe(2);
    expect("transactions" in dashPost).toBe(false);
    expect(dashPost.summary.income_minor).toBe(dashPrePost.summary.income_minor);
    expect(dashPost.summary.expense_minor).toBe(dashPrePost.summary.expense_minor);
    expect(dashPost.summary.transfer_volume_minor).toBe(dashPrePost.summary.transfer_volume_minor);
    expect(dashPost.summary.spending_by_category).toEqual(dashPrePost.summary.spending_by_category);
    expect(txCountPost).toBe(txCountPrePost);
    expect(dashPost.summary.total_active_balance_minor).toBe(dashPrePost.summary.total_active_balance_minor + 200_000);
    expect(txCountBefore).toBe(1);

    // Same account + cutoff duplicate active post MUST fail (409)
    const dupCutoffDraft = await (
      await createReconciliationRoute(
        jsonReq("http://localhost/api/reconciliations", "POST", {
          account_id: accAId,
          cutoff_at: "2026-12-22 17:00",
          real_balance_minor: 950_000,
          reason_code: "statement_sync",
        })
      )
    ).json();
    const dupCutoffPost = await postReconciliationRoute(
      jsonReq(`http://localhost/api/reconciliations/${dupCutoffDraft.reconciliation.id}/post`, "POST", {
        expected_ledger_balance_minor: dupCutoffDraft.reconciliation.ledger_balance_minor,
        expected_real_balance_minor: dupCutoffDraft.reconciliation.real_balance_minor,
        expected_version: dupCutoffDraft.reconciliation.version,
        expected_fingerprint: dupCutoffDraft.reconciliation.ledger_fingerprint,
      }),
      { params: Promise.resolve({ id: dupCutoffDraft.reconciliation.id }) }
    );
    expect(dupCutoffPost.status).toBe(409);

    // Backdated tx AFTER posting triggers live backdated warning
    await repo.createTransaction(userA.id, {
      account_id: accAId,
      category_id: catExpenseId,
      type: "expense",
      status: "posted",
      local_date: "2026-12-19",
      occurred_at: "2026-12-19T09:00:00.000Z",
      amount_minor: 25_000,
      description: "Tol telat catat",
    });

    const listRes = await (await listReconciliationsRoute(new NextRequest(`http://localhost/api/reconciliations?accountId=${accAId}`))).json();
    const postedItem = listRes.reconciliations.find((r: { id: string }) => r.id === posted.id);
    expect(postedItem.backdated_warning.is_stale).toBe(true);
    expect(postedItem.backdated_warning.stale_delta_minor).toBe(-25_000);

    // Reversal requires non-empty reason
    const noReasonRev = await reverseReconciliationRoute(
      jsonReq(`http://localhost/api/reconciliations/${posted.id}/reverse`, "POST", { reason: "   " }),
      { params: Promise.resolve({ id: posted.id }) }
    );
    expect(noReasonRev.status).toBe(400);

    // Valid reversal restores exact balance (950_000 - 25_000 - 200_000 = 725_000)
    const revRes = await reverseReconciliationRoute(
      jsonReq(`http://localhost/api/reconciliations/${posted.id}/reverse`, "POST", {
        reason: "Batalkan karena ada tol telat catat",
      }),
      { params: Promise.resolve({ id: posted.id }) }
    );
    expect(revRes.status).toBe(201);
    const { original: reversedOrig, reversal } = await revRes.json();
    expect(reversedOrig.status).toBe("reversed");
    expect(reversal.reversal_of).toBe(posted.id);
    expect(reversal.difference_minor).toBe(-200_000);

    const accAfterRev = await (await listAccountsRoute(new NextRequest("http://localhost/api/accounts"))).json();
    expect(accAfterRev.accounts.find((a: { id: string }) => a.id === accAId).current_balance_minor).toBe(725_000);

    // Duplicate reversal & reversing a reversal MUST fail (409)
    const dupRev = await reverseReconciliationRoute(
      jsonReq(`http://localhost/api/reconciliations/${posted.id}/reverse`, "POST", { reason: "Again" }),
      { params: Promise.resolve({ id: posted.id }) }
    );
    expect(dupRev.status).toBe(409);

    const revOfRev = await reverseReconciliationRoute(
      jsonReq(`http://localhost/api/reconciliations/${reversal.id}/reverse`, "POST", { reason: "Bad" }),
      { params: Promise.resolve({ id: reversal.id }) }
    );
    expect(revOfRev.status).toBe(409);

    // Audit trail recorded create, post, and void events
    const audits = await repo.listAuditLogs(userA.id, 100, { entityType: "account_reconciliations" });
    expect(audits.some((a) => a.action === "create")).toBe(true);
    expect(audits.some((a) => a.action === "post")).toBe(true);
    expect(audits.some((a) => a.action === "void")).toBe(true);
  });

  it("supports zero-difference liability snapshot without balance change", async () => {
    loginAs(userA);
    const dRes = await createReconciliationRoute(
      jsonReq("http://localhost/api/reconciliations", "POST", {
        account_id: accACardId,
        cutoff_at: "2026-12-22 17:00",
        real_balance_minor: -500_000,
        reason_code: "liability_statement_sync",
      })
    );
    expect(dRes.status).toBe(201);
    const { reconciliation: d } = await dRes.json();
    expect(d.difference_minor).toBe(0);

    const pRes = await postReconciliationRoute(
      jsonReq(`http://localhost/api/reconciliations/${d.id}/post`, "POST", {
        expected_ledger_balance_minor: d.ledger_balance_minor,
        expected_real_balance_minor: d.real_balance_minor,
        expected_version: d.version,
        expected_fingerprint: d.ledger_fingerprint,
      }),
      { params: Promise.resolve({ id: d.id }) }
    );
    expect(pRes.status).toBe(200);
    const accs = await (await listAccountsRoute(new NextRequest("http://localhost/api/accounts"))).json();
    expect(accs.accounts.find((a: { id: string }) => a.id === accACardId).current_balance_minor).toBe(-500_000);
  });
});
