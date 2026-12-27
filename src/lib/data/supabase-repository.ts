import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  Account,
  AccountReconciliation,
  AccountReconciliationWithWarning,
  AiExtractionJob,
  AuditLog,
  Budget,
  Category,
  ImportJob,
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
} from "@/domain/types";
import {
  assertValidUuid,
  ConflictError,
  ForbiddenError,
  InternalServerError,
  NotFoundError,
  ReconciliationSchemaNotReadyError,
  ValidationError,
} from "@/domain/errors";
import {
  DEFAULT_BUSINESS_TIMEZONE,
  describeReconciliationEffect,
  detectBackdatedReconciliationWarning,
  getSignConventionNote,
  isLiabilityAccount,
  parseBusinessCutoffToIso,
} from "@/domain/reconciliation";
import { runGlobalSearchInMemory, type GlobalSearchResult } from "@/domain/search";
import {
  assertCanDeleteSavingsGoal,
  assertCanDeleteTransaction,
  assertCanEditTransaction,
  assertCanPostTransaction,
  assertCanVoidTransaction,
  validateSavingsGoalTransition,
} from "@/domain/ledger";
import type {
  CorrectTransactionInput,
  CorrectionStrategy,
  EditableTransactionField,
} from "@/domain/transaction-correction";
import { validateDraftForPosting } from "@/domain/draft-review";
import { isPendingDraftTransaction } from "@/domain/transaction-visibility";
import { assertIntegerMinor } from "@/domain/money";
import { normalizeTransactionProvenance } from "@/domain/provenance";
import { filterTransactions, type BalanceLedgerRow, type SplitCategoryRef } from "@/domain/ledger";
import {
  buildTransactionPageOrFilter,
  compareTransactionsDesc,
  encodeTransactionCursor,
  isAfterTransactionCursor,
} from "./transaction-cursor";
import { localDateToJakartaNoonIso } from "@/domain/dates";
import { MAX_SIGNED_URL_TTL_SECONDS } from "@/lib/security";
import { isReconciliationSchemaMissingError, mapReconciliationError } from "./reconciliation-schema";
import {
  DEFAULT_TARGET_COLOR,
  DEFAULT_TARGET_ICON,
  type CanonicalIconId,
  type PaletteColor,
} from "@/lib/visual-catalog";
import type { ReportSplitAmountRef } from "@/components/reports/report-engine";
import type {
  CorrectTransactionResult,
  CreateAccountInput,
  CreateCategoryInput,
  CreateTransactionInput,
  DashboardReadModel,
  DashboardReadModelInput,
  LedgerRepository,
  ReceiptWithLink,
  ReconciliationReadContext,
  ReportsReadModel,
  ReportsReadModelInput,
  TransactionPageQuery,
  TransactionPageResult,
  UpdateAccountInput,
  UpdateCategoryInput,
  UpdateTransactionInput,
} from "./types";

const BALANCE_LEDGER_SELECT = [
  "id",
  "owner_id",
  "local_date",
  "type",
  "status",
  "is_expected",
  "is_refund",
  "account_id",
  "destination_account_id",
  "amount_minor",
  "currency",
  "adjustment_direction",
  "reverses_transaction_id",
  "category_id",
  "deleted_at",
].join(",");

const SPLIT_CATEGORY_REF_SELECT = "transaction_id,category_id";
const SPLIT_AMOUNT_REF_SELECT = "transaction_id,category_id,amount_minor";

function toSafeInt(val: unknown, label = "bigint"): number {
  const num = Number(val ?? 0);
  if (!Number.isSafeInteger(num)) {
    throw new Error(`${label} exceeds safe integer bounds`);
  }
  return num;
}

/**
 * Production Supabase PostgreSQL + Private Storage adapter.
 * Expects migrations 202612140001..202612140003 to be applied.
 * Audit entries are written exclusively by hardened PostgreSQL triggers.
 * Admin client is only attached inside getServiceRepository().
 */
export class SupabaseLedgerRepository implements LedgerRepository {
  public readonly mode = "supabase" as const;

  constructor(
    private readonly client: SupabaseClient,
    private readonly adminClient?: SupabaseClient
  ) {}

  async ensureDefaultUserData(ownerId: string, email: string, displayName?: string) {
    const { data: existingProfile } = await this.client
      .from("profiles")
      .select("id")
      .eq("id", ownerId)
      .maybeSingle();

    if (!existingProfile) {
      await this.client.from("profiles").insert({
        id: ownerId,
        display_name: displayName || email.split("@")[0] || "Owner",
        default_currency: "IDR",
        timezone: "Asia/Jakarta",
      });
    }

    const { data: cats } = await this.client
      .from("categories")
      .select("id")
      .eq("owner_id", ownerId)
      .limit(1);

    if (!cats || cats.length === 0) {
      await this.client.from("categories").insert([
        { owner_id: ownerId, name: "Salary", kind: "income", color: "#059669", icon: "briefcase" },
        { owner_id: ownerId, name: "Bonus", kind: "income", color: "#10b981", icon: "sparkles" },
        { owner_id: ownerId, name: "Food & Dining", kind: "expense", color: "#ea580c", icon: "utensils" },
        { owner_id: ownerId, name: "Coffee & Drinks", kind: "expense", color: "#92400e", icon: "coffee" },
        { owner_id: ownerId, name: "Transport", kind: "expense", color: "#2563eb", icon: "car" },
        { owner_id: ownerId, name: "Bills & Utilities", kind: "expense", color: "#7c3aed", icon: "zap" },
        { owner_id: ownerId, name: "Shopping", kind: "expense", color: "#db2777", icon: "shopping-bag" },
      ]);
    }
  }

  async getProfile(ownerId: string): Promise<Profile | null> {
    const { data } = await this.client
      .from("profiles")
      .select("*")
      .eq("id", ownerId)
      .maybeSingle();
    if (!data) return null;
    return {
      ...data,
      email: "",
      monthly_savings_target_minor: toSafeInt(
        data.monthly_savings_target_minor,
        "monthly_savings_target_minor"
      ),
    } as Profile;
  }

  async updateProfile(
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
  ): Promise<Profile> {
    const { data, error } = await this.client
      .from("profiles")
      .update(patch)
      .eq("id", ownerId)
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return {
      ...data,
      email: "",
      monthly_savings_target_minor: toSafeInt(
        data.monthly_savings_target_minor,
        "monthly_savings_target_minor"
      ),
    } as Profile;
  }

