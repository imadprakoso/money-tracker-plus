import type {
  Account,
  AccountReconciliation,
  AccountReconciliationWithWarning,
  AccountType,
  AiExtractionJob,
  AuditLog,
  Budget,
  Category,
  CategoryKind,
  CurrencyCode,
  ImportJob,
  InputSource,
  PersonalApiToken,
  Profile,
  ReceiptExtractionPayload,
  ReceiptRetentionPolicy,
  ReceiptUpload,
  ReconciliationPreview,
  ReconciliationReasonCode,
  RecurringRule,
  SavingsGoal,
  SavingsGoalStatus,
  Transaction,
  TransactionStatus,
  TransactionType,
} from "@/domain/types";
import type { BalanceLedgerRow, SplitCategoryRef } from "@/domain/ledger";
import type { GlobalSearchResult } from "@/domain/search";
import type { ReportSplitAmountRef } from "@/components/reports/report-engine";
import type { ParsedTransactionPageQuery } from "./transaction-cursor";
import type {
  CorrectionStrategy,
  CorrectTransactionInput,
  EditableTransactionField,
} from "@/domain/transaction-correction";
import type { CanonicalIconId, PaletteColor } from "@/lib/visual-catalog";
import type {
  AiConfigStatus,
  AiProviderConfigRecord,
  UpsertAiProviderConfigInput,
} from "@/lib/ai/config-store";

export type {
  AiConfigStatus,
  AiProviderConfigRecord,
  UpsertAiProviderConfigInput,
};

export interface ReceiptWithLink extends ReceiptUpload {
  linked_transaction_id: string | null;
  linked_transaction_status: TransactionStatus | null;
}

export interface LocalAuthUser {
  id: string;
  email: string;
  password_hash: string;
  created_at: string;
  last_sign_in_at?: string | null;
  email_verified?: boolean;
}

export interface CreateAccountInput {
  name: string;
  type: AccountType;
  currency?: CurrencyCode;
  opening_balance_minor?: number;
  institution?: string | null;
  icon?: string;
  color?: string;
}

export interface UpdateAccountInput {
  name?: string;
  type?: AccountType;
  institution?: string | null;
  icon?: string;
  color?: string;
  is_archived?: boolean;
  opening_balance_minor?: number;
  opening_balance_reason?: string;
  reason?: string;
}

export interface CreateCategoryInput {
  name: string;
  kind: CategoryKind;
  parent_id?: string | null;
  icon?: string;
  color?: string;
}

export interface UpdateCategoryInput {
  name?: string;
  kind?: CategoryKind;
  parent_id?: string | null;
  icon?: string;
  color?: string;
  is_archived?: boolean;
  reason?: string;
}

export interface CreateTransactionInput {
  occurred_at?: string;
  local_date: string;
  type: TransactionType;
  status: TransactionStatus;
  is_expected?: boolean;
  is_refund?: boolean;
  adjustment_direction?: "credit" | "debit" | null;
  account_id: string;
  destination_account_id?: string | null;
  amount_minor: number;
  currency?: CurrencyCode;
  category_id?: string | null;
  merchant?: string | null;
  description?: string;
  notes?: string;
  input_source?: InputSource;
  ai_confidence?: number | null;
  ai_field_confidence?: Record<string, number> | null;
  receipt_id?: string | null;
  external_id?: string | null;
  idempotency_key?: string | null;
  source_system?: string | null;
  source_external_id?: string | null;
  migration_batch_id?: string | null;
  source_checksum?: string | null;
  tags?: string[];
  splits?: Array<{
    category_id: string | null;
    amount_minor: number;
    description?: string;
  }>;
}

export interface UpdateTransactionInput {
  occurred_at?: string;
  local_date?: string;
  type?: TransactionType;
  status?: TransactionStatus;
  is_expected?: boolean;
  is_refund?: boolean;
  adjustment_direction?: "credit" | "debit" | null;
  account_id?: string;
  destination_account_id?: string | null;
  amount_minor?: number;
  category_id?: string | null;
  merchant?: string | null;
  description?: string;
  notes?: string;
  tags?: string[];
  splits?: Array<{
    category_id: string | null;
    amount_minor: number;
    description?: string;
  }>;
}

