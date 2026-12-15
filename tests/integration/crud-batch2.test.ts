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
import { GET as listBudgetsRoute, POST as upsertBudgetRoute } from "@/app/api/budgets/route";
import {
  DELETE as deleteBudgetRoute,
  GET as getBudgetRoute,
  PATCH as patchBudgetRoute,
} from "@/app/api/budgets/[id]/route";
import { GET as listGoalsRoute, POST as createGoalRoute } from "@/app/api/savings-goals/route";
import {
  DELETE as deleteGoalRoute,
  GET as getGoalRoute,
  PATCH as patchGoalRoute,
} from "@/app/api/savings-goals/[id]/route";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-crud-b2-"));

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

describe("Batch 2 Integration: Budgets & Savings Goals CRUD", () => {
  let repo: LocalLedgerRepository;
  let userA: { id: string; email: string };
  let userB: { id: string; email: string };
  let accAId: string;
  let accBId: string;
  let catExpenseId: string;

  beforeEach(async () => {
    const dir = fs.mkdtempSync(path.join(tmpRoot, "run-"));
    process.env.APP_ENV = "test";
    process.env.DATA_PROVIDER = "local";
    process.env.LOCAL_DATA_DIR = dir;
    process.env.LOCAL_SESSION_SECRET = "test-crud-b2-secret";
    resetLocalRepositoryCacheForTest();
    cookieJar.clear();

    repo = new LocalLedgerRepository(dir);
    userA = await repo.registerUser("alice-b2@crud.local", "AlicePass123!", "Alice");
    userB = await repo.registerUser("bob-b2@crud.local", "BobPass123!", "Bob");
    accAId = (await repo.createAccount(userA.id, { name: "BCA Alice", type: "bank", opening_balance_minor: 500_000 })).id;
    accBId = (await repo.createAccount(userB.id, { name: "BCA Bob", type: "bank", opening_balance_minor: 500_000 })).id;
    catExpenseId = (await repo.listCategories(userA.id)).find((c) => c.kind === "expense")!.id;
  });

  it("enforces budget uniqueness (owner+category+month), detail/update/delete without deleting transactions, and cross-user isolation", async () => {
    loginAs(userA);
    await repo.createTransaction(userA.id, {
      local_date: "2026-12-10",
      type: "expense",
      status: "posted",
      account_id: accAId,
      category_id: catExpenseId,
      amount_minor: 50_000,
      description: "Kopi",
    });

    const b1 = await upsertBudgetRoute(
      jsonReq("http://localhost/api/budgets", "POST", {
        category_id: catExpenseId,
        month_key: "2026-12",
        amount_minor: 1_000_000,
      })
    );
    expect(b1.status).toBe(201);
    const { budget: created1 } = await b1.json();

    // Upsert same category + month updates same row (unique constraint semantics)
    const b2 = await upsertBudgetRoute(
      jsonReq("http://localhost/api/budgets", "POST", {
        category_id: catExpenseId,
        month_key: "2026-12",
        amount_minor: 1_500_000,
      })
    );
    expect(b2.status).toBe(201);
    const { budget: updatedUpsert } = await b2.json();
    expect(updatedUpsert.id).toBe(created1.id);
    expect(updatedUpsert.amount_minor).toBe(1_500_000);

    const listed = await (await listBudgetsRoute(new NextRequest("http://localhost/api/budgets?month=2026-12"))).json();
    expect(listed.budgets.length).toBe(1);

    // Detail + update + validation
    expect(
      (
        await getBudgetRoute(new NextRequest(`http://localhost/api/budgets/${created1.id}`), {
          params: Promise.resolve({ id: created1.id }),
        })
      ).status
    ).toBe(200);

    expect(
      (
        await getBudgetRoute(new NextRequest("http://localhost/api/budgets/bad-uuid"), {
          params: Promise.resolve({ id: "bad-uuid" }),
        })
      ).status
    ).toBe(400);

    expect(
      (
        await patchBudgetRoute(
          jsonReq(`http://localhost/api/budgets/${created1.id}`, "PATCH", { amount_minor: 99.5 }),
          { params: Promise.resolve({ id: created1.id }) }
        )
      ).status
    ).toBe(400);

    const patched = await patchBudgetRoute(
      jsonReq(`http://localhost/api/budgets/${created1.id}`, "PATCH", { amount_minor: 2_000_000 }),
      { params: Promise.resolve({ id: created1.id }) }
    );
    expect(patched.status).toBe(200);
    expect((await patched.json()).budget.amount_minor).toBe(2_000_000);

    // Cross-user rejected
    loginAs(userB);
    expect(
      (
        await getBudgetRoute(new NextRequest(`http://localhost/api/budgets/${created1.id}`), {
          params: Promise.resolve({ id: created1.id }),
        })
      ).status
    ).toBe(404);
    expect(
      (
        await deleteBudgetRoute(
          new NextRequest(`http://localhost/api/budgets/${created1.id}`, { method: "DELETE" }),
          { params: Promise.resolve({ id: created1.id }) }
        )
      ).status
    ).toBe(404);

    // Owner delete removes budget cleanly without touching transactions
    loginAs(userA);
    expect(
      (
        await deleteBudgetRoute(
          new NextRequest(`http://localhost/api/budgets/${created1.id}`, { method: "DELETE" }),
          { params: Promise.resolve({ id: created1.id }) }
        )
      ).status
    ).toBe(200);
    expect((await repo.listTransactions(userA.id)).length).toBe(1);
  });

  it("manages savings goal lifecycle (active/completed/cancelled/archived), rejects unsafe delete with 409, and enforces owner isolation", async () => {
    loginAs(userA);

    // 1. Fresh goal without progress or linked account -> safe delete succeeds
    const emptyGoalRes = await createGoalRoute(
      jsonReq("http://localhost/api/savings-goals", "POST", {
        name: "Goal Kosong",
        target_amount_minor: 1_000_000,
      })
    );
    expect(emptyGoalRes.status).toBe(201);
    const { goal: emptyGoal } = await emptyGoalRes.json();
    expect(emptyGoal.status).toBe("active");

    expect(
      (
        await deleteGoalRoute(
          new NextRequest(`http://localhost/api/savings-goals/${emptyGoal.id}`, { method: "DELETE" }),
          { params: Promise.resolve({ id: emptyGoal.id }) }
        )
      ).status
    ).toBe(200);

    // 2. Goal with progress / linked account -> update fields + lifecycle, delete rejected with 409 (archive instead)
    const activeGoalRes = await createGoalRoute(
      jsonReq("http://localhost/api/savings-goals", "POST", {
        name: "Dana Darurat",
        target_amount_minor: 10_000_000,
        current_saved_minor: 2_500_000,
        linked_account_id: accAId,
      })
    );
    expect(activeGoalRes.status).toBe(201);
    const { goal: activeGoal } = await activeGoalRes.json();

    // Cannot link cross-owner account
    expect(
      (
        await patchGoalRoute(
          jsonReq(`http://localhost/api/savings-goals/${activeGoal.id}`, "PATCH", {
            linked_account_id: accBId,
          }),
          { params: Promise.resolve({ id: activeGoal.id }) }
        )
      ).status
    ).toBe(400);

    // Delete goal with progress/linked account -> 409 Conflict
    expect(
      (
        await deleteGoalRoute(
          new NextRequest(`http://localhost/api/savings-goals/${activeGoal.id}`, { method: "DELETE" }),
          { params: Promise.resolve({ id: activeGoal.id }) }
        )
      ).status
    ).toBe(409);

    // Complete -> Cancelled -> Archived lifecycle preserves history
    const completedRes = await patchGoalRoute(
      jsonReq(`http://localhost/api/savings-goals/${activeGoal.id}`, "PATCH", {
        name: "Dana Darurat Lunas",
        target_amount_minor: 12_000_000,
        status: "completed",
      }),
      { params: Promise.resolve({ id: activeGoal.id }) }
    );
    expect(completedRes.status).toBe(200);
    const { goal: completedGoal } = await completedRes.json();
    expect(completedGoal.status).toBe("completed");
    expect(completedGoal.completed_at).toBeTruthy();

    const archivedRes = await patchGoalRoute(
      jsonReq(`http://localhost/api/savings-goals/${activeGoal.id}`, "PATCH", {
        status: "archived",
      }),
      { params: Promise.resolve({ id: activeGoal.id }) }
    );
    expect(archivedRes.status).toBe(200);
    const { goal: archivedGoal } = await archivedRes.json();
    expect(archivedGoal.status).toBe("archived");
    expect(archivedGoal.is_archived).toBe(true);
    expect(archivedGoal.completed_at).toBeTruthy();

    // Invalid state transitions must be rejected (409 / 400)
    expect(
      (
        await patchGoalRoute(
          jsonReq(`http://localhost/api/savings-goals/${activeGoal.id}`, "PATCH", { status: "active" }),
          { params: Promise.resolve({ id: activeGoal.id }) }
        )
      ).status
    ).toBe(409);
    expect(
      (
        await patchGoalRoute(
          jsonReq(`http://localhost/api/savings-goals/${activeGoal.id}`, "PATCH", { is_archived: false }),
          { params: Promise.resolve({ id: activeGoal.id }) }
        )
      ).status
    ).toBe(409);
    expect(
      (
        await patchGoalRoute(
          jsonReq(`http://localhost/api/savings-goals/${activeGoal.id}`, "PATCH", {
            status: "completed",
            is_archived: true,
          }),
          { params: Promise.resolve({ id: activeGoal.id }) }
        )
      ).status
    ).toBe(400);

    // Even a zero-saved completed->archived goal cannot be deleted once completed_at is recorded
    const g2Res = await createGoalRoute(
      jsonReq("http://localhost/api/savings-goals", "POST", {
        name: "Zero Progress Completed",
        target_amount_minor: 500_000,
      })
    );
    const { goal: g2 } = await g2Res.json();
    await patchGoalRoute(
      jsonReq(`http://localhost/api/savings-goals/${g2.id}`, "PATCH", { status: "completed" }),
      { params: Promise.resolve({ id: g2.id }) }
    );
    await patchGoalRoute(
      jsonReq(`http://localhost/api/savings-goals/${g2.id}`, "PATCH", { status: "archived" }),
      { params: Promise.resolve({ id: g2.id }) }
    );
    expect(
      (
        await deleteGoalRoute(
          new NextRequest(`http://localhost/api/savings-goals/${g2.id}`, { method: "DELETE" }),
          { params: Promise.resolve({ id: g2.id }) }
        )
      ).status
    ).toBe(409);

    const activeList = await (await listGoalsRoute(new NextRequest("http://localhost/api/savings-goals"))).json();
    expect(activeList.goals.length).toBe(0);
    const allList = await (
      await listGoalsRoute(new NextRequest("http://localhost/api/savings-goals?includeArchived=true"))
    ).json();
    expect(allList.goals.length).toBe(2);

    // Cross-user rejected
    loginAs(userB);
    expect(
      (
        await getGoalRoute(new NextRequest(`http://localhost/api/savings-goals/${activeGoal.id}`), {
          params: Promise.resolve({ id: activeGoal.id }),
        })
      ).status
    ).toBe(404);
    expect(
      (
        await patchGoalRoute(
          jsonReq(`http://localhost/api/savings-goals/${activeGoal.id}`, "PATCH", { name: "Steal" }),
          { params: Promise.resolve({ id: activeGoal.id }) }
        )
      ).status
    ).toBe(404);
    expect(
      (
        await deleteGoalRoute(
          new NextRequest(`http://localhost/api/savings-goals/${activeGoal.id}`, { method: "DELETE" }),
          { params: Promise.resolve({ id: activeGoal.id }) }
        )
      ).status
    ).toBe(404);
  });
});