  async listAccounts(ownerId: string, includeArchived = true): Promise<Account[]> {
    let q = this.client.from("accounts").select("*").eq("owner_id", ownerId);
    if (!includeArchived) q = q.eq("is_archived", false);
    const { data, error } = await q.order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []).map((a) => ({
      ...a,
      opening_balance_minor: toSafeInt(a.opening_balance_minor, "opening_balance_minor"),
    })) as Account[];
  }

  async getAccount(ownerId: string, accountId: string): Promise<Account | null> {
    const { data } = await this.client
      .from("accounts")
      .select("*")
      .eq("owner_id", ownerId)
      .eq("id", accountId)
      .maybeSingle();
    if (!data) return null;
    return {
      ...data,
      opening_balance_minor: toSafeInt(data.opening_balance_minor, "opening_balance_minor"),
    } as Account;
  }

  async createAccount(ownerId: string, input: CreateAccountInput): Promise<Account> {
    const opening = assertIntegerMinor(input.opening_balance_minor ?? 0, "opening_balance_minor");
    const { data, error } = await this.client
      .from("accounts")
      .insert({
        owner_id: ownerId,
        name: input.name.trim(),
        type: input.type,
        currency: input.currency ?? "IDR",
        opening_balance_minor: opening,
        institution: input.institution ?? null,
        icon: input.icon ?? "wallet",
        color: input.color ?? "#0f766e",
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return {
      ...data,
      opening_balance_minor: toSafeInt(data.opening_balance_minor, "opening_balance_minor"),
    } as Account;
  }

  async getAccountUsageCount(ownerId: string, accountId: string): Promise<number> {
    const validAccId = assertValidUuid(accountId, "account_id");
    const [txRes, recRes, goalRes, reconcilRes] = await Promise.all([
      this.client
        .from("transactions")
        .select("id", { count: "exact", head: true })
        .eq("owner_id", ownerId)
        .or(`account_id.eq.${validAccId},destination_account_id.eq.${validAccId}`),
      this.client
        .from("recurring_rules")
        .select("id", { count: "exact", head: true })
        .eq("owner_id", ownerId)
        .or(`account_id.eq.${validAccId},destination_account_id.eq.${validAccId}`),
      this.client
        .from("savings_goals")
        .select("id", { count: "exact", head: true })
        .eq("owner_id", ownerId)
        .eq("linked_account_id", validAccId),
      this.client
        .from("account_reconciliations")
        .select("id", { count: "exact", head: true })
        .eq("owner_id", ownerId)
        .eq("account_id", validAccId),
    ]);
    if (txRes.error || recRes.error || goalRes.error) {
      throw new InternalServerError("Gagal memeriksa pemakaian akun.", "account_usage_error");
    }
    let reconcilCount = 0;
    if (reconcilRes.error) {
      if (!isReconciliationSchemaMissingError(reconcilRes.error)) {
        throw new InternalServerError("Gagal memeriksa riwayat rekonsiliasi akun.", "account_usage_error");
      }
    } else {
      reconcilCount = reconcilRes.count ?? 0;
    }
    return (txRes.count ?? 0) + (recRes.count ?? 0) + (goalRes.count ?? 0) + reconcilCount;
  }

  async updateAccount(
    ownerId: string,
    accountId: string,
    input: UpdateAccountInput
  ): Promise<Account | null> {
    const prev = await this.getAccount(ownerId, accountId);
    if (!prev) return null;

    if (input.is_archived === true && !prev.is_archived) {
      const { count } = await this.client
        .from("accounts")
        .select("id", { count: "exact", head: true })
        .eq("owner_id", ownerId)
        .eq("is_archived", false)
        .neq("id", accountId);
      if ((count ?? 0) === 0) {
        throw new ConflictError(
          "Tidak dapat mengarsipkan akun aktif terakhir tanpa akun pengganti.",
          "last_active_account"
        );
      }
    }

    if (
      input.opening_balance_minor !== undefined &&
      input.opening_balance_minor !== prev.opening_balance_minor
    ) {
      const nextOpening = assertIntegerMinor(input.opening_balance_minor, "opening_balance_minor");
      const reason = (input.opening_balance_reason ?? input.reason ?? "").trim();
      if (!reason) {
        throw new ValidationError(
          "Perubahan saldo awal wajib menyertakan alasan eksplisit.",
          "opening_balance_reason_required"
        );
      }
      const { error: adjErr } = await this.client.rpc("adjust_account_opening_balance", {
        p_account_id: accountId,
        p_new_opening_balance_minor: nextOpening,
        p_reason: reason,
      });
      if (adjErr) throw new Error(adjErr.message);
    }

    const patch: Record<string, unknown> = {};
    if (input.name !== undefined) patch.name = input.name.trim();
    if (input.type !== undefined) patch.type = input.type;
    if (input.institution !== undefined) patch.institution = input.institution;
    if (input.icon !== undefined) patch.icon = input.icon;
    if (input.color !== undefined) patch.color = input.color;
    if (input.is_archived !== undefined) patch.is_archived = input.is_archived;

    if (Object.keys(patch).length === 0) {
      return this.getAccount(ownerId, accountId);
    }

    const { data, error } = await this.client
      .from("accounts")
      .update(patch)
      .eq("owner_id", ownerId)
      .eq("id", accountId)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    return {
      ...data,
      opening_balance_minor: toSafeInt(data.opening_balance_minor, "opening_balance_minor"),
    } as Account;
  }

  async deleteAccount(ownerId: string, accountId: string): Promise<boolean> {
    const prev = await this.getAccount(ownerId, accountId);
    if (!prev) return false;

    const usage = await this.getAccountUsageCount(ownerId, accountId);
    if (usage > 0) {
      throw new ConflictError(
        "Akun yang pernah direferensikan transaksi/aturan/target tidak dapat dihapus permanen. Gunakan arsip.",
        "account_in_use"
      );
    }

    if (!prev.is_archived) {
      const { count } = await this.client
        .from("accounts")
        .select("id", { count: "exact", head: true })
        .eq("owner_id", ownerId)
        .eq("is_archived", false)
        .neq("id", accountId);
      if ((count ?? 0) === 0) {
        throw new ConflictError(
          "Tidak dapat menghapus akun aktif terakhir.",
          "last_active_account"
        );
      }
    }

    const { error } = await this.client
      .from("accounts")
      .delete()
      .eq("owner_id", ownerId)
      .eq("id", accountId);
    if (error) {
      if (error.code === "23503") {
        throw new ConflictError(
          "Akun yang memiliki riwayat transaksi, aturan, target, atau rekonsiliasi tidak dapat dihapus permanen. Gunakan arsip.",
          "account_in_use"
        );
      }
      throw new InternalServerError("Gagal menghapus akun.", "account_delete_error");
    }
    return true;
  }

  async listCategories(ownerId: string, includeArchived = true): Promise<Category[]> {
    let q = this.client.from("categories").select("*").eq("owner_id", ownerId);
    if (!includeArchived) q = q.eq("is_archived", false);
    const { data, error } = await q.order("name", { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []) as Category[];
  }

  async getCategory(ownerId: string, categoryId: string): Promise<Category | null> {
    const { data } = await this.client
      .from("categories")
      .select("*")
      .eq("owner_id", ownerId)
      .eq("id", categoryId)
      .maybeSingle();
    return (data as Category) ?? null;
  }

  async getCategoryUsageCount(ownerId: string, categoryId: string): Promise<number> {
    const validCatId = assertValidUuid(categoryId, "category_id");
    const [txRes, splitRes, budgetRes, recRes, childRes] = await Promise.all([
      this.client
        .from("transactions")
        .select("id", { count: "exact", head: true })
        .eq("owner_id", ownerId)
        .eq("category_id", validCatId),
      this.client
        .from("transaction_splits")
        .select("id", { count: "exact", head: true })
        .eq("owner_id", ownerId)
        .eq("category_id", validCatId),
      this.client
        .from("budgets")
        .select("id", { count: "exact", head: true })
        .eq("owner_id", ownerId)
        .eq("category_id", validCatId),
      this.client
        .from("recurring_rules")
        .select("id", { count: "exact", head: true })
        .eq("owner_id", ownerId)
        .eq("category_id", validCatId),
      this.client
        .from("categories")
        .select("id", { count: "exact", head: true })
        .eq("owner_id", ownerId)
        .eq("parent_id", validCatId),
    ]);
    if (txRes.error || splitRes.error || budgetRes.error || recRes.error || childRes.error) {
      throw new Error(
        txRes.error?.message ||
          splitRes.error?.message ||
          budgetRes.error?.message ||
          recRes.error?.message ||
          childRes.error?.message ||
          "Category usage query failed"
      );
    }
    return (
      (txRes.count ?? 0) +
      (splitRes.count ?? 0) +
      (budgetRes.count ?? 0) +
      (recRes.count ?? 0) +
      (childRes.count ?? 0)
    );
  }

  async createCategory(ownerId: string, input: CreateCategoryInput): Promise<Category> {
    if (input.parent_id) {
      const parentCat = await this.getCategory(ownerId, input.parent_id);
      if (!parentCat) {
        throw new ValidationError("Parent category not found");
      }
    }
    const { data, error } = await this.client
      .from("categories")
      .insert({
        owner_id: ownerId,
        name: input.name.trim(),
        kind: input.kind,
        parent_id: input.parent_id ?? null,
        icon: input.icon ?? "tag",
        color: input.color ?? "primary",
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return data as Category;
  }

  async updateCategory(
    ownerId: string,
    categoryId: string,
    input: UpdateCategoryInput
  ): Promise<Category | null> {
    const prev = await this.getCategory(ownerId, categoryId);
    if (!prev) return null;

    if (input.parent_id === categoryId) {
      throw new ValidationError("Kategori tidak dapat menjadi parent dirinya sendiri.");
    }
    if (input.parent_id) {
      const parentCat = await this.getCategory(ownerId, input.parent_id);
      if (!parentCat) {
        throw new ValidationError("Kategori induk tidak ditemukan.");
      }
    }
    if (input.kind && input.kind !== prev.kind) {
      const usage = await this.getCategoryUsageCount(ownerId, categoryId);
      if (usage > 0) {
        throw new ConflictError(
          "Jenis kategori yang sudah dipakai transaksi/budget tidak dapat diubah karena dapat merusak histori.",
          "category_kind_locked"
        );
      }
    }

    const patch: Record<string, unknown> = {};
    if (input.name !== undefined) patch.name = input.name.trim();
    if (input.kind !== undefined) patch.kind = input.kind;
    if (input.parent_id !== undefined) patch.parent_id = input.parent_id;
    if (input.icon !== undefined) patch.icon = input.icon;
    if (input.color !== undefined) patch.color = input.color;
    if (input.is_archived !== undefined) patch.is_archived = input.is_archived;

    if (Object.keys(patch).length === 0) return prev;

    const { data, error } = await this.client
      .from("categories")
      .update(patch)
      .eq("owner_id", ownerId)
      .eq("id", categoryId)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return (data as Category) ?? null;
  }

  async deleteCategory(ownerId: string, categoryId: string): Promise<boolean> {
    const prev = await this.getCategory(ownerId, categoryId);
    if (!prev) return false;

    const usage = await this.getCategoryUsageCount(ownerId, categoryId);
    if (usage > 0) {
      throw new ConflictError(
        "Kategori yang sudah direferensikan tidak dapat dihapus permanen. Gunakan arsip.",
        "category_in_use"
      );
    }

    const { error } = await this.client
      .from("categories")
      .delete()
      .eq("owner_id", ownerId)
      .eq("id", categoryId);
    if (error) {
      throw new ConflictError(error.message, "category_delete_blocked");
    }
    return true;
  }

  private mapTx(row: Record<string, unknown>): Transaction {
    const { search_vector: _ignoredSearchVector, ...rest } = row;
    void _ignoredSearchVector;
    const rawSplits = Array.isArray(rest.splits) ? rest.splits : [];
    return {
      ...(rest as unknown as Transaction),
      amount_minor: toSafeInt(row.amount_minor, "amount_minor"),
      ai_confidence:
        row.ai_confidence !== null && row.ai_confidence !== undefined
          ? Number(row.ai_confidence)
          : null,
      voided_at: (row.voided_at as string | null | undefined) ?? null,
      voided_by: (row.voided_by as string | null | undefined) ?? null,
      void_reason: (row.void_reason as string | null | undefined) ?? null,
      reversal_transaction_id: (row.reversal_transaction_id as string | null | undefined) ?? null,
      reverses_transaction_id: (row.reverses_transaction_id as string | null | undefined) ?? null,
      edited_at: (row.edited_at as string | null | undefined) ?? null,
      edited_by: (row.edited_by as string | null | undefined) ?? null,
      edit_count:
        row.edit_count !== null && row.edit_count !== undefined
          ? Number(row.edit_count)
          : 0,
      last_correction_key: (row.last_correction_key as string | null | undefined) ?? null,
      source_system: (row.source_system as string | null | undefined) ?? null,
      source_external_id: (row.source_external_id as string | null | undefined) ?? null,
      migration_batch_id: (row.migration_batch_id as string | null | undefined) ?? null,
      source_checksum: (row.source_checksum as string | null | undefined) ?? null,
      tags: Array.isArray(row.tags) ? (row.tags as string[]) : [],
      splits: rawSplits.map((s) => ({
        ...(s as Record<string, unknown>),
        amount_minor: toSafeInt((s as Record<string, unknown>).amount_minor, "split.amount_minor"),
      })) as Transaction["splits"],
    };
  }

  private mapBalanceLedgerRow(row: Record<string, unknown>): BalanceLedgerRow {
    return {
      id: String(row.id),
      owner_id: String(row.owner_id),
      local_date: String(row.local_date),
      type: row.type as BalanceLedgerRow["type"],
      status: row.status as BalanceLedgerRow["status"],
      is_expected: Boolean(row.is_expected),
      is_refund: Boolean(row.is_refund),
      account_id: String(row.account_id),
      destination_account_id: (row.destination_account_id as string | null | undefined) ?? null,
      amount_minor: toSafeInt(row.amount_minor, "amount_minor"),
      currency: row.currency as BalanceLedgerRow["currency"],
      adjustment_direction:
        (row.adjustment_direction as BalanceLedgerRow["adjustment_direction"]) ?? null,
      reverses_transaction_id:
        (row.reverses_transaction_id as string | null | undefined) ?? null,
      category_id: (row.category_id as string | null | undefined) ?? null,
      deleted_at: (row.deleted_at as string | null | undefined) ?? null,
    };
  }

  private async fetchAllBalanceLedgerRows(ownerId: string): Promise<BalanceLedgerRow[]> {
    const pageSize = 1000;
    let from = 0;
    const all: BalanceLedgerRow[] = [];

    while (true) {
      const { data, error } = await this.client
        .from("transactions")
        .select(BALANCE_LEDGER_SELECT)
        .eq("owner_id", ownerId)
        .is("deleted_at", null)
        .order("local_date", { ascending: false })
        .order("id", { ascending: true })
        .range(from, from + pageSize - 1);

      if (error) throw new Error(error.message);
      const batch = ((data ?? []) as unknown as Array<Record<string, unknown>>).map((r) =>
        this.mapBalanceLedgerRow(r)
      );
      all.push(...batch);
      if (batch.length < pageSize) break;
      from += pageSize;
    }

    return all;
  }

  private async fetchAllSplitCategoryRefs(ownerId: string): Promise<SplitCategoryRef[]> {
    const pageSize = 1000;
    let from = 0;
    const all: SplitCategoryRef[] = [];

    while (true) {
      const { data, error } = await this.client
        .from("transaction_splits")
        .select(SPLIT_CATEGORY_REF_SELECT)
        .eq("owner_id", ownerId)
        .order("id", { ascending: true })
        .range(from, from + pageSize - 1);

      if (error) throw new Error(error.message);
      const batch = ((data ?? []) as unknown as Array<Record<string, unknown>>).map((r) => ({
        transaction_id: String(r.transaction_id),
        category_id: (r.category_id as string | null | undefined) ?? null,
      }));
      all.push(...batch);
      if (batch.length < pageSize) break;
      from += pageSize;
    }

    return all;
  }

  private async fetchAllSplitAmountRefs(ownerId: string): Promise<ReportSplitAmountRef[]> {
    const pageSize = 1000;
    let from = 0;
    const all: ReportSplitAmountRef[] = [];

    while (true) {
      const { data, error } = await this.client
        .from("transaction_splits")
        .select(SPLIT_AMOUNT_REF_SELECT)
        .eq("owner_id", ownerId)
        .order("id", { ascending: true })
        .range(from, from + pageSize - 1);

      if (error) throw new Error(error.message);
      const batch = ((data ?? []) as unknown as Array<Record<string, unknown>>).map((r) => ({
        transaction_id: String(r.transaction_id),
        category_id: (r.category_id as string | null | undefined) ?? null,
        amount_minor: toSafeInt(r.amount_minor, "split.amount_minor"),
      }));
      all.push(...batch);
      if (batch.length < pageSize) break;
      from += pageSize;
    }

    return all;
  }

  async getReportsReadModel(
    ownerId: string,
    input: ReportsReadModelInput
  ): Promise<ReportsReadModel> {
    const [balanceLedgerRows, periodTransactions, splitAmountRefs] = await Promise.all([
      this.fetchAllBalanceLedgerRows(ownerId),
      this.fetchPeriodTransactions(ownerId, input.periodStartDate, input.periodEndDate),
      input.includeSplitAmounts
        ? this.fetchAllSplitAmountRefs(ownerId)
        : Promise.resolve([] as ReportSplitAmountRef[]),
    ]);

    const periodIds = new Set(periodTransactions.map((tx) => tx.id));
    const missingLinkedIds = new Set<string>();
    for (const tx of periodTransactions) {
      for (const linkedId of [tx.reverses_transaction_id, tx.reversal_transaction_id]) {
        if (linkedId && !periodIds.has(linkedId)) {
          missingLinkedIds.add(linkedId);
        }
      }
    }

    const linkedTransactions =
      missingLinkedIds.size > 0
        ? await this.fetchTransactionsByIds(ownerId, Array.from(missingLinkedIds))
        : [];

    return {
      balance_ledger_rows: balanceLedgerRows,
      split_amount_refs: splitAmountRefs,
      period_transactions: periodTransactions,
      linked_transactions: linkedTransactions,
    };
  }

  private async fetchPeriodTransactions(
    ownerId: string,
    startDate: string,
    endDate: string
  ): Promise<Transaction[]> {
    const pageSize = 1000;
    let from = 0;
    const all: Transaction[] = [];

    while (true) {
      const { data, error } = await this.client
        .from("transactions")
        .select("*, splits:transaction_splits(*)")
        .eq("owner_id", ownerId)
        .is("deleted_at", null)
        .gte("local_date", startDate)
        .lte("local_date", endDate)
        .order("local_date", { ascending: false })
        .order("occurred_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, from + pageSize - 1);

      if (error) throw new Error(error.message);
      const batch = (data ?? []).map((r) => this.mapTx(r));
      all.push(...batch);
      if (batch.length < pageSize) break;
      from += pageSize;
    }

    return all;
  }

  private async fetchDraftTransactions(ownerId: string): Promise<Transaction[]> {
    const pageSize = 1000;
    let from = 0;
    const all: Transaction[] = [];

    while (true) {
      const { data, error } = await this.client
        .from("transactions")
        .select("*, splits:transaction_splits(*)")
        .eq("owner_id", ownerId)
        .eq("status", "draft")
        .is("deleted_at", null)
        .order("local_date", { ascending: false })
        .order("occurred_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, from + pageSize - 1);

      if (error) throw new Error(error.message);
      const batch = (data ?? []).map((r) => this.mapTx(r));
      all.push(...batch);
      if (batch.length < pageSize) break;
      from += pageSize;
    }

    return all;
  }

  private async fetchRecentPostedTransactions(
    ownerId: string,
    limit: number
  ): Promise<Transaction[]> {
    const safeLimit = Math.max(0, Math.min(limit, 12));
    if (safeLimit === 0) return [];
    const { data, error } = await this.client
      .from("transactions")
      .select("*, splits:transaction_splits(*)")
      .eq("owner_id", ownerId)
      .eq("status", "posted")
      .is("deleted_at", null)
      .is("voided_at", null)
      .is("reverses_transaction_id", null)
      .order("local_date", { ascending: false })
      .order("occurred_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(safeLimit);

    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => this.mapTx(r));
  }

  private async fetchTransactionsByIds(
    ownerId: string,
    ids: string[]
  ): Promise<Transaction[]> {
    const unique = Array.from(new Set(ids.filter(Boolean)));
    if (unique.length === 0) return [];
    const chunkSize = 200;
    const all: Transaction[] = [];

    for (let i = 0; i < unique.length; i += chunkSize) {
      const chunk = unique.slice(i, i + chunkSize);
      const { data, error } = await this.client
        .from("transactions")
        .select("*, splits:transaction_splits(*)")
        .eq("owner_id", ownerId)
        .is("deleted_at", null)
        .in("id", chunk);

      if (error) throw new Error(error.message);
      all.push(...(data ?? []).map((r) => this.mapTx(r)));
    }

    return all;
  }

  async getDashboardReadModel(
    ownerId: string,
    input: DashboardReadModelInput
  ): Promise<DashboardReadModel> {
    const recentLimit = input.recentLimit ?? 12;
    const [
      balanceLedgerRows,
      periodTransactions,
      splitCategoryRefs,
      drafts,
      recentPosted,
    ] = await Promise.all([
      this.fetchAllBalanceLedgerRows(ownerId),
      this.fetchPeriodTransactions(ownerId, input.periodStartDate, input.periodEndDate),
      this.fetchAllSplitCategoryRefs(ownerId),
      this.fetchDraftTransactions(ownerId),
      this.fetchRecentPostedTransactions(ownerId, recentLimit),
    ]);

    const contextMap = new Map<string, Transaction>();
    for (const tx of drafts) contextMap.set(tx.id, tx);
    for (const tx of recentPosted) contextMap.set(tx.id, tx);

    const periodById = new Map<string, Transaction>();
    for (const tx of periodTransactions) periodById.set(tx.id, tx);

    const missingLinkedIds = new Set<string>();
    for (const tx of contextMap.values()) {
      for (const linkedId of [tx.reverses_transaction_id, tx.reversal_transaction_id]) {
        if (!linkedId || contextMap.has(linkedId)) continue;
        const fromPeriod = periodById.get(linkedId);
        if (fromPeriod) {
          contextMap.set(fromPeriod.id, fromPeriod);
        } else {
          missingLinkedIds.add(linkedId);
        }
      }
    }

    if (missingLinkedIds.size > 0) {
      const linkedRows = await this.fetchTransactionsByIds(
        ownerId,
        Array.from(missingLinkedIds)
      );
      for (const tx of linkedRows) {
        contextMap.set(tx.id, tx);
      }
    }

    return {
      balance_ledger_rows: balanceLedgerRows,
      period_transactions: periodTransactions,
      split_category_refs: splitCategoryRefs,
      drafts,
      recent_posted: recentPosted,
      transaction_context: Array.from(contextMap.values()),
    };
  }

  async listTransactions(ownerId: string): Promise<Transaction[]> {
    const pageSize = 1000;
    let from = 0;
    const all: Transaction[] = [];

    while (true) {
      const { data, error } = await this.client
        .from("transactions")
        .select("*, splits:transaction_splits(*)")
        .eq("owner_id", ownerId)
        .is("deleted_at", null)
        .order("local_date", { ascending: false })
        .order("occurred_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, from + pageSize - 1);

      if (error) throw new Error(error.message);
      const batch = (data ?? []).map((r) => this.mapTx(r));
      all.push(...batch);
      if (batch.length < pageSize) break;
      from += pageSize;
    }

    return all;
  }

  async listTransactionsPage(
    ownerId: string,
    query: TransactionPageQuery
  ): Promise<TransactionPageResult> {
    const requiresExactFallback = Boolean(query.categoryId || query.tag || query.search);
    if (requiresExactFallback) {
      // Explicit exact compatibility fallback for split-category union, tags, or free-text search.
      // Preserves exact canonical filterTransactions() semantics and deterministic cursor ordering.
      const all = await this.listTransactions(ownerId);
      const draftCount = all.filter(
        (t) =>
          isPendingDraftTransaction(t) &&
          (!query.currency ? true : t.currency === query.currency)
      ).length;
      const filtered = filterTransactions(all, {
        startDate: query.startDate,
        endDate: query.endDate,
        accountId: query.accountId,
        categoryId: query.categoryId,
        type: query.type,
        status: query.status,
        view: query.view,
        tag: query.tag,
        search: query.search,
      })
        .filter((tx) => (!query.currency ? true : tx.currency === query.currency))
        .sort(compareTransactionsDesc);

      const afterCursor = query.cursor
        ? filtered.filter((tx) => isAfterTransactionCursor(tx, query.cursor!))
        : filtered;
      const slice = afterCursor.slice(0, query.limit + 1);
      const hasMore = slice.length > query.limit;
      const pageRows = hasMore ? slice.slice(0, query.limit) : slice;
      const last = pageRows[pageRows.length - 1];
      return {
        transactions: pageRows,
        total_count: filtered.length,
        draft_count: draftCount,
        has_more: hasMore,
        next_cursor:
          hasMore && last
            ? encodeTransactionCursor({
                local_date: last.local_date,
                occurred_at: last.occurred_at,
                id: last.id,
              })
            : null,
      };
    }

    const orFilterBase = (includeCursor: boolean) =>
      buildTransactionPageOrFilter({
        cursor: includeCursor ? query.cursor : null,
        accountId: query.accountId,
        view: query.view,
      });

    let countQuery = this.client
      .from("transactions")
      .select("id", { count: "exact", head: true })
      .eq("owner_id", ownerId)
      .is("deleted_at", null);
    let dataQuery = this.client
      .from("transactions")
      .select("*, splits:transaction_splits(*)")
      .eq("owner_id", ownerId)
      .is("deleted_at", null);

    if (query.view === "active") {
      countQuery = countQuery
        .eq("status", "posted")
        .is("voided_at", null)
        .is("reverses_transaction_id", null);
      dataQuery = dataQuery
        .eq("status", "posted")
        .is("voided_at", null)
        .is("reverses_transaction_id", null);
    } else if (query.view === "drafts") {
      countQuery = countQuery
        .eq("status", "draft")
        .is("voided_at", null)
        .is("reverses_transaction_id", null);
      dataQuery = dataQuery
        .eq("status", "draft")
        .is("voided_at", null)
        .is("reverses_transaction_id", null);
    }

    let draftCountQuery = this.client
      .from("transactions")
      .select("id", { count: "exact", head: true })
      .eq("owner_id", ownerId)
      .eq("status", "draft")
      .is("deleted_at", null)
      .is("voided_at", null)
      .is("reverses_transaction_id", null);
    if (query.currency) {
      draftCountQuery = draftCountQuery.eq("currency", query.currency);
    }

    if (query.currency) {
      countQuery = countQuery.eq("currency", query.currency);
      dataQuery = dataQuery.eq("currency", query.currency);
    }
    if (query.startDate) {
      countQuery = countQuery.gte("local_date", query.startDate);
      dataQuery = dataQuery.gte("local_date", query.startDate);
    }
    if (query.endDate) {
      countQuery = countQuery.lte("local_date", query.endDate);
      dataQuery = dataQuery.lte("local_date", query.endDate);
    }
    if (query.type) {
      countQuery = countQuery.eq("type", query.type);
      dataQuery = dataQuery.eq("type", query.type);
    }
    if (query.status === "voided") {
      countQuery = countQuery.not("voided_at", "is", null);
      dataQuery = dataQuery.not("voided_at", "is", null);
    } else if (query.status) {
      countQuery = countQuery.eq("status", query.status);
      dataQuery = dataQuery.eq("status", query.status);
    }
    const countOrExpr = orFilterBase(false);
    if (countOrExpr) countQuery = countQuery.or(countOrExpr);
    const dataOrExpr = orFilterBase(true);
    if (dataOrExpr) dataQuery = dataQuery.or(dataOrExpr);

    const orderedDataQuery = dataQuery
      .order("local_date", { ascending: false })
      .order("occurred_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(query.limit + 1);

    const [countRes, dataRes, draftCountRes] = await Promise.all([
      countQuery,
      orderedDataQuery,
      draftCountQuery,
    ]);
    if (countRes.error) throw new Error(countRes.error.message);
    if (dataRes.error) throw new Error(dataRes.error.message);
    if (draftCountRes.error) throw new Error(draftCountRes.error.message);

    if (countRes.count === null) {
      throw new Error("gagal menghitung total transaksi");
    }
    const rows = (dataRes.data ?? []).map((r) => this.mapTx(r));
    const hasMore = rows.length > query.limit;
    const pageRows = hasMore ? rows.slice(0, query.limit) : rows;
    const last = pageRows[pageRows.length - 1];
    return {
      transactions: pageRows,
      total_count: countRes.count,
      draft_count: draftCountRes.count ?? 0,
      has_more: hasMore,
      next_cursor:
        hasMore && last
          ? encodeTransactionCursor({
              local_date: last.local_date,
              occurred_at: last.occurred_at,
              id: last.id,
            })
          : null,
    };
  }

  async getTransaction(ownerId: string, txId: string): Promise<Transaction | null> {
    const { data } = await this.client
      .from("transactions")
      .select("*, splits:transaction_splits(*)")
      .eq("owner_id", ownerId)
      .eq("id", txId)
      .is("deleted_at", null)
      .maybeSingle();
    return data ? this.mapTx(data) : null;
  }

  async findTransactionByIdempotency(
    ownerId: string,
    idempotencyKey: string
  ): Promise<Transaction | null> {
    const { data } = await this.client
      .from("transactions")
      .select("*, splits:transaction_splits(*)")
      .eq("owner_id", ownerId)
      .eq("idempotency_key", idempotencyKey)
      .is("deleted_at", null)
      .maybeSingle();
    return data ? this.mapTx(data) : null;
  }

  async findTransactionByProvenance(
    ownerId: string,
    sourceSystem: string,
    sourceExternalId: string
  ): Promise<Transaction | null> {
    const sys = sourceSystem.trim();
    const ext = sourceExternalId.trim();
    if (!sys || !ext) return null;
    const { data } = await this.client
      .from("transactions")
      .select("*, splits:transaction_splits(*)")
      .eq("owner_id", ownerId)
      .eq("source_system", sys)
      .eq("source_external_id", ext)
      .is("deleted_at", null)
      .maybeSingle();
    return data ? this.mapTx(data) : null;
  }

  async createTransaction(
    ownerId: string,
    input: CreateTransactionInput
  ): Promise<{ transaction: Transaction; deduplicated: boolean }> {
    const amountMinor = assertIntegerMinor(input.amount_minor, "amount_minor");
    const provenance = normalizeTransactionProvenance(input);
    if (
      input.type === "adjustment" &&
      !(input.description || "").trim() &&
      !(input.notes || "").trim()
    ) {
      throw new Error("Adjustment transaction requires an explicit reason.");
    }

    const payload = {
      owner_id: ownerId,
      occurred_at: input.occurred_at ?? localDateToJakartaNoonIso(input.local_date),
      local_date: input.local_date,
      type: input.type,
      status: input.status,
      is_expected: Boolean(input.is_expected),
      is_refund: Boolean(input.is_refund),
      adjustment_direction:
        input.type === "adjustment" ? input.adjustment_direction ?? "credit" : null,
      account_id: input.account_id,
      destination_account_id:
        input.type === "transfer" ? input.destination_account_id ?? null : null,
      amount_minor: amountMinor,
      currency: input.currency ?? "IDR",
      category_id: input.type === "transfer" ? null : input.category_id ?? null,
      merchant: input.merchant ?? null,
      description: input.description ?? "",
      notes: input.notes ?? "",
      input_source: input.input_source ?? "manual",
      ai_confidence: input.ai_confidence ?? null,
      ai_field_confidence: input.ai_field_confidence ?? null,
      receipt_id: input.receipt_id ?? null,
      external_id: input.external_id ?? null,
      idempotency_key: input.idempotency_key ?? null,
      source_system: provenance.source_system,
      source_external_id: provenance.source_external_id,
      migration_batch_id: provenance.migration_batch_id,
      source_checksum: provenance.source_checksum,
    };

    const { data: rpcRes, error } = await this.client.rpc("create_transaction_atomic", {
      p_payload: payload,
      p_splits: input.splits ?? [],
    });

    if (error) {
      if (error.message.includes("PROVENANCE_WRITE_FORBIDDEN")) {
        throw new ForbiddenError(
          "Metadata provenance impor hanya dapat ditulis melalui jalur migrasi server.",
          "provenance_write_forbidden"
        );
      }
      if (error.message.includes("PROVENANCE_CHECKSUM_MISMATCH")) {
        throw new ConflictError(
          "Transaksi impor untuk sumber ini sudah ada dengan checksum berbeda.",
          "provenance_checksum_mismatch"
        );
      }
      if (
        error.message.includes("PROVENANCE_PAIR_REQUIRED") ||
        error.message.includes("PROVENANCE_REQUIRED") ||
        error.message.includes("PROVENANCE_CHECKSUM_REQUIRED") ||
        error.message.includes("PROVENANCE_CHECKSUM_INVALID")
      ) {
        throw new ValidationError(error.message, "provenance_invalid");
      }
      throw new Error(error.message);
    }

    const resultObj = rpcRes as { transaction_id: string; deduplicated: boolean };
    const hydrated = await this.getTransaction(ownerId, resultObj.transaction_id);
    if (!hydrated) {
      throw new Error("Created transaction could not be fetched");
    }
    return {
      transaction: hydrated,
      deduplicated: Boolean(resultObj.deduplicated),
    };
  }

  async updateTransaction(
    ownerId: string,
    txId: string,
    input: UpdateTransactionInput
  ): Promise<Transaction | null> {
    const isSimplePost =
      input.status === "posted" &&
      Object.keys(input).every((k) => k === "status" || (input as Record<string, unknown>)[k] === undefined);

    if (isSimplePost) {
      return this.postDraft(ownerId, txId);
    }

    const prev = await this.getTransaction(ownerId, txId);
    if (!prev) return null;

    assertCanEditTransaction(prev);

    const nextType = input.type ?? prev.type;
    const nextDesc = input.description !== undefined ? input.description : prev.description;
    const nextNotes = input.notes !== undefined ? input.notes : prev.notes;
    if (nextType === "adjustment" && !nextDesc.trim() && !nextNotes.trim()) {
      throw new ValidationError("Adjustment transaction requires an explicit reason.");
    }

    const nextAccountId = input.account_id ?? prev.account_id;
    const srcAcc = await this.getAccount(ownerId, nextAccountId);
    if (!srcAcc) {
      throw new ValidationError("Account not found or unauthorized", "invalid_account");
    }
    if (srcAcc.currency !== prev.currency) {
      throw new ValidationError("Mata uang akun tidak sesuai dengan draf.", "currency_mismatch");
    }
    if (srcAcc.is_archived && srcAcc.id !== prev.account_id) {
      throw new ValidationError("Akun yang diarsipkan tidak dapat dipilih.", "archived_account");
    }

    const nextDestId =
      input.destination_account_id !== undefined
        ? input.destination_account_id
        : prev.destination_account_id;
    if (nextType === "transfer") {
      if (!nextDestId || nextDestId === nextAccountId) {
        throw new ValidationError("Transfer requires a distinct destination account");
      }
      const destAcc = await this.getAccount(ownerId, nextDestId);
      if (!destAcc) {
        throw new ValidationError("Destination account not found or unauthorized", "invalid_transfer_destination");
      }
      if (destAcc.currency !== prev.currency) {
        throw new ValidationError(
          "Akun tujuan transfer harus menggunakan mata uang yang sama.",
          "currency_mismatch"
        );
      }
      if (destAcc.is_archived && destAcc.id !== prev.destination_account_id) {
        throw new ValidationError(
          "Akun tujuan yang diarsipkan tidak dapat dipilih.",
          "archived_account"
        );
      }
    }

    const nextAmount =
      input.amount_minor !== undefined
        ? assertIntegerMinor(input.amount_minor, "amount_minor")
        : prev.amount_minor;
    if (nextAmount <= 0) {
      throw new ValidationError("amount_minor must be > 0");
    }

    if (input.splits && input.splits.length > 0) {
      const splitSum = input.splits.reduce(
        (acc, s) => acc + assertIntegerMinor(s.amount_minor, "split.amount_minor"),
        0
      );
      if (splitSum !== nextAmount) {
        throw new ValidationError("Total split harus sama dengan nominal transaksi.");
      }
    }

    const patch: Record<string, unknown> = { ...input };
    delete patch.splits;
    delete patch.tags;

    if (nextType === "transfer") {
      patch.transfer_group_id = prev.transfer_group_id ?? crypto.randomUUID();
      patch.category_id = null;
      patch.category_name_snapshot = null;
      patch.adjustment_direction = null;
    } else {
      patch.destination_account_id = null;
      patch.transfer_group_id = null;
      if (nextType !== "adjustment") {
        patch.adjustment_direction = null;
      } else {
        patch.adjustment_direction = input.adjustment_direction ?? prev.adjustment_direction ?? "credit";
      }
      if (input.category_id !== undefined) {
        if (input.category_id === null) {
          patch.category_name_snapshot = null;
        } else {
          const cat = await this.getCategory(ownerId, input.category_id);
          if (!cat) throw new ValidationError("Category not found or unauthorized");
          if (
            (nextType === "expense" || nextType === "income") &&
            cat.kind !== nextType
          ) {
            throw new ValidationError(
              `Kategori "${cat.name}" tidak sesuai dengan jenis transaksi ${nextType}.`,
              "category_kind_mismatch"
            );
          }
          if (cat.is_archived && cat.id !== prev.category_id) {
            throw new ValidationError(
              "Kategori yang diarsipkan tidak dapat dipilih.",
              "archived_category"
            );
          }
          patch.category_name_snapshot = cat.name;
        }
      }
    }

    if (input.local_date && !input.occurred_at) {
      patch.occurred_at = localDateToJakartaNoonIso(input.local_date);
    }

    const { data: updatedRow, error } = await this.client
      .from("transactions")
      .update(patch)
      .eq("owner_id", ownerId)
      .eq("id", txId)
      .eq("status", "draft")
      .is("deleted_at", null)
      .select("id")
      .maybeSingle();
    if (error) {
      if (
        error.message.includes("POSTED_IMMUTABLE") ||
        error.message.includes("REVERSAL_IMMUTABLE") ||
        error.message.includes("VOID_DIRECT_MUTATION_FORBIDDEN")
      ) {
        throw new ConflictError("Transaksi tidak dapat diubah pada status ini.", "posted_immutable");
      }
      throw new Error(error.message);
    }
    if (!updatedRow) {
      throw new ConflictError(
        "Transaksi sudah diposting atau tidak lagi berstatus draft.",
        "posted_immutable"
      );
    }

    if (input.splits) {
      const { error: delSplitErr } = await this.client
        .from("transaction_splits")
        .delete()
        .eq("owner_id", ownerId)
        .eq("transaction_id", txId);
      if (delSplitErr) throw new Error(delSplitErr.message);

      if (input.splits.length > 0) {
        const { error: insSplitErr } = await this.client.from("transaction_splits").insert(
          input.splits.map((s) => ({
            owner_id: ownerId,
            transaction_id: txId,
            category_id: s.category_id,
            amount_minor: assertIntegerMinor(s.amount_minor, "split.amount_minor"),
            description: s.description ?? "",
          }))
        );
        if (insSplitErr) throw new Error(insSplitErr.message);
      }
    }

    return this.getTransaction(ownerId, txId);
  }

  async postDraft(ownerId: string, txId: string): Promise<Transaction | null> {
    const res = await this.postDraftIfPending(ownerId, txId);
    return res ? res.transaction : null;
  }

  async postDraftIfPending(
    ownerId: string,
    txId: string
  ): Promise<{ transaction: Transaction; already_posted: boolean } | null> {
    const prev = await this.getTransaction(ownerId, txId);
    if (!prev) return null;
    assertCanPostTransaction(prev);
    if (prev.status === "posted") {
      return { transaction: prev, already_posted: true };
    }

    const [accounts, categories] = await Promise.all([
      this.listAccounts(ownerId, true),
      this.listCategories(ownerId, true),
    ]);
    validateDraftForPosting({ tx: prev, accounts, categories });

    // Conditional atomic transition ensures concurrent requests cannot double-post
    const { data: updatedRow, error } = await this.client
      .from("transactions")
      .update({ status: "posted" })
      .eq("owner_id", ownerId)
      .eq("id", txId)
      .eq("status", "draft")
      .is("deleted_at", null)
      .is("voided_at", null)
      .is("reverses_transaction_id", null)
      .select("id")
      .maybeSingle();

    if (error) {
      throw new Error(error.message);
    }

    const current = await this.getTransaction(ownerId, txId);
    if (!current) return null;
    if (!updatedRow) {
      assertCanPostTransaction(current);
      if (current.status === "posted") {
        return { transaction: current, already_posted: true };
      }
      throw new ConflictError("Draf tidak lagi dalam status pending.", "stale_draft");
    }

    return { transaction: current, already_posted: false };
  }

  async voidTransaction(
    ownerId: string,
    txId: string,
    reason: string
  ): Promise<{ original: Transaction; reversal: Transaction }> {
    const prev = await this.getTransaction(ownerId, txId);
    if (!prev) {
      throw new NotFoundError("Transaksi tidak ditemukan.");
    }
    const cleanReason = assertCanVoidTransaction(prev, reason);

    const { data: rpcRes, error } = await this.client.rpc("void_transaction_atomic", {
      p_tx_id: txId,
      p_reason: cleanReason,
    });
    if (error) {
      if (error.message.includes("VOID_REASON_REQUIRED")) {
        throw new ValidationError("Alasan pembatalan (void) wajib diisi.", "void_reason_required");
      }
      if (error.message.includes("TX_NOT_FOUND")) {
        throw new NotFoundError("Transaksi tidak ditemukan.");
      }
      if (error.message.includes("TX_NOT_POSTED")) {
        throw new ConflictError("Hanya transaksi berstatus posted yang dapat di-void.", "cannot_void_draft");
      }
      if (error.message.includes("CANNOT_VOID_REVERSAL")) {
        throw new ConflictError("Transaksi reversal tidak dapat di-void ulang.", "cannot_void_reversal");
      }
      throw new Error(error.message);
    }

    const resObj = rpcRes as {
      original_id: string;
      reversal_id: string;
      already_voided?: boolean;
    };
    if (resObj.already_voided) {
      throw new ConflictError("Transaksi ini sudah dibatalkan sebelumnya.", "already_voided", {
        reversal_transaction_id: resObj.reversal_id,
      });
    }

    const [original, reversal] = await Promise.all([
      this.getTransaction(ownerId, resObj.original_id),
      this.getTransaction(ownerId, resObj.reversal_id),
    ]);
    if (!original || !reversal) {
      throw new Error("Voided transaction or reversal could not be loaded");
    }
    return { original, reversal };
  }

  async correctTransaction(
    ownerId: string,
    txId: string,
    input: CorrectTransactionInput
  ): Promise<CorrectTransactionResult> {
    const patch: Record<string, unknown> = {};
    if (input.amount_minor !== undefined) patch.amount_minor = input.amount_minor;
    if (input.description !== undefined) patch.description = input.description;
    if (input.account_id !== undefined) patch.account_id = input.account_id;
    if (input.destination_account_id !== undefined) {
      patch.destination_account_id = input.destination_account_id;
    }
    if (input.category_id !== undefined) patch.category_id = input.category_id;
    if (input.local_date !== undefined) patch.local_date = input.local_date;
    if (input.occurred_at !== undefined) patch.occurred_at = input.occurred_at;

    const { data: rpcRes, error } = await this.client.rpc("correct_transaction_atomic", {
      p_tx_id: txId,
      p_patch: patch,
      p_expected_edit_count:
        input.expected_edit_count !== undefined ? input.expected_edit_count : null,
      p_idempotency_key: input.idempotency_key?.trim() || null,
      p_reason: input.reason?.trim() || null,
    });

    if (error) {
      const msg = error.message || "";
      if (msg.includes("TX_NOT_FOUND")) {
        throw new NotFoundError("Transaksi tidak ditemukan.");
      }
      if (msg.includes("CONCURRENT_EDIT_CONFLICT")) {
        throw new ConflictError(
          "Transaksi telah diubah oleh permintaan lain. Muat ulang detail transaksi lalu coba lagi.",
          "concurrent_edit_conflict"
        );
      }
      if (msg.includes("CANNOT_EDIT_REVERSAL")) {
        throw new ConflictError("Transaksi reversal tidak dapat diubah.", "cannot_edit_reversal");
      }
      if (msg.includes("CANNOT_EDIT_VOIDED")) {
        throw new ConflictError(
          "Transaksi yang sudah dibatalkan tidak dapat diubah.",
          "cannot_edit_voided"
        );
      }
      if (msg.includes("TX_NOT_POSTED")) {
        throw new ConflictError(
          "Hanya transaksi berstatus posted yang dapat dikoreksi melalui fitur ini.",
          "cannot_correct_draft"
        );
      }
      if (msg.includes("CANNOT_EDIT_ADJUSTMENT")) {
        throw new ConflictError(
          "Transaksi penyesuaian tidak dapat diedit secara langsung.",
          "cannot_edit_adjustment"
        );
      }
      if (msg.includes("SPLIT_FINANCIAL_EDIT_UNSUPPORTED")) {
        throw new ValidationError(
          "Transaksi dengan split tidak dapat mengubah nominal atau kategori secara langsung.",
          "split_financial_edit_unsupported"
        );
      }
      if (
        msg.includes("INVALID_REFERENCE") ||
        msg.includes("INVALID_AMOUNT") ||
        msg.includes("INVALID_DATE") ||
        msg.includes("INVALID_DESCRIPTION") ||
        msg.includes("INVALID_PATCH") ||
        msg.includes("INVALID_IDEMPOTENCY_KEY") ||
        msg.includes("INVALID_REASON") ||
        msg.includes("IMMUTABLE_FIELD_FORBIDDEN")
      ) {
        throw new ValidationError(msg, "invalid_correction");
      }
      if (msg.includes("UNAUTHORIZED")) {
        throw new ForbiddenError("Authentication required");
      }
      throw new Error(msg);
    }

    const resObj = (rpcRes ?? {}) as {
      transaction_id?: string;
      deduplicated?: boolean;
      no_op?: boolean;
      strategy?: CorrectionStrategy | "idempotent_replay";
      changed_fields?: EditableTransactionField[];
    };

    const updated = await this.getTransaction(ownerId, resObj.transaction_id ?? txId);
    if (!updated) {
      throw new Error("Corrected transaction could not be loaded");
    }

    return {
      transaction: updated,
      deduplicated: Boolean(resObj.deduplicated),
      no_op: Boolean(resObj.no_op),
      strategy: resObj.strategy ?? "metadata_only",
      changed_fields: Array.isArray(resObj.changed_fields) ? resObj.changed_fields : [],
    };
  }

  async softDeleteTransaction(ownerId: string, txId: string): Promise<boolean> {
    const prev = await this.getTransaction(ownerId, txId);
    if (!prev) return false;
    assertCanDeleteTransaction(prev);

    const { data, error } = await this.client
      .from("transactions")
      .update({ receipt_id: null, deleted_at: new Date().toISOString() })
      .eq("owner_id", ownerId)
      .eq("id", txId)
      .is("deleted_at", null)
      .eq("status", "draft")
      .select("id")
      .maybeSingle();
    if (error) {
      if (error.message.includes("POSTED_DELETE_FORBIDDEN")) {
        throw new ConflictError(
          "Transaksi posted tidak dapat dihapus langsung. Gunakan Void untuk membuat pembalikan dengan audit trail.",
          "cannot_delete_posted"
        );
      }
      throw new Error(error.message);
    }
    if (!data) return false;

    if (prev.receipt_id) {
      const { count } = await this.client
        .from("transactions")
        .select("id", { count: "exact", head: true })
        .eq("owner_id", ownerId)
        .eq("receipt_id", prev.receipt_id)
        .is("deleted_at", null);
      if ((count ?? 0) === 0) {
        await this.deleteReceiptBinary(ownerId, prev.receipt_id, "deleted");
      }
    }
    return true;
  }

  async listBudgets(ownerId: string, monthKey?: string): Promise<Budget[]> {
    let q = this.client.from("budgets").select("*").eq("owner_id", ownerId);
    if (monthKey) q = q.eq("month_key", monthKey);
    const { data } = await q;
    return (data ?? []).map((b) => ({
      ...b,
      amount_minor: toSafeInt(b.amount_minor, "budget.amount_minor"),
    })) as Budget[];
  }

  async getBudget(ownerId: string, budgetId: string): Promise<Budget | null> {
    const { data } = await this.client
      .from("budgets")
      .select("*")
      .eq("owner_id", ownerId)
      .eq("id", budgetId)
      .maybeSingle();
    if (!data) return null;
    return {
      ...data,
      amount_minor: toSafeInt(data.amount_minor, "budget.amount_minor"),
    } as Budget;
  }

  async upsertBudget(
    ownerId: string,
    input: { category_id: string; month_key: string; amount_minor: number }
  ): Promise<Budget> {
    const { data, error } = await this.client
      .from("budgets")
      .upsert(
        {
          owner_id: ownerId,
          category_id: input.category_id,
          month_key: input.month_key,
          amount_minor: assertIntegerMinor(input.amount_minor, "amount_minor"),
        },
        { onConflict: "owner_id,category_id,month_key" }
      )
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return {
      ...data,
      amount_minor: toSafeInt(data.amount_minor, "budget.amount_minor"),
    } as Budget;
  }

  async updateBudget(
    ownerId: string,
    budgetId: string,
    amountMinor: number
  ): Promise<Budget | null> {
    const amt = assertIntegerMinor(amountMinor, "amount_minor");
    if (amt <= 0) throw new ValidationError("amount_minor must be > 0");
    const { data, error } = await this.client
      .from("budgets")
      .update({ amount_minor: amt })
      .eq("owner_id", ownerId)
      .eq("id", budgetId)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    return {
      ...data,
      amount_minor: toSafeInt(data.amount_minor, "budget.amount_minor"),
    } as Budget;
  }

  async deleteBudget(ownerId: string, budgetId: string): Promise<boolean> {
    const { data, error } = await this.client
      .from("budgets")
      .delete()
      .eq("owner_id", ownerId)
      .eq("id", budgetId)
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return Boolean(data);
  }

  async listSavingsGoals(ownerId: string, includeArchived = false): Promise<SavingsGoal[]> {
    let q = this.client.from("savings_goals").select("*").eq("owner_id", ownerId);
    if (!includeArchived) q = q.eq("is_archived", false);
    const { data } = await q;
    return (data ?? []).map((g) => ({
      ...g,
      icon: (g.icon as string | null | undefined) ?? null,
      color: (g.color as PaletteColor | null | undefined) ?? null,
      status: (g.status as SavingsGoalStatus | undefined) ?? (g.is_archived ? "archived" : "active"),
      target_amount_minor: toSafeInt(g.target_amount_minor, "target_amount_minor"),
      current_saved_minor: toSafeInt(g.current_saved_minor, "current_saved_minor"),
    })) as SavingsGoal[];
  }

  async getSavingsGoal(ownerId: string, goalId: string): Promise<SavingsGoal | null> {
    const { data } = await this.client
      .from("savings_goals")
      .select("*")
      .eq("owner_id", ownerId)
      .eq("id", goalId)
      .maybeSingle();
    if (!data) return null;
    return {
      ...data,
      icon: (data.icon as string | null | undefined) ?? null,
      color: (data.color as PaletteColor | null | undefined) ?? null,
      status: (data.status as SavingsGoalStatus | undefined) ?? (data.is_archived ? "archived" : "active"),
      target_amount_minor: toSafeInt(data.target_amount_minor, "target_amount_minor"),
      current_saved_minor: toSafeInt(data.current_saved_minor, "current_saved_minor"),
    } as SavingsGoal;
  }

  async createSavingsGoal(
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
  ): Promise<SavingsGoal> {
    const { data, error } = await this.client
      .from("savings_goals")
      .insert({
        owner_id: ownerId,
        name: input.name.trim(),
        linked_account_id: input.linked_account_id ?? null,
        target_amount_minor: assertIntegerMinor(
          input.target_amount_minor,
          "target_amount_minor"
        ),
        current_saved_minor: assertIntegerMinor(
          input.current_saved_minor ?? 0,
          "current_saved_minor"
        ),
        target_date: input.target_date ?? null,
        icon: input.icon ?? DEFAULT_TARGET_ICON,
        color: input.color ?? DEFAULT_TARGET_COLOR,
        status: "active",
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return {
      ...data,
      icon: (data.icon as string | null | undefined) ?? null,
      color: (data.color as PaletteColor | null | undefined) ?? null,
      status: (data.status as SavingsGoalStatus | undefined) ?? "active",
      target_amount_minor: toSafeInt(data.target_amount_minor, "target_amount_minor"),
      current_saved_minor: toSafeInt(data.current_saved_minor, "current_saved_minor"),
    } as SavingsGoal;
  }

  async updateSavingsGoal(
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
  ): Promise<SavingsGoal | null> {
    const prev = await this.getSavingsGoal(ownerId, goalId);
    if (!prev) return null;

    if (patch.linked_account_id) {
      const acc = await this.getAccount(ownerId, patch.linked_account_id);
      if (!acc) throw new ValidationError("Linked account not found or unauthorized");
    }

    const dbPatch: Record<string, unknown> = {};
    if (patch.name !== undefined) dbPatch.name = patch.name.trim();
    if (patch.linked_account_id !== undefined) dbPatch.linked_account_id = patch.linked_account_id;
    if (patch.target_date !== undefined) dbPatch.target_date = patch.target_date;
    if (patch.icon !== undefined) dbPatch.icon = patch.icon;
    if (patch.color !== undefined) dbPatch.color = patch.color;
    if (patch.target_amount_minor !== undefined) {
      dbPatch.target_amount_minor = assertIntegerMinor(
        patch.target_amount_minor,
        "target_amount_minor"
      );
    }
    if (patch.current_saved_minor !== undefined) {
      dbPatch.current_saved_minor = assertIntegerMinor(
        patch.current_saved_minor,
        "current_saved_minor"
      );
    }

    const now = new Date().toISOString();
    const transition = validateSavingsGoalTransition(prev, patch, now);
    dbPatch.status = transition.status;
    dbPatch.is_archived = transition.is_archived;
    dbPatch.completed_at = transition.completed_at;
    dbPatch.cancelled_at = transition.cancelled_at;

    const { data, error } = await this.client
      .from("savings_goals")
      .update(dbPatch)
      .eq("owner_id", ownerId)
      .eq("id", goalId)
      .select("*")
      .maybeSingle();
    if (error) {
      if (error.message.includes("INVALID_GOAL_TRANSITION")) {
        throw new ConflictError("Transisi status target tabungan tidak valid.", "invalid_goal_transition");
      }
      throw new Error(error.message);
    }
    if (!data) return null;
    return {
      ...data,
      icon: (data.icon as string | null | undefined) ?? null,
      color: (data.color as PaletteColor | null | undefined) ?? null,
      status: (data.status as SavingsGoalStatus | undefined) ?? (data.is_archived ? "archived" : "active"),
      target_amount_minor: toSafeInt(data.target_amount_minor, "target_amount_minor"),
      current_saved_minor: toSafeInt(data.current_saved_minor, "current_saved_minor"),
    } as SavingsGoal;
  }

  async deleteSavingsGoal(ownerId: string, goalId: string): Promise<boolean> {
    const prev = await this.getSavingsGoal(ownerId, goalId);
    if (!prev) return false;
    assertCanDeleteSavingsGoal(prev);
    const { data, error } = await this.client
      .from("savings_goals")
      .delete()
      .eq("owner_id", ownerId)
      .eq("id", goalId)
      .select("id")
      .maybeSingle();
    if (error) {
      if (error.message.includes("GOAL_DELETE_FORBIDDEN")) {
        throw new ConflictError("Target tabungan tidak dapat dihapus permanen.", "goal_in_use");
      }
      throw new Error(error.message);
    }
    return Boolean(data);
  }

  async listRecurringRules(ownerId: string): Promise<RecurringRule[]> {
    const { data } = await this.client
      .from("recurring_rules")
      .select("*")
      .eq("owner_id", ownerId);
    return (data ?? []).map((r) => ({
      ...r,
      amount_minor: toSafeInt(r.amount_minor, "recurring_rule.amount_minor"),
    })) as RecurringRule[];
  }

  async createReceiptUpload(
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
  ): Promise<ReceiptUpload> {
    const receiptId = crypto.randomUUID();
    let storagePath: string | null = null;
    let deletedAt: string | null = null;
    let status = params.status;

    if (params.retention_policy !== "delete_after_extraction") {
      const ext =
        params.mime_type === "image/png"
          ? "png"
          : params.mime_type === "image/webp"
            ? "webp"
            : params.mime_type === "application/pdf"
              ? "pdf"
              : "jpg";
      storagePath = `${ownerId}/${receiptId}.${ext}`;
      const { error } = await this.client.storage
        .from("receipts")
        .upload(storagePath, params.bytes, { contentType: params.mime_type, upsert: false });
      if (error) throw new Error(error.message);
    } else {
      deletedAt = new Date().toISOString();
      status = "deleted";
    }

    const { data, error } = await this.client
      .from("receipt_uploads")
      .insert({
        id: receiptId,
        owner_id: ownerId,
        storage_path: storagePath,
        mime_type: params.mime_type,
        file_size_bytes: params.file_size_bytes,
        original_filename: params.original_filename,
        retention_policy: params.retention_policy,
        status,
        extracted_payload: params.extracted_payload,
        deleted_at: deletedAt,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return data as ReceiptUpload;
  }

  async listReceiptUploads(ownerId: string): Promise<ReceiptWithLink[]> {
    const [recRes, txRes] = await Promise.all([
      this.client
        .from("receipt_uploads")
        .select("*")
        .eq("owner_id", ownerId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false }),
      this.client
        .from("transactions")
        .select("id, receipt_id, status")
        .eq("owner_id", ownerId)
        .not("receipt_id", "is", null)
        .is("deleted_at", null),
    ]);
    const txByReceipt = new Map<string, { id: string; status: Transaction["status"] }>();
    for (const t of txRes.data ?? []) {
      if (t.receipt_id) {
        txByReceipt.set(t.receipt_id as string, {
          id: t.id as string,
          status: t.status as Transaction["status"],
        });
      }
    }
    return ((recRes.data ?? []) as ReceiptUpload[]).map((r) => {
      const linked = txByReceipt.get(r.id);
      return {
        ...r,
        linked_transaction_id: linked?.id ?? null,
        linked_transaction_status: linked?.status ?? null,
      };
    });
  }

  async getReceiptUpload(ownerId: string, receiptId: string): Promise<ReceiptUpload | null> {
    const { data } = await this.client
      .from("receipt_uploads")
      .select("*")
      .eq("owner_id", ownerId)
      .eq("id", receiptId)
      .maybeSingle();
    return (data as ReceiptUpload) ?? null;
  }

  async getReceiptWithLink(ownerId: string, receiptId: string): Promise<ReceiptWithLink | null> {
    const receipt = await this.getReceiptUpload(ownerId, receiptId);
    if (!receipt) return null;
    const { data: linked } = await this.client
      .from("transactions")
      .select("id, status")
      .eq("owner_id", ownerId)
      .eq("receipt_id", receiptId)
      .is("deleted_at", null)
      .limit(1)
      .maybeSingle();
    return {
      ...receipt,
      linked_transaction_id: (linked?.id as string | undefined) ?? null,
      linked_transaction_status: (linked?.status as Transaction["status"] | undefined) ?? null,
    };
  }

  async updateReceiptMetadata(
    ownerId: string,
    receiptId: string,
    patch: { original_filename?: string; retention_policy?: ReceiptRetentionPolicy }
  ): Promise<ReceiptUpload | null> {
    const updateBody: Record<string, unknown> = {};
    if (patch.original_filename !== undefined) {
      updateBody.original_filename = patch.original_filename.trim();
    }
    if (patch.retention_policy !== undefined) {
      updateBody.retention_policy = patch.retention_policy;
    }
    if (Object.keys(updateBody).length === 0) {
      return this.getReceiptUpload(ownerId, receiptId);
    }
    const { data, error } = await this.client
      .from("receipt_uploads")
      .update(updateBody)
      .eq("owner_id", ownerId)
      .eq("id", receiptId)
      .is("deleted_at", null)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return (data as ReceiptUpload) ?? null;
  }

  private assertOwnerStoragePath(ownerId: string, storagePath: string): string {
    if (
      !storagePath ||
      storagePath.includes("\0") ||
      storagePath.includes("..") ||
      !storagePath.startsWith(`${ownerId}/`)
    ) {
      throw new ValidationError("Invalid receipt storage path.", "invalid_storage_path");
    }
    return storagePath;
  }

  async createSignedReceiptUrl(
    ownerId: string,
    receiptId: string,
    expiresInSeconds = 60
  ): Promise<{ signed_url: string; expires_in_seconds: number } | null> {
    const receipt = await this.getReceiptUpload(ownerId, receiptId);
    if (!receipt || !receipt.storage_path || receipt.deleted_at) return null;
    const safePath = this.assertOwnerStoragePath(ownerId, receipt.storage_path);
    const ttl = Math.max(1, Math.min(MAX_SIGNED_URL_TTL_SECONDS, expiresInSeconds));
    const { data, error } = await this.client.storage
      .from("receipts")
      .createSignedUrl(safePath, ttl);
    if (error || !data?.signedUrl) return null;
    return {
      signed_url: data.signedUrl,
      expires_in_seconds: ttl,
    };
  }

  async readReceiptBytes(ownerId: string, receiptId: string) {
    const receipt = await this.getReceiptUpload(ownerId, receiptId);
    if (!receipt || !receipt.storage_path || receipt.deleted_at) return null;
    const safePath = this.assertOwnerStoragePath(ownerId, receipt.storage_path);
    const { data, error } = await this.client.storage
      .from("receipts")
      .download(safePath);
    if (error || !data) return null;
    return {
      bytes: new Uint8Array(await data.arrayBuffer()),
      mimeType: receipt.mime_type,
    };
  }

  async deleteReceiptBinary(
    ownerId: string,
    receiptId: string,
    status: ReceiptUpload["status"] = "deleted"
  ): Promise<boolean> {
    const receipt = await this.getReceiptUpload(ownerId, receiptId);
    if (!receipt) return false;
    if (receipt.storage_path) {
      const safePath = this.assertOwnerStoragePath(ownerId, receipt.storage_path);
      const { error: rmErr } = await this.client.storage.from("receipts").remove([safePath]);
      if (rmErr) throw new Error(rmErr.message);
    }
    const { error: updErr } = await this.client
      .from("receipt_uploads")
      .update({ storage_path: null, status, deleted_at: new Date().toISOString() })
      .eq("owner_id", ownerId)
      .eq("id", receiptId);
    if (updErr) throw new Error(updErr.message);
    return true;
  }

  async deleteReceiptSafe(ownerId: string, receiptId: string): Promise<boolean> {
    const receipt = await this.getReceiptUpload(ownerId, receiptId);
    if (!receipt) return false;

    const { count, error: cntErr } = await this.client
      .from("transactions")
      .select("id", { count: "exact", head: true })
      .eq("owner_id", ownerId)
      .eq("receipt_id", receiptId)
      .eq("status", "posted")
      .is("deleted_at", null);

    if (cntErr) throw new Error(cntErr.message);
    if ((count ?? 0) > 0) {
      throw new ConflictError(
        "Struk terhubung ke transaksi posted dan tidak dapat dihapus.",
        "receipt_linked_to_posted"
      );
    }

    const { error: unlinkErr } = await this.client
      .from("transactions")
      .update({ receipt_id: null })
      .eq("owner_id", ownerId)
      .eq("receipt_id", receiptId)
      .eq("status", "draft")
      .is("deleted_at", null);
    if (unlinkErr) throw new Error(unlinkErr.message);

    const storagePath = receipt.storage_path
      ? this.assertOwnerStoragePath(ownerId, receipt.storage_path)
      : null;

    // Delete DB row FIRST (protected by BEFORE DELETE trigger if a concurrent postDraft linked it);
    // only remove Storage object after DB delete succeeds so failed DB delete never orphans a broken DB ref.
    const { data, error } = await this.client
      .from("receipt_uploads")
      .delete()
      .eq("owner_id", ownerId)
      .eq("id", receiptId)
      .select("id")
      .maybeSingle();
    if (error) {
      if (error.message.includes("RECEIPT_LINKED_TO_POSTED")) {
        throw new ConflictError(
          "Struk terhubung ke transaksi posted dan tidak dapat dihapus.",
          "receipt_linked_to_posted"
        );
      }
      throw new Error(error.message);
    }
    if (!data) return false;

    if (storagePath) {
      const { error: rmErr } = await this.client.storage.from("receipts").remove([storagePath]);
      if (rmErr) throw new Error(rmErr.message);
    }
    return true;
  }

  async logAiExtractionJob(
    ownerId: string,
    job: Omit<AiExtractionJob, "id" | "owner_id" | "created_at">
  ): Promise<AiExtractionJob> {
    const { data, error } = await this.client
      .from("ai_extraction_jobs")
      .insert({ owner_id: ownerId, ...job })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return data as AiExtractionJob;
  }

  async logImportJob(
    ownerId: string,
    job: Omit<ImportJob, "id" | "owner_id" | "created_at">
  ): Promise<ImportJob> {
    const { data, error } = await this.client
      .from("import_jobs")
      .insert({ owner_id: ownerId, ...job })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return data as ImportJob;
  }

  async listPersonalTokens(ownerId: string): Promise<PersonalApiToken[]> {
    const { data } = await this.client
      .from("personal_api_tokens")
      .select("*")
      .eq("owner_id", ownerId)
      .order("created_at", { ascending: false });
    return (data ?? []) as PersonalApiToken[];
  }

  async createPersonalToken(
    ownerId: string,
    input: { label: string; token_hash: string; token_prefix: string }
  ): Promise<PersonalApiToken> {
    const { data, error } = await this.client
      .from("personal_api_tokens")
      .insert({ owner_id: ownerId, ...input })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return data as PersonalApiToken;
  }

  async revokePersonalToken(ownerId: string, tokenId: string): Promise<boolean> {
    const { data, error } = await this.client
      .from("personal_api_tokens")
      .update({ revoked_at: new Date().toISOString() })
      .eq("owner_id", ownerId)
      .eq("id", tokenId)
      .is("revoked_at", null)
      .select("id")
      .maybeSingle();
    return !error && Boolean(data);
  }

  async verifyPersonalTokenHash(tokenHash: string) {
    if (!this.adminClient) {
      throw new Error("Service client required for token hash verification");
    }
    const { data } = await this.adminClient
      .from("personal_api_tokens")
      .select("*")
      .eq("token_hash", tokenHash)
      .is("revoked_at", null)
      .maybeSingle();
    if (!data) return null;
    return { token: data as PersonalApiToken, owner_id: data.owner_id as string };
  }

  async touchPersonalToken(tokenId: string) {
    if (!this.adminClient) return;
    await this.adminClient
      .from("personal_api_tokens")
      .update({ last_used_at: new Date().toISOString() })
      .eq("id", tokenId);
  }

  async checkAndIncrementRateLimit(
    bucketKey: string,
    limit: number,
    windowSeconds: number
  ): Promise<boolean> {
    if (!this.adminClient) {
      throw new Error("Service client required for rate limiting");
    }
    const { data, error } = await this.adminClient.rpc("check_and_increment_rate_limit", {
      p_bucket_key: bucketKey,
      p_limit: limit,
      p_window_seconds: windowSeconds,
    });
    if (error) throw new Error(error.message);
    return Boolean(data);
  }

  async listAuditLogs(
    ownerId: string,
    limit = 50,
    filters?: { entityType?: string; entityId?: string }
  ): Promise<AuditLog[]> {
    let q = this.client
      .from("audit_logs")
      .select("*")
      .eq("owner_id", ownerId);
    if (filters?.entityType) q = q.eq("entity_type", filters.entityType);
    if (filters?.entityId) q = q.eq("entity_id", filters.entityId);
    const { data } = await q.order("created_at", { ascending: false }).limit(limit);
    return (data ?? []) as AuditLog[];
  }

  private mapReconciliationRow(row: Record<string, unknown>): AccountReconciliation {
    return {
      id: String(row.id),
      owner_id: String(row.owner_id),
      account_id: String(row.account_id),
      cutoff_at: new Date(String(row.cutoff_at)).toISOString(),
      business_timezone: String(row.business_timezone ?? DEFAULT_BUSINESS_TIMEZONE),
      ledger_balance_minor: toSafeInt(row.ledger_balance_minor, "ledger_balance_minor"),
      real_balance_minor: toSafeInt(row.real_balance_minor, "real_balance_minor"),
      difference_minor: toSafeInt(row.difference_minor, "difference_minor"),
      ledger_transaction_count: Number(row.ledger_transaction_count ?? 0),
      ledger_fingerprint: String(row.ledger_fingerprint ?? ""),
      status: String(row.status) as AccountReconciliation["status"],
      reason_code: String(row.reason_code) as ReconciliationReasonCode,
      note: String(row.note ?? ""),
      version: Number(row.version ?? 1),
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
      posted_at: row.posted_at ? String(row.posted_at) : null,
      reversed_at: row.reversed_at ? String(row.reversed_at) : null,
      reversal_of: row.reversal_of ? String(row.reversal_of) : null,
      reversed_by_id: row.reversed_by_id ? String(row.reversed_by_id) : null,
      created_by: row.created_by ? String(row.created_by) : null,
      posted_by: row.posted_by ? String(row.posted_by) : null,
      reversed_by: row.reversed_by ? String(row.reversed_by) : null,
    };
  }

  private mapReconciliationRpcError(
    error:
      | { code?: string; message?: string; details?: string | null; hint?: string | null }
      | string
      | null
      | undefined,
    fallbackContext = "reconciliation_rpc"
  ): Error {
    return mapReconciliationError(error, fallbackContext);
  }

  private async fetchAllReconciliationRows(
    ownerId: string,
    accountId?: string
  ): Promise<AccountReconciliation[]> {
    const pageSize = 1000;
    const rows: AccountReconciliation[] = [];
    let from = 0;
    while (true) {
      let q = this.client
        .from("account_reconciliations")
        .select("*")
        .eq("owner_id", ownerId);
      if (accountId) q = q.eq("account_id", accountId);
      const { data, error } = await q
        .order("cutoff_at", { ascending: false })
        .order("created_at", { ascending: false })
        .range(from, from + pageSize - 1);
      if (error) {
        if (isReconciliationSchemaMissingError(error)) {
          throw new ReconciliationSchemaNotReadyError();
        }
        throw mapReconciliationError(error, "list_reconciliations");
      }
      const batch = (data ?? []) as Array<Record<string, unknown>>;
      for (const row of batch) {
        rows.push(this.mapReconciliationRow(row));
      }
      if (batch.length < pageSize) break;
      from += pageSize;
    }
    return rows;
  }

  async listReconciliations(
    ownerId: string,
    accountId?: string,
    context?: ReconciliationReadContext
  ): Promise<AccountReconciliationWithWarning[]> {
    const allRecs = await this.fetchAllReconciliationRows(ownerId, accountId);
    if (allRecs.length === 0) {
      return [];
    }
    const needsWarningCheck =
      context?.includeWarnings !== false &&
      allRecs.some((rec) => rec.status === "posted" && !rec.reversal_of);
    if (!needsWarningCheck) {
      return allRecs.map((rec) => ({
        ...rec,
        backdated_warning: null,
      }));
    }
    const [accountsRaw, transactionsRaw] = await Promise.all([
      context?.accounts ? Promise.resolve(context.accounts) : this.listAccounts(ownerId, true),
      context?.transactions
        ? Promise.resolve(context.transactions)
        : this.listTransactions(ownerId),
    ]);
    const accounts = context?.accounts
      ? accountsRaw.filter((a) => a.owner_id === ownerId)
      : accountsRaw;
    const transactions = context?.transactions
      ? transactionsRaw.filter((t) => t.owner_id === ownerId)
      : transactionsRaw;
    const accountsById = new Map(accounts.map((a) => [a.id, a]));
    return allRecs.map((rec) => {
      const acc = accountsById.get(rec.account_id);
      const warning =
        acc && rec.status === "posted" && !rec.reversal_of
          ? detectBackdatedReconciliationWarning({
              reconciliation: rec,
              account: acc,
              transactions,
              reconciliations: allRecs,
            })
          : null;
      return {
        ...rec,
        backdated_warning: warning?.is_stale ? warning : null,
      };
    });
  }

  async getReconciliation(
    ownerId: string,
    reconciliationId: string
  ): Promise<AccountReconciliation | null> {
    assertValidUuid(reconciliationId, "reconciliation_id");
    const { data, error } = await this.client
      .from("account_reconciliations")
      .select("*")
      .eq("owner_id", ownerId)
      .eq("id", reconciliationId)
      .maybeSingle();
    if (error) {
      throw mapReconciliationError(error, "get_reconciliation");
    }
    return data ? this.mapReconciliationRow(data as Record<string, unknown>) : null;
  }

  async previewReconciliation(
    ownerId: string,
    input: {
      account_id: string;
      cutoff_at: string;
      business_timezone?: string;
      real_balance_minor: number;
    }
  ): Promise<ReconciliationPreview> {
    const accountId = assertValidUuid(input.account_id, "account_id");
    const tz = input.business_timezone ?? DEFAULT_BUSINESS_TIMEZONE;
    const cutoffIso = parseBusinessCutoffToIso(input.cutoff_at, tz);
    const validReal = assertIntegerMinor(input.real_balance_minor, "real_balance_minor");

    // Authoritative cutoff state comes directly from the hardened SQL RPC so
    // preview & post share exact precision/fingerprinting and fail closed (503)
    // on partial migrations where the table exists but the RPC does not.
    const { data: stateData, error: stateError } = await this.client.rpc(
      "compute_account_cutoff_state",
      {
        p_account_id: accountId,
        p_cutoff_at: cutoffIso,
        p_business_timezone: tz,
        p_before_posted_at: null,
        p_exclude_reconciliation_id: null,
      }
    );
    if (stateError || !stateData) {
      throw mapReconciliationError(stateError, "preview_reconciliation_rpc");
    }

    const [account, transactions, mappedRecs] = await Promise.all([
      this.getAccount(ownerId, accountId),
      this.listTransactions(ownerId),
      this.fetchAllReconciliationRows(ownerId, accountId),
    ]);
    if (!account) {
      throw new NotFoundError("Rekonsiliasi atau akun tidak ditemukan.", "reconciliation_not_found");
    }

    const s = stateData as Record<string, unknown>;
    const ledgerMinor = toSafeInt(s.ledger_balance_minor, "ledger_balance_minor");
    const openingMinor = toSafeInt(s.opening_balance_minor, "opening_balance_minor");
    const recAdjMinor = toSafeInt(s.reconciliation_adjustment_minor ?? 0, "reconciliation_adjustment_minor");
    const txCount = Number(s.ledger_transaction_count ?? 0);
    const fingerprint = String(s.ledger_fingerprint ?? "");
    const diffMinor = assertIntegerMinor(validReal - ledgerMinor, "difference_minor");

    const latestPosted = [...mappedRecs]
      .filter((r) => r.account_id === account.id && r.status === "posted" && !r.reversal_of)
      .sort((a, b) => Date.parse(b.cutoff_at) - Date.parse(a.cutoff_at))[0];

    const warning = latestPosted
      ? detectBackdatedReconciliationWarning({
          reconciliation: latestPosted,
          account,
          transactions,
          reconciliations: mappedRecs,
        })
      : null;

    return {
      account_id: account.id,
      account_name: account.name,
      account_type: account.type,
      currency: account.currency,
      is_liability: isLiabilityAccount(account),
      cutoff_at: new Date(String(s.cutoff_at ?? cutoffIso)).toISOString(),
      business_timezone: tz,
      opening_balance_minor: openingMinor,
      ledger_balance_minor: ledgerMinor,
      real_balance_minor: validReal,
      difference_minor: diffMinor,
      ledger_transaction_count: txCount,
      reconciliation_adjustment_minor: recAdjMinor,
      ledger_fingerprint: fingerprint,
      effect_summary: describeReconciliationEffect(account, diffMinor),
      sign_convention_note: getSignConventionNote(account),
      backdated_warning: warning?.is_stale ? warning : null,
    };
  }

  async createReconciliationDraft(
    _ownerId: string,
    input: {
      account_id: string;
      cutoff_at: string;
      business_timezone?: string;
      real_balance_minor: number;
      reason_code: Exclude<ReconciliationReasonCode, "reversal">;
      note?: string;
    }
  ): Promise<AccountReconciliation> {
    const tz = input.business_timezone ?? DEFAULT_BUSINESS_TIMEZONE;
    const cutoffIso = parseBusinessCutoffToIso(input.cutoff_at, tz);
    const validReal = assertIntegerMinor(input.real_balance_minor, "real_balance_minor");
    const { data, error } = await this.client.rpc("create_reconciliation_draft_atomic", {
      p_account_id: assertValidUuid(input.account_id, "account_id"),
      p_cutoff_at: cutoffIso,
      p_business_timezone: tz,
      p_real_balance_minor: validReal,
      p_reason_code: input.reason_code,
      p_note: input.note ?? "",
    });
    if (error || !data) {
      throw this.mapReconciliationRpcError(error, "Gagal membuat draft rekonsiliasi");
    }
    return this.mapReconciliationRow(data as Record<string, unknown>);
  }

  async postReconciliation(
    _ownerId: string,
    reconciliationId: string,
    input: {
      expected_ledger_balance_minor: number;
      expected_real_balance_minor: number;
      expected_version: number;
      expected_fingerprint: string;
    }
  ): Promise<AccountReconciliation> {
    const { data, error } = await this.client.rpc("post_reconciliation_atomic", {
      p_reconciliation_id: assertValidUuid(reconciliationId, "reconciliation_id"),
      p_expected_ledger_balance_minor: assertIntegerMinor(
        input.expected_ledger_balance_minor,
        "expected_ledger_balance_minor"
      ),
      p_expected_real_balance_minor: assertIntegerMinor(
        input.expected_real_balance_minor,
        "expected_real_balance_minor"
      ),
      p_expected_version: input.expected_version,
      p_expected_fingerprint: input.expected_fingerprint,
    });
    if (error || !data) {
      throw this.mapReconciliationRpcError(error, "Gagal memposting rekonsiliasi");
    }
    return this.mapReconciliationRow(data as Record<string, unknown>);
  }

  async reverseReconciliation(
    _ownerId: string,
    reconciliationId: string,
    reason: string
  ): Promise<{ original: AccountReconciliation; reversal: AccountReconciliation }> {
    const { data, error } = await this.client.rpc("reverse_reconciliation_atomic", {
      p_reconciliation_id: assertValidUuid(reconciliationId, "reconciliation_id"),
      p_reason: reason,
    });
    if (error || !data) {
      throw this.mapReconciliationRpcError(error, "Gagal membalik rekonsiliasi");
    }
    const obj = data as { original: Record<string, unknown>; reversal: Record<string, unknown> };
    return {
      original: this.mapReconciliationRow(obj.original),
      reversal: this.mapReconciliationRow(obj.reversal),
    };
  }

  async globalSearch(
    ownerId: string,
    input: { query: string; amountMinor: number | null; limit: number }
  ): Promise<Omit<GlobalSearchResult, "query">> {
    const { data, error } = await this.client.rpc("global_search_ledger", {
      p_query: input.query,
      p_amount_minor: input.amountMinor,
      p_limit: input.limit,
    });
    if (!error && data && typeof data === "object") {
      const payload = data as Partial<GlobalSearchResult>;
      return {
        transactions: Array.isArray(payload.transactions) ? payload.transactions : [],
        accounts: Array.isArray(payload.accounts) ? payload.accounts : [],
        categories: Array.isArray(payload.categories) ? payload.categories : [],
      };
    }

    const msg = error?.message ?? "";
    const isMissingRpc =
      error?.code === "42883" ||
      error?.code === "PGRST202" ||
      msg.includes("global_search_ledger");
    if (!isMissingRpc) {
      throw new InternalServerError(msg || "Pencarian gagal dijalankan.");
    }

    // Controlled fallback strictly via RLS-scoped user client when migration is not yet applied
    const [accounts, categories, transactions] = await Promise.all([
      this.listAccounts(ownerId, false),
      this.listCategories(ownerId, false),
      this.listTransactions(ownerId),
    ]);
    return runGlobalSearchInMemory({
      query: input.query,
      amountMinor: input.amountMinor,
      limit: input.limit,
      accounts,
      categories,
      transactions,
    });
  }
}
