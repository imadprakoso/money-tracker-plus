import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetLocalRepositoryCacheForTest } from "@/lib/data";

const testDir = fs.mkdtempSync(path.join(os.tmpdir(), "duitplus-p52-qc-"));
let currentUser: { id: string; email: string } | null = null;

vi.mock("@/lib/auth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/auth")>("@/lib/auth");
  return {
    ...actual,
    requireSessionUser: vi.fn(async () => {
      if (!currentUser) {
        return {
          response: new Response(JSON.stringify({ error: "Unauthorized" }), {
            status: 401,
            headers: {
              "Content-Type": "application/json",
              "Cache-Control": "private, no-store, max-age=0",
            },
          }),
        };
      }
      return { user: currentUser, mode: "local" as const };
    }),
  };
});

import { POST as quickCapturePost } from "@/app/api/quick-capture/route";
import { getRepository } from "@/lib/data";
import { computeAllAccountBalances } from "@/domain/ledger";

describe("Phase 5.2 — POST /api/quick-capture integration", () => {
  let userA: { id: string; email: string };
  let userB: { id: string; email: string };
  let accIdr1: string;
  let accIdr2: string;
  let accUsd: string;
  let accArchived: string;
  let accB: string;
  let expCatId: string;
  let incCatId: string;
  let archivedCatId: string;

  beforeEach(async () => {
    process.env.APP_ENV = "test";
    process.env.DATA_PROVIDER = "local";
    process.env.LOCAL_DATA_DIR = testDir;
    resetLocalRepositoryCacheForTest();
    fs.rmSync(testDir, { recursive: true, force: true });
    fs.mkdirSync(testDir, { recursive: true });

    const repo = await getRepository();
    userA = await repo.registerUser!("qca@example.com", "Pass12345!", "QC User A");
    userB = await repo.registerUser!("qcb@example.com", "Pass12345!", "QC User B");
    currentUser = userA;

    const a1 = await repo.createAccount(userA.id, {
      name: "BCA QC",
      type: "bank",
      currency: "IDR",
      opening_balance_minor: 1_000_000,
    });
    const a2 = await repo.createAccount(userA.id, {
      name: "BRI QC",
      type: "bank",
      currency: "IDR",
      opening_balance_minor: 500_000,
    });
    const au = await repo.createAccount(userA.id, {
      name: "USD Wallet",
      type: "bank",
      currency: "USD",
      opening_balance_minor: 50_000,
    });
    const aa = await repo.createAccount(userA.id, {
      name: "Archived Account",
      type: "cash",
      currency: "IDR",
      opening_balance_minor: 0,
    });
    await repo.updateAccount(userA.id, aa.id, { is_archived: true });

    const ab = await repo.createAccount(userB.id, {
      name: "User B Bank",
      type: "bank",
      currency: "IDR",
      opening_balance_minor: 200_000,
    });

    accIdr1 = a1.id;
    accIdr2 = a2.id;
    accUsd = au.id;
    accArchived = aa.id;
    accB = ab.id;

    const cats = await repo.listCategories(userA.id, true);
    expCatId = cats.find((c) => c.kind === "expense")!.id;
    incCatId = cats.find((c) => c.kind === "income")!.id;
    const extraCat = await repo.createCategory(userA.id, {
      name: "Archived Cat",
      kind: "expense",
    });
    await repo.updateCategory(userA.id, extraCat.id, { is_archived: true });
    archivedCatId = extraCat.id;
  });

  afterAll(() => {
    fs.rmSync(testDir, { recursive: true, force: true });
  });

  it("enforces auth, same-origin CSRF, and creates expense/income/transfer drafts without changing balances", async () => {
    // 1. Unauthenticated rejected
    currentUser = null;
    const unauthRes = await quickCapturePost(
      new NextRequest("http://localhost/api/quick-capture", {
        method: "POST",
        headers: { Origin: "http://localhost", "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
    );
    expect(unauthRes.status).toBe(401);

    // 2. Cross-origin CSRF rejected
    currentUser = userA;
    const csrfRes = await quickCapturePost(
      new NextRequest("http://localhost/api/quick-capture", {
        method: "POST",
        headers: { Origin: "https://evil.example", "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
    );
    expect(csrfRes.status).toBe(403);

    const repo = await getRepository();
    const balancesBefore = computeAllAccountBalances(
      await repo.listAccounts(userA.id, true),
      await repo.listTransactions(userA.id)
    );

    // 3. Expense draft
    const expRes = await quickCapturePost(
      new NextRequest("http://localhost/api/quick-capture", {
        method: "POST",
        headers: { Origin: "http://localhost", "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "expense",
          account_id: accIdr1,
          category_id: expCatId,
          amount_minor: 35_000,
          currency: "IDR",
          local_date: "2026-12-29",
          occurred_at: "2026-12-29T12:00:00+07:00",
          description: "Kopi",
          idempotency_key: "qc_exp_retry_01",
        }),
      })
    );
    expect(expRes.status).toBe(201);
    expect(expRes.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    const expJson = await expRes.json();
    expect(expJson.transaction.status).toBe("draft");
    expect(expJson.transaction.type).toBe("expense");
    expect(expJson.transaction.amount_minor).toBe(35_000);
    expect(expJson.deduplicated).toBe(false);

    // 4. Idempotent retry returns same draft without duplicating
    const expRetry = await quickCapturePost(
      new NextRequest("http://localhost/api/quick-capture", {
        method: "POST",
        headers: { Origin: "http://localhost", "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "expense",
          account_id: accIdr1,
          category_id: expCatId,
          amount_minor: 35_000,
          currency: "IDR",
          local_date: "2026-12-29",
          occurred_at: "2026-12-29T12:00:00+07:00",
          description: "Kopi",
          idempotency_key: "qc_exp_retry_01",
        }),
      })
    );
    expect(expRetry.status).toBe(200);
    const retryJson = await expRetry.json();
    expect(retryJson.deduplicated).toBe(true);
    expect(retryJson.transaction.id).toBe(expJson.transaction.id);

    // 5. Income draft (USD exact cents precision)
    const incRes = await quickCapturePost(
      new NextRequest("http://localhost/api/quick-capture", {
        method: "POST",
        headers: { Origin: "http://localhost", "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "income",
          account_id: accUsd,
          category_id: incCatId,
          amount_minor: 1234,
          currency: "USD",
          local_date: "2026-12-29",
          description: "Dividend",
          idempotency_key: "qc_inc_usd_01",
        }),
      })
    );
    expect(incRes.status).toBe(201);
    const incJson = await incRes.json();
    expect(incJson.transaction.status).toBe("draft");
    expect(incJson.transaction.currency).toBe("USD");
    expect(incJson.transaction.amount_minor).toBe(1234);

    // 6. Transfer draft (distinct same-currency accounts, forces category_id = null)
    const trfRes = await quickCapturePost(
      new NextRequest("http://localhost/api/quick-capture", {
        method: "POST",
        headers: { Origin: "http://localhost", "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "transfer",
          account_id: accIdr1,
          destination_account_id: accIdr2,
          category_id: expCatId,
          amount_minor: 200_000,
          currency: "IDR",
          local_date: "2026-12-29",
          description: "Move funds",
          idempotency_key: "qc_trf_01",
        }),
      })
    );
    expect(trfRes.status).toBe(201);
    const trfJson = await trfRes.json();
    expect(trfJson.transaction.status).toBe("draft");
    expect(trfJson.transaction.category_id).toBeNull();
    expect(trfJson.transaction.destination_account_id).toBe(accIdr2);

    // 7. Draft balance invariant: posted account balances must be 100% unchanged!
    const balancesAfter = computeAllAccountBalances(
      await repo.listAccounts(userA.id, true),
      await repo.listTransactions(userA.id)
    );
    expect(balancesAfter).toEqual(balancesBefore);
  });

  it("rejects archived accounts/categories, wrong category kind, cross-currency transfers, and cross-user references", async () => {
    const cases = [
      // Archived source account
      {
        type: "expense",
        account_id: accArchived,
        category_id: expCatId,
        amount_minor: 1000,
        currency: "IDR",
        local_date: "2026-12-29",
        idempotency_key: "qc_bad_arch_acc",
      },
      // Cross-user account
      {
        type: "expense",
        account_id: accB,
        category_id: expCatId,
        amount_minor: 1000,
        currency: "IDR",
        local_date: "2026-12-29",
        idempotency_key: "qc_bad_cross_acc",
      },
      // Archived category
      {
        type: "expense",
        account_id: accIdr1,
        category_id: archivedCatId,
        amount_minor: 1000,
        currency: "IDR",
        local_date: "2026-12-29",
        idempotency_key: "qc_bad_arch_cat",
      },
      // Wrong category kind (income category on expense)
      {
        type: "expense",
        account_id: accIdr1,
        category_id: incCatId,
        amount_minor: 1000,
        currency: "IDR",
        local_date: "2026-12-29",
        idempotency_key: "qc_bad_kind_cat",
      },
      // Cross-currency transfer
      {
        type: "transfer",
        account_id: accIdr1,
        destination_account_id: accUsd,
        amount_minor: 1000,
        currency: "IDR",
        local_date: "2026-12-29",
        idempotency_key: "qc_bad_cross_ccy",
      },
      // Same source/dest transfer
      {
        type: "transfer",
        account_id: accIdr1,
        destination_account_id: accIdr1,
        amount_minor: 1000,
        currency: "IDR",
        local_date: "2026-12-29",
        idempotency_key: "qc_bad_same_acc",
      },
    ];

    for (const payload of cases) {
      const res = await quickCapturePost(
        new NextRequest("http://localhost/api/quick-capture", {
          method: "POST",
          headers: { Origin: "http://localhost", "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
      );
      expect(res.status, `expected 400 for ${payload.idempotency_key}`).toBe(400);
    }
  });
});
