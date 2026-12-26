import type {
  Account,
  AccountType,
  AuditLog,
  Category,
  CurrencyCode,
  Transaction,
} from "./types";
import {
  DEFAULT_TIMEZONE,
  isValidExplicitIsoTimestamp,
  isValidIsoDate,
  localDateAndTimeToJakartaIso,
  parseIsoTimestampToNanos,
  toJakartaTimeInput,
  toLocalDate,
} from "./dates";
import { ConflictError, ValidationError } from "./errors";
import { getAccountDeltaMinor, type BalanceLedgerRow } from "./ledger";
import { assertIntegerMinor } from "./money";

export type EditableTransactionField =
  | "amount_minor"
  | "description"
  | "account_id"
  | "destination_account_id"
  | "category_id"
  | "local_date"
  | "occurred_at";

export type CorrectionStrategy = "metadata_only" | "in_place_financial_correction";

export interface CorrectTransactionInput {
  amount_minor?: number;
  description?: string;
  account_id?: string;
  destination_account_id?: string | null;
  category_id?: string | null;
  local_date?: string;
  occurred_at?: string;
  reason?: string;
  expected_edit_count?: number;
  expected_updated_at?: string;
  idempotency_key?: string;
}

export interface AccountBalanceCandidate extends Account {
  current_balance_minor?: number;
}

export interface AccountCorrectionImpact {
  account_id: string;
  account_name: string;
  account_type: AccountType;
  currency: CurrencyCode;
  is_liability: boolean;
  current_balance_minor: number | null;
  delta_minor: number;
  projected_balance_minor: number | null;
  old_tx_impact_minor: number;
  new_tx_impact_minor: number;
}

export interface CorrectionFinancialImpact {
  has_financial_impact: boolean;
  accounts: AccountCorrectionImpact[];
  period_changed: boolean;
  old_local_date: string;
  new_local_date: string;
}

export interface CorrectionPlan {
  eligible: true;
  no_op: boolean;
  strategy: CorrectionStrategy;
  changed_fields: EditableTransactionField[];
  before_values: Record<string, unknown>;
  after_values: Record<string, unknown>;
  next_values: {
    amount_minor: number;
    description: string;
    account_id: string;
    destination_account_id: string | null;
    category_id: string | null;
    category_name_snapshot: string | null;
    local_date: string;
    occurred_at: string;
  };
  financial_impact: CorrectionFinancialImpact;
}

export interface TransactionCorrectionHistoryItem {
  id: string;
  transaction_id: string;
  edited_at: string;
  edited_by: string;
  reason: string | null;
  strategy: CorrectionStrategy;
  changed_fields: EditableTransactionField[];
  before_values: Record<string, unknown>;
  after_values: Record<string, unknown>;
  financial_impact: Array<{ account_id: string; delta_minor: number }> | null;
  edit_version: number | null;
}

const EDITABLE_FIELD_ORDER: readonly EditableTransactionField[] = [
  "amount_minor",
  "account_id",
  "destination_account_id",
  "category_id",
  "description",
  "local_date",
  "occurred_at",
] as const;

const EDITABLE_FIELD_SET = new Set<string>(EDITABLE_FIELD_ORDER);

export function isCorrectablePostedTransaction(
  tx: Pick<
    Transaction,
    | "deleted_at"
    | "status"
    | "voided_at"
    | "reversal_transaction_id"
    | "reverses_transaction_id"
    | "type"
  >
): boolean {
  return (
    !tx.deleted_at &&
    tx.status === "posted" &&
    !tx.voided_at &&
    !tx.reversal_transaction_id &&
    !tx.reverses_transaction_id &&
    (tx.type === "income" || tx.type === "expense" || tx.type === "transfer")
  );
}

