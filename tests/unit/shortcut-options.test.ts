import { describe, expect, it } from "vitest";
import type { Account, Category, Profile } from "@/domain/types";
import {
  buildShortcutOptionsPayload,
  resolveShortcutReferences,
  SHORTCUT_OPTIONS_SCHEMA_VERSION,
} from "@/lib/shortcuts/options";

const OWNER = "00000000-0000-4000-8000-000000000001";
const ACC_BCA = "00000000-0000-4000-8000-000000000101";
const ACC_CASH = "00000000-0000-4000-8000-000000000102";
const ACC_ARCHIVED = "00000000-0000-4000-8000-000000000103";
const ACC_USD = "00000000-0000-4000-8000-000000000104";
const ACC_DUP_1 = "00000000-0000-4000-8000-000000000105";
const ACC_DUP_2 = "00000000-0000-4000-8000-000000000106";
const ACC_OTHER_USER = "00000000-0000-4000-8000-000000009999";

const CAT_FOOD = "00000000-0000-4000-8000-000000000201";
const CAT_SALARY = "00000000-0000-4000-8000-000000000202";
const CAT_ARCHIVED = "00000000-0000-4000-8000-000000000203";
const CAT_DUP_1 = "00000000-0000-4000-8000-000000000204";
const CAT_DUP_2 = "00000000-0000-4000-8000-000000000205";

function makeProfile(currency: Profile["default_currency"] = "IDR"): Profile {
  return {
    id: OWNER,
    email: "private-owner@example.com",
    display_name: "Owner",
    default_currency: currency,
    timezone: "Asia/Jakarta",
    monthly_cycle_type: "calendar",
    payday_day: 25,
    monthly_savings_target_minor: 0,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
  };
}

