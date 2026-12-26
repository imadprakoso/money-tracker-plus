import type { CanonicalIconId, PaletteColor } from "@/lib/visual-catalog";

export type CurrencyCode = "IDR" | "USD" | "SGD" | "JPY";

export type AccountType =
  | "cash"
  | "bank"
  | "ewallet"
  | "savings"
  | "credit_card"
  | "other";

export type CategoryKind = "income" | "expense";

export type TransactionType = "income" | "expense" | "transfer" | "adjustment";

export type TransactionStatus = "draft" | "posted";

export type AdjustmentDirection = "credit" | "debit";

export type InputSource =
  | "manual"
  | "nlp"
  | "receipt"
  | "shortcut_text"
  | "shortcut_voice"
  | "shortcut_form"
  | "shortcut_image"
  | "csv_import"
  | "system";

export type ReceiptRetentionPolicy =
  | "keep"
  | "delete_after_extraction"
  | "delete_after_confirm";

export interface Profile {
  id: string;
  email: string;
  display_name: string;
  default_currency: CurrencyCode;
  timezone: string;
  monthly_cycle_type: "calendar" | "payday";
  payday_day: number;
  monthly_savings_target_minor: number;
  created_at: string;
  updated_at: string;
}

export interface Account {
  id: string;
  owner_id: string;
  name: string;
  type: AccountType;
  currency: CurrencyCode;
  opening_balance_minor: number;
  institution: string | null;
  icon: string;
  color: string;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface Category {
  id: string;
  owner_id: string;
  name: string;
  kind: CategoryKind;
  parent_id: string | null;
  icon: string;
  color: string;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface TransactionSplit {
  id: string;
  owner_id: string;
  transaction_id: string;
  category_id: string | null;
  category_name_snapshot?: string | null;
  amount_minor: number;
  description: string;
}

export interface Transaction {
  id: string;
  owner_id: string;
  occurred_at: string;
  local_date: string; // YYYY-MM-DD in Asia/Jakarta
  type: TransactionType;
  status: TransactionStatus;
  is_expected: boolean;
  is_refund: boolean;
  adjustment_direction: AdjustmentDirection | null;
  account_id: string;
  destination_account_id: string | null;
  transfer_group_id: string | null;
  amount_minor: number;
  currency: CurrencyCode;
  category_id: string | null;
  category_name_snapshot: string | null;
  merchant: string | null;
  description: string;
  notes: string;
  input_source: InputSource;
  ai_confidence: number | null;
  ai_field_confidence: Record<string, number> | null;
  receipt_id: string | null;
  external_id: string | null;
  idempotency_key: string | null;
  source_system?: string | null;
  source_external_id?: string | null;
  migration_batch_id?: string | null;
  source_checksum?: string | null;
  tags: string[];
  splits: TransactionSplit[];
  deleted_at: string | null;
  voided_at?: string | null;
  voided_by?: string | null;
  void_reason?: string | null;
  reversal_transaction_id?: string | null;
  reverses_transaction_id?: string | null;
  edited_at?: string | null;
  edited_by?: string | null;
  edit_count?: number;
  last_correction_key?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Budget {
  id: string;
  owner_id: string;
  category_id: string;
  month_key: string; // YYYY-MM
  amount_minor: number;
  currency: CurrencyCode;
  created_at: string;
  updated_at: string;
}

export interface RecurringRule {
  id: string;
  owner_id: string;
  name: string;
  type: "income" | "expense" | "transfer";
  account_id: string;
  destination_account_id: string | null;
  category_id: string | null;
  amount_minor: number;
  currency: CurrencyCode;
  cadence: "weekly" | "monthly" | "yearly";
  next_run_date: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export type SavingsGoalStatus = "active" | "completed" | "cancelled" | "archived";

export interface SavingsGoal {
  id: string;
  owner_id: string;
  name: string;
  linked_account_id: string | null;
  target_amount_minor: number;
  current_saved_minor: number;
  target_date: string | null;
  currency: CurrencyCode;
  icon?: CanonicalIconId | string | null;
  color?: PaletteColor | null;
  status?: SavingsGoalStatus;
  completed_at?: string | null;
  cancelled_at?: string | null;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface ReceiptLineItem {
  name: string;
  quantity: number | null;
  amount_minor: number | null;
}

export interface ReceiptExtractionPayload {
  merchant: string | null;
  occurred_date: string | null;
  occurred_time: string | null;
  total_minor: number | null;
  tax_minor: number | null;
  service_charge_minor: number | null;
  discount_minor: number | null;
  payment_method_hint: string | null;
  currency: CurrencyCode | null;
  receipt_number: string | null;
  suggested_category_name: string | null;
  line_items: ReceiptLineItem[];
  field_confidence: Record<string, number>;
  unresolved_fields: string[];
}

export interface ReceiptUpload {
  id: string;
  owner_id: string;
  storage_path: string | null;
  mime_type: string;
  file_size_bytes: number;
  original_filename: string;
  retention_policy: ReceiptRetentionPolicy;
  status: "pending" | "extracted" | "confirmed" | "deleted" | "failed";
  extracted_payload: ReceiptExtractionPayload | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AiExtractionJob {
  id: string;
  owner_id: string;
  provider: string;
  model: string;
  input_kind: "text" | "receipt_image" | "shortcut_text" | "shortcut_voice" | "shortcut_image";
  status: "succeeded" | "partial" | "failed";
  confidence: number | null;
  output_json: Record<string, unknown> | null;
  error_code: string | null;
  created_at: string;
}

export interface ImportJob {
  id: string;
  owner_id: string;
  source_name: string;
  filename: string;
  dry_run: boolean;
  total_rows: number;
  imported_rows: number;
  duplicate_rows: number;
  error_rows: number;
  error_summary: Array<{ row: number; reason: string }>;
  created_at: string;
}

export interface PersonalApiToken {
  id: string;
  owner_id: string;
  label: string;
  token_hash: string;
  token_prefix: string;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface AuditLog {
  id: string;
  owner_id: string;
  entity_type: string;
  entity_id: string;
  action:
    | "create"
    | "edit"
    | "post"
    | "void"
    | "archive"
    | "unarchive"
    | "delete"
    | "revoke"
    | "rotate"
    | "import";
  actor: string;
  reason?: string | null;
  before_state?: Record<string, unknown> | null;
  after_state?: Record<string, unknown> | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

export type ReconciliationStatus = "draft" | "posted" | "reversed";

export type ReconciliationReasonCode =
  | "opening_gap"
  | "missing_transactions"
  | "bank_fee_or_interest"
  | "statement_sync"
  | "liability_statement_sync"
  | "other"
  | "reversal";

export interface AccountReconciliation {
  id: string;
  owner_id: string;
  account_id: string;
  cutoff_at: string; // ISO-8601 UTC timestamp
  business_timezone: string; // e.g. "Asia/Jakarta"
  ledger_balance_minor: number;
  real_balance_minor: number;
  difference_minor: number; // real_balance_minor - ledger_balance_minor
  ledger_transaction_count: number;
  ledger_fingerprint: string;
  status: ReconciliationStatus;
  reason_code: ReconciliationReasonCode;
  note: string;
  version: number;
  created_at: string;
  updated_at: string;
  posted_at: string | null;
  reversed_at: string | null;
  reversal_of: string | null;
  reversed_by_id: string | null;
  created_by: string | null;
  posted_by: string | null;
  reversed_by: string | null;
}

export interface AccountCutoffState {
  account_id: string;
  cutoff_at: string;
  business_timezone: string;
  opening_balance_minor: number;
  transaction_net_minor: number;
  reconciliation_adjustment_minor: number;
  ledger_balance_minor: number;
  ledger_transaction_count: number;
  posted_reconciliation_count: number;
  ledger_fingerprint: string;
}

export interface ReconciliationBackdatedWarning {
  reconciliation_id: string;
  account_id: string;
  cutoff_at: string;
  business_timezone: string;
  is_stale: boolean;
  snapshot_ledger_balance_minor: number;
  current_ledger_balance_minor: number;
  stale_delta_minor: number;
  snapshot_transaction_count: number;
  current_transaction_count: number;
  stale_tx_count_delta: number;
  snapshot_fingerprint: string;
  current_fingerprint: string;
}

export interface ReconciliationPreview {
  account_id: string;
  account_name: string;
  account_type: AccountType;
  currency: CurrencyCode;
  is_liability: boolean;
  cutoff_at: string;
  business_timezone: string;
  opening_balance_minor: number;
  ledger_balance_minor: number;
  real_balance_minor: number;
  difference_minor: number;
  ledger_transaction_count: number;
  reconciliation_adjustment_minor: number;
  ledger_fingerprint: string;
  effect_summary: string;
  sign_convention_note: string;
  backdated_warning: ReconciliationBackdatedWarning | null;
}

export interface AccountReconciliationWithWarning extends AccountReconciliation {
  backdated_warning: ReconciliationBackdatedWarning | null;
}
