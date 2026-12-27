import { describe, expect, it } from "vitest";
import {
  parseTransactionsTab,
  reconcileDraftSelection,
  validateDraftForPosting,
} from "@/domain/draft-review";
import {
  isActivePostedTransaction,
  isAuditTrailTransaction,
  isPendingDraftTransaction,
} from "@/domain/transaction-visibility";
import { ConflictError, ValidationError } from "@/domain/errors";
import type { Account, Category, Transaction } from "@/domain/types";

const OWNER = "11111111-1111-4111-8111-111111111111";

const ACC_BCA: Account = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  owner_id: OWNER,
  name: "BCA",
  type: "bank",
  currency: "IDR",
  opening_balance_minor: 500_000,
  institution: "BCA",
  icon: "landmark",
  color: "blue",
  is_archived: false,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
};

const ACC_BRI: Account = {
  ...ACC_BCA,
  id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  name: "BRI",
};

const ACC_ARCHIVED: Account = {
  ...ACC_BCA,
  id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  name: "Old Bank",
  is_archived: true,
};

const CAT_FOOD: Category = {
  id: "e1111111-1111-4111-8111-111111111111",
  owner_id: OWNER,
  name: "Food",
  kind: "expense",
  parent_id: null,
  icon: "utensils",
  color: "amber",
  is_archived: false,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
};

const CAT_SALARY: Category = {
  ...CAT_FOOD,
  id: "e2222222-2222-4222-8222-222222222222",
  name: "Salary",
  kind: "income",
};

function makeDraft(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: "99999999-9999-4999-8999-999999999999",
    owner_id: OWNER,
    occurred_at: "2026-12-25T05:00:00.000Z",
    local_date: "2026-12-25",
    type: "expense",
    status: "draft",
    is_expected: false,
    is_refund: false,
    adjustment_direction: null,
    account_id: ACC_BCA.id,
    destination_account_id: null,
    transfer_group_id: null,
    amount_minor: 25_000,
    currency: "IDR",
    category_id: CAT_FOOD.id,
    category_name_snapshot: "Food",
    merchant: null,
    description: "Draft Kopi",
    notes: "",
    input_source: "shortcut_form",
    ai_confidence: null,
    ai_field_confidence: null,
    receipt_id: null,
    external_id: null,
    idempotency_key: null,
    tags: [],
    splits: [],
    deleted_at: null,
    created_at: "2026-12-25T05:00:00.000Z",
    updated_at: "2026-12-25T05:00:00.000Z",
    ...overrides,
  };
}

describe("draft review domain helpers", () => {
  it("parses view/tab URL params safely with fallback to active", () => {
    expect(parseTransactionsTab({ view: "drafts" })).toBe("drafts");
    expect(parseTransactionsTab({ view: "audit" })).toBe("audit");
    expect(parseTransactionsTab({ view: "active" })).toBe("active");
    expect(parseTransactionsTab({ tab: "drafts" })).toBe("drafts");
    expect(parseTransactionsTab({ tab: "audit" })).toBe("audit");
    expect(parseTransactionsTab({ view: "invalid" })).toBe("active");
    expect(parseTransactionsTab({})).toBe("active");
  });

  it("classifies drafts exclusively from posted and audit transactions", () => {
    const draft = makeDraft();
    expect(isPendingDraftTransaction(draft)).toBe(true);
    expect(isActivePostedTransaction(draft)).toBe(false);
    expect(isAuditTrailTransaction(draft)).toBe(false);

    const posted = makeDraft({ status: "posted" });
    expect(isPendingDraftTransaction(posted)).toBe(false);
    expect(isActivePostedTransaction(posted)).toBe(true);
  });

  it("reconciles multi-selection strictly to visible draft IDs", () => {
    const sel = new Set(["a", "b", "c"]);
    const next = reconcileDraftSelection(sel, ["b", "d"]);
    expect(Array.from(next)).toEqual(["b"]);
    expect(reconcileDraftSelection(sel, []).size).toBe(0);
  });

  it("validates drafts strictly before posting", () => {
    expect(() =>
      validateDraftForPosting({
        tx: makeDraft(),
        accounts: [ACC_BCA, ACC_BRI],
        categories: [CAT_FOOD, CAT_SALARY],
      })
    ).not.toThrow();

    expect(() =>
      validateDraftForPosting({
        tx: makeDraft({
          type: "transfer",
          account_id: ACC_BCA.id,
          destination_account_id: ACC_BRI.id,
          category_id: null,
        }),
        accounts: [ACC_BCA, ACC_BRI],
        categories: [CAT_FOOD],
      })
    ).not.toThrow();

    // Same-account transfer rejected
    expect(() =>
      validateDraftForPosting({
        tx: makeDraft({
          type: "transfer",
          account_id: ACC_BCA.id,
          destination_account_id: ACC_BCA.id,
          category_id: null,
        }),
        accounts: [ACC_BCA, ACC_BRI],
        categories: [CAT_FOOD],
      })
    ).toThrow(ValidationError);

    // Archived account rejected
    expect(() =>
      validateDraftForPosting({
        tx: makeDraft({ account_id: ACC_ARCHIVED.id }),
        accounts: [ACC_ARCHIVED],
        categories: [CAT_FOOD],
      })
    ).toThrow(ValidationError);

    // Category kind mismatch rejected
    expect(() =>
      validateDraftForPosting({
        tx: makeDraft({ type: "expense", category_id: CAT_SALARY.id }),
        accounts: [ACC_BCA],
        categories: [CAT_FOOD, CAT_SALARY],
      })
    ).toThrow(ValidationError);

    // Already posted throws ConflictError
    expect(() =>
      validateDraftForPosting({
        tx: makeDraft({ status: "posted" }),
        accounts: [ACC_BCA],
        categories: [CAT_FOOD],
      })
    ).toThrow(ConflictError);

    // Split mismatch rejected
    expect(() =>
      validateDraftForPosting({
        tx: makeDraft({
          amount_minor: 50_000,
          splits: [
            {
              id: "s1",
              owner_id: OWNER,
              transaction_id: "99999999-9999-4999-8999-999999999999",
              category_id: CAT_FOOD.id,
              amount_minor: 20_000,
              description: "Part",
            },
          ],
        }),
        accounts: [ACC_BCA],
        categories: [CAT_FOOD],
      })
    ).toThrow(ValidationError);
  });
});
