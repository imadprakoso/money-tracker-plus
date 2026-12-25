import { SUPPORTED_CURRENCIES } from "@/domain/ledger";
import { getCurrencyDecimals } from "@/domain/money";
import type {
  Account,
  AccountType,
  Category,
  CurrencyCode,
  Profile,
  TransactionType,
} from "@/domain/types";

export const SHORTCUT_OPTIONS_SCHEMA_VERSION = "1.0" as const;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ShortcutOptionAccount {
  id: string;
  name: string;
  type: AccountType;
}

export interface ShortcutOptionCategory {
  id: string;
  name: string;
}

export interface ShortcutOptionsPayload {
  schema_version: typeof SHORTCUT_OPTIONS_SCHEMA_VERSION;
  currency: {
    code: CurrencyCode;
    minor_unit_exponent: number;
  };
  accounts: ShortcutOptionAccount[];
  categories: {
    expense: ShortcutOptionCategory[];
    income: ShortcutOptionCategory[];
  };
}

export type BuildShortcutOptionsResult =
  | { ok: true; payload: ShortcutOptionsPayload }
  | { ok: false; status: number; code: string; message: string };

function compareByNameThenId(
  a: { id: string; name: string },
  b: { id: string; name: string }
): number {
  const byName = a.name.localeCompare(b.name, "en", { sensitivity: "base" });
  if (byName !== 0) return byName;
  return a.id.localeCompare(b.id);
}

/**
 * Project the authenticated user's profile, active accounts, and active categories
 * into the minimal read-only payload for Apple Shortcuts v1.1+.
 * Never includes balances, emails, tokens, audit logs, or transaction history.
 */
export function buildShortcutOptionsPayload(params: {
  profile: Profile | null;
  accounts: Account[];
  categories: Category[];
}): BuildShortcutOptionsResult {
  const { profile, accounts, categories } = params;

  if (!profile) {
    return {
      ok: false,
      status: 422,
      code: "profile_missing",
      message: "User profile is not initialized.",
    };
  }

  const currencyCode = profile.default_currency;
  if (!SUPPORTED_CURRENCIES.includes(currencyCode)) {
    return {
      ok: false,
      status: 422,
      code: "unsupported_currency",
      message: "Active currency book is not supported.",
    };
  }

  const eligibleAccounts: ShortcutOptionAccount[] = accounts
    .filter((a) => !a.is_archived && a.currency === currencyCode)
    .sort(compareByNameThenId)
    .map((a) => ({
      id: a.id,
      name: a.name,
      type: a.type,
    }));

  const activeCategories = categories.filter((c) => !c.is_archived);
  const expenseCategories: ShortcutOptionCategory[] = activeCategories
    .filter((c) => c.kind === "expense")
    .sort(compareByNameThenId)
    .map((c) => ({ id: c.id, name: c.name }));
  const incomeCategories: ShortcutOptionCategory[] = activeCategories
    .filter((c) => c.kind === "income")
    .sort(compareByNameThenId)
    .map((c) => ({ id: c.id, name: c.name }));

  return {
    ok: true,
    payload: {
      schema_version: SHORTCUT_OPTIONS_SCHEMA_VERSION,
      currency: {
        code: currencyCode,
        minor_unit_exponent: getCurrencyDecimals(currencyCode),
      },
      accounts: eligibleAccounts,
      categories: {
        expense: expenseCategories,
        income: incomeCategories,
      },
    },
  };
}

export type ResolveShortcutRefsResult =
  | {
      ok: true;
      account: Account;
      destinationAccountId: string | null;
      categoryId: string | null;
    }
  | { ok: false; status: number; code: string; message: string };

function matchUniqueByName<T extends { id: string; name: string }>(
  pool: T[],
  rawHint: string,
  entityLabel: string
):
  | { ok: true; match: T | null }
  | { ok: false; status: number; code: string; message: string } {
  const hint = rawHint.trim().toLowerCase();
  if (!hint) return { ok: true, match: null };

  const exact = pool.filter((item) => item.name.trim().toLowerCase() === hint);
  if (exact.length > 1) {
    return {
      ok: false,
      status: 400,
      code: "ambiguous_reference",
      message: `Multiple active ${entityLabel} records match "${rawHint.trim()}". Submit the explicit ID instead.`,
    };
  }
  if (exact.length === 1) {
    return { ok: true, match: exact[0] };
  }

  const partial = pool.filter((item) => item.name.toLowerCase().includes(hint));
  if (partial.length > 1) {
    return {
      ok: false,
      status: 400,
      code: "ambiguous_reference",
      message: `Multiple active ${entityLabel} records match "${rawHint.trim()}". Submit the explicit ID instead.`,
    };
  }
  return { ok: true, match: partial[0] ?? null };
}

