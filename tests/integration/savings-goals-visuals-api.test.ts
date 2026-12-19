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
import { SupabaseLedgerRepository } from "@/lib/data/supabase-repository";
import {
  GET as listGoalsRoute,
  POST as createGoalRoute,
} from "@/app/api/savings-goals/route";
import {
  GET as getGoalRoute,
  PATCH as patchGoalRoute,
} from "@/app/api/savings-goals/[id]/route";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-goal-vis-"));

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

describe("Slice 2: Savings Goals POST Validation & Create Visual Persistence", () => {
  let dir: string;
  let repo: LocalLedgerRepository;
  let userA: { id: string; email: string };
  let userB: { id: string; email: string };

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(tmpRoot, "run-"));
    process.env.APP_ENV = "test";
    process.env.DATA_PROVIDER = "local";
    process.env.LOCAL_DATA_DIR = dir;
    process.env.LOCAL_SESSION_SECRET = "test-goal-visual-secret";
    resetLocalRepositoryCacheForTest();
    cookieJar.clear();

    repo = new LocalLedgerRepository(dir);
    userA = await repo.registerUser("alice-gv@example.com", "AlicePass123!", "Alice");
    userB = await repo.registerUser("bob-gv@example.com", "BobPass123!", "Bob");
  });

  it("persists chosen icon & color on POST, uses deterministic defaults when omitted, and reads them back", async () => {
    loginAs(userA);

    const customRes = await createGoalRoute(
      jsonReq("http://localhost/api/savings-goals", "POST", {
        name: "Liburan Jepang",
        target_amount_minor: 30_000_000,
        icon: "Pesawat",
        color: "azure",
      })
    );
    expect(customRes.status).toBe(201);
    const { goal: customGoal } = await customRes.json();
    expect(customGoal.owner_id).toBe(userA.id);
    expect(customGoal.icon).toBe("Pesawat");
    expect(customGoal.color).toBe("azure");

    const defaultRes = await createGoalRoute(
      jsonReq("http://localhost/api/savings-goals", "POST", {
        name: "Dana Cadangan",
        target_amount_minor: 10_000_000,
      })
    );
    expect(defaultRes.status).toBe(201);
    const { goal: defaultGoal } = await defaultRes.json();
    expect(defaultGoal.icon).toBe("Tabungan");
    expect(defaultGoal.color).toBe("ochre");

    // Read-back via list & detail
    const listRes = await listGoalsRoute(new NextRequest("http://localhost/api/savings-goals"));
    expect(listRes.status).toBe(200);
    const { goals } = await listRes.json();
    const fetchedCustom = goals.find((g: { id: string }) => g.id === customGoal.id);
    expect(fetchedCustom?.icon).toBe("Pesawat");
    expect(fetchedCustom?.color).toBe("azure");

    const detailRes = await getGoalRoute(
      new NextRequest(`http://localhost/api/savings-goals/${customGoal.id}`),
      { params: Promise.resolve({ id: customGoal.id }) }
    );
    expect(detailRes.status).toBe(200);
    const { goal: detailGoal } = await detailRes.json();
    expect(detailGoal.icon).toBe("Pesawat");
    expect(detailGoal.color).toBe("azure");
  });

  it("rejects unknown icons, free-form CSS colors, and spoofed owner fields with HTTP 400", async () => {
    loginAs(userA);

    const badIcon = await createGoalRoute(
      jsonReq("http://localhost/api/savings-goals", "POST", {
        name: "Bad Icon",
        target_amount_minor: 1_000_000,
        icon: "RocketShip",
        color: "azure",
      })
    );
    expect(badIcon.status).toBe(400);

    for (const badColor of ["#ff0000", "red", "var(--expense)", "azure; color:red"]) {
      const badColorRes = await createGoalRoute(
        jsonReq("http://localhost/api/savings-goals", "POST", {
          name: "Bad Color",
          target_amount_minor: 1_000_000,
          icon: "Pesawat",
          color: badColor,
        })
      );
      expect(badColorRes.status).toBe(400);
    }

    const spoofOwner = await createGoalRoute(
      jsonReq("http://localhost/api/savings-goals", "POST", {
        name: "Spoof",
        target_amount_minor: 1_000_000,
        icon: "Pesawat",
        color: "azure",
        owner_id: userB.id,
      })
    );
    expect(spoofOwner.status).toBe(400);

    const spoofUser = await createGoalRoute(
      jsonReq("http://localhost/api/savings-goals", "POST", {
        name: "Spoof 2",
        target_amount_minor: 1_000_000,
        user_id: userB.id,
      })
    );
    expect(spoofUser.status).toBe(400);
    expect(await repo.listSavingsGoals(userB.id)).toHaveLength(0);
  });
});

