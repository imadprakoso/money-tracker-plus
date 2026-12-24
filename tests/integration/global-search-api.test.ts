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
import { generatePersonalToken, signSessionToken } from "@/lib/security";
import { LocalLedgerRepository } from "@/lib/data/local-repository";
import { SupabaseLedgerRepository } from "@/lib/data/supabase-repository";
import { GET as searchRoute } from "@/app/api/search/route";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-search-api-"));

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

function loginAs(user: { id: string; email: string }) {
  cookieJar.clear();
  cookieJar.set(LOCAL_SESSION_COOKIE, signSessionToken({ userId: user.id, email: user.email }));
}

describe("GET /api/search integration", () => {
  let repo: LocalLedgerRepository;
  let userA: { id: string; email: string };
  let userB: { id: string; email: string };
  let accAId: string;
  let catAId: string;
  let rawPersonalToken: string;

  beforeEach(async () => {
    const dir = fs.mkdtempSync(path.join(tmpRoot, "run-"));
    process.env.APP_ENV = "test";
    process.env.DATA_PROVIDER = "local";
    process.env.LOCAL_DATA_DIR = dir;
    process.env.SESSION_SECRET = "test-session-secret-key-for-search-123456";
    resetLocalRepositoryCacheForTest();
    cookieJar.clear();

    repo = new LocalLedgerRepository(dir);
    userA = await repo.registerUser("alice@example.com", "Password123!", "Alice");
    userB = await repo.registerUser("bob@example.com", "Password123!", "Bob");

    const tok = generatePersonalToken();
    rawPersonalToken = tok.rawToken;
    await repo.createPersonalToken(userA.id, {
      label: "Shortcut Test",
      token_hash: tok.tokenHash,
      token_prefix: tok.tokenPrefix,
    });

    const accA = await repo.createAccount(userA.id, {
      name: "BCA Mobile",
      type: "bank",
      currency: "IDR",
      institution: "Bank Central Asia",
      opening_balance_minor: 500_000,
    });
    accAId = accA.id;
    await repo.createAccount(userA.id, {
      name: "BCA Arsip",
      type: "bank",
      currency: "IDR",
      opening_balance_minor: 0,
    }).then((a) => repo.updateAccount(userA.id, a.id, { is_archived: true }));

    const catA = await repo.createCategory(userA.id, { name: "Food & Groceries", kind: "expense" });
    catAId = catA.id;
    await repo.createCategory(userA.id, { name: "Food Lama", kind: "expense" }).then((c) =>
      repo.updateCategory(userA.id, c.id, { is_archived: true })
    );

    await repo.createTransaction(userA.id, {
      local_date: "2026-12-20",
      type: "expense",
      status: "posted",
      account_id: accAId,
      category_id: catAId,
      amount_minor: 45000,
      merchant: "Indomaret",
      description: "Indomaret belanja sore",
      notes: "susu dan roti",
    });
    await repo.createTransaction(userA.id, {
      local_date: "2026-12-21",
      type: "expense",
      status: "posted",
      account_id: accAId,
      category_id: catAId,
      amount_minor: 150000,
      description: "Bayar belanja bulanan",
    });
    const deletedDraft = await repo.createTransaction(userA.id, {
      local_date: "2026-12-22",
      type: "expense",
      status: "draft",
      account_id: accAId,
      category_id: catAId,
      amount_minor: 77000,
      merchant: "Indomaret",
      description: "Indomaret draft terhapus",
    });
    await repo.softDeleteTransaction(userA.id, deletedDraft.transaction.id);

    // Owner B identical-looking rows for cross-owner RLS isolation test
    const accB = await repo.createAccount(userB.id, {
      name: "BCA Mobile",
      type: "bank",
      currency: "IDR",
      opening_balance_minor: 0,
    });
    const catB = await repo.createCategory(userB.id, { name: "Food & Groceries", kind: "expense" });
    await repo.createTransaction(userB.id, {
      local_date: "2026-12-20",
      type: "expense",
      status: "posted",
      account_id: accB.id,
      category_id: catB.id,
      amount_minor: 150000,
      merchant: "Indomaret",
      description: "Indomaret rahasia Bob",
    });
  });

  it("rejects unauthenticated requests and personal API tokens with 401", async () => {
    const resUnauth = await searchRoute(
      new NextRequest("http://localhost:3000/api/search?q=indomaret")
    );
    expect(resUnauth.status).toBe(401);

    const resToken = await searchRoute(
      new NextRequest("http://localhost:3000/api/search?q=indomaret", {
        headers: { Authorization: `Bearer ${rawPersonalToken}` },
      })
    );
    expect(resToken.status).toBe(401);
  });

  it("returns 400 missing_information when q is missing or whitespace-only", async () => {
    loginAs(userA);
    const resMissing = await searchRoute(new NextRequest("http://localhost:3000/api/search"));
    expect(resMissing.status).toBe(400);
    expect((await resMissing.json()).code).toBe("missing_information");

    const resBlank = await searchRoute(new NextRequest("http://localhost:3000/api/search?q=%20%20"));
    expect(resBlank.status).toBe(400);
    expect((await resBlank.json()).code).toBe("missing_information");
  });

  it("finds exact merchant matches, typo matches, numeric amounts, and omits search_vector", async () => {
    loginAs(userA);

    const exactRes = await searchRoute(
      new NextRequest("http://localhost:3000/api/search?q=indomaret")
    );
    expect(exactRes.status).toBe(200);
    const exactJson = await exactRes.json();
    expect(exactJson.query).toBe("indomaret");
    expect(exactJson.transactions).toHaveLength(1);
    expect(exactJson.transactions[0].merchant).toBe("Indomaret");
    expect(exactJson.transactions[0].account_name).toBe("BCA Mobile");
    expect(exactJson.transactions[0]).not.toHaveProperty("search_vector");
    expect(exactJson.transactions[0].description).not.toContain("Bob");

    const typoRes = await searchRoute(
      new NextRequest("http://localhost:3000/api/search?q=indomart")
    );
    expect(typoRes.status).toBe(200);
    const typoJson = await typoRes.json();
    expect(typoJson.transactions).toHaveLength(1);
    expect(typoJson.transactions[0].merchant).toBe("Indomaret");

    for (const q of ["150000", "150.000", "150,000", "Rp150.000"]) {
      const amtRes = await searchRoute(
        new NextRequest(`http://localhost:3000/api/search?q=${encodeURIComponent(q)}`)
      );
      expect(amtRes.status).toBe(200);
      const amtJson = await amtRes.json();
      expect(amtJson.transactions.map((t: { amount_minor: number }) => t.amount_minor)).toEqual([
        150000,
      ]);
      expect(amtJson.transactions[0].description).toBe("Bayar belanja bulanan");
    }
  });

  it("excludes soft-deleted transactions, archived accounts, and archived categories", async () => {
    loginAs(userA);

    const accRes = await searchRoute(new NextRequest("http://localhost:3000/api/search?q=BCA"));
    const accJson = await accRes.json();
    expect(accJson.accounts.map((a: { name: string }) => a.name)).toEqual(["BCA Mobile"]);

    const catRes = await searchRoute(new NextRequest("http://localhost:3000/api/search?q=Food"));
    const catJson = await catRes.json();
    const catNames = catJson.categories.map((c: { name: string }) => c.name);
    expect(catNames).toContain("Food & Groceries");
    expect(catNames).not.toContain("Food Lama");

    const delRes = await searchRoute(
      new NextRequest("http://localhost:3000/api/search?q=terhapus")
    );
    const delJson = await delRes.json();
    expect(delJson.transactions).toEqual([]);
  });

  it("enforces cross-owner isolation strictly", async () => {
    loginAs(userB);
    const bobRes = await searchRoute(
      new NextRequest("http://localhost:3000/api/search?q=indomaret")
    );
    const bobJson = await bobRes.json();
    expect(bobJson.transactions).toHaveLength(1);
    expect(bobJson.transactions[0].description).toBe("Indomaret rahasia Bob");
  });

  it("enforces per-group limit and max 20 cap", async () => {
    loginAs(userA);
    for (let i = 0; i < 25; i += 1) {
      await repo.createTransaction(userA.id, {
        local_date: "2026-12-23",
        type: "expense",
        status: "posted",
        account_id: accAId,
        category_id: catAId,
        amount_minor: 10000 + i,
        description: `Kopi susu batch ${i}`,
      });
    }

    const lim2Res = await searchRoute(
      new NextRequest("http://localhost:3000/api/search?q=Kopi&limit=2")
    );
    expect((await lim2Res.json()).transactions).toHaveLength(2);

    const lim99Res = await searchRoute(
      new NextRequest("http://localhost:3000/api/search?q=Kopi&limit=99")
    );
    expect((await lim99Res.json()).transactions).toHaveLength(20);
  });

  it("strips search_vector inside SupabaseLedgerRepository.mapTx", () => {
    const fakeRepo = Object.create(SupabaseLedgerRepository.prototype) as {
      mapTx: (row: Record<string, unknown>) => Record<string, unknown>;
    };
    const mapped = fakeRepo.mapTx({
      id: "tx-1",
      amount_minor: 1000,
      search_vector: "'indomaret':1",
      splits: [],
    });
    expect(mapped).not.toHaveProperty("search_vector");
    expect(mapped.amount_minor).toBe(1000);
  });
});
