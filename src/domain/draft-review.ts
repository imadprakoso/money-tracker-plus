import type { Account, Category, Transaction } from "./types";
import { isValidIsoDate } from "./dates";
import { ConflictError, ValidationError } from "./errors";
import { assertIntegerMinor } from "./money";
import type { TransactionVisibilityView } from "./transaction-visibility";

export interface BulkDraftItemResult {
  id: string;
  ok: boolean;
  status: "posted" | "already_posted" | "deleted" | "failed";
  code?: string;
  error?: string;
  transaction_id?: string;
}

export interface BulkDraftPostResponse {
  total_requested: number;
  posted_count: number;
  already_posted_count: number;
  failed_count: number;
  results: BulkDraftItemResult[];
}

export interface BulkDraftDeleteResponse {
  total_requested: number;
  deleted_count: number;
  failed_count: number;
  results: BulkDraftItemResult[];
}

/**
 * Parse URL query parameters (`view` preferred, `tab` legacy fallback) into a valid
 * Transactions segmented tab. Invalid or unknown values safely fall back to "active".
 */
export function parseTransactionsTab(params: {
  view?: string | null;
  tab?: string | null;
}): TransactionVisibilityView {
  const raw = (params.view?.trim() || params.tab?.trim() || "").toLowerCase();
  if (raw === "drafts") return "drafts";
  if (raw === "audit") return "audit";
  return "active";
}

/**
 * Reconcile a multi-selection set against the IDs currently displayed on screen so
 * hidden or filtered-out drafts can never be silently mutated.
 */
export function reconcileDraftSelection(
  selectedIds: ReadonlySet<string>,
  visibleDraftIds: ReadonlyArray<string>
): Set<string> {
  if (selectedIds.size === 0 || visibleDraftIds.length === 0) {
    return new Set<string>();
  }
  const visibleSet = new Set(visibleDraftIds);
  const next = new Set<string>();
  for (const id of selectedIds) {
    if (visibleSet.has(id)) next.add(id);
  }
  return next;
}

/**
 * Strict server-side validation executed before posting a pending draft into the ledger.
 * Throws ConflictError for invalid lifecycle states and ValidationError for incomplete or
 * unauthorized references.
 */
export function validateDraftForPosting(params: {
  tx: Transaction;
  accounts: ReadonlyArray<Account>;
  categories: ReadonlyArray<Category>;
}): void {
  const { tx, accounts, categories } = params;

  if (tx.reverses_transaction_id) {
    throw new ConflictError(
      "Transaksi reversal tidak dapat diposting ulang.",
      "cannot_post_reversal"
    );
  }
  if (tx.voided_at) {
    throw new ConflictError(
      "Transaksi yang sudah dibatalkan tidak dapat diposting.",
      "cannot_post_voided"
    );
  }
  if (tx.deleted_at) {
    throw new ConflictError("Draf sudah dihapus.", "draft_deleted");
  }
  if (tx.status !== "draft") {
    throw new ConflictError(
      "Hanya draf berstatus pending yang dapat diposting.",
      "already_posted"
    );
  }

  let amountMinor: number;
  try {
    amountMinor = assertIntegerMinor(tx.amount_minor, "amount_minor");
  } catch {
    throw new ValidationError(
      "Nominal draf harus berupa bilangan bulat positif.",
      "invalid_amount"
    );
  }
  if (amountMinor <= 0) {
    throw new ValidationError(
      "Nominal draf harus lebih besar dari nol.",
      "invalid_amount"
    );
  }

  if (!isValidIsoDate(tx.local_date)) {
    throw new ValidationError(
      "Tanggal transaksi draf tidak valid.",
      "invalid_date"
    );
  }

  if (tx.type === "adjustment" && !tx.description.trim() && !tx.notes.trim()) {
    throw new ValidationError(
      "Penyesuaian wajib memiliki alasan pada deskripsi atau catatan.",
      "missing_adjustment_reason"
    );
  }

  const account = accounts.find(
    (a) => a.id === tx.account_id && a.owner_id === tx.owner_id
  );
  if (!account) {
    throw new ValidationError(
      "Akun draf tidak ditemukan atau tidak dapat diakses.",
      "invalid_account"
    );
  }
  if (account.is_archived) {
    throw new ValidationError(
      `Akun "${account.name}" sudah diarsipkan. Pilih akun aktif sebelum memposting.`,
      "archived_account"
    );
  }
  if (account.currency !== tx.currency) {
    throw new ValidationError(
      "Mata uang akun tidak sesuai dengan mata uang draf.",
      "currency_mismatch"
    );
  }

  if (tx.type === "transfer") {
    if (!tx.destination_account_id || tx.destination_account_id === tx.account_id) {
      throw new ValidationError(
        "Transfer memerlukan akun asal dan akun tujuan yang berbeda.",
        "invalid_transfer_destination"
      );
    }
    const destAccount = accounts.find(
      (a) => a.id === tx.destination_account_id && a.owner_id === tx.owner_id
    );
    if (!destAccount) {
      throw new ValidationError(
        "Akun tujuan transfer tidak ditemukan atau tidak dapat diakses.",
        "invalid_transfer_destination"
      );
    }
    if (destAccount.is_archived) {
      throw new ValidationError(
        `Akun tujuan "${destAccount.name}" sudah diarsipkan. Pilih akun aktif sebelum memposting.`,
        "archived_account"
      );
    }
    if (destAccount.currency !== tx.currency) {
      throw new ValidationError(
        "Akun tujuan transfer harus menggunakan mata uang yang sama.",
        "currency_mismatch"
      );
    }
    if (tx.category_id) {
      throw new ValidationError(
        "Transfer tidak boleh memiliki kategori.",
        "invalid_category"
      );
    }
  } else if (tx.category_id) {
    const category = categories.find(
      (c) => c.id === tx.category_id && c.owner_id === tx.owner_id
    );
    if (!category) {
      throw new ValidationError(
        "Kategori draf tidak ditemukan atau tidak dapat diakses.",
        "invalid_category"
      );
    }
    if (category.is_archived) {
      throw new ValidationError(
        `Kategori "${category.name}" sudah diarsipkan. Pilih kategori aktif sebelum memposting.`,
        "archived_category"
      );
    }
    if (
      (tx.type === "expense" || tx.type === "income") &&
      category.kind !== tx.type
    ) {
      throw new ValidationError(
        `Kategori "${category.name}" tidak sesuai dengan jenis transaksi ${tx.type}.`,
        "category_kind_mismatch"
      );
    }
  }

  if (Array.isArray(tx.splits) && tx.splits.length > 0) {
    let sum = 0;
    for (const s of tx.splits) {
      sum += assertIntegerMinor(s.amount_minor, "split.amount_minor");
      if (s.amount_minor <= 0) {
        throw new ValidationError(
          "Nominal split harus lebih besar dari nol.",
          "invalid_split"
        );
      }
      if (s.category_id) {
        const sc = categories.find(
          (c) => c.id === s.category_id && c.owner_id === tx.owner_id
        );
        if (!sc) {
          throw new ValidationError(
            "Kategori split tidak ditemukan atau tidak dapat diakses.",
            "invalid_category"
          );
        }
      }
    }
    if (sum !== amountMinor) {
      throw new ValidationError(
        "Total split harus sama dengan nominal transaksi.",
        "split_sum_mismatch"
      );
    }
  }
}
