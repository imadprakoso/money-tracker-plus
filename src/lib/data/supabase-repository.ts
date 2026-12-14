import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  Account,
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
  RecurringRule,
  SavingsGoal,
  Transaction,
} from "@/domain/types";
import { localDateToJakartaNoonIso } from "@/domain/dates";
import { assertIntegerMinor } from "@/domain/money";
import { MAX_SIGNED_URL_TTL_SECONDS } from "@/lib/security";
import type {
  CreateAccountInput,
  CreateCategoryInput,
  CreateTransactionInput,
  LedgerRepository,
  UpdateAccountInput,
  UpdateCategoryInput,
  UpdateTransactionInput,
} from "./types";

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

  async updateAccount(
    ownerId: string,
    accountId: string,
    input: UpdateAccountInput
  ): Promise<Account | null> {
    const { data, error } = await this.client
      .from("accounts")
      .update(input)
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

  async listCategories(ownerId: string, includeArchived = true): Promise<Category[]> {
    let q = this.client.from("categories").select("*").eq("owner_id", ownerId);
    if (!includeArchived) q = q.eq("is_archived", false);
    const { data, error } = await q.order("name", { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []) as Category[];
  }

  async createCategory(ownerId: string, input: CreateCategoryInput): Promise<Category> {
    const { data, error } = await this.client
      .from("categories")
      .insert({
        owner_id: ownerId,
        name: input.name.trim(),
        kind: input.kind,
        parent_id: input.parent_id ?? null,
        icon: input.icon ?? "tag",
        color: input.color ?? "#334155",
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
    const { data, error } = await this.client
      .from("categories")
      .update(input)
      .eq("owner_id", ownerId)
      .eq("id", categoryId)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return (data as Category) ?? null;
  }

  private mapTx(row: Record<string, unknown>): Transaction {
    const rawSplits = Array.isArray(row.splits) ? row.splits : [];
    return {
      ...(row as unknown as Transaction),
      amount_minor: toSafeInt(row.amount_minor, "amount_minor"),
      ai_confidence:
        row.ai_confidence !== null && row.ai_confidence !== undefined
          ? Number(row.ai_confidence)
          : null,
      tags: Array.isArray(row.tags) ? (row.tags as string[]) : [],
      splits: rawSplits.map((s) => ({
        ...(s as Record<string, unknown>),
        amount_minor: toSafeInt((s as Record<string, unknown>).amount_minor, "split.amount_minor"),
      })) as Transaction["splits"],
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
        .range(from, from + pageSize - 1);

      if (error) throw new Error(error.message);
      const batch = (data ?? []).map((r) => this.mapTx(r));
      all.push(...batch);
      if (batch.length < pageSize) break;
      from += pageSize;
    }

    return all;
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

  async createTransaction(
    ownerId: string,
    input: CreateTransactionInput
  ): Promise<{ transaction: Transaction; deduplicated: boolean }> {
    const amountMinor = assertIntegerMinor(input.amount_minor, "amount_minor");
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
    };

    const { data: rpcRes, error } = await this.client.rpc("create_transaction_atomic", {
      p_payload: payload,
      p_splits: input.splits ?? [],
    });

    if (error) {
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
    const prev = await this.getTransaction(ownerId, txId);
    if (!prev) return null;

    const nextType = input.type ?? prev.type;
    const nextDesc = input.description !== undefined ? input.description : prev.description;
    const nextNotes = input.notes !== undefined ? input.notes : prev.notes;
    if (nextType === "adjustment" && !nextDesc.trim() && !nextNotes.trim()) {
      throw new Error("Adjustment transaction requires an explicit reason.");
    }

    const patch: Record<string, unknown> = { ...input };
    delete patch.splits;
    delete patch.tags;

    if (input.local_date && !input.occurred_at) {
      patch.occurred_at = localDateToJakartaNoonIso(input.local_date);
    }

    const { error } = await this.client
      .from("transactions")
      .update(patch)
      .eq("owner_id", ownerId)
      .eq("id", txId)
      .is("deleted_at", null);
    if (error) throw new Error(error.message);

    if (input.splits) {
      await this.client.from("transaction_splits").delete().eq("transaction_id", txId);
      if (input.splits.length > 0) {
        await this.client.from("transaction_splits").insert(
          input.splits.map((s) => ({
            owner_id: ownerId,
            transaction_id: txId,
            category_id: s.category_id,
            amount_minor: assertIntegerMinor(s.amount_minor, "split.amount_minor"),
            description: s.description ?? "",
          }))
        );
      }
    }

    return this.getTransaction(ownerId, txId);
  }

  async postDraft(ownerId: string, txId: string): Promise<Transaction | null> {
    const { data, error } = await this.client.rpc("post_draft_atomic", {
      p_tx_id: txId,
    });
    if (error || !data) return null;
    return this.getTransaction(ownerId, txId);
  }

  async softDeleteTransaction(ownerId: string, txId: string): Promise<boolean> {
    const { data, error } = await this.client
      .from("transactions")
      .update({ deleted_at: new Date().toISOString() })
      .eq("owner_id", ownerId)
      .eq("id", txId)
      .is("deleted_at", null)
      .select("id")
      .maybeSingle();
    return !error && Boolean(data);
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

  async listSavingsGoals(ownerId: string, includeArchived = false): Promise<SavingsGoal[]> {
    let q = this.client.from("savings_goals").select("*").eq("owner_id", ownerId);
    if (!includeArchived) q = q.eq("is_archived", false);
    const { data } = await q;
    return (data ?? []).map((g) => ({
      ...g,
      target_amount_minor: toSafeInt(g.target_amount_minor, "target_amount_minor"),
      current_saved_minor: toSafeInt(g.current_saved_minor, "current_saved_minor"),
    })) as SavingsGoal[];
  }

  async createSavingsGoal(
    ownerId: string,
    input: {
      name: string;
      target_amount_minor: number;
      current_saved_minor?: number;
      linked_account_id?: string | null;
      target_date?: string | null;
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
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return {
      ...data,
      target_amount_minor: toSafeInt(data.target_amount_minor, "target_amount_minor"),
      current_saved_minor: toSafeInt(data.current_saved_minor, "current_saved_minor"),
    } as SavingsGoal;
  }

  async updateSavingsGoal(
    ownerId: string,
    goalId: string,
    patch: Partial<
      Pick<SavingsGoal, "name" | "target_amount_minor" | "current_saved_minor" | "is_archived">
    >
  ): Promise<SavingsGoal | null> {
    const { data } = await this.client
      .from("savings_goals")
      .update(patch)
      .eq("owner_id", ownerId)
      .eq("id", goalId)
      .select("*")
      .maybeSingle();
    if (!data) return null;
    return {
      ...data,
      target_amount_minor: toSafeInt(data.target_amount_minor, "target_amount_minor"),
      current_saved_minor: toSafeInt(data.current_saved_minor, "current_saved_minor"),
    } as SavingsGoal;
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

  async getReceiptUpload(ownerId: string, receiptId: string): Promise<ReceiptUpload | null> {
    const { data } = await this.client
      .from("receipt_uploads")
      .select("*")
      .eq("owner_id", ownerId)
      .eq("id", receiptId)
      .maybeSingle();
    return (data as ReceiptUpload) ?? null;
  }

  async createSignedReceiptUrl(
    ownerId: string,
    receiptId: string,
    expiresInSeconds = 60
  ): Promise<{ signed_url: string; expires_in_seconds: number } | null> {
    const receipt = await this.getReceiptUpload(ownerId, receiptId);
    if (!receipt || !receipt.storage_path || receipt.deleted_at) return null;
    const ttl = Math.max(1, Math.min(MAX_SIGNED_URL_TTL_SECONDS, expiresInSeconds));
    const { data, error } = await this.client.storage
      .from("receipts")
      .createSignedUrl(receipt.storage_path, ttl);
    if (error || !data?.signedUrl) return null;
    return {
      signed_url: data.signedUrl,
      expires_in_seconds: ttl,
    };
  }

  async readReceiptBytes(ownerId: string, receiptId: string) {
    const receipt = await this.getReceiptUpload(ownerId, receiptId);
    if (!receipt || !receipt.storage_path || receipt.deleted_at) return null;
    const { data, error } = await this.client.storage
      .from("receipts")
      .download(receipt.storage_path);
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
      await this.client.storage.from("receipts").remove([receipt.storage_path]);
    }
    await this.client
      .from("receipt_uploads")
      .update({ storage_path: null, status, deleted_at: new Date().toISOString() })
      .eq("owner_id", ownerId)
      .eq("id", receiptId);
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

  async listAuditLogs(ownerId: string, limit = 50): Promise<AuditLog[]> {
    const { data } = await this.client
      .from("audit_logs")
      .select("*")
      .eq("owner_id", ownerId)
      .order("created_at", { ascending: false })
      .limit(limit);
    return (data ?? []) as AuditLog[];
  }
}