export function assertCanCorrectTransaction(
  tx: Pick<
    Transaction,
    | "deleted_at"
    | "status"
    | "voided_at"
    | "reversal_transaction_id"
    | "reverses_transaction_id"
    | "type"
  >
): void {
  if (tx.reverses_transaction_id) {
    throw new ConflictError(
      "Transaksi reversal tidak dapat diubah.",
      "cannot_edit_reversal"
    );
  }
  if (tx.voided_at || tx.reversal_transaction_id) {
    throw new ConflictError(
      "Transaksi yang sudah dibatalkan tidak dapat diubah.",
      "cannot_edit_voided"
    );
  }
  if (tx.status !== "posted") {
    throw new ConflictError(
      "Hanya transaksi berstatus posted yang dapat dikoreksi melalui fitur ini. Gunakan Edit Draf untuk draf.",
      "cannot_correct_draft"
    );
  }
  if (tx.type === "adjustment") {
    throw new ConflictError(
      "Transaksi penyesuaian tidak dapat diedit secara langsung. Gunakan void jika perlu membatalkan.",
      "cannot_edit_adjustment"
    );
  }
}

export function computeCorrectionFinancialImpact(
  original: BalanceLedgerRow,
  proposed: Pick<
    BalanceLedgerRow,
    "amount_minor" | "account_id" | "destination_account_id" | "local_date"
  >,
  accounts: ReadonlyArray<AccountBalanceCandidate>
): CorrectionFinancialImpact {
  const accountMap = new Map(accounts.map((a) => [a.id, a]));
  const proposedRow: BalanceLedgerRow = {
    ...original,
    amount_minor: proposed.amount_minor,
    account_id: proposed.account_id,
    destination_account_id:
      original.type === "transfer" ? proposed.destination_account_id : null,
    local_date: proposed.local_date,
  };

  const affectedIds: string[] = [];
  const pushId = (id: string | null | undefined) => {
    if (id && !affectedIds.includes(id)) affectedIds.push(id);
  };
  pushId(original.account_id);
  pushId(original.destination_account_id);
  pushId(proposedRow.account_id);
  pushId(proposedRow.destination_account_id);

  const accountImpacts: AccountCorrectionImpact[] = [];
  for (const accountId of affectedIds) {
    const oldImpact = getAccountDeltaMinor(original, accountId);
    const newImpact = getAccountDeltaMinor(proposedRow, accountId);
    const delta = newImpact - oldImpact;
    if (delta === 0) continue;

    const acc = accountMap.get(accountId);
    const hasBalance =
      typeof acc?.current_balance_minor === "number" &&
      Number.isSafeInteger(acc.current_balance_minor);
    const currentBalance = hasBalance ? acc!.current_balance_minor! : null;

    accountImpacts.push({
      account_id: accountId,
      account_name: acc?.name ?? accountId,
      account_type: acc?.type ?? "other",
      currency: acc?.currency ?? original.currency,
      is_liability: acc?.type === "credit_card",
      current_balance_minor: currentBalance,
      delta_minor: delta,
      projected_balance_minor: currentBalance !== null ? currentBalance + delta : null,
      old_tx_impact_minor: oldImpact,
      new_tx_impact_minor: newImpact,
    });
  }

  return {
    has_financial_impact: accountImpacts.length > 0,
    accounts: accountImpacts,
    period_changed: original.local_date !== proposed.local_date,
    old_local_date: original.local_date,
    new_local_date: proposed.local_date,
  };
}

function areInstantsEqual(aIso: string, bIso: string): boolean {
  const aNs = parseIsoTimestampToNanos(aIso);
  const bNs = parseIsoTimestampToNanos(bIso);
  if (aNs !== null && bNs !== null) {
    // Compare to millisecond precision to avoid spurious diffs between PG microsecond formats and JS Date ISO strings
    return aNs / 1_000_000n === bNs / 1_000_000n;
  }
  return aIso === bIso;
}

