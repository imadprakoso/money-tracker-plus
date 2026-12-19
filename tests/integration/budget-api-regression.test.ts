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
import {
  POST as upsertBudgetRoute,
  GET as listBudgetsRoute,
} from "@/app/api/budgets/route";
import {
  GET as getBudgetRoute,
  PATCH as patchBudgetRoute,
  DELETE as deleteBudgetRoute,
} from "@/app/api/budgets/[id]/route";
import { PATCH as patchCategoryRoute } from "@/app/api/categories/[id]/route";
import { resolveBudgetVisual } from "@/components/budgets/budget-visuals";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-budget-vis-"));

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
  cookieJar.set(
    LOCAL_SESSION_COOKIE,
    signSessionToken({ userId: user.id, email: user.email })
  );
}

describe("Slice 2: Budget API contract & Category visual propagation regression", () => {
  let dir: string;
  let repo: LocalLedgerRepository;
  let userA: { id: string; email: string };
  let userB: { id: string; email: string };
  let expenseCatId: string;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(tmpRoot, "run-"));
    process.env.APP_ENV = "test";
    process.env.DATA_PROVIDER = "local";
    process.env.LOCAL_DATA_DIR = dir;
    process.env.LOCAL_SESSION_SECRET = "test-budget-visual-secret";
    resetLocalRepositoryCacheForTest();
    cookieJar.clear();

    repo = new LocalLedgerRepository(dir);
    userA = await repo.registerUser("alice-bv@example.com", "AlicePass123!", "Alice");
    userB = await repo.registerUser("bob-bv@example.com", "BobPass123!", "Bob");
    const cat = await repo.createCategory(userA.id, {
      name: "Kopi",
      kind: "expense",
      icon: "Kopi",
      color: "ochre",
    });
    expenseCatId = cat.id;
  });

  it("keeps Budget API strictly business-only (no icon/color fields), preserves upsert uniqueness, and updates visuals via Category without mutating Budget", async () => {
    loginAs(userA);

    // 1. Create budget; extra icon/color fields are ignored and not persisted on Budget
    const createRes = await upsertBudgetRoute(
      jsonReq("http://localhost/api/budgets", "POST", {
        category_id: expenseCatId,
        month_key: "2026-12",
        amount_minor: 500_000,
        icon: "Pesawat",
        color: "berry",
      })
    );
    expect(createRes.status).toBe(201);
    const { budget: created } = await createRes.json();
    expect(created.category_id).toBe(expenseCatId);
    expect(created.month_key).toBe("2026-12");
    expect(created.amount_minor).toBe(500_000);
    expect(Object.hasOwn(created, "icon")).toBe(false);
    expect(Object.hasOwn(created, "color")).toBe(false);

    // 2. Upsert same category/month updates amount without creating duplicate row
    const upsertRes = await upsertBudgetRoute(
      jsonReq("http://localhost/api/budgets", "POST", {
        category_id: expenseCatId,
        month_key: "2026-12",
        amount_minor: 750_000,
      })
    );
    expect(upsertRes.status).toBe(201);
    const { budget: upserted } = await upsertRes.json();
    expect(upserted.id).toBe(created.id);
    expect(upserted.amount_minor).toBe(750_000);

    const listRes = await listBudgetsRoute(
      new NextRequest("http://localhost/api/budgets?month=2026-12")
    );
    const { budgets } = await listRes.json();
    expect(budgets).toHaveLength(1);

    // 3. Invalid amount & invalid category rejected with HTTP 400
    expect(
      (
        await upsertBudgetRoute(
          jsonReq("http://localhost/api/budgets", "POST", {
            category_id: expenseCatId,
            month_key: "2026-12",
            amount_minor: 0,
          })
        )
      ).status
    ).toBe(400);
    expect(
      (
        await upsertBudgetRoute(
          jsonReq("http://localhost/api/budgets", "POST", {
            category_id: "not-a-uuid",
            month_key: "2026-12",
            amount_minor: 100_000,
          })
        )
      ).status
    ).toBe(400);

    // 4. PATCH amount works and keeps category_id immutable without adding visual fields
    const patchRes = await patchBudgetRoute(
      jsonReq(`http://localhost/api/budgets/${created.id}`, "PATCH", {
        amount_minor: 900_000,
      }),
      { params: Promise.resolve({ id: created.id }) }
    );
    expect(patchRes.status).toBe(200);
    const { budget: patched } = await patchRes.json();
    expect(patched.amount_minor).toBe(900_000);
    expect(patched.category_id).toBe(expenseCatId);
    expect(Object.hasOwn(patched, "icon")).toBe(false);
    expect(Object.hasOwn(patched, "color")).toBe(false);

    expect(
      (
        await patchBudgetRoute(
          jsonReq(`http://localhost/api/budgets/${created.id}`, "PATCH", {
            amount_minor: -100,
          }),
          { params: Promise.resolve({ id: created.id }) }
        )
      ).status
    ).toBe(400);

    // 5. Updating Category visual changes derived Budget visual while leaving Budget row untouched
    const beforeBudget = await repo.getBudget(userA.id, created.id);
    const catPatchRes = await patchCategoryRoute(
      jsonReq(`http://localhost/api/categories/${expenseCatId}`, "PATCH", {
        icon: "Pesawat",
        color: "berry",
      }),
      { params: Promise.resolve({ id: expenseCatId }) }
    );
    expect(catPatchRes.status).toBe(200);
    const { category: updatedCat } = await catPatchRes.json();
    const afterBudget = await repo.getBudget(userA.id, created.id);
    expect(afterBudget).toEqual(beforeBudget);

    const visual = resolveBudgetVisual(updatedCat, updatedCat.name);
    expect(visual.iconKey).toBe("Pesawat");
    expect(visual.color).toBe("berry");

    // 6. Cross-owner isolation: User B cannot GET, PATCH, or DELETE User A's budget
    loginAs(userB);
    expect(
      (
        await getBudgetRoute(
          new NextRequest(`http://localhost/api/budgets/${created.id}`),
          { params: Promise.resolve({ id: created.id }) }
        )
      ).status
    ).toBe(404);
    expect(
      (
        await patchBudgetRoute(
          jsonReq(`http://localhost/api/budgets/${created.id}`, "PATCH", {
            amount_minor: 1,
          }),
          { params: Promise.resolve({ id: created.id }) }
        )
      ).status
    ).toBe(404);
    expect(
      (
        await deleteBudgetRoute(
          new NextRequest(`http://localhost/api/budgets/${created.id}`, {
            method: "DELETE",
          }),
          { params: Promise.resolve({ id: created.id }) }
        )
      ).status
    ).toBe(404);

    loginAs(userA);
    const stillThere = await repo.getBudget(userA.id, created.id);
    expect(stillThere?.amount_minor).toBe(900_000);
  });
});
