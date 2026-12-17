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
  GET as listCategoriesRoute,
  POST as createCategoryRoute,
} from "@/app/api/categories/route";
import {
  GET as getCategoryRoute,
  PATCH as patchCategoryRoute,
} from "@/app/api/categories/[id]/route";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-cat-color-"));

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

describe("Category Icon Color API & Repository Persistence", () => {
  let repo: LocalLedgerRepository;
  let user: { id: string; email: string };
  let dir: string;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(tmpRoot, "run-"));
    process.env.APP_ENV = "test";
    process.env.DATA_PROVIDER = "local";
    process.env.LOCAL_DATA_DIR = dir;
    process.env.LOCAL_SESSION_SECRET = "test-category-color-secret";
    resetLocalRepositoryCacheForTest();
    cookieJar.clear();

    repo = new LocalLedgerRepository(dir);
    user = await repo.registerUser("color@test.local", "ColorPass123!", "Color User");
    cookieJar.set(LOCAL_SESSION_COOKIE, signSessionToken({ userId: user.id, email: user.email }));
  });

  it("persists chosen canonical color on create, uses canonical default 'primary' when omitted, and reads back accurately", async () => {
    const createBlue = await createCategoryRoute(
      jsonReq("http://localhost/api/categories", "POST", {
        name: "Hobi Biru",
        kind: "expense",
        icon: "Buku",
        color: "azure",
      })
    );
    expect(createBlue.status).toBe(201);
    const blueJson = await createBlue.json();
    expect(blueJson.category.color).toBe("azure");

    const createDefault = await createCategoryRoute(
      jsonReq("http://localhost/api/categories", "POST", {
        name: "Kategori Default",
        kind: "expense",
      })
    );
    expect(createDefault.status).toBe(201);
    const defaultJson = await createDefault.json();
    expect(defaultJson.category.color).toBe("primary");

    const listRes = await listCategoriesRoute(new NextRequest("http://localhost/api/categories"));
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    const readBlue = listJson.categories.find((c: { id: string }) => c.id === blueJson.category.id);
    expect(readBlue?.color).toBe("azure");
    expect(readBlue?.icon).toBe("Buku");
  });

  it("updates category color without resetting icon, updates name/icon without resetting color, and leaves sibling categories untouched", async () => {
    const listRes = await listCategoriesRoute(new NextRequest("http://localhost/api/categories"));
    const { categories } = await listRes.json();
    const target = categories[0];
    const sibling = categories[1];
    const originalSiblingColor = sibling.color;

    // Update color -> pine, icon -> Kopi
    const patchColor = await patchCategoryRoute(
      jsonReq(`http://localhost/api/categories/${target.id}`, "PATCH", {
        icon: "Kopi",
        color: "pine",
      }),
      { params: Promise.resolve({ id: target.id }) }
    );
    expect(patchColor.status).toBe(200);
    expect((await patchColor.json()).category.color).toBe("pine");

    // Rename only -> must preserve pine & Kopi
    const patchName = await patchCategoryRoute(
      jsonReq(`http://localhost/api/categories/${target.id}`, "PATCH", {
        name: "Kopi Spesial",
      }),
      { params: Promise.resolve({ id: target.id }) }
    );
    expect(patchName.status).toBe(200);
    const renamed = (await patchName.json()).category;
    expect(renamed.name).toBe("Kopi Spesial");
    expect(renamed.icon).toBe("Kopi");
    expect(renamed.color).toBe("pine");

    // Change icon only -> must preserve pine
    const patchIcon = await patchCategoryRoute(
      jsonReq(`http://localhost/api/categories/${target.id}`, "PATCH", {
        icon: "Pesawat",
      }),
      { params: Promise.resolve({ id: target.id }) }
    );
    expect(patchIcon.status).toBe(200);
    const reiconed = (await patchIcon.json()).category;
    expect(reiconed.icon).toBe("Pesawat");
    expect(reiconed.color).toBe("pine");

    // Read-back via GET detail and fresh repository instance
    const detailRes = await getCategoryRoute(
      new NextRequest(`http://localhost/api/categories/${target.id}`),
      { params: Promise.resolve({ id: target.id }) }
    );
    expect(detailRes.status).toBe(200);
    const detailJson = await detailRes.json();
    expect(detailJson.category.color).toBe("pine");
    expect(detailJson.category.icon).toBe("Pesawat");

    const freshRepo = new LocalLedgerRepository(dir);
    const freshList = await freshRepo.listCategories(user.id);
    const freshTarget = freshList.find((c) => c.id === target.id);
    const freshSibling = freshList.find((c) => c.id === sibling.id);
    expect(freshTarget?.color).toBe("pine");
    expect(freshSibling?.color).toBe(originalSiblingColor);
  });

  it("rejects arbitrary raw CSS colors on POST and PATCH with 400 while allowing legacy categories to be read and upgraded", async () => {
    for (const invalidColor of ["#ff0000", "red", "var(--expense)", "pine;color:red"]) {
      const badPost = await createCategoryRoute(
        jsonReq("http://localhost/api/categories", "POST", {
          name: "Invalid Color",
          kind: "expense",
          color: invalidColor,
        })
      );
      expect(badPost.status).toBe(400);
    }

    const legacy = await repo.createCategory(user.id, {
      name: "Legacy Hex Cat",
      kind: "expense",
      icon: "tag",
    });

    const badPatch = await patchCategoryRoute(
      jsonReq(`http://localhost/api/categories/${legacy.id}`, "PATCH", {
        color: "#123456",
      }),
      { params: Promise.resolve({ id: legacy.id }) }
    );
    expect(badPatch.status).toBe(400);

    const upgradePatch = await patchCategoryRoute(
      jsonReq(`http://localhost/api/categories/${legacy.id}`, "PATCH", {
        color: "berry",
      }),
      { params: Promise.resolve({ id: legacy.id }) }
    );
    expect(upgradePatch.status).toBe(200);
    expect((await upgradePatch.json()).category.color).toBe("berry");
  });
});