export interface ReconciliationReadContext {
  accounts?: Account[] | Promise<Account[]>;
  transactions?: Transaction[] | Promise<Transaction[]>;
  /** Set false on aggregate read routes that only need reconciliation adjustments, never backdated warnings. */
  includeWarnings?: boolean;
}

export interface DashboardReadModelInput {
  monthKey: string;
  periodStartDate: string;
  periodEndDate: string;
  recentLimit?: number;
}

export interface DashboardReadModel {
  balance_ledger_rows: BalanceLedgerRow[];
  period_transactions: Transaction[];
  split_category_refs: SplitCategoryRef[];
  drafts: Transaction[];
  recent_posted: Transaction[];
  transaction_context: Transaction[];
}

export interface ReportsReadModelInput {
  periodStartDate: string;
  periodEndDate: string;
  includeSplitAmounts: boolean;
}

export interface ReportsReadModel {
  balance_ledger_rows: BalanceLedgerRow[];
  split_amount_refs: ReportSplitAmountRef[];
  period_transactions: Transaction[];
  linked_transactions: Transaction[];
}

export type TransactionPageQuery = ParsedTransactionPageQuery;

export interface TransactionPageResult {
  transactions: Transaction[];
  total_count: number;
  draft_count?: number;
  next_cursor: string | null;
  has_more: boolean;
}

export interface CorrectTransactionResult {
  transaction: Transaction;
  deduplicated: boolean;
  no_op: boolean;
  strategy: CorrectionStrategy | "idempotent_replay";
  changed_fields: EditableTransactionField[];
}

export interface LedgerRepository {
  readonly mode: "local" | "supabase";

  // Auth / Profiles (Local adapter supports email/password store; Supabase uses Supabase Auth)
  authenticateUser?(
    email: string,
    password: string
  ): Promise<{ id: string; email: string } | null>;
  registerUser?(
    email: string,
    password: string,
    displayName: string
  ): Promise<{ id: string; email: string }>;
  updateUserPassword?(userId: string, newPassword: string): Promise<boolean>;
  ensureDefaultUserData(ownerId: string, email: string, displayName?: string): Promise<void>;

  getProfile(ownerId: string): Promise<Profile | null>;
  updateProfile(
    ownerId: string,
    patch: Partial<
      Pick<
        Profile,
        | "display_name"
        | "default_currency"
        | "timezone"
        | "monthly_cycle_type"
        | "payday_day"
        | "monthly_savings_target_minor"
      >
    >
  ): Promise<Profile>;

  // Accounts
  listAccounts(ownerId: string, includeArchived?: boolean): Promise<Account[]>;
  getAccount(ownerId: string, accountId: string): Promise<Account | null>;
  getAccountUsageCount(ownerId: string, accountId: string): Promise<number>;
  createAccount(ownerId: string, input: CreateAccountInput, actor?: string): Promise<Account>;
  updateAccount(
    ownerId: string,
    accountId: string,
    input: UpdateAccountInput,
    actor?: string
  ): Promise<Account | null>;
  deleteAccount(ownerId: string, accountId: string, actor?: string): Promise<boolean>;

  // Categories
  listCategories(ownerId: string, includeArchived?: boolean): Promise<Category[]>;
  getCategory(ownerId: string, categoryId: string): Promise<Category | null>;
  getCategoryUsageCount(ownerId: string, categoryId: string): Promise<number>;
  createCategory(ownerId: string, input: CreateCategoryInput, actor?: string): Promise<Category>;
  updateCategory(
    ownerId: string,
    categoryId: string,
    input: UpdateCategoryInput,
    actor?: string
  ): Promise<Category | null>;
  deleteCategory(ownerId: string, categoryId: string, actor?: string): Promise<boolean>;

