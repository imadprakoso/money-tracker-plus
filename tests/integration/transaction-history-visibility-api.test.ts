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
import { GET as exportCsvRoute } from "@/app/api/export/csv/route";
import { GET as dashboardRoute } from "@/app/api/dashboard/route";
import { buildTransactionPageOrFilter, parseTransactionPageQuery } from "@/lib/data/transaction-cursor";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-tx-vis-"));

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

function loginAs(user: { id: string; email: string }) {
  cookieJar.clear();
  cookieJar.set(LOCAL_SESSION_COOKIE, signSessionToken({ userId: user.id, email: user.email }));
}

describe("Transaction History Visibility API (active vs audit, Summary latest, CSV export)", () => {
  let repo: LocalLedgerRepository;
  let user: { id: string; email: string };
  let otherUser: { id: string; email: string };
  let accId: string;
  let otherAccId: string;
  let catFoodId: string;
  let catBillsId: string;
  let voidedOrigId: string;
  let reversalId: string;

  beforeEach(async () => {
    const dir = fs.mkdtempSync(path.join(tmpRoot, "run-"));
    process.env.APP_ENV = "test";
    process.env.DATA_PROVIDER = "local";
    process.env.LOCAL_DATA_DIR = dir;
    process.env.LOCAL_SESSION_SECRET = "test-tx-visibility-secret";
    resetLocalRepositoryCacheForTest();
    cookieJar.clear();

    repo = new LocalLedgerRepository(dir);
    user = await repo.registerUser("owner@example.com", "StrongPass123!", "Owner");
    otherUser = await repo.registerUser("other@example.com", "StrongPass123!", "Other");

    const acc = await repo.createAccount(user.id, {
      name: "BCA Main",
      type: "bank",
      currency: "IDR",
      opening_balance_minor: 5_000_000,
    });
    const otherAcc = await repo.createAccount(otherUser.id, {
      name: "Foreign Bank",
      type: "bank",
      currency: "IDR",
      opening_balance_minor: 1_000_000,
    });
    const catFood = await repo.createCategory(user.id, { name: "Food Vis", kind: "expense" });
    const catBills = await repo.createCategory(user.id, { name: "Bills Vis", kind: "expense" });
    accId = acc.id;
    otherAccId = otherAcc.id;
    catFoodId = catFood.id;
    catBillsId = catBills.id;

    // 14 active posted transactions in 2026-12 (days 01..14)
    for (let i = 1; i <= 14; i += 1) {
      const day = String(i).padStart(2, "0");
      await repo.createTransaction(user.id, {
        local_date: `2026-12-${day}`,
        occurred_at: `2026-12-${day}T09:00:00.000Z`,
        type: "expense",
        status: "posted",
        account_id: accId,
        category_id: i % 2 === 0 ? catFoodId : catBillsId,
        amount_minor: 10_000 + i * 1_000,
        currency: "IDR",
        description: `ACTIVE_ROW_${day}`,
      });
    }

    // 1 legitimate refund (MUST stay in active tab!)
    await repo.createTransaction(user.id, {
      local_date: "2026-12-15",
      occurred_at: "2026-12-15T09:00:00.000Z",
      type: "expense",
      is_refund: true,
      status: "posted",
      account_id: accId,
      category_id: catFoodId,
      amount_minor: 25_000,
      currency: "IDR",
      description: "LEGIT_REFUND_ROW",
    });

    // 1 legitimate adjustment (MUST stay in active tab!)
    await repo.createTransaction(user.id, {
      local_date: "2026-12-16",
      occurred_at: "2026-12-16T09:00:00.000Z",
      type: "adjustment",
      adjustment_direction: "credit",
      status: "posted",
      account_id: accId,
      amount_minor: 5_000,
      currency: "IDR",
      description: "LEGIT_ADJUSTMENT_ROW",
    });

    // 1 newest draft (MUST be excluded from BOTH active tab and Summary latest!)
    await repo.createTransaction(user.id, {
      local_date: "2026-12-20",
      occurred_at: "2026-12-20T09:00:00.000Z",
      type: "expense",
      status: "draft",
      account_id: accId,
      category_id: catFoodId,
      amount_minor: 19_000,
      currency: "IDR",
      description: "UNCONFIRMED_DRAFT_ROW",
    });

    // 1 newest posted transaction that gets voided (pair sits at top of ledger date-wise)
    const { transaction: toVoid } = await repo.createTransaction(user.id, {
      local_date: "2026-12-19",
      occurred_at: "2026-12-19T10:00:00.000Z",
      type: "expense",
      status: "posted",
      account_id: accId,
      category_id: catFoodId,
      amount_minor: 88_000,
      currency: "IDR",
      description: "VOIDED_ORIG_ROW",
    });
    const { reversal } = await repo.voidTransaction(user.id, toVoid.id, "Double charge");
    voidedOrigId = toVoid.id;
    reversalId = reversal.id;

    // Foreign user transaction (MUST NEVER leak)
    const { transaction: foreignTx } = await repo.createTransaction(otherUser.id, {
      local_date: "2026-12-19",
      occurred_at: "2026-12-19T11:00:00.000Z",
      type: "expense",
      status: "posted",
      account_id: otherAccId,
      amount_minor: 99_000,
      currency: "IDR",
      description: "FOREIGN_USER_SECRET",
    });
    await repo.voidTransaction(otherUser.id, foreignTx.id, "Foreign void");
  });

  it("parses view parameter and composes PostgREST filter cleanly in transaction-cursor", () => {
    expect(parseTransactionPageQuery(new URLSearchParams("view=active")).view).toBe("active");
    expect(parseTransactionPageQuery(new URLSearchParams("view=audit")).view).toBe("audit");
    expect(parseTransactionPageQuery(new URLSearchParams("")).view).toBeUndefined();
    expect(() => parseTransactionPageQuery(new URLSearchParams("view=bogus"))).toThrow();

    const auditOr = buildTransactionPageOrFilter({
      cursor: null,
      accountId: accId,
      view: "audit",
    });
    expect(auditOr).toContain("voided_at.not.is.null,reverses_transaction_id.not.is.null");
    expect(auditOr).toContain(`account_id.eq.${accId}`);
  });

  it("filters cursor-paginated GET /api/transactions by view=active and view=audit before pagination and count", async () => {
    loginAs(user);

    const activeRes = await transactionsRoute(
      new NextRequest("http://localhost/api/transactions?pagination=cursor&limit=20&currency=IDR&view=active")
    );
    expect(activeRes.status).toBe(200);
    const activeJson = await activeRes.json();
    const activeDescs = activeJson.transactions.map((t: { description: string }) => t.description);
    expect(activeJson.page.total_count).toBe(16);
    expect(activeDescs).toContain("LEGIT_REFUND_ROW");
    expect(activeDescs).toContain("LEGIT_ADJUSTMENT_ROW");
    expect(activeDescs).not.toContain("VOIDED_ORIG_ROW");
    expect(activeDescs).not.toContain("Reversal: VOIDED_ORIG_ROW");
    expect(activeDescs).not.toContain("UNCONFIRMED_DRAFT_ROW");
    expect(activeDescs).not.toContain("FOREIGN_USER_SECRET");

    const auditRes = await transactionsRoute(
      new NextRequest("http://localhost/api/transactions?pagination=cursor&limit=20&currency=IDR&view=audit")
    );
    expect(auditRes.status).toBe(200);
    const auditJson = await auditRes.json();
    expect(auditJson.page.total_count).toBe(2);
    const auditIds = auditJson.transactions.map((t: { id: string }) => t.id).sort();
    expect(auditIds).toEqual([voidedOrigId, reversalId].sort());

    // Category filter works inside audit view
    const auditCatMismatch = await transactionsRoute(
      new NextRequest(
        `http://localhost/api/transactions?pagination=cursor&limit=20&currency=IDR&view=audit&categoryId=${catBillsId}`
      )
    );
    expect((await auditCatMismatch.json()).page.total_count).toBe(0);

    // Invalid view rejected with 400
    const badRes = await transactionsRoute(
      new NextRequest("http://localhost/api/transactions?pagination=cursor&view=invalid")
    );
    expect(badRes.status).toBe(400);
  });

  it("excludes voided, reversals, and drafts from dashboard recent_posted BEFORE slicing to 12 while keeping summary totals intact", async () => {
    loginAs(user);

    const dashRes = await dashboardRoute(
      new NextRequest("http://localhost/api/dashboard?month=2026-12")
    );
    expect(dashRes.status).toBe(200);
    const dashJson = await dashRes.json();

    expect(dashJson.recent_posted).toHaveLength(12);
    const recentDescs = dashJson.recent_posted.map((t: { description: string }) => t.description);
    expect(recentDescs).not.toContain("VOIDED_ORIG_ROW");
    expect(recentDescs).not.toContain("Reversal: VOIDED_ORIG_ROW");
    expect(recentDescs).not.toContain("UNCONFIRMED_DRAFT_ROW");
    expect(recentDescs[0]).toBe("LEGIT_ADJUSTMENT_ROW");
    expect(recentDescs[1]).toBe("LEGIT_REFUND_ROW");
    // Fills all 12 slots with valid posted rows (16 total active -> days 05..14 + refund + adjustment)
    expect(recentDescs).toContain("ACTIVE_ROW_05");

    // Balance accounts for 5,000,000 + refund(25,000) + adj(5,000) - sum(11k..24k) - 88k + 88k
    const sumActiveExpenses = Array.from({ length: 14 }, (_, idx) => 10_000 + (idx + 1) * 1_000).reduce(
      (a, b) => a + b,
      0
    );
    expect(dashJson.summary.expense_minor).toBe(sumActiveExpenses);
    expect(dashJson.summary.total_active_balance_minor).toBe(
      5_000_000 - sumActiveExpenses + 25_000 + 5_000
    );
  });

  it("supports view-scoped CSV export while keeping omitted view as the full 13-column export", async () => {
    loginAs(user);

    const activeCsvRes = await exportCsvRoute(
      new NextRequest("http://localhost/api/export/csv?currency=IDR&view=active")
    );
    expect(activeCsvRes.status).toBe(200);
    expect(activeCsvRes.headers.get("content-disposition")).toContain(
      "money-tracker-transactions.csv"
    );
    const activeCsv = await activeCsvRes.text();
    expect(activeCsv).toContain("LEGIT_REFUND_ROW");
    expect(activeCsv).toContain("LEGIT_ADJUSTMENT_ROW");
    expect(activeCsv).not.toContain("VOIDED_ORIG_ROW");
    expect(activeCsv).not.toContain("UNCONFIRMED_DRAFT_ROW");

    const auditCsvRes = await exportCsvRoute(
      new NextRequest("http://localhost/api/export/csv?currency=IDR&view=audit")
    );
    expect(auditCsvRes.status).toBe(200);
    expect(auditCsvRes.headers.get("content-disposition")).toContain(
      "money-tracker-audit-export.csv"
    );
    const auditCsv = await auditCsvRes.text();
    expect(auditCsv).toContain("audit_role");
    expect(auditCsv).toContain("voided_at");
    expect(auditCsv).toContain("void_reason");
    expect(auditCsv).toContain("reversal_transaction_id");
    expect(auditCsv).toContain("reverses_transaction_id");
    expect(auditCsv).toContain("VOIDED_ORIG_ROW");
    expect(auditCsv).toContain("Double charge");
    expect(auditCsv).toContain(voidedOrigId);
    expect(auditCsv).toContain(reversalId);
    expect(auditCsv).not.toContain("LEGIT_REFUND_ROW");

    // Omitted view keeps full ledger export including voided/reversal/draft
    const fullCsvRes = await exportCsvRoute(
      new NextRequest("http://localhost/api/export/csv?currency=IDR")
    );
    expect(fullCsvRes.status).toBe(200);
    expect(fullCsvRes.headers.get("content-disposition")).toContain("money-tracker-export.csv");
    const fullCsv = await fullCsvRes.text();
    const headerLine = fullCsv.split("\n")[0];
    expect(headerLine.split(",").length).toBe(13);
    expect(fullCsv).toContain("VOIDED_ORIG_ROW");
    expect(fullCsv).toContain("LEGIT_REFUND_ROW");
    expect(fullCsv).toContain("UNCONFIRMED_DRAFT_ROW");

    // Invalid view -> 400 with no-store
    const badCsvRes = await exportCsvRoute(
      new NextRequest("http://localhost/api/export/csv?currency=IDR&view=nope")
    );
    expect(badCsvRes.status).toBe(400);
    expect(badCsvRes.headers.get("cache-control")).toBe("private, no-store, max-age=0");
  });
});