describe("Slice 3: Savings Goals PATCH Partial Preservation & Local/Supabase Repository Parity", () => {
  let dir: string;
  let repo: LocalLedgerRepository;
  let userA: { id: string; email: string };
  let userB: { id: string; email: string };

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(tmpRoot, "slice3-"));
    process.env.APP_ENV = "test";
    process.env.DATA_PROVIDER = "local";
    process.env.LOCAL_DATA_DIR = dir;
    process.env.LOCAL_SESSION_SECRET = "test-goal-patch-secret";
    resetLocalRepositoryCacheForTest();
    cookieJar.clear();

    repo = new LocalLedgerRepository(dir);
    userA = await repo.registerUser("alice-s3@example.com", "AlicePass123!", "Alice");
    userB = await repo.registerUser("bob-s3@example.com", "BobPass123!", "Bob");
  });

  it("preserves omitted icon/color across independent PATCHes, lifecycle updates, empty patch, rejects invalid/cross-owner patches, and handles legacy rows safely", async () => {
    loginAs(userA);
    const created = await (
      await createGoalRoute(
        jsonReq("http://localhost/api/savings-goals", "POST", {
          name: "Liburan",
          target_amount_minor: 15_000_000,
          icon: "Pesawat",
          color: "azure",
        })
      )
    ).json();
    const goalId = created.goal.id as string;

    // 1. Patch icon only -> preserves azure
    const patchIconRes = await patchGoalRoute(
      jsonReq(`http://localhost/api/savings-goals/${goalId}`, "PATCH", {
        icon: "Rumah",
      }),
      { params: Promise.resolve({ id: goalId }) }
    );
    expect(patchIconRes.status).toBe(200);
    const afterIcon = (await patchIconRes.json()).goal;
    expect(afterIcon.icon).toBe("Rumah");
    expect(afterIcon.color).toBe("azure");

    // 2. Patch color only -> preserves Rumah
    const patchColorRes = await patchGoalRoute(
      jsonReq(`http://localhost/api/savings-goals/${goalId}`, "PATCH", {
        color: "pine",
      }),
      { params: Promise.resolve({ id: goalId }) }
    );
    expect(patchColorRes.status).toBe(200);
    const afterColor = (await patchColorRes.json()).goal;
    expect(afterColor.icon).toBe("Rumah");
    expect(afterColor.color).toBe("pine");

    // 3. Patch unrelated fields + empty patch + archive/restore -> preserves both
    const patchNameRes = await patchGoalRoute(
      jsonReq(`http://localhost/api/savings-goals/${goalId}`, "PATCH", {
        name: "Rumah Pertama",
        current_saved_minor: 2_500_000,
      }),
      { params: Promise.resolve({ id: goalId }) }
    );
    expect(patchNameRes.status).toBe(200);
    const afterName = (await patchNameRes.json()).goal;
    expect(afterName.icon).toBe("Rumah");
    expect(afterName.color).toBe("pine");

    const emptyPatchRes = await patchGoalRoute(
      jsonReq(`http://localhost/api/savings-goals/${goalId}`, "PATCH", {}),
      { params: Promise.resolve({ id: goalId }) }
    );
    expect(emptyPatchRes.status).toBe(200);
    expect((await emptyPatchRes.json()).goal.icon).toBe("Rumah");

    const archiveRes = await patchGoalRoute(
      jsonReq(`http://localhost/api/savings-goals/${goalId}`, "PATCH", { status: "archived" }),
      { params: Promise.resolve({ id: goalId }) }
    );
    expect(archiveRes.status).toBe(200);
    const archived = (await archiveRes.json()).goal;
    expect(archived.is_archived).toBe(true);
    expect(archived.icon).toBe("Rumah");
    expect(archived.color).toBe("pine");

    // 4. Reject invalid icon/color & spoofed owner_id with 400
    expect(
      (
        await patchGoalRoute(
          jsonReq(`http://localhost/api/savings-goals/${goalId}`, "PATCH", {
            icon: "InvalidIconName",
          }),
          { params: Promise.resolve({ id: goalId }) }
        )
      ).status
    ).toBe(400);

    expect(
      (
        await patchGoalRoute(
          jsonReq(`http://localhost/api/savings-goals/${goalId}`, "PATCH", {
            color: "#ff0000",
          }),
          { params: Promise.resolve({ id: goalId }) }
        )
      ).status
    ).toBe(400);

    expect(
      (
        await patchGoalRoute(
          jsonReq(`http://localhost/api/savings-goals/${goalId}`, "PATCH", {
            name: "Hijack",
            owner_id: userB.id,
          }),
          { params: Promise.resolve({ id: goalId }) }
        )
      ).status
    ).toBe(400);

    // 5. Cross-owner update by User B fails with 404 & leaves User A unchanged
    loginAs(userB);
    const crossPatch = await patchGoalRoute(
      jsonReq(`http://localhost/api/savings-goals/${goalId}`, "PATCH", {
        icon: "Kopi",
        color: "berry",
      }),
      { params: Promise.resolve({ id: goalId }) }
    );
    expect(crossPatch.status).toBe(404);

    loginAs(userA);
    const freshA = await repo.getSavingsGoal(userA.id, goalId);
    expect(freshA?.icon).toBe("Rumah");
    expect(freshA?.color).toBe("pine");

    // 6. Legacy row without icon/color on disk stays untouched on read and updates cleanly when saved
    const ledgerPath = path.join(dir, "store.json");
    const rawStore = JSON.parse(fs.readFileSync(ledgerPath, "utf8"));
    const legacyId = "99999999-9999-4999-8999-999999999999";
    rawStore.savings_goals.push({
      id: legacyId,
      owner_id: userA.id,
      name: "Target Legacy",
      linked_account_id: null,
      target_amount_minor: 5_000_000,
      current_saved_minor: 1_000_000,
      target_date: null,
      currency: "IDR",
      status: "active",
      completed_at: null,
      cancelled_at: null,
      is_archived: false,
      created_at: "2025-01-01T00:00:00.000Z",
      updated_at: "2025-01-01T00:00:00.000Z",
    });
    fs.writeFileSync(ledgerPath, JSON.stringify(rawStore, null, 2));

    const readLegacyRes = await listGoalsRoute(new NextRequest("http://localhost/api/savings-goals"));
    const { goals: listedGoals } = await readLegacyRes.json();
    const legacyItem = listedGoals.find((g: { id: string }) => g.id === legacyId);
    expect(legacyItem.icon).toBeNull();
    expect(legacyItem.color).toBeNull();

    // Viewing must NOT backfill disk
    const diskAfterRead = JSON.parse(fs.readFileSync(ledgerPath, "utf8"));
    const diskLegacy = diskAfterRead.savings_goals.find((g: { id: string }) => g.id === legacyId);
    expect(diskLegacy.icon).toBeUndefined();
    expect(diskLegacy.color).toBeUndefined();

    // Saving explicit update persists icon/color
    const upgradeRes = await patchGoalRoute(
      jsonReq(`http://localhost/api/savings-goals/${legacyId}`, "PATCH", {
        icon: "Transportasi",
        color: "berry",
      }),
      { params: Promise.resolve({ id: legacyId }) }
    );
    expect(upgradeRes.status).toBe(200);
    const upgraded = (await upgradeRes.json()).goal;
    expect(upgraded.icon).toBe("Transportasi");
    expect(upgraded.color).toBe("berry");
  });

  it("SupabaseLedgerRepository reads nullable legacy columns safely and only sends visual columns when specified in patch", async () => {
    const legacyRow = {
      id: "88888888-8888-4888-8888-888888888888",
      owner_id: userA.id,
      name: "Supabase Legacy",
      linked_account_id: null,
      target_amount_minor: 5_000_000,
      current_saved_minor: 0,
      target_date: null,
      currency: "IDR",
      is_archived: false,
      status: "active",
      icon: null,
      color: null,
      created_at: "2025-01-01T00:00:00.000Z",
      updated_at: "2025-01-01T00:00:00.000Z",
    };

    const updatePayloads: Record<string, unknown>[] = [];
    const insertPayloads: Record<string, unknown>[] = [];

    const mockClient = {
      from: vi.fn((table: string) => {
        expect(table).toBe("savings_goals");
        const q: Record<string, unknown> = {};
        const chain = vi.fn(() => q);
        q.select = chain;
        q.eq = chain;
        q.insert = vi.fn((payload: Record<string, unknown>) => {
          insertPayloads.push(payload);
          return q;
        });
        q.update = vi.fn((payload: Record<string, unknown>) => {
          updatePayloads.push(payload);
          return q;
        });
        q.maybeSingle = vi.fn(async () => ({
          data:
            updatePayloads.length > 0
              ? { ...legacyRow, ...updatePayloads[updatePayloads.length - 1] }
              : legacyRow,
          error: null,
        }));
        q.single = vi.fn(async () => ({
          data: { ...legacyRow, ...insertPayloads[insertPayloads.length - 1] },
          error: null,
        }));
        q.then = (resolve: (val: { data: unknown[]; error: null }) => void) =>
          Promise.resolve({ data: [legacyRow], error: null }).then(resolve);
        return q;
      }),
    };

    const sbRepo = new SupabaseLedgerRepository(mockClient as never);
    const listed = await sbRepo.listSavingsGoals(userA.id);
    expect(listed[0].icon).toBeNull();
    expect(listed[0].color).toBeNull();

    const created = await sbRepo.createSavingsGoal(userA.id, {
      name: "Supa Goal",
      target_amount_minor: 2_000_000,
      icon: "Pesawat",
      color: "azure",
    });
    expect(insertPayloads[0]).toMatchObject({ icon: "Pesawat", color: "azure" });
    expect(created.icon).toBe("Pesawat");
    expect(created.color).toBe("azure");

    // Partial update of name only must NOT send icon/color in DB update payload
    await sbRepo.updateSavingsGoal(userA.id, legacyRow.id, { name: "Renamed Only" });
    expect(Object.hasOwn(updatePayloads[0], "icon")).toBe(false);
    expect(Object.hasOwn(updatePayloads[0], "color")).toBe(false);

    // Partial update of color only sets color and omits icon
    await sbRepo.updateSavingsGoal(userA.id, legacyRow.id, { color: "pine" });
    expect(Object.hasOwn(updatePayloads[1], "icon")).toBe(false);
    expect(updatePayloads[1].color).toBe("pine");
  });
});