  // Transactions
  listTransactions(ownerId: string): Promise<Transaction[]>;
  listTransactionsPage(
    ownerId: string,
    query: TransactionPageQuery
  ): Promise<TransactionPageResult>;
  getDashboardReadModel(
    ownerId: string,
    input: DashboardReadModelInput
  ): Promise<DashboardReadModel>;
  getReportsReadModel(
    ownerId: string,
    input: ReportsReadModelInput
  ): Promise<ReportsReadModel>;
  getTransaction(ownerId: string, txId: string): Promise<Transaction | null>;
  findTransactionByIdempotency(
    ownerId: string,
    idempotencyKey: string
  ): Promise<Transaction | null>;
  findTransactionByProvenance(
    ownerId: string,
    sourceSystem: string,
    sourceExternalId: string
  ): Promise<Transaction | null>;
  createTransaction(
    ownerId: string,
    input: CreateTransactionInput,
    actor?: string
  ): Promise<{ transaction: Transaction; deduplicated: boolean }>;
  updateTransaction(
    ownerId: string,
    txId: string,
    input: UpdateTransactionInput,
    actor?: string
  ): Promise<Transaction | null>;
  postDraft(
    ownerId: string,
    txId: string,
    actor?: string
  ): Promise<Transaction | null>;
  postDraftIfPending(
    ownerId: string,
    txId: string,
    actor?: string
  ): Promise<{ transaction: Transaction; already_posted: boolean } | null>;
  voidTransaction(
    ownerId: string,
    txId: string,
    reason: string,
    actor?: string
  ): Promise<{ original: Transaction; reversal: Transaction }>;
  correctTransaction(
    ownerId: string,
    txId: string,
    input: CorrectTransactionInput,
    actor?: string
  ): Promise<CorrectTransactionResult>;
  softDeleteTransaction(ownerId: string, txId: string, actor?: string): Promise<boolean>;

  // Budgets & Savings Goals & Recurring
  listBudgets(ownerId: string, monthKey?: string): Promise<Budget[]>;
  getBudget(ownerId: string, budgetId: string): Promise<Budget | null>;
  upsertBudget(
    ownerId: string,
    input: { category_id: string; month_key: string; amount_minor: number }
  ): Promise<Budget>;
  updateBudget(ownerId: string, budgetId: string, amountMinor: number): Promise<Budget | null>;
  deleteBudget(ownerId: string, budgetId: string): Promise<boolean>;
  listSavingsGoals(ownerId: string, includeArchived?: boolean): Promise<SavingsGoal[]>;
  getSavingsGoal(ownerId: string, goalId: string): Promise<SavingsGoal | null>;
  createSavingsGoal(
    ownerId: string,
    input: {
      name: string;
      target_amount_minor: number;
      current_saved_minor?: number;
      linked_account_id?: string | null;
      target_date?: string | null;
      icon?: CanonicalIconId;
      color?: PaletteColor;
    }
  ): Promise<SavingsGoal>;
  updateSavingsGoal(
    ownerId: string,
    goalId: string,
    patch: Partial<
      Pick<
        SavingsGoal,
        | "name"
        | "target_amount_minor"
        | "current_saved_minor"
        | "linked_account_id"
        | "target_date"
        | "icon"
        | "color"
        | "status"
        | "is_archived"
      >
    > & { status?: SavingsGoalStatus }
  ): Promise<SavingsGoal | null>;
  deleteSavingsGoal(ownerId: string, goalId: string): Promise<boolean>;
  listRecurringRules(ownerId: string): Promise<RecurringRule[]>;

