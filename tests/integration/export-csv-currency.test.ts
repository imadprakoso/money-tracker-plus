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
import { GET as exportCsvRoute } from "@/app/api/export/csv/route";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-export-cur-"));

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

function loginAs(user: { id: string; email: string }) {
  cookieJar.clear();
  cookieJar.set(LOCAL_SESSION_COOKIE, signSessionToken({ userId: user.id, email: user.email }));
}

describe("Slice E: Currency-scoped Transaction CSV export", () => {
  let repo: LocalLedgerRepository;
  let user: { id: string; email: string };
  let idrAccId: string;
  let usdAccId: string;
  let foodCatId: string;
  let otherCatId: string;

  beforeEach(async () => {
    const dir = fs.mkdtempSync(path.join(tmpRoot, "run-"));
    process.env.APP_ENV = "test";
    process.env.DATA_PROVIDER = "local";
    process.env.LOCAL_DATA_DIR = dir;
    process.env.LOCAL_SESSION_SECRET = "test-export-currency-secret";
    resetLocalRepositoryCacheForTest();
    cookieJar.clear();

    repo = new LocalLedgerRepository(dir);
    user = await repo.registerUser("csv-user@example.com", "StrongPass123!", "CSV User");
    const idrAcc = await repo.createAccount(user.id, {
      name: "BCA IDR",
      type: "bank",
      currency: "IDR",
      opening_balance_minor: 0,
    });
    const usdAcc = await repo.createAccount(user.id, {
      name: "Wise USD",
      type: "bank",
      currency: "USD",
      opening_balance_minor: 0,
    });
    const foodCat = await repo.createCategory(user.id, {
      name: "Food CSV",
      kind: "expense",
    });
    const otherCat = await repo.createCategory(user.id, {
      name: "Other CSV",
      kind: "expense",
    });
    idrAccId = idrAcc.id;
    usdAccId = usdAcc.id;
    foodCatId = foodCat.id;
    otherCatId = otherCat.id;

    await repo.createTransaction(user.id, {
      local_date: "2026-12-10",
      type: "expense",
      status: "posted",
      account_id: idrAccId,
      category_id: foodCatId,
      amount_minor: 55_000,
      currency: "IDR",
      description: "IDR_KOPI_EXPORT",
    });
    await repo.createTransaction(user.id, {
      local_date: "2026-12-10",
      type: "expense",
      status: "posted",
      account_id: usdAccId,
      category_id: foodCatId,
      amount_minor: 1_250,
      currency: "USD",
      description: "USD_COFFEE_MATCH",
    });
    await repo.createTransaction(user.id, {
      local_date: "2026-12-11",
      type: "expense",
      status: "posted",
      account_id: usdAccId,
      category_id: otherCatId,
      amount_minor: 2_500,
      currency: "USD",
      description: "USD_OTHER_CAT",
    });
    await repo.createTransaction(user.id, {
      local_date: "2026-11-10",
      type: "expense",
      status: "posted",
      account_id: usdAccId,
      category_id: foodCatId,
      amount_minor: 900,
      currency: "USD",
      description: "USD_OUT_OF_DATE",
    });
  });

  it("scopes exported rows strictly to requested currency and composes with date/account/category filters", async () => {
    loginAs(user);

    const idrRes = await exportCsvRoute(
      new NextRequest("http://localhost/api/export/csv?currency=IDR")
    );
    expect(idrRes.status).toBe(200);
    expect(idrRes.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(idrRes.headers.get("pragma")).toBe("no-cache");
    const idrCsv = await idrRes.text();
    expect(idrCsv).toContain("IDR_KOPI_EXPORT");
    expect(idrCsv).not.toContain("USD_COFFEE_MATCH");
    expect(idrCsv).not.toContain("USD_OTHER_CAT");

    const usdRes = await exportCsvRoute(
      new NextRequest("http://localhost/api/export/csv?currency=USD")
    );
    expect(usdRes.status).toBe(200);
    const usdCsv = await usdRes.text();
    expect(usdCsv).toContain("USD_COFFEE_MATCH");
    expect(usdCsv).toContain("USD_OTHER_CAT");
    expect(usdCsv).not.toContain("IDR_KOPI_EXPORT");

    const composedRes = await exportCsvRoute(
      new NextRequest(
        `http://localhost/api/export/csv?currency=USD&startDate=2026-12-01&endDate=2026-12-31&accountId=${usdAccId}&categoryId=${foodCatId}`
      )
    );
    expect(composedRes.status).toBe(200);
    const composedCsv = await composedRes.text();
    expect(composedCsv).toContain("USD_COFFEE_MATCH");
    expect(composedCsv).not.toContain("USD_OTHER_CAT");
    expect(composedCsv).not.toContain("USD_OUT_OF_DATE");
    expect(composedCsv).not.toContain("IDR_KOPI_EXPORT");

    // Backward-compatible omission returns all user rows
    const defaultRes = await exportCsvRoute(
      new NextRequest("http://localhost/api/export/csv")
    );
    expect(defaultRes.status).toBe(200);
    const defaultCsv = await defaultRes.text();
    expect(defaultCsv).toContain("IDR_KOPI_EXPORT");
    expect(defaultCsv).toContain("USD_COFFEE_MATCH");
  });

  it("rejects malformed or unsupported currency values with HTTP 400 and no-store headers", async () => {
    loginAs(user);

    for (const raw of ["EUR", "invalid", "idr", "", "%20"]) {
      const res = await exportCsvRoute(
        new NextRequest(`http://localhost/api/export/csv?currency=${raw}`)
      );
      expect(res.status, `currency=${raw}`).toBe(400);
      expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
      expect(res.headers.get("pragma")).toBe("no-cache");
    }
  });

  it("returns 401 with no-store headers when unauthenticated", async () => {
    const res = await exportCsvRoute(
      new NextRequest("http://localhost/api/export/csv?currency=IDR")
    );
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(res.headers.get("pragma")).toBe("no-cache");
  });
});