export function planTransactionCorrection(params: {
  original: Transaction;
  input: CorrectTransactionInput;
  accounts: ReadonlyArray<AccountBalanceCandidate>;
  categories: ReadonlyArray<Category>;
}): CorrectionPlan {
  const { original, input, accounts, categories } = params;
  assertCanCorrectTransaction(original);

  const isTransfer = original.type === "transfer";
  const hasSplits = Array.isArray(original.splits) && original.splits.length > 0;

  // Validate amount
  const nextAmount =
    input.amount_minor !== undefined
      ? assertIntegerMinor(input.amount_minor, "amount_minor")
      : original.amount_minor;
  if (nextAmount <= 0) {
    throw new ValidationError("Nominal harus berupa bilangan bulat positif.", "invalid_amount");
  }
  if (hasSplits && nextAmount !== original.amount_minor) {
    throw new ValidationError(
      "Transaksi dengan split tidak dapat mengubah nominal atau kategori secara langsung.",
      "split_financial_edit_unsupported"
    );
  }

  // Validate description
  const nextDescription =
    input.description !== undefined ? input.description : original.description;
  if (nextDescription.length > 240) {
    throw new ValidationError(
      "Deskripsi maksimal 240 karakter.",
      "invalid_description"
    );
  }

  // Validate date & occurred_at preserving Asia/Jakarta wall time when only local_date changes
  const nextLocalDate = input.local_date ?? original.local_date;
  if (!isValidIsoDate(nextLocalDate)) {
    throw new ValidationError(
      "Tanggal transaksi (local_date) tidak valid.",
      "invalid_date"
    );
  }

  let nextOccurredAt: string;
  if (input.occurred_at !== undefined) {
    if (!isValidExplicitIsoTimestamp(input.occurred_at)) {
      throw new ValidationError(
        "Waktu transaksi (occurred_at) harus berupa ISO-8601 valid dengan offset eksplisit atau Z.",
        "invalid_date"
      );
    }
    if (toLocalDate(input.occurred_at, DEFAULT_TIMEZONE) !== nextLocalDate) {
      throw new ValidationError(
        "Tanggal pada waktu transaksi (occurred_at) di zona Asia/Jakarta tidak sesuai dengan local_date.",
        "invalid_date"
      );
    }
    nextOccurredAt = input.occurred_at;
  } else if (nextLocalDate !== original.local_date) {
    let originalTime = "12:00";
    try {
      originalTime = toJakartaTimeInput(original.occurred_at, DEFAULT_TIMEZONE);
    } catch {
      originalTime = "12:00";
    }
    nextOccurredAt = localDateAndTimeToJakartaIso(nextLocalDate, originalTime);
  } else {
    nextOccurredAt = original.occurred_at;
  }

  // Validate primary account
  const nextAccountId = input.account_id ?? original.account_id;
  const sourceAcc = accounts.find(
    (a) => a.id === nextAccountId && a.owner_id === original.owner_id
  );
  if (!sourceAcc) {
    throw new ValidationError(
      "Akun tidak ditemukan atau tidak dapat diakses.",
      "invalid_reference"
    );
  }
  if (sourceAcc.currency !== original.currency) {
    throw new ValidationError(
      "Akun harus menggunakan mata uang yang sama dengan transaksi.",
      "invalid_reference"
    );
  }
  if (sourceAcc.is_archived && sourceAcc.id !== original.account_id) {
    throw new ValidationError(
      "Akun yang diarsipkan tidak dapat dipilih untuk koreksi.",
      "invalid_reference"
    );
  }

  // Validate destination account (transfer only)
  let nextDestAccountId: string | null = null;
  if (isTransfer) {
    const requestedDest =
      input.destination_account_id !== undefined
        ? input.destination_account_id
        : original.destination_account_id;
    if (!requestedDest || requestedDest === nextAccountId) {
      throw new ValidationError(
        "Transfer memerlukan akun asal dan akun tujuan yang berbeda.",
        "invalid_reference"
      );
    }
    const destAcc = accounts.find(
      (a) => a.id === requestedDest && a.owner_id === original.owner_id
    );
    if (!destAcc) {
      throw new ValidationError(
        "Akun tujuan tidak ditemukan atau tidak dapat diakses.",
        "invalid_reference"
      );
    }
    if (destAcc.currency !== original.currency) {
      throw new ValidationError(
        "Akun tujuan harus menggunakan mata uang yang sama dengan transaksi.",
        "invalid_reference"
      );
    }
    if (
      destAcc.is_archived &&
      destAcc.id !== original.destination_account_id
    ) {
      throw new ValidationError(
        "Akun tujuan yang diarsipkan tidak dapat dipilih untuk koreksi.",
        "invalid_reference"
      );
    }
    nextDestAccountId = destAcc.id;
  } else if (
    input.destination_account_id !== undefined &&
    input.destination_account_id !== null
  ) {
    throw new ValidationError(
      "Transaksi non-transfer tidak dapat memiliki akun tujuan.",
      "invalid_reference"
    );
  }

  // Validate category (expense/income only)
  let nextCategoryId: string | null = null;
  let nextCategoryNameSnapshot: string | null = null;
  if (isTransfer) {
    if (input.category_id !== undefined && input.category_id !== null) {
      throw new ValidationError(
        "Transfer tidak dapat memiliki kategori.",
        "invalid_reference"
      );
    }
  } else {
    const requestedCategory =
      input.category_id !== undefined ? input.category_id : original.category_id;
    if (hasSplits && (requestedCategory ?? null) !== (original.category_id ?? null)) {
      throw new ValidationError(
        "Transaksi dengan split tidak dapat mengubah nominal atau kategori secara langsung.",
        "split_financial_edit_unsupported"
      );
    }
    if (requestedCategory) {
      const cat = categories.find(
        (c) => c.id === requestedCategory && c.owner_id === original.owner_id
      );
      if (!cat) {
        throw new ValidationError(
          "Kategori tidak ditemukan atau tidak dapat diakses.",
          "invalid_reference"
        );
      }
      if (cat.kind !== original.type) {
        throw new ValidationError(
          `Kategori "${cat.name}" tidak sesuai dengan jenis transaksi ${original.type}.`,
          "invalid_reference"
        );
      }
      if (cat.is_archived && cat.id !== original.category_id) {
        throw new ValidationError(
          "Kategori yang diarsipkan tidak dapat dipilih untuk koreksi.",
          "invalid_reference"
        );
      }
      nextCategoryId = cat.id;
      nextCategoryNameSnapshot = cat.name;
    } else {
      nextCategoryId = null;
      nextCategoryNameSnapshot = null;
    }
  }

  // Determine exact changed fields and before/after maps
  const changedFields: EditableTransactionField[] = [];
  const beforeValues: Record<string, unknown> = {};
  const afterValues: Record<string, unknown> = {};

  const recordChange = (
    field: EditableTransactionField,
    beforeVal: unknown,
    afterVal: unknown
  ) => {
    changedFields.push(field);
    beforeValues[field] = beforeVal;
    afterValues[field] = afterVal;
  };

  if (nextAmount !== original.amount_minor) {
    recordChange("amount_minor", original.amount_minor, nextAmount);
  }
  if (nextAccountId !== original.account_id) {
    recordChange("account_id", original.account_id, nextAccountId);
  }
  if ((nextDestAccountId ?? null) !== (original.destination_account_id ?? null)) {
    recordChange(
      "destination_account_id",
      original.destination_account_id ?? null,
      nextDestAccountId ?? null
    );
  }
  if ((nextCategoryId ?? null) !== (original.category_id ?? null)) {
    recordChange("category_id", original.category_id ?? null, nextCategoryId ?? null);
  }
  if (nextDescription !== original.description) {
    recordChange("description", original.description, nextDescription);
  }
  if (nextLocalDate !== original.local_date) {
    recordChange("local_date", original.local_date, nextLocalDate);
  }
  if (!areInstantsEqual(original.occurred_at, nextOccurredAt)) {
    recordChange("occurred_at", original.occurred_at, nextOccurredAt);
  }

  const financialImpact = computeCorrectionFinancialImpact(
    original,
    {
      amount_minor: nextAmount,
      account_id: nextAccountId,
      destination_account_id: nextDestAccountId,
      local_date: nextLocalDate,
    },
    accounts
  );

  const strategy: CorrectionStrategy =
    financialImpact.has_financial_impact || financialImpact.period_changed
      ? "in_place_financial_correction"
      : "metadata_only";

  return {
    eligible: true,
    no_op: changedFields.length === 0,
    strategy,
    changed_fields: changedFields,
    before_values: beforeValues,
    after_values: afterValues,
    next_values: {
      amount_minor: nextAmount,
      description: nextDescription,
      account_id: nextAccountId,
      destination_account_id: nextDestAccountId,
      category_id: nextCategoryId,
      category_name_snapshot: nextCategoryNameSnapshot,
      local_date: nextLocalDate,
      occurred_at: nextOccurredAt,
    },
    financial_impact: financialImpact,
  };
}