function makeAccount(overrides: Partial<Account>): Account {
  return {
    id: ACC_BCA,
    owner_id: OWNER,
    name: "BCA Mobile",
    type: "bank",
    currency: "IDR",
    opening_balance_minor: 5_000_000,
    institution: "BCA",
    icon: "landmark",
    color: "#334155",
    is_archived: false,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeCategory(overrides: Partial<Category>): Category {
  return {
    id: CAT_FOOD,
    owner_id: OWNER,
    name: "Food & Groceries",
    kind: "expense",
    parent_id: null,
    icon: "utensils",
    color: "#ea580c",
    is_archived: false,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("shortcut options helper (buildShortcutOptionsPayload)", () => {
  it("projects active currency book, deterministic sorted accounts/categories, and zero sensitive keys", () => {
    const accounts = [
      makeAccount({ id: ACC_CASH, name: "Cash", type: "cash" }),
      makeAccount({ id: ACC_BCA, name: "BCA Mobile", type: "bank" }),
      makeAccount({ id: ACC_ARCHIVED, name: "Old Bank", is_archived: true }),
      makeAccount({ id: ACC_USD, name: "Wise USD", currency: "USD" }),
    ];
    const categories = [
      makeCategory({ id: CAT_SALARY, name: "Salary", kind: "income" }),
      makeCategory({ id: CAT_FOOD, name: "Food & Groceries", kind: "expense" }),
      makeCategory({ id: CAT_ARCHIVED, name: "Legacy Exp", kind: "expense", is_archived: true }),
    ];

    const res = buildShortcutOptionsPayload({
      profile: makeProfile("IDR"),
      accounts,
      categories,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.payload).toEqual({
      schema_version: SHORTCUT_OPTIONS_SCHEMA_VERSION,
      currency: { code: "IDR", minor_unit_exponent: 0 },
      accounts: [
        { id: ACC_BCA, name: "BCA Mobile", type: "bank" },
        { id: ACC_CASH, name: "Cash", type: "cash" },
      ],
      categories: {
        expense: [{ id: CAT_FOOD, name: "Food & Groceries" }],
        income: [{ id: CAT_SALARY, name: "Salary" }],
      },
    });

    const raw = JSON.stringify(res.payload);
    expect(raw).not.toContain("opening_balance_minor");
    expect(raw).not.toContain("5000000");
    expect(raw).not.toContain("private-owner@example.com");
    expect(raw).not.toContain("owner_id");
  });

  it("derives currency exponents accurately for USD, SGD, JPY, and returns empty arrays when none eligible", () => {
    for (const [code, exp] of [
      ["IDR", 0],
      ["JPY", 0],
      ["USD", 2],
      ["SGD", 2],
    ] as const) {
      const res = buildShortcutOptionsPayload({
        profile: makeProfile(code),
        accounts: [],
        categories: [],
      });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.payload.currency).toEqual({ code, minor_unit_exponent: exp });
        expect(res.payload.accounts).toEqual([]);
        expect(res.payload.categories).toEqual({ expense: [], income: [] });
      }
    }
  });

  it("fails safely for missing profile or unsupported currency", () => {
    expect(
      buildShortcutOptionsPayload({ profile: null, accounts: [], categories: [] })
    ).toMatchObject({ ok: false, status: 422, code: "profile_missing" });

    expect(
      buildShortcutOptionsPayload({
        profile: makeProfile("EUR" as Profile["default_currency"]),
        accounts: [],
        categories: [],
      })
    ).toMatchObject({ ok: false, status: 422, code: "unsupported_currency" });
  });
});

describe("shortcut reference resolution (resolveShortcutReferences)", () => {
  const accounts = [
    makeAccount({ id: ACC_BCA, name: "BCA Mobile", type: "bank", currency: "IDR" }),
    makeAccount({ id: ACC_CASH, name: "Cash", type: "cash", currency: "IDR" }),
    makeAccount({ id: ACC_ARCHIVED, name: "Old Bank", is_archived: true, currency: "IDR" }),
    makeAccount({ id: ACC_USD, name: "Wise USD", currency: "USD" }),
    makeAccount({ id: ACC_DUP_1, name: "Wallet", currency: "IDR" }),
    makeAccount({ id: ACC_DUP_2, name: "Wallet", currency: "IDR" }),
  ];
  const categories = [
    makeCategory({ id: CAT_FOOD, name: "Food", kind: "expense" }),
    makeCategory({ id: CAT_SALARY, name: "Salary", kind: "income" }),
    makeCategory({ id: CAT_ARCHIVED, name: "Old Cat", kind: "expense", is_archived: true }),
    makeCategory({ id: CAT_DUP_1, name: "Misc", kind: "expense" }),
    makeCategory({ id: CAT_DUP_2, name: "Misc", kind: "expense" }),
  ];

  it("resolves explicit valid IDs for expense, income, and transfer", () => {
    const exp = resolveShortcutReferences({
      accounts,
      categories,
      activeCurrency: "IDR",
      parsedType: "expense",
      accountIdHint: ACC_BCA,
      categoryIdHint: CAT_FOOD,
    });
    expect(exp).toMatchObject({
      ok: true,
      account: { id: ACC_BCA },
      destinationAccountId: null,
      categoryId: CAT_FOOD,
    });

    const xfer = resolveShortcutReferences({
      accounts,
      categories,
      activeCurrency: "IDR",
      parsedType: "transfer",
      accountIdHint: ACC_BCA,
      destAccountIdHint: ACC_CASH,
    });
    expect(xfer).toMatchObject({
      ok: true,
      account: { id: ACC_BCA },
      destinationAccountId: ACC_CASH,
      categoryId: null,
    });
  });

  it("rejects cross-user, archived, wrong-currency, conflicting, wrong-kind, and transfer-category IDs", () => {
    expect(
      resolveShortcutReferences({
        accounts,
        categories,
        activeCurrency: "IDR",
        parsedType: "expense",
        accountIdHint: ACC_OTHER_USER,
      })
    ).toMatchObject({ ok: false, status: 400, code: "invalid_reference" });

    expect(
      resolveShortcutReferences({
        accounts,
        categories,
        activeCurrency: "IDR",
        parsedType: "expense",
        accountIdHint: ACC_ARCHIVED,
      })
    ).toMatchObject({ ok: false, status: 400, code: "invalid_reference" });

    expect(
      resolveShortcutReferences({
        accounts,
        categories,
        activeCurrency: "IDR",
        parsedType: "expense",
        accountIdHint: ACC_USD,
      })
    ).toMatchObject({ ok: false, status: 400, code: "invalid_reference" });

    expect(
      resolveShortcutReferences({
        accounts,
        categories,
        activeCurrency: "IDR",
        parsedType: "expense",
        accountIdHint: ACC_BCA,
        accountNameHint: "Cash",
      })
    ).toMatchObject({ ok: false, status: 400, code: "conflicting_reference" });

    expect(
      resolveShortcutReferences({
        accounts,
        categories,
        activeCurrency: "IDR",
        parsedType: "transfer",
        accountIdHint: ACC_BCA,
        destAccountIdHint: ACC_USD,
      })
    ).toMatchObject({ ok: false, status: 400, code: "invalid_reference" });

    expect(
      resolveShortcutReferences({
        accounts,
        categories,
        activeCurrency: "IDR",
        parsedType: "transfer",
        accountIdHint: ACC_BCA,
        destAccountIdHint: ACC_CASH,
        categoryIdHint: CAT_FOOD,
      })
    ).toMatchObject({ ok: false, status: 400, code: "invalid_reference" });

    expect(
      resolveShortcutReferences({
        accounts,
        categories,
        activeCurrency: "IDR",
        parsedType: "expense",
        accountIdHint: ACC_BCA,
        categoryIdHint: CAT_SALARY,
      })
    ).toMatchObject({ ok: false, status: 400, code: "invalid_reference" });

    expect(
      resolveShortcutReferences({
        accounts,
        categories,
        activeCurrency: "IDR",
        parsedType: "expense",
        accountIdHint: ACC_BCA,
        categoryIdHint: CAT_ARCHIVED,
      })
    ).toMatchObject({ ok: false, status: 400, code: "invalid_reference" });
  });

  it("rejects ambiguous duplicate names and keeps unique legacy name-only requests working", () => {
    expect(
      resolveShortcutReferences({
        accounts,
        categories,
        activeCurrency: "IDR",
        parsedType: "expense",
        accountNameHint: "Wallet",
      })
    ).toMatchObject({ ok: false, status: 400, code: "ambiguous_reference" });

    expect(
      resolveShortcutReferences({
        accounts,
        categories,
        activeCurrency: "IDR",
        parsedType: "expense",
        accountNameHint: "BCA",
        categoryNameHint: "Misc",
      })
    ).toMatchObject({ ok: false, status: 400, code: "ambiguous_reference" });

    const legacy = resolveShortcutReferences({
      accounts,
      categories,
      activeCurrency: "IDR",
      parsedType: "expense",
      accountNameHint: "bca",
      categoryNameHint: "food",
    });
    expect(legacy).toMatchObject({
      ok: true,
      account: { id: ACC_BCA },
      categoryId: CAT_FOOD,
    });
  });
});