/**
 * Resolve source account, transfer destination account, and category for POST /api/shortcut/ingest.
 * Supports explicit stable IDs (preferred for Shortcut v1.1+) while remaining fully
 * backward-compatible with legacy v1.0.0 name-based requests.
 */
export function resolveShortcutReferences(params: {
  accounts: Account[];
  categories: Category[];
  activeCurrency?: CurrencyCode | null;
  parsedType: TransactionType;
  accountIdHint?: string | null;
  accountNameHint?: string;
  destAccountIdHint?: string | null;
  destAccountNameHint?: string;
  categoryIdHint?: string | null;
  categoryNameHint?: string;
  nlpAccountId?: string | null;
  nlpDestAccountId?: string | null;
  nlpCategoryId?: string | null;
}): ResolveShortcutRefsResult {
  const {
    accounts,
    categories,
    activeCurrency,
    parsedType,
    accountIdHint,
    accountNameHint = "",
    destAccountIdHint,
    destAccountNameHint = "",
    categoryIdHint,
    categoryNameHint = "",
    nlpAccountId,
    nlpDestAccountId,
    nlpCategoryId,
  } = params;

  const activeAccounts = accounts.filter((a) => !a.is_archived);
  const activeCategories = categories.filter((c) => !c.is_archived);

  if (activeAccounts.length === 0) {
    return {
      ok: false,
      status: 422,
      code: "missing_information",
      message: "No active account configured.",
    };
  }

  const activeCurrencyAccounts = activeCurrency
    ? activeAccounts.filter((a) => a.currency === activeCurrency)
    : [];

  // 1. Resolve source account
  let finalAccount: Account | null = null;
  const trimmedAccountId = accountIdHint?.trim() || "";
  if (trimmedAccountId) {
    if (!UUID_RE.test(trimmedAccountId)) {
      return {
        ok: false,
        status: 400,
        code: "invalid_reference",
        message: "Invalid account_id format.",
      };
    }
    const found = activeAccounts.find((a) => a.id === trimmedAccountId);
    if (!found) {
      return {
        ok: false,
        status: 400,
        code: "invalid_reference",
        message: "account_id does not reference an eligible active account.",
      };
    }
    if (activeCurrency && found.currency !== activeCurrency) {
      return {
        ok: false,
        status: 400,
        code: "invalid_reference",
        message: "account_id does not belong to the active currency book.",
      };
    }
    if (
      accountNameHint.trim() &&
      found.name.trim().toLowerCase() !== accountNameHint.trim().toLowerCase()
    ) {
      return {
        ok: false,
        status: 400,
        code: "conflicting_reference",
        message: "account_id and account name refer to different accounts.",
      };
    }
    finalAccount = found;
  } else if (nlpAccountId) {
    finalAccount = activeAccounts.find((a) => a.id === nlpAccountId) ?? null;
  }

  if (!finalAccount && accountNameHint.trim()) {
    const searchPool =
      activeCurrencyAccounts.length > 0 ? activeCurrencyAccounts : activeAccounts;
    const res = matchUniqueByName(searchPool, accountNameHint, "account");
    if (!res.ok) return res;
    if (res.match) {
      finalAccount = res.match;
    } else if (searchPool !== activeAccounts) {
      const fallbackRes = matchUniqueByName(activeAccounts, accountNameHint, "account");
      if (!fallbackRes.ok) return fallbackRes;
      finalAccount = fallbackRes.match;
    }
  }

  if (!finalAccount) {
    finalAccount = activeCurrencyAccounts[0] ?? activeAccounts[0];
  }

  // 2. Resolve destination account (for transfers)
  let destinationAccountId: string | null = null;
  const trimmedDestId = destAccountIdHint?.trim() || "";
  if (parsedType === "transfer") {
    if (trimmedDestId) {
      if (!UUID_RE.test(trimmedDestId)) {
        return {
          ok: false,
          status: 400,
          code: "invalid_reference",
          message: "Invalid destination_account_id format.",
        };
      }
      const foundDest = activeAccounts.find((a) => a.id === trimmedDestId);
      if (!foundDest) {
        return {
          ok: false,
          status: 400,
          code: "invalid_reference",
          message:
            "destination_account_id does not reference an eligible active account.",
        };
      }
      if (foundDest.id === finalAccount.id) {
        return {
          ok: false,
          status: 400,
          code: "invalid_reference",
          message: "Transfer requires a distinct destination account.",
        };
      }
      if (foundDest.currency !== finalAccount.currency) {
        return {
          ok: false,
          status: 400,
          code: "invalid_reference",
          message: "Cross-currency transfers are not supported.",
        };
      }
      if (
        destAccountNameHint.trim() &&
        foundDest.name.trim().toLowerCase() !==
          destAccountNameHint.trim().toLowerCase()
      ) {
        return {
          ok: false,
          status: 400,
          code: "conflicting_reference",
          message:
            "destination_account_id and destination_account name refer to different accounts.",
        };
      }
      destinationAccountId = foundDest.id;
    } else if (nlpDestAccountId) {
      const foundNlp = activeAccounts.find((a) => a.id === nlpDestAccountId);
      if (
        foundNlp &&
        foundNlp.id !== finalAccount.id &&
        foundNlp.currency === finalAccount.currency
      ) {
        destinationAccountId = foundNlp.id;
      }
    } else if (destAccountNameHint.trim()) {
      const sameCurrencyPool = activeAccounts.filter(
        (a) => a.currency === finalAccount.currency
      );
      const res = matchUniqueByName(
        sameCurrencyPool,
        destAccountNameHint,
        "account"
      );
      if (!res.ok) return res;
      if (res.match) {
        destinationAccountId = res.match.id;
      }
    }

    if (!destinationAccountId || destinationAccountId === finalAccount.id) {
      return {
        ok: false,
        status: 422,
        code: "missing_information",
        message: "Transfer requires a distinct destination account.",
      };
    }
  }

  // 3. Resolve category
  let categoryId: string | null = null;
  const trimmedCategoryId = categoryIdHint?.trim() || "";
  if (parsedType === "transfer") {
    if (trimmedCategoryId) {
      return {
        ok: false,
        status: 400,
        code: "invalid_reference",
        message: "Transfers do not accept a category_id.",
      };
    }
    categoryId = null;
  } else if (trimmedCategoryId) {
    if (!UUID_RE.test(trimmedCategoryId)) {
      return {
        ok: false,
        status: 400,
        code: "invalid_reference",
        message: "Invalid category_id format.",
      };
    }
    const foundCat = activeCategories.find((c) => c.id === trimmedCategoryId);
    if (!foundCat) {
      return {
        ok: false,
        status: 400,
        code: "invalid_reference",
        message: "category_id does not reference an eligible active category.",
      };
    }
    if (
      (parsedType === "expense" || parsedType === "income") &&
      foundCat.kind !== parsedType
    ) {
      return {
        ok: false,
        status: 400,
        code: "invalid_reference",
        message: `category_id kind "${foundCat.kind}" does not match transaction type "${parsedType}".`,
      };
    }
    if (
      categoryNameHint.trim() &&
      foundCat.name.trim().toLowerCase() !==
        categoryNameHint.trim().toLowerCase()
    ) {
      return {
        ok: false,
        status: 400,
        code: "conflicting_reference",
        message: "category_id and category name refer to different categories.",
      };
    }
    categoryId = foundCat.id;
  } else if (nlpCategoryId) {
    const foundNlp = activeCategories.find((c) => c.id === nlpCategoryId);
    categoryId = foundNlp?.id ?? null;
  } else if (categoryNameHint.trim()) {
    const preferredPool =
      parsedType === "expense" || parsedType === "income"
        ? activeCategories.filter((c) => c.kind === parsedType)
        : activeCategories;
    const res = matchUniqueByName(
      preferredPool.length > 0 ? preferredPool : activeCategories,
      categoryNameHint,
      "category"
    );
    if (!res.ok) return res;
    if (res.match) {
      categoryId = res.match.id;
    } else if (preferredPool.length > 0 && preferredPool !== activeCategories) {
      const fallbackRes = matchUniqueByName(
        activeCategories,
        categoryNameHint,
        "category"
      );
      if (!fallbackRes.ok) return fallbackRes;
      categoryId = fallbackRes.match?.id ?? null;
    }
  }

  return {
    ok: true,
    account: finalAccount,
    destinationAccountId,
    categoryId,
  };
}
