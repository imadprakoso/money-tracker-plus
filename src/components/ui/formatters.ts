import type {
  AccountType,
  AuditLog,
  InputSource,
  SavingsGoal,
  SavingsGoalStatus,
  Transaction,
  TransactionType,
} from "@/domain/types";

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  cash: "Tunai",
  bank: "Bank",
  ewallet: "E-Wallet",
  savings: "Tabungan",
  credit_card: "Kartu Kredit / Paylater",
  other: "Lainnya",
};

export const TX_TYPE_LABELS: Record<TransactionType, string> = {
  expense: "Pengeluaran",
  income: "Pemasukan",
  transfer: "Transfer",
  adjustment: "Penyesuaian",
};

export const INPUT_SOURCE_LABELS: Record<InputSource, string> = {
  manual: "Input Manual",
  nlp: "Teks Cepat",
  receipt: "Struk",
  shortcut_text: "Apple Shortcut",
  shortcut_voice: "Suara Shortcut",
  shortcut_form: "Form Shortcut",
  shortcut_image: "Foto Shortcut",
  csv_import: "Import CSV",
  system: "Sistem",
};

export function getAccountTypeLabel(type: AccountType): string {
  return ACCOUNT_TYPE_LABELS[type] ?? type;
}

export function getTransactionTypeLabel(type: TransactionType): string {
  return TX_TYPE_LABELS[type] ?? type;
}

export function getInputSourceLabel(source: InputSource): string {
  return INPUT_SOURCE_LABELS[source] ?? source;
}

export type TransactionStatusDisplayKey = "draft" | "posted" | "voided" | "reversal";

export interface TransactionStatusDisplay {
  key: TransactionStatusDisplayKey;
  label: string;
}

export function getTransactionStatusDisplay(
  tx: Pick<Transaction, "status" | "voided_at" | "reverses_transaction_id">
): TransactionStatusDisplay {
  if (tx.status === "draft") {
    return { key: "draft", label: "Draft" };
  }
  if (tx.voided_at) {
    return { key: "voided", label: "Dibatalkan" };
  }
  if (tx.reverses_transaction_id) {
    return { key: "reversal", label: "Transaksi Pembalik" };
  }
  return { key: "posted", label: "Tercatat" };
}

export interface TransactionAvailableActions {
  canEdit: boolean;
  canPost: boolean;
  canDelete: boolean;
  canVoid: boolean;
}

export function getTransactionActions(
  tx: Pick<Transaction, "status" | "voided_at" | "reverses_transaction_id">
): TransactionAvailableActions {
  if (tx.status === "draft") {
    return { canEdit: true, canPost: true, canDelete: true, canVoid: false };
  }
  const isVoided = Boolean(tx.voided_at);
  const isReversal = Boolean(tx.reverses_transaction_id);
  if (tx.status === "posted" && !isVoided && !isReversal) {
    return { canEdit: false, canPost: false, canDelete: false, canVoid: true };
  }
  return { canEdit: false, canPost: false, canDelete: false, canVoid: false };
}

export function getAllowedGoalTransitions(
  goal: Pick<SavingsGoal, "status" | "is_archived" | "completed_at" | "cancelled_at">
): SavingsGoalStatus[] {
  const curr: SavingsGoalStatus = goal.status ?? (goal.is_archived ? "archived" : "active");
  if (curr === "active") {
    return ["active", "completed", "cancelled", "archived"];
  }
  if (curr === "completed" || curr === "cancelled") {
    return [curr, "archived"];
  }
  if (goal.completed_at || goal.cancelled_at) {
    return ["archived"];
  }
  return ["archived", "active"];
}

export function isGoalSafelyDeletable(
  goal: Pick<
    SavingsGoal,
    "status" | "is_archived" | "current_saved_minor" | "linked_account_id" | "completed_at" | "cancelled_at"
  >
): boolean {
  const status: SavingsGoalStatus = goal.status ?? (goal.is_archived ? "archived" : "active");
  if (goal.current_saved_minor > 0) return false;
  if (goal.linked_account_id) return false;
  if (status === "completed" || status === "cancelled") return false;
  if (goal.completed_at || goal.cancelled_at) return false;
  return true;
}

export const GOAL_STATUS_LABELS: Record<SavingsGoalStatus, string> = {
  active: "Aktif",
  completed: "Tercapai",
  cancelled: "Dibatalkan",
  archived: "Arsip",
};

export function getGoalStatusLabel(status: SavingsGoalStatus): string {
  return GOAL_STATUS_LABELS[status] ?? status;
}

const AUDIT_ACTION_LABELS: Record<AuditLog["action"], string> = {
  create: "Dibuat",
  edit: "Diubah",
  post: "Dicatat",
  archive: "Diarsipkan",
  unarchive: "Diaktifkan Kembali",
  delete: "Dihapus",
  revoke: "Token Dicabut",
  rotate: "Token Diganti",
  import: "Diimport",
  void: "Dibatalkan (Void)",
};

const AUDIT_ENTITY_LABELS: Record<string, string> = {
  transactions: "Transaksi",
  accounts: "Akun",
  categories: "Kategori",
  budgets: "Budget",
  savings_goals: "Target Tabungan",
  receipt_uploads: "Struk",
  personal_api_tokens: "Token Shortcut",
  profiles: "Profil",
  import_jobs: "Import CSV",
};

export function formatAuditActionLabel(action: AuditLog["action"]): string {
  return AUDIT_ACTION_LABELS[action] ?? action;
}

export function formatAuditEntityLabel(entityType: string): string {
  return AUDIT_ENTITY_LABELS[entityType] ?? entityType;
}

export function formatMonthHeading(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  if (!y || !m) return monthKey;
  const date = new Date(Date.UTC(y, m - 1, 1));
  return new Intl.DateTimeFormat("id-ID", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}
