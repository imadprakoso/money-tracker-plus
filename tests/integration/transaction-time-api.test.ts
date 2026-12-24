import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocalLedgerRepository } from "@/lib/data/local-repository";

const hoisted = vi.hoisted(() => ({
  userId: "",
  repo: null as LocalLedgerRepository | null,
}));

vi.mock("@/lib/auth", () => ({
  requireSessionUser: vi.fn(async () => ({
    user: { id: hoisted.userId, email: "tx-time@example.com" },
  })),
}));

vi.mock("@/lib/data", () => ({
  getRepository: vi.fn(async () => hoisted.repo),
}));

import { GET as listTransactionsRoute, POST as createTransactionRoute } from "@/app/api/transactions/route";
import { PATCH as patchTransactionRoute } from "@/app/api/transactions/[id]/route";

describe("transaction time API validation & ordering", () => {
  let tmpDir: string;
  let acc1: string;
  let acc2: string;
  let catExp: string;
  let catInc: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-tx-time-"));
    const repo = new LocalLedgerRepository(path.join(tmpDir, "db.json"));
    hoisted.repo = repo;
    const auth = await repo.registerUser("tx-time@example.com", "Password123!", "Tx Time Tester");
    hoisted.userId = auth.id;
    const a1 = await repo.createAccount(auth.id, {
      name: "BCA Uji",
      type: "bank",
      currency: "IDR",
      opening_balance_minor: 5_000_000,
    });
    const a2 = await repo.createAccount(auth.id, {
      name: "Cash Uji",
      type: "cash",
      currency: "IDR",
      opening_balance_minor: 1_000_000,
    });
    const ce = await repo.createCategory(auth.id, { name: "Makan", kind: "expense" });
    const ci = await repo.createCategory(auth.id, { name: "Gaji", kind: "income" });
    acc1 = a1.id;
    acc2 = a2.id;
    catExp = ce.id;
    catInc = ci.id;
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("accepts valid explicit-offset occurred_at matching Asia/Jakarta local_date across all transaction types", async () => {
    const payloads = [
      {
        type: "expense",
        category_id: catExp,
        local_date: "2026-12-24",
        occurred_at: "2026-12-24T19:08:00+07:00",
        amount_minor: 25_000,
        description: "Expense test",
      },
      {
        type: "income",
        category_id: catInc,
        local_date: "2026-12-24",
        occurred_at: "2026-12-24T12:15:00.000Z",
        amount_minor: 100_000,
        description: "Income test",
      },
      {
        type: "transfer",
        destination_account_id: acc2,
        local_date: "2026-12-24",
        occurred_at: "2026-12-24T00:05:00+07:00",
        amount_minor: 50_000,
        description: "Transfer test",
      },
      {
        type: "adjustment",
        adjustment_direction: "credit",
        local_date: "2026-12-24",
        occurred_at: "2026-12-24T16:55:00Z", // 23:55 WIB same day
        amount_minor: 10_000,
        description: "Adjustment reason",
      },
    ];

    for (const body of payloads) {
      const req = new NextRequest("http://localhost/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          account_id: acc1,
          status: "posted",
          currency: "IDR",
          ...body,
        }),
      });
      const res = await createTransactionRoute(req);
      expect(res.status, body.type).toBe(201);
      const json = await res.json();
      expect(Date.parse(json.transaction.occurred_at)).toBe(Date.parse(body.occurred_at));
    }
  });

  it("rejects malformed, offset-less, and Jakarta-date-mismatched occurred_at on POST", async () => {
    const invalidBodies = [
      { local_date: "2026-12-24", occurred_at: "not-a-timestamp" },
      { local_date: "2026-12-24", occurred_at: "2026-12-24T19:08:00" }, // missing offset
      { local_date: "2026-12-24", occurred_at: "2026-12-24T18:00:00Z" }, // 2026-12-25 01:00 WIB
      { local_date: "2026-02-30", occurred_at: "2026-02-30T05:00:00Z" },
    ];

    for (const invalid of invalidBodies) {
      const req = new NextRequest("http://localhost/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          account_id: acc1,
          category_id: catExp,
          type: "expense",
          status: "posted",
          amount_minor: 10_000,
          currency: "IDR",
          description: "Bad time",
          ...invalid,
        }),
      });
      const res = await createTransactionRoute(req);
      expect(res.status, JSON.stringify(invalid)).toBe(400);
    }
  });

  it("keeps backward-compatible Jakarta noon anchor when occurred_at is omitted", async () => {
    const req = new NextRequest("http://localhost/api/transactions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        account_id: acc1,
        category_id: catExp,
        type: "expense",
        status: "posted",
        local_date: "2026-12-24",
        amount_minor: 15_000,
        currency: "IDR",
        description: "Legacy omit",
      }),
    });
    const res = await createTransactionRoute(req);
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.transaction.occurred_at).toBe("2026-12-24T05:00:00.000Z");
  });

  it("updates and validates draft occurred_at on PATCH without resetting time or weakening posted immutability", async () => {
    // Create draft at 10:25 WIB
    const createRes = await createTransactionRoute(
      new NextRequest("http://localhost/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          account_id: acc1,
          category_id: catExp,
          type: "expense",
          status: "draft",
          local_date: "2026-12-24",
          occurred_at: "2026-12-24T03:25:00.000Z",
          amount_minor: 30_000,
          currency: "IDR",
          description: "Draft time",
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const draftId = (await createRes.json()).transaction.id as string;

    // Update date + matching occurred_at preserves time 10:25 WIB
    const datePatch = await patchTransactionRoute(
      new NextRequest(`http://localhost/api/transactions/${draftId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          local_date: "2026-12-25",
          occurred_at: "2026-12-25T03:25:00.000Z",
        }),
      }),
      { params: Promise.resolve({ id: draftId }) }
    );
    expect(datePatch.status).toBe(200);
    const afterDate = (await datePatch.json()).transaction;
    expect(afterDate.local_date).toBe("2026-12-25");
    expect(afterDate.occurred_at).toBe("2026-12-25T03:25:00.000Z");

    // Update time only (same local_date checked against stored draft)
    const timePatch = await patchTransactionRoute(
      new NextRequest(`http://localhost/api/transactions/${draftId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          occurred_at: "2026-12-25T09:40:00.000Z", // 16:40 WIB
        }),
      }),
      { params: Promise.resolve({ id: draftId }) }
    );
    expect(timePatch.status).toBe(200);
    expect((await timePatch.json()).transaction.occurred_at).toBe("2026-12-25T09:40:00.000Z");

    // Mismatched time-only PATCH returns 400
    const badPatch = await patchTransactionRoute(
      new NextRequest(`http://localhost/api/transactions/${draftId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          occurred_at: "2026-12-24T09:40:00.000Z",
        }),
      }),
      { params: Promise.resolve({ id: draftId }) }
    );
    expect(badPatch.status).toBe(400);

    // Offset-less PATCH returns 400
    const offsetLessPatch = await patchTransactionRoute(
      new NextRequest(`http://localhost/api/transactions/${draftId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          occurred_at: "2026-12-25T16:40:00",
        }),
      }),
      { params: Promise.resolve({ id: draftId }) }
    );
    expect(offsetLessPatch.status).toBe(400);

    // Posted transaction remains immutable
    const postRes = await createTransactionRoute(
      new NextRequest("http://localhost/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          account_id: acc1,
          category_id: catExp,
          type: "expense",
          status: "posted",
          local_date: "2026-12-24",
          occurred_at: "2026-12-24T03:00:00.000Z",
          amount_minor: 10_000,
          currency: "IDR",
          description: "Immutable posted",
        }),
      })
    );
    const postedId = (await postRes.json()).transaction.id as string;
    const immutablePatch = await patchTransactionRoute(
      new NextRequest(`http://localhost/api/transactions/${postedId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          local_date: "2026-12-24",
          occurred_at: "2026-12-24T04:00:00.000Z",
        }),
      }),
      { params: Promise.resolve({ id: postedId }) }
    );
    expect(immutablePatch.status).toBeGreaterThanOrEqual(400);
    expect(immutablePatch.status).toBeLessThan(500);
  });

  it("paginates same-day equal timestamps deterministically with zero duplicates or skips", async () => {
    const sameInstant = "2026-12-24T12:08:00.000Z";
    const createdIds: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      const res = await createTransactionRoute(
        new NextRequest("http://localhost/api/transactions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            account_id: acc1,
            category_id: catExp,
            type: "expense",
            status: "posted",
            local_date: "2026-12-24",
            occurred_at: sameInstant,
            amount_minor: 10_000 + i,
            currency: "IDR",
            description: `Equal ts ${i}`,
          }),
        })
      );
      expect(res.status).toBe(201);
      createdIds.push((await res.json()).transaction.id);
    }

    const page1Res = await listTransactionsRoute(
      new NextRequest("http://localhost/api/transactions?pagination=cursor&limit=2&currency=IDR")
    );
    expect(page1Res.status).toBe(200);
    const page1 = await page1Res.json();
    expect(page1.transactions).toHaveLength(2);
    expect(page1.page.has_more).toBe(true);

    const page2Res = await listTransactionsRoute(
      new NextRequest(
        `http://localhost/api/transactions?pagination=cursor&limit=2&currency=IDR&cursor=${encodeURIComponent(
          page1.page.next_cursor
        )}`
      )
    );
    expect(page2Res.status).toBe(200);
    const page2 = await page2Res.json();
    expect(page2.transactions).toHaveLength(2);
    expect(page2.page.has_more).toBe(false);

    const seen = [...page1.transactions, ...page2.transactions].map((t: { id: string }) => t.id);
    expect(new Set(seen).size).toBe(4);
    expect(seen).toEqual([...createdIds].sort((a, b) => (b > a ? 1 : -1)));
  });
});
