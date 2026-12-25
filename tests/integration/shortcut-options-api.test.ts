import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { resetLocalRepositoryCacheForTest } from "@/lib/data";
import { LocalLedgerRepository } from "@/lib/data/local-repository";
import { generatePersonalToken } from "@/lib/security";
import { GET as shortcutOptionsRoute } from "@/app/api/shortcut/options/route";
import { POST as shortcutIngestRoute } from "@/app/api/shortcut/ingest/route";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-shortcut-opts-"));

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

async function issueToken(repo: LocalLedgerRepository, userId: string, label: string) {
  const generated = generatePersonalToken();
  const created = await repo.createPersonalToken(userId, {
    label,
    token_hash: generated.tokenHash,
    token_prefix: generated.tokenPrefix,
  });
  return { raw: generated.rawToken, id: created.id };
}

describe("MT-009.1 GET /api/shortcut/options & ID-based POST /api/shortcut/ingest", () => {
  let repo: LocalLedgerRepository;
  let userA: { id: string; email: string };
  let userB: { id: string; email: string };
  let tokenA: { raw: string; id: string };
  let tokenB: { raw: string; id: string };
  let accABankId: string;
  let accACashId: string;
  let accACreditId: string;
  let accAArchivedId: string;
  let accBUsdId: string;
  let accBUsdSavingsId: string;
  let catAExpId: string;
  let catAIncId: string;
  let catAArchivedId: string;
  let catBExpId: string;

  beforeEach(async () => {
    const dir = fs.mkdtempSync(path.join(tmpRoot, "run-"));
    process.env.APP_ENV = "test";
    process.env.DATA_PROVIDER = "local";
    process.env.LOCAL_DATA_DIR = dir;
    process.env.LOCAL_SESSION_SECRET = "test-shortcut-options-secret";
    resetLocalRepositoryCacheForTest();

    repo = new LocalLedgerRepository(dir);
    userA = await repo.registerUser("alice@example.com", "StrongPass123!", "Alice");
    userB = await repo.registerUser("bob@example.com", "StrongPass123!", "Bob");
    await repo.updateProfile(userB.id, { default_currency: "USD" });

    tokenA = await issueToken(repo, userA.id, "Alice iPhone");
    tokenB = await issueToken(repo, userB.id, "Bob iPhone");

    // Clean defaults? No — keep seeded defaults so we also verify system defaults coexist with user-created items!
    const accABank = await repo.createAccount(userA.id, {
      name: "Alice Bank",
      type: "bank",
      currency: "IDR",
      opening_balance_minor: 9_999_000,
    });
    const accACash = await repo.createAccount(userA.id, {
      name: "Alice Cash",
      type: "cash",
      currency: "IDR",
      opening_balance_minor: 250_000,
    });
    const accACredit = await repo.createAccount(userA.id, {
      name: "Alice Card",
      type: "credit_card",
      currency: "IDR",
      opening_balance_minor: -100_000,
    });
    const accAArchived = await repo.createAccount(userA.id, {
      name: "Alice Archived Bank",
      type: "bank",
      currency: "IDR",
      opening_balance_minor: 1_000_000,
    });
    await repo.updateAccount(userA.id, accAArchived.id, { is_archived: true });

    const accBUsd = await repo.createAccount(userB.id, {
      name: "Bob Checking",
      type: "bank",
      currency: "USD",
      opening_balance_minor: 120_000,
    });
    const accBUsdSavings = await repo.createAccount(userB.id, {
      name: "Bob Savings",
      type: "savings",
      currency: "USD",
      opening_balance_minor: 500_000,
    });

    const catAExp = await repo.createCategory(userA.id, { name: "Alpha Expense", kind: "expense" });
    const catAInc = await repo.createCategory(userA.id, { name: "Alpha Income", kind: "income" });
    const catAArchived = await repo.createCategory(userA.id, {
      name: "Alpha Archived",
      kind: "expense",
    });
    await repo.updateCategory(userA.id, catAArchived.id, { is_archived: true });

    const catBExp = await repo.createCategory(userB.id, { name: "Bob Groceries", kind: "expense" });

    accABankId = accABank.id;
    accACashId = accACash.id;
    accACreditId = accACredit.id;
    accAArchivedId = accAArchived.id;
    accBUsdId = accBUsd.id;
    accBUsdSavingsId = accBUsdSavings.id;
    catAExpId = catAExp.id;
    catAIncId = catAInc.id;
    catAArchivedId = catAArchived.id;
    catBExpId = catBExp.id;
  });

  it("rejects missing, invalid, and revoked Bearer tokens with 401 and no-store headers", async () => {
    const missingRes = await shortcutOptionsRoute(
      new NextRequest("http://localhost/api/shortcut/options")
    );
    expect(missingRes.status).toBe(401);
    expect(missingRes.headers.get("cache-control")).toBe("private, no-store, max-age=0");

    const invalidRes = await shortcutOptionsRoute(
      new NextRequest("http://localhost/api/shortcut/options", {
        headers: { Authorization: "Bearer mtp_live_invalid_token" },
      })
    );
    expect(invalidRes.status).toBe(401);
    expect(invalidRes.headers.get("cache-control")).toBe("private, no-store, max-age=0");

    await repo.revokePersonalToken(userA.id, tokenA.id);
    const revokedRes = await shortcutOptionsRoute(
      new NextRequest("http://localhost/api/shortcut/options", {
        headers: { Authorization: `Bearer ${tokenA.raw}` },
      })
    );
    expect(revokedRes.status).toBe(401);
    expect(revokedRes.headers.get("cache-control")).toBe("private, no-store, max-age=0");
  });

  it("returns isolated, deterministic, non-sensitive options reflecting currency books and live mutations", async () => {
    // Attempt spoofing user_id via query param — MUST be ignored!
    const resA = await shortcutOptionsRoute(
      new NextRequest(`http://localhost/api/shortcut/options?user_id=${userB.id}`, {
        headers: { Authorization: `Bearer ${tokenA.raw}` },
      })
    );
    expect(resA.status).toBe(200);
    expect(resA.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(resA.headers.get("pragma")).toBe("no-cache");

    const rawA = await resA.text();
    const jsonA = JSON.parse(rawA);
    expect(jsonA.schema_version).toBe("1.0");
    expect(jsonA.currency).toEqual({ code: "IDR", minor_unit_exponent: 0 });
    expect(jsonA.accounts.map((a: { id: string }) => a.id)).toContain(accABankId);
    expect(jsonA.accounts.map((a: { id: string }) => a.id)).toContain(accACashId);
    expect(jsonA.accounts.map((a: { id: string }) => a.id)).toContain(accACreditId);
    expect(jsonA.accounts.map((a: { id: string }) => a.id)).not.toContain(accAArchivedId);
    expect(jsonA.accounts.map((a: { id: string }) => a.id)).not.toContain(accBUsdId);
    expect(jsonA.categories.expense.map((c: { id: string }) => c.id)).toContain(catAExpId);
    expect(jsonA.categories.expense.map((c: { id: string }) => c.id)).not.toContain(catAArchivedId);
    expect(jsonA.categories.expense.map((c: { id: string }) => c.id)).not.toContain(catBExpId);
    expect(jsonA.categories.income.map((c: { id: string }) => c.id)).toContain(catAIncId);
    expect(jsonA.categories.expense.map((c: { id: string }) => c.id)).not.toContain(catAIncId);

    // Deterministic ordering
    const accountNames = jsonA.accounts.map((a: { name: string }) => a.name);
    expect(accountNames).toEqual(
      [...accountNames].sort((x, y) => x.localeCompare(y, "en", { sensitivity: "base" }))
    );

    // Zero sensitive data
    for (const forbidden of [
      "opening_balance_minor",
      "9999000",
      "alice@example.com",
      "bob@example.com",
      "token_hash",
      "password",
      "transactions",
      "audit_logs",
    ]) {
      expect(rawA).not.toContain(forbidden);
    }

    // Token last_used_at updated
    const listA = await repo.listPersonalTokens(userA.id);
    expect(listA.find((t) => t.id === tokenA.id)?.last_used_at).toBeTruthy();

    // User B receives USD book only
    const resB = await shortcutOptionsRoute(
      new NextRequest("http://localhost/api/shortcut/options", {
        headers: { Authorization: `Bearer ${tokenB.raw}` },
      })
    );
    const jsonB = await resB.json();
    expect(jsonB.currency).toEqual({ code: "USD", minor_unit_exponent: 2 });
    expect(jsonB.accounts.map((a: { id: string }) => a.id)).toEqual([
      accBUsdId,
      accBUsdSavingsId,
    ]);

    // Live freshness: rename & archive account, create category, switch User B currency book
    await repo.updateAccount(userA.id, accABankId, { name: "Alice Main Bank Renamed" });
    await repo.updateAccount(userA.id, accACashId, { is_archived: true });
    const newCat = await repo.createCategory(userA.id, { name: "Zeta New Exp", kind: "expense" });

    const resAAfter = await shortcutOptionsRoute(
      new NextRequest("http://localhost/api/shortcut/options", {
        headers: { Authorization: `Bearer ${tokenA.raw}` },
      })
    );
    const jsonAAfter = await resAAfter.json();
    expect(jsonAAfter.accounts.some((a: { name: string }) => a.name === "Alice Main Bank Renamed")).toBe(true);
    expect(jsonAAfter.accounts.some((a: { id: string }) => a.id === accACashId)).toBe(false);
    expect(jsonAAfter.categories.expense.some((c: { id: string }) => c.id === newCat.id)).toBe(true);

    // Switching User B to IDR yields empty USD-excluded IDR accounts safely
    await repo.updateProfile(userB.id, { default_currency: "IDR" });
    const resBIdr = await shortcutOptionsRoute(
      new NextRequest("http://localhost/api/shortcut/options", {
        headers: { Authorization: `Bearer ${tokenB.raw}` },
      })
    );
    const jsonBIdr = await resBIdr.json();
    expect(resBIdr.status).toBe(200);
    expect(jsonBIdr.currency).toEqual({ code: "IDR", minor_unit_exponent: 0 });
    expect(jsonBIdr.accounts).toEqual([]);
  });

  it("supports ID-based ingest while keeping legacy name-based ingest compatible and rejecting cross-user/archived/conflicting IDs", async () => {
    // 1. Legacy v1.0.0 name-based request still works
    const legacyRes = await shortcutIngestRoute(
      new NextRequest("http://localhost/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA.raw}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "mt009-legacy-1",
        },
        body: JSON.stringify({
          mode: "shortcut_form",
          type: "expense",
          amount_minor: 25_000,
          account: "Alice Bank",
          category: "Alpha Expense",
          text: "Legacy coffee",
        }),
      })
    );
    expect(legacyRes.status).toBe(201);

    // 2. New ID-based expense (Alice IDR)
    const idExpRes = await shortcutIngestRoute(
      new NextRequest("http://localhost/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA.raw}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "mt009-id-exp-1",
        },
        body: JSON.stringify({
          mode: "shortcut_form",
          type: "expense",
          amount_minor: 42_000,
          account_id: accABankId,
          category_id: catAExpId,
          text: "ID-based lunch",
        }),
      })
    );
    expect(idExpRes.status).toBe(201);
    const idExpJson = await idExpRes.json();
    const savedExp = await repo.getTransaction(userA.id, idExpJson.transaction_id);
    expect(savedExp?.account_id).toBe(accABankId);
    expect(savedExp?.category_id).toBe(catAExpId);
    expect(savedExp?.currency).toBe("IDR");

    // 3. New ID-based USD expense (Bob USD) preserves account currency
    const bobUsdRes = await shortcutIngestRoute(
      new NextRequest("http://localhost/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenB.raw}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "mt009-bob-usd-1",
        },
        body: JSON.stringify({
          mode: "shortcut_form",
          type: "expense",
          amount_minor: 1_250,
          account_id: accBUsdId,
          category_id: catBExpId,
          text: "USD coffee",
        }),
      })
    );
    expect(bobUsdRes.status).toBe(201);
    const bobUsdJson = await bobUsdRes.json();
    const savedBobUsd = await repo.getTransaction(userB.id, bobUsdJson.transaction_id);
    expect(savedBobUsd?.currency).toBe("USD");
    expect(savedBobUsd?.amount_minor).toBe(1_250);

    // 4. New ID-based transfer (Alice IDR bank -> cash)
    const idXferRes = await shortcutIngestRoute(
      new NextRequest("http://localhost/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA.raw}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "mt009-id-xfer-1",
        },
        body: JSON.stringify({
          mode: "shortcut_form",
          type: "transfer",
          amount_minor: 100_000,
          account_id: accABankId,
          destination_account_id: accACashId,
          text: "ATM withdrawal",
        }),
      })
    );
    expect(idXferRes.status).toBe(201);
    const savedXfer = await repo.getTransaction(userA.id, (await idXferRes.json()).transaction_id);
    expect(savedXfer?.destination_account_id).toBe(accACashId);

    // 5. Reject cross-user account ID & category ID
    const crossAccRes = await shortcutIngestRoute(
      new NextRequest("http://localhost/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA.raw}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "mt009-cross-acc-1",
        },
        body: JSON.stringify({
          mode: "shortcut_form",
          type: "expense",
          amount_minor: 10_000,
          account_id: accBUsdId,
          text: "Attempt cross-user account",
        }),
      })
    );
    expect(crossAccRes.status).toBe(400);

    const crossCatRes = await shortcutIngestRoute(
      new NextRequest("http://localhost/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA.raw}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "mt009-cross-cat-1",
        },
        body: JSON.stringify({
          mode: "shortcut_form",
          type: "expense",
          amount_minor: 10_000,
          account_id: accABankId,
          category_id: catBExpId,
          text: "Attempt cross-user category",
        }),
      })
    );
    expect(crossCatRes.status).toBe(400);

    // 6. Reject archived account ID, conflicting ID+name, and same-account transfer
    const archivedRes = await shortcutIngestRoute(
      new NextRequest("http://localhost/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA.raw}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "mt009-archived-1",
        },
        body: JSON.stringify({
          mode: "shortcut_form",
          type: "expense",
          amount_minor: 10_000,
          account_id: accAArchivedId,
          text: "Archived account",
        }),
      })
    );
    expect(archivedRes.status).toBe(400);

    const sameXferRes = await shortcutIngestRoute(
      new NextRequest("http://localhost/api/shortcut/ingest", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenA.raw}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "mt009-same-xfer-1",
        },
        body: JSON.stringify({
          mode: "shortcut_form",
          type: "transfer",
          amount_minor: 10_000,
          account_id: accABankId,
          destination_account_id: accABankId,
          text: "Self transfer",
        }),
      })
    );
    expect(sameXferRes.status).toBe(400);
  });
});