export function extractCorrectionHistoryFromAuditLogs(
  transactionId: string,
  logs: ReadonlyArray<AuditLog>
): TransactionCorrectionHistoryItem[] {
  const items: TransactionCorrectionHistoryItem[] = [];

  for (const log of logs) {
    if (log.entity_id !== transactionId) continue;
    if (log.entity_type !== "transactions" && log.entity_type !== "transaction") continue;
    if (log.action !== "edit") continue;

    const meta = (log.metadata ?? {}) as Record<string, unknown>;
    const beforeState = (log.before_state ?? {}) as Record<string, unknown>;
    const afterState = (log.after_state ?? {}) as Record<string, unknown>;

    let changedFields: EditableTransactionField[] = [];
    if (Array.isArray(meta.changed_fields)) {
      changedFields = meta.changed_fields.filter(
        (f): f is EditableTransactionField =>
          typeof f === "string" && EDITABLE_FIELD_SET.has(f)
      );
    }

    const beforeValues: Record<string, unknown> =
      meta.before_values && typeof meta.before_values === "object" && !Array.isArray(meta.before_values)
        ? { ...(meta.before_values as Record<string, unknown>) }
        : {};
    const afterValues: Record<string, unknown> =
      meta.after_values && typeof meta.after_values === "object" && !Array.isArray(meta.after_values)
        ? { ...(meta.after_values as Record<string, unknown>) }
        : {};

    if (changedFields.length === 0) {
      for (const field of EDITABLE_FIELD_ORDER) {
        const b = beforeState[field] ?? null;
        const a = afterState[field] ?? null;
        if (b !== a) {
          changedFields.push(field);
          beforeValues[field] = b;
          afterValues[field] = a;
        }
      }
    } else {
      for (const field of changedFields) {
        if (!(field in beforeValues) && field in beforeState) {
          beforeValues[field] = beforeState[field];
        }
        if (!(field in afterValues) && field in afterState) {
          afterValues[field] = afterState[field];
        }
      }
    }

    const rawStrategy = meta.correction_strategy;
    const strategy: CorrectionStrategy =
      rawStrategy === "in_place_financial_correction" || rawStrategy === "metadata_only"
        ? rawStrategy
        : changedFields.some(
              (f) =>
                f === "amount_minor" ||
                f === "account_id" ||
                f === "destination_account_id" ||
                f === "local_date"
            )
          ? "in_place_financial_correction"
          : "metadata_only";

    let financialImpact: Array<{ account_id: string; delta_minor: number }> | null = null;
    if (Array.isArray(meta.financial_impact)) {
      financialImpact = meta.financial_impact
        .filter(
          (entry): entry is { account_id: string; delta_minor: number } =>
            Boolean(entry) &&
            typeof entry === "object" &&
            typeof (entry as Record<string, unknown>).account_id === "string" &&
            typeof (entry as Record<string, unknown>).delta_minor === "number"
        )
        .map((entry) => ({
          account_id: entry.account_id,
          delta_minor: entry.delta_minor,
        }));
    }

    const editVersion =
      typeof meta.edit_version === "number" && Number.isInteger(meta.edit_version)
        ? meta.edit_version
        : typeof afterState.edit_count === "number" && Number.isInteger(afterState.edit_count)
          ? (afterState.edit_count as number)
          : null;

    items.push({
      id: log.id,
      transaction_id: transactionId,
      edited_at: log.created_at,
      edited_by: log.actor,
      reason: log.reason ?? null,
      strategy,
      changed_fields: changedFields,
      before_values: beforeValues,
      after_values: afterValues,
      financial_impact: financialImpact,
      edit_version: editVersion,
    });
  }

  return items.sort((a, b) => b.edited_at.localeCompare(a.edited_at));
}