  // Receipts & Storage
  createReceiptUpload(
    ownerId: string,
    params: {
      mime_type: string;
      file_size_bytes: number;
      original_filename: string;
      retention_policy: ReceiptRetentionPolicy;
      bytes: Uint8Array;
      status: ReceiptUpload["status"];
      extracted_payload: ReceiptExtractionPayload | null;
    }
  ): Promise<ReceiptUpload>;
  listReceiptUploads(ownerId: string): Promise<ReceiptWithLink[]>;
  getReceiptUpload(ownerId: string, receiptId: string): Promise<ReceiptUpload | null>;
  getReceiptWithLink(ownerId: string, receiptId: string): Promise<ReceiptWithLink | null>;
  updateReceiptMetadata(
    ownerId: string,
    receiptId: string,
    patch: { original_filename?: string; retention_policy?: ReceiptRetentionPolicy }
  ): Promise<ReceiptUpload | null>;
  createSignedReceiptUrl(
    ownerId: string,
    receiptId: string,
    expiresInSeconds?: number
  ): Promise<{ signed_url: string; expires_in_seconds: number } | null>;
  readReceiptBytes(ownerId: string, receiptId: string): Promise<{ bytes: Uint8Array; mimeType: string } | null>;
  deleteReceiptBinary(ownerId: string, receiptId: string, status?: ReceiptUpload["status"]): Promise<boolean>;
  deleteReceiptSafe(ownerId: string, receiptId: string): Promise<boolean>;

  // AI Extraction Jobs & Import Jobs
  logAiExtractionJob(
    ownerId: string,
    job: Omit<AiExtractionJob, "id" | "owner_id" | "created_at">
  ): Promise<AiExtractionJob>;
  logImportJob(
    ownerId: string,
    job: Omit<ImportJob, "id" | "owner_id" | "created_at">
  ): Promise<ImportJob>;

  // Personal API Tokens (Apple Shortcut)
  listPersonalTokens(ownerId: string): Promise<PersonalApiToken[]>;
  createPersonalToken(
    ownerId: string,
    input: { label: string; token_hash: string; token_prefix: string }
  ): Promise<PersonalApiToken>;
  revokePersonalToken(ownerId: string, tokenId: string): Promise<boolean>;
  verifyPersonalTokenHash(tokenHash: string): Promise<{ token: PersonalApiToken; owner_id: string } | null>;
  touchPersonalToken(tokenId: string): Promise<void>;

  // Rate limiting
  checkAndIncrementRateLimit(bucketKey: string, limit: number, windowSeconds: number): Promise<boolean>;

  // Audit logs
  listAuditLogs(
    ownerId: string,
    limit?: number,
    filters?: { entityType?: string; entityId?: string }
  ): Promise<AuditLog[]>;

  // Account Reconciliations
  listReconciliations(
    ownerId: string,
    accountId?: string,
    context?: ReconciliationReadContext
  ): Promise<AccountReconciliationWithWarning[]>;
  getReconciliation(
    ownerId: string,
    reconciliationId: string
  ): Promise<AccountReconciliation | null>;
  previewReconciliation(
    ownerId: string,
    input: {
      account_id: string;
      cutoff_at: string;
      business_timezone?: string;
      real_balance_minor: number;
    }
  ): Promise<ReconciliationPreview>;
  createReconciliationDraft(
    ownerId: string,
    input: {
      account_id: string;
      cutoff_at: string;
      business_timezone?: string;
      real_balance_minor: number;
      reason_code: Exclude<ReconciliationReasonCode, "reversal">;
      note?: string;
    },
    actor?: string
  ): Promise<AccountReconciliation>;
  postReconciliation(
    ownerId: string,
    reconciliationId: string,
    input: {
      expected_ledger_balance_minor: number;
      expected_real_balance_minor: number;
      expected_version: number;
      expected_fingerprint: string;
    },
    actor?: string
  ): Promise<AccountReconciliation>;
  reverseReconciliation(
    ownerId: string,
    reconciliationId: string,
    reason: string,
    actor?: string
  ): Promise<{ original: AccountReconciliation; reversal: AccountReconciliation }>;

  // Global search (read-only, owner-scoped)
  globalSearch(
    ownerId: string,
    input: { query: string; amountMinor: number | null; limit: number }
  ): Promise<Omit<GlobalSearchResult, "query">>;
}
