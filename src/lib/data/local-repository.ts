import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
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
  assertCanPostReconciliation,
  assertCanReverseReconciliation,
  buildReconciliationPreview,
  computeAccountCutoffState,
  DEFAULT_BUSINESS_TIMEZONE,
  detectBackdatedReconciliationWarning,
  parseBusinessCutoffToIso,
} from "@/domain/reconciliation";
import { localDateToJakartaNoonIso, toLocalDate } from "@/domain/dates";
import { runGlobalSearchInMemory, type GlobalSearchResult } from "@/domain/search";
import { ConflictError, NotFoundError, ValidationError } from "@/domain/errors";
import {
  assertCanDeleteSavingsGoal,
  assertCanDeleteTransaction,
  assertCanEditTransaction,
  assertCanPostTransaction,
  assertCanVoidTransaction,
  buildReversalTransactionInput,
  filterTransactions,
  validateSavingsGoalTransition,
} from "@/domain/ledger";
import {
  compareTransactionsDesc,
  encodeTransactionCursor,
  isAfterTransactionCursor,
} from "./transaction-cursor";
import {
  assertCanCorrectTransaction,
  planTransactionCorrection,
  type CorrectTransactionInput,
} from "@/domain/transaction-correction";
import { validateDraftForPosting } from "@/domain/draft-review";
import { isPendingDraftTransaction } from "@/domain/transaction-visibility";
import { assertIntegerMinor } from "@/domain/money";
import { normalizeTransactionProvenance } from "@/domain/provenance";
import { ConfigurationError, isDemoAuthEnabled, isProduction } from "@/lib/config";
import {
  DEFAULT_TARGET_COLOR,
  DEFAULT_TARGET_ICON,
  type CanonicalIconId,
  type PaletteColor,
} from "@/lib/visual-catalog";
import {
  hashPassword,
  sanitizeAuditMetadata,
  signReceiptDownloadToken,
  verifyPassword,
} from "@/lib/security";
import type {
  AiProviderConfigRecord,
  CorrectTransactionResult,
  CreateAccountInput,
  CreateCategoryInput,
  CreateTransactionInput,
  DashboardReadModel,
  DashboardReadModelInput,
  LedgerRepository,
  LocalAuthUser,
  ReceiptWithLink,
  ReconciliationReadContext,
  ReportsReadModel,
  ReportsReadModelInput,
  TransactionPageQuery,
  TransactionPageResult,
  UpdateAccountInput,
  UpdateCategoryInput,
  UpdateTransactionInput,
  UpsertAiProviderConfigInput,
} from "./types";

import type {
  AdminAuditAction,
  AdminAuditOutcome,
  AdminUserSummary,
  UserAccountControl,
} from "@/lib/admin/types";

export interface FeatureEntitlementRecord {
  user_id: string;
  feature_key: string;
  enabled: boolean;
  granted_at: string | null;
  updated_at: string;
}

export interface LocalAdminAuditRecord {
  id: string;
  admin_user_id: string;
  target_user_id: string | null;
  action: AdminAuditAction;
  outcome: AdminAuditOutcome;
  before_state: Record<string, unknown> | null;
  after_state: Record<string, unknown> | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

interface LocalStoreData {
  users: LocalAuthUser[];
  profiles: Profile[];
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  recurring_rules: RecurringRule[];
  savings_goals: SavingsGoal[];
  receipt_uploads: ReceiptUpload[];
  ai_extraction_jobs: AiExtractionJob[];
  ai_provider_configs?: AiProviderConfigRecord[];
  user_feature_entitlements?: FeatureEntitlementRecord[];
  user_account_controls?: Record<string, UserAccountControl>;
  admin_audit_logs?: LocalAdminAuditRecord[];
  import_jobs: ImportJob[];
  personal_api_tokens: PersonalApiToken[];
  account_reconciliations?: AccountReconciliation[];
  audit_logs: AuditLog[];
  rate_limits: Record<string, { windowStartMs: number; count: number }>;
}

const DEFAULT_DEMO_ID = "11111111-1111-4111-8111-111111111111";
const DEFAULT_DEMO_EMAIL = "demo@moneytracker.local";

// Mutex map keyed by storePath so concurrent async mutations on the same store never race
const storeLocks = new Map<string, Promise<void>>();

function emptyStore(): LocalStoreData {
  return {
    users: [],
    profiles: [],
    accounts: [],
    categories: [],
    transactions: [],
    budgets: [],
    recurring_rules: [],
    savings_goals: [],
    receipt_uploads: [],
    ai_extraction_jobs: [],
    ai_provider_configs: [],
    import_jobs: [],
    personal_api_tokens: [],
    account_reconciliations: [],
    audit_logs: [],
    rate_limits: {},
  };
}

function nowIso(): string {
  return new Date().toISOString();
}

export class LocalLedgerRepository implements LedgerRepository {
  public readonly mode = "local" as const;
  private readonly baseDir: string;
  private readonly storePath: string;
  private readonly receiptsDir: string;

  constructor(customBaseDir?: string) {
    if (isProduction()) {
      throw new ConfigurationError("LocalLedgerRepository is forbidden in production.");
    }
    this.baseDir =
      customBaseDir ||
      (process.env.LOCAL_DATA_DIR
        ? path.resolve(process.cwd(), process.env.LOCAL_DATA_DIR)
        : path.resolve(process.cwd(), ".local-data"));
    this.storePath = path.join(this.baseDir, "store.json");
    this.receiptsDir = path.join(this.baseDir, "receipts");
    fs.mkdirSync(this.baseDir, { recursive: true });
    fs.mkdirSync(this.receiptsDir, { recursive: true });
    this.ensureInitialized();
  }

  private withLock<T>(fn: () => Promise<T> | T): Promise<T> {
    const prev = storeLocks.get(this.storePath) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((res) => {
      release = res;
    });
    storeLocks.set(this.storePath, next);
    return prev.then(async () => {
      try {
        return await fn();
      } finally {
        release();
      }
    });
  }

  private readStore(): LocalStoreData {
    if (!fs.existsSync(this.storePath)) {
      const initial = emptyStore();
      this.writeStore(initial);
      return initial;
    }
    const raw = fs.readFileSync(this.storePath, "utf8");
    return JSON.parse(raw) as LocalStoreData;
  }

  private writeStore(data: LocalStoreData): void {
    fs.mkdirSync(this.baseDir, { recursive: true });
    const tmp = `${this.storePath}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
    fs.renameSync(tmp, this.storePath);
  }

  private appendAudit(
    store: LocalStoreData,
    ownerId: string,
    entityType: string,
    entityId: string,
    action: AuditLog["action"],
    actor: string,
    metadata: Record<string, unknown> | null = null,
    beforeState: Record<string, unknown> | null = null,
    afterState: Record<string, unknown> | null = null,
    reason: string | null = null
  ) {
    store.audit_logs.unshift({
      id: crypto.randomUUID(),
      owner_id: ownerId,
      entity_type: entityType,
      entity_id: entityId,
      action,
      actor,
      reason,
      before_state: sanitizeAuditMetadata(beforeState),
      after_state: sanitizeAuditMetadata(afterState),
      metadata: sanitizeAuditMetadata(metadata),
      created_at: nowIso(),
    });
    if (store.audit_logs.length > 5000) {
      store.audit_logs = store.audit_logs.slice(0, 5000);
    }
  }

  private seedOwnerData(
    store: LocalStoreData,
    ownerId: string,
    email: string,
    displayName: string,
    seedSampleStarterData: boolean
  ) {
    const ts = nowIso();
    if (!store.profiles.some((p) => p.id === ownerId)) {
      store.profiles.push({
        id: ownerId,
        email,
        display_name: displayName,
        default_currency: "IDR",
        timezone: "Asia/Jakarta",
        monthly_cycle_type: "calendar",
        payday_day: 25,
        monthly_savings_target_minor: 3_000_000,
        created_at: ts,
        updated_at: ts,
      });
    }

    if (!store.categories.some((c) => c.owner_id === ownerId)) {
      const defaults: Array<{ name: string; kind: "income" | "expense"; color: string; icon: string }> = [
        { name: "Salary", kind: "income", color: "#059669", icon: "briefcase" },
        { name: "Bonus", kind: "income", color: "#10b981", icon: "sparkles" },
        { name: "Freelance", kind: "income", color: "#0d9488", icon: "laptop" },
        { name: "Refund", kind: "income", color: "#14b8a6", icon: "rotate-ccw" },
        { name: "Food & Dining", kind: "expense", color: "#ea580c", icon: "utensils" },
        { name: "Coffee & Drinks", kind: "expense", color: "#92400e", icon: "coffee" },
        { name: "Transport", kind: "expense", color: "#2563eb", icon: "car" },
        { name: "Bills & Utilities", kind: "expense", color: "#7c3aed", icon: "zap" },
        { name: "Shopping", kind: "expense", color: "#db2777", icon: "shopping-bag" },
        { name: "Subscriptions", kind: "expense", color: "#4f46e5", icon: "repeat" },
        { name: "Health", kind: "expense", color: "#dc2626", icon: "heart-pulse" },
      ];
      for (const cat of defaults) {
        store.categories.push({
          id: crypto.randomUUID(),
          owner_id: ownerId,
          name: cat.name,
          kind: cat.kind,
          parent_id: null,
          icon: cat.icon,
          color: cat.color,
          is_archived: false,
          created_at: ts,
          updated_at: ts,
        });
      }
    }

    if (seedSampleStarterData && !store.accounts.some((a) => a.owner_id === ownerId)) {
      const bcaId = crypto.randomUUID();
      const gopayId = crypto.randomUUID();
      const cashId = crypto.randomUUID();
      store.accounts.push(
        {
          id: bcaId,
          owner_id: ownerId,
          name: "BCA",
          type: "bank",
          currency: "IDR",
          opening_balance_minor: 10_000_000,
          institution: "Bank Central Asia",
          icon: "landmark",
          color: "#0284c7",
          is_archived: false,
          created_at: ts,
          updated_at: ts,
        },
        {
          id: gopayId,
          owner_id: ownerId,
          name: "GoPay",
          type: "ewallet",
          currency: "IDR",
          opening_balance_minor: 500_000,
          institution: "GoTo Financial",
          icon: "smartphone",
          color: "#0d9488",
          is_archived: false,
          created_at: ts,
          updated_at: ts,
        },
        {
          id: cashId,
          owner_id: ownerId,
          name: "Cash",
          type: "cash",
          currency: "IDR",
          opening_balance_minor: 350_000,
          institution: null,
          icon: "banknote",
          color: "#16a34a",
          is_archived: false,
          created_at: ts,
          updated_at: ts,
        }
      );

      const salaryCat = store.categories.find(
        (c) => c.owner_id === ownerId && c.name === "Salary"
      );
      const foodCat = store.categories.find(
        (c) => c.owner_id === ownerId && c.name === "Food & Dining"
      );
      const coffeeCat = store.categories.find(
        (c) => c.owner_id === ownerId && c.name === "Coffee & Drinks"
      );
      const today = toLocalDate(new Date());
      const monthPrefix = today.slice(0, 7);

      if (foodCat) {
        store.budgets.push({
          id: crypto.randomUUID(),
          owner_id: ownerId,
          category_id: foodCat.id,
          month_key: monthPrefix,
          amount_minor: 2_500_000,
          currency: "IDR",
          created_at: ts,
          updated_at: ts,
        });
      }

      store.savings_goals.push({
        id: crypto.randomUUID(),
        owner_id: ownerId,
        name: "Dana Darurat",
        linked_account_id: bcaId,
        target_amount_minor: 30_000_000,
        current_saved_minor: 10_000_000,
        target_date: null,
        currency: "IDR",
        is_archived: false,
        created_at: ts,
        updated_at: ts,
      });

      store.transactions.push(
        {
          id: crypto.randomUUID(),
          owner_id: ownerId,
          occurred_at: localDateToJakartaNoonIso(`${monthPrefix}-01`),
          local_date: `${monthPrefix}-01`,
          type: "income",
          status: "posted",
          is_expected: false,
          is_refund: false,
          adjustment_direction: null,
          account_id: bcaId,
          destination_account_id: null,
          transfer_group_id: null,
          amount_minor: 8_000_000,
          currency: "IDR",
          category_id: salaryCat?.id ?? null,
          category_name_snapshot: salaryCat?.name ?? "Salary",
          merchant: "Payroll",
          description: "Gaji Bulanan",
          notes: "",
          input_source: "manual",
          ai_confidence: null,
          ai_field_confidence: null,
          receipt_id: null,
          external_id: null,
          idempotency_key: null,
          tags: [],
          splits: [],
          deleted_at: null,
          created_at: ts,
          updated_at: ts,
        },
        {
          id: crypto.randomUUID(),
          owner_id: ownerId,
          occurred_at: localDateToJakartaNoonIso(today),
          local_date: today,
          type: "expense",
          status: "posted",
          is_expected: false,
          is_refund: false,
          adjustment_direction: null,
          account_id: gopayId,
          destination_account_id: null,
          transfer_group_id: null,
          amount_minor: 32_000,
          currency: "IDR",
          category_id: coffeeCat?.id ?? null,
          category_name_snapshot: coffeeCat?.name ?? "Coffee & Drinks",
          merchant: "Kopi Kenangan",
          description: "Es Kopi Susu",
          notes: "",
          input_source: "manual",
          ai_confidence: null,
          ai_field_confidence: null,
          receipt_id: null,
          external_id: null,
          idempotency_key: null,
          tags: ["coffee"],
          splits: [],
          deleted_at: null,
          created_at: ts,
          updated_at: ts,
        }
      );
    }
  }

  private ensureInitialized() {
    if (!isDemoAuthEnabled()) return;
    const store = this.readStore();
    let changed = false;
    if (!store.users.some((u) => u.id === DEFAULT_DEMO_ID)) {
      const ts = nowIso();
      store.users.push({
        id: DEFAULT_DEMO_ID,
        email: DEFAULT_DEMO_EMAIL,
        password_hash: hashPassword("DemoPass123!"),
        created_at: ts,
        last_sign_in_at: ts,
        email_verified: true,
      });
      this.seedOwnerData(store, DEFAULT_DEMO_ID, DEFAULT_DEMO_EMAIL, "Owner", true);
      changed = true;
    }
    if (!store.user_account_controls) {
      store.user_account_controls = {};
      changed = true;
    }
    if (!store.user_account_controls[DEFAULT_DEMO_ID]) {
      const ts = nowIso();
      store.user_account_controls[DEFAULT_DEMO_ID] = {
        user_id: DEFAULT_DEMO_ID,
        role: "admin",
        status: "active",
        suspended_at: null,
        suspended_by: null,
        suspension_reason: null,
        must_change_password: false,
        created_at: ts,
        updated_at: ts,
      };
      changed = true;
    }
    if (changed) {
      this.writeStore(store);
    }
  }

  async authenticateUser(email: string, password: string) {
    const store = this.readStore();
    const normalized = email.trim().toLowerCase();
    const user = store.users.find((u) => u.email.toLowerCase() === normalized);
    if (!user) return null;
    if (!isDemoAuthEnabled() && user.id === DEFAULT_DEMO_ID) {
      return null;
    }
    if (!verifyPassword(password, user.password_hash)) return null;
    await this.withLock(() => {
      const latest = this.readStore();
      const target = latest.users.find((u) => u.id === user.id);
      if (target) {
        target.last_sign_in_at = nowIso();
        this.writeStore(latest);
      }
    });
    return { id: user.id, email: user.email };
  }

  async registerUser(email: string, password: string, displayName: string) {
    return this.withLock(() => {
      const store = this.readStore();
      const normalized = email.trim().toLowerCase();
      if (store.users.some((u) => u.email.toLowerCase() === normalized)) {
        throw new Error("Email already registered");
      }
      const id = crypto.randomUUID();
      store.users.push({
        id,
        email: normalized,
        password_hash: hashPassword(password),
        created_at: nowIso(),
      });
      this.seedOwnerData(store, id, normalized, displayName || "Owner", false);
      this.writeStore(store);
      return { id, email: normalized };
    });
  }

  async updateUserPassword(userId: string, newPassword: string): Promise<boolean> {
    return this.withLock(() => {
      const store = this.readStore();
      const user = store.users.find((u) => u.id === userId);
      if (!user) return false;
      user.password_hash = hashPassword(newPassword);
      this.appendAudit(
        store,
        userId,
        "password",
        userId,
        "edit",
        userId,
        null,
        null,
        null,
        "self_service_password_change"
      );
      this.writeStore(store);
      return true;
    });
  }

  async ensureDefaultUserData(ownerId: string, email: string, displayName?: string) {
    return this.withLock(() => {
      const store = this.readStore();
      this.seedOwnerData(store, ownerId, email, displayName ?? "Owner", false);
      this.writeStore(store);
    });
  }

  async getProfile(ownerId: string): Promise<Profile | null> {
    const store = this.readStore();
    return store.profiles.find((p) => p.id === ownerId) ?? null;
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
    return this.withLock(() => {
      const store = this.readStore();
      const idx = store.profiles.findIndex((p) => p.id === ownerId);
      if (idx < 0) throw new Error("Profile not found");
      const prev = store.profiles[idx];
      const updated: Profile = {
        ...prev,
        ...patch,
        updated_at: nowIso(),
      };
      store.profiles[idx] = updated;
      this.appendAudit(
        store,
        ownerId,
        "profile",
        ownerId,
        "edit",
        ownerId,
        patch,
        prev as unknown as Record<string, unknown>,
        updated as unknown as Record<string, unknown>
      );
      this.writeStore(store);
      return updated;
    });
  }

  async listAccounts(ownerId: string, includeArchived = true): Promise<Account[]> {
    const store = this.readStore();
    return store.accounts.filter(
      (a) => a.owner_id === ownerId && (includeArchived || !a.is_archived)
    );
  }

  async getAccount(ownerId: string, accountId: string): Promise<Account | null> {
    const store = this.readStore();
    return (
      store.accounts.find((a) => a.owner_id === ownerId && a.id === accountId) ?? null
    );
  }

  async createAccount(
    ownerId: string,
    input: CreateAccountInput,
    actor = ownerId
  ): Promise<Account> {
    return this.withLock(() => {
      const store = this.readStore();
      const ts = nowIso();
      const opening = assertIntegerMinor(
        input.opening_balance_minor ?? 0,
        "opening_balance_minor"
      );
      const acc: Account = {
        id: crypto.randomUUID(),
        owner_id: ownerId,
        name: input.name.trim(),
        type: input.type,
        currency: input.currency ?? "IDR",
        opening_balance_minor: opening,
        institution: input.institution ?? null,
        icon: input.icon ?? "wallet",
        color: input.color ?? "#0f766e",
        is_archived: false,
        created_at: ts,
        updated_at: ts,
      };
      store.accounts.push(acc);
      this.appendAudit(
        store,
        ownerId,
        "account",
        acc.id,
        "create",
        actor,
        { name: acc.name },
        null,
        acc as unknown as Record<string, unknown>
      );
      this.writeStore(store);
      return acc;
    });
  }

  async getAccountUsageCount(ownerId: string, accountId: string): Promise<number> {
    const store = this.readStore();
    return this.computeAccountUsage(store, ownerId, accountId);
  }

  private computeAccountUsage(store: LocalStoreData, ownerId: string, accountId: string): number {
    const txRefs = store.transactions.filter(
      (t) => t.owner_id === ownerId && (t.account_id === accountId || t.destination_account_id === accountId)
    ).length;
    const recRefs = store.recurring_rules.filter(
      (r) => r.owner_id === ownerId && (r.account_id === accountId || r.destination_account_id === accountId)
    ).length;
    const goalRefs = store.savings_goals.filter(
      (g) => g.owner_id === ownerId && g.linked_account_id === accountId
    ).length;
    const reconcilRefs = (store.account_reconciliations ?? []).filter(
      (r) => r.owner_id === ownerId && r.account_id === accountId
    ).length;
    return txRefs + recRefs + goalRefs + reconcilRefs;
  }

  async updateAccount(
    ownerId: string,
    accountId: string,
    input: UpdateAccountInput,
    actor = ownerId
  ): Promise<Account | null> {
    return this.withLock(() => {
      const store = this.readStore();
      const idx = store.accounts.findIndex(
        (a) => a.owner_id === ownerId && a.id === accountId
      );
      if (idx < 0) return null;
      const prev = store.accounts[idx];

      if (input.is_archived === true && !prev.is_archived) {
        const activeOthers = store.accounts.filter(
          (a) => a.owner_id === ownerId && !a.is_archived && a.id !== accountId
        );
        if (activeOthers.length === 0) {
          throw new ConflictError(
            "Tidak dapat mengarsipkan akun aktif terakhir tanpa akun pengganti.",
            "last_active_account"
          );
        }
      }

      let nextOpening = prev.opening_balance_minor;
      const reason = input.opening_balance_reason?.trim() || input.reason?.trim() || null;
      if (
        input.opening_balance_minor !== undefined &&
        input.opening_balance_minor !== prev.opening_balance_minor
      ) {
        nextOpening = assertIntegerMinor(input.opening_balance_minor, "opening_balance_minor");
        if (!reason) {
          throw new ValidationError(
            "Perubahan saldo awal wajib menyertakan alasan eksplisit.",
            "opening_balance_reason_required"
          );
        }
      }

      const patchClean: Partial<Account> = {};
      if (input.name !== undefined) patchClean.name = input.name.trim();
      if (input.type !== undefined) patchClean.type = input.type;
      if (input.institution !== undefined) patchClean.institution = input.institution;
      if (input.icon !== undefined) patchClean.icon = input.icon;
      if (input.color !== undefined) patchClean.color = input.color;
      if (input.is_archived !== undefined) patchClean.is_archived = input.is_archived;

      const updated: Account = {
        ...prev,
        ...patchClean,
        opening_balance_minor: nextOpening,
        updated_at: nowIso(),
      };
      store.accounts[idx] = updated;

      const action: AuditLog["action"] =
        input.is_archived === true && !prev.is_archived
          ? "archive"
          : input.is_archived === false && prev.is_archived
            ? "unarchive"
            : "edit";

      this.appendAudit(
        store,
        ownerId,
        "account",
        accountId,
        action,
        actor,
        input as Record<string, unknown>,
        prev as unknown as Record<string, unknown>,
        updated as unknown as Record<string, unknown>,
        reason
      );
      this.writeStore(store);
      return updated;
    });
  }

  async deleteAccount(
    ownerId: string,
    accountId: string,
    actor = ownerId
  ): Promise<boolean> {
    return this.withLock(() => {
      const store = this.readStore();
      const idx = store.accounts.findIndex(
        (a) => a.owner_id === ownerId && a.id === accountId
      );
      if (idx < 0) return false;
      const prev = store.accounts[idx];

      if (this.computeAccountUsage(store, ownerId, accountId) > 0) {
        throw new ConflictError(
          "Akun yang pernah direferensikan transaksi/aturan/target/rekonsiliasi tidak dapat dihapus permanen. Gunakan arsip.",
          "account_in_use"
        );
      }

      if (!prev.is_archived) {
        const activeOthers = store.accounts.filter(
          (a) => a.owner_id === ownerId && !a.is_archived && a.id !== accountId
        );
        if (activeOthers.length === 0) {
          throw new ConflictError(
            "Tidak dapat menghapus akun aktif terakhir.",
            "last_active_account"
          );
        }
      }

      store.accounts.splice(idx, 1);
      this.appendAudit(
        store,
        ownerId,
        "account",
        accountId,
        "delete",
        actor,
        { name: prev.name },
        prev as unknown as Record<string, unknown>,
        null
      );
      this.writeStore(store);
      return true;
    });
  }

  async listCategories(ownerId: string, includeArchived = true): Promise<Category[]> {
    const store = this.readStore();
    return store.categories.filter(
      (c) => c.owner_id === ownerId && (includeArchived || !c.is_archived)
    );
  }

  async getCategory(ownerId: string, categoryId: string): Promise<Category | null> {
    const store = this.readStore();
    return (
      store.categories.find((c) => c.owner_id === ownerId && c.id === categoryId) ?? null
    );
  }

  async getCategoryUsageCount(ownerId: string, categoryId: string): Promise<number> {
    const store = this.readStore();
    return this.computeCategoryUsage(store, ownerId, categoryId);
  }

  private computeCategoryUsage(store: LocalStoreData, ownerId: string, categoryId: string): number {
    const txRefs = store.transactions.filter(
      (t) =>
        t.owner_id === ownerId &&
        (t.category_id === categoryId || t.splits.some((s) => s.category_id === categoryId))
    ).length;
    const budgetRefs = store.budgets.filter(
      (b) => b.owner_id === ownerId && b.category_id === categoryId
    ).length;
    const recRefs = store.recurring_rules.filter(
      (r) => r.owner_id === ownerId && r.category_id === categoryId
    ).length;
    const childRefs = store.categories.filter(
      (c) => c.owner_id === ownerId && c.parent_id === categoryId
    ).length;
    return txRefs + budgetRefs + recRefs + childRefs;
  }

  async createCategory(
    ownerId: string,
    input: CreateCategoryInput,
    actor = ownerId
  ): Promise<Category> {
    return this.withLock(() => {
      const store = this.readStore();
      if (input.parent_id) {
        const parentOwned = store.categories.some(
          (c) => c.id === input.parent_id && c.owner_id === ownerId
        );
        if (!parentOwned) throw new ValidationError("Parent category not found");
      }
      const ts = nowIso();
      const cat: Category = {
        id: crypto.randomUUID(),
        owner_id: ownerId,
        name: input.name.trim(),
        kind: input.kind,
        parent_id: input.parent_id ?? null,
        icon: input.icon ?? "tag",
        color: input.color ?? "primary",
        is_archived: false,
        created_at: ts,
        updated_at: ts,
      };
      store.categories.push(cat);
      this.appendAudit(
        store,
        ownerId,
        "category",
        cat.id,
        "create",
        actor,
        { name: cat.name },
        null,
        cat as unknown as Record<string, unknown>
      );
      this.writeStore(store);
      return cat;
    });
  }

  async updateCategory(
    ownerId: string,
    categoryId: string,
    input: UpdateCategoryInput,
    actor = ownerId
  ): Promise<Category | null> {
    return this.withLock(() => {
      const store = this.readStore();
      const idx = store.categories.findIndex(
        (c) => c.owner_id === ownerId && c.id === categoryId
      );
      if (idx < 0) return null;
      const prev = store.categories[idx];

      if (input.parent_id === categoryId) {
        throw new ValidationError("Kategori tidak dapat menjadi parent dirinya sendiri.");
      }
      if (input.parent_id) {
        const parentOwned = store.categories.some(
          (c) => c.id === input.parent_id && c.owner_id === ownerId
        );
        if (!parentOwned) {
          throw new ValidationError("Kategori induk tidak ditemukan.");
        }
      }
      if (input.kind && input.kind !== prev.kind) {
        if (this.computeCategoryUsage(store, ownerId, categoryId) > 0) {
          throw new ConflictError(
            "Jenis kategori yang sudah dipakai transaksi/budget tidak dapat diubah karena dapat merusak histori.",
            "category_kind_locked"
          );
        }
      }

      const patchClean: Partial<Category> = {};
      if (input.name !== undefined) patchClean.name = input.name.trim();
      if (input.kind !== undefined) patchClean.kind = input.kind;
      if (input.parent_id !== undefined) patchClean.parent_id = input.parent_id;
      if (input.icon !== undefined) patchClean.icon = input.icon;
      if (input.color !== undefined) patchClean.color = input.color;
      if (input.is_archived !== undefined) patchClean.is_archived = input.is_archived;

      const updated: Category = {
        ...prev,
        ...patchClean,
        updated_at: nowIso(),
      };
      store.categories[idx] = updated;
      const action: AuditLog["action"] =
        input.is_archived === true && !prev.is_archived
          ? "archive"
          : input.is_archived === false && prev.is_archived
            ? "unarchive"
            : "edit";
      this.appendAudit(
        store,
        ownerId,
        "category",
        categoryId,
        action,
        actor,
        input as Record<string, unknown>,
        prev as unknown as Record<string, unknown>,
        updated as unknown as Record<string, unknown>,
        input.reason?.trim() || null
      );
      this.writeStore(store);
      return updated;
    });
  }

  async deleteCategory(
    ownerId: string,
    categoryId: string,
    actor = ownerId
  ): Promise<boolean> {
    return this.withLock(() => {
      const store = this.readStore();
      const idx = store.categories.findIndex(
        (c) => c.owner_id === ownerId && c.id === categoryId
      );
      if (idx < 0) return false;
      const prev = store.categories[idx];

      if (this.computeCategoryUsage(store, ownerId, categoryId) > 0) {
        throw new ConflictError(
          "Kategori yang sudah direferensikan tidak dapat dihapus permanen. Gunakan arsip.",
          "category_in_use"
        );
      }

      store.categories.splice(idx, 1);
      this.appendAudit(
        store,
        ownerId,
        "category",
        categoryId,
        "delete",
        actor,
        { name: prev.name },
        prev as unknown as Record<string, unknown>,
        null
      );
      this.writeStore(store);
      return true;
    });
  }

  async listTransactions(ownerId: string): Promise<Transaction[]> {
    const store = this.readStore();
    return store.transactions.filter((t) => t.owner_id === ownerId && !t.deleted_at);
  }

  async listTransactionsPage(
    ownerId: string,
    query: TransactionPageQuery
  ): Promise<TransactionPageResult> {
    const store = this.readStore();
    const ownerTxs = store.transactions.filter((t) => t.owner_id === ownerId && !t.deleted_at);
    const draftCount = ownerTxs.filter(
      (t) =>
        isPendingDraftTransaction(t) &&
        (!query.currency ? true : t.currency === query.currency)
    ).length;
    const filtered = filterTransactions(ownerTxs, {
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

  async getDashboardReadModel(
    ownerId: string,
    input: DashboardReadModelInput
  ): Promise<DashboardReadModel> {
    const store = this.readStore();
    const recentLimit = Math.max(0, Math.min(input.recentLimit ?? 12, 12));

    const ownerTxs = store.transactions
      .filter((t) => t.owner_id === ownerId && !t.deleted_at)
      .sort(compareTransactionsDesc);

    const balanceLedgerRows = ownerTxs.map((t) => ({
      id: t.id,
      owner_id: t.owner_id,
      local_date: t.local_date,
      type: t.type,
      status: t.status,
      is_expected: t.is_expected,
      is_refund: t.is_refund,
      account_id: t.account_id,
      destination_account_id: t.destination_account_id,
      amount_minor: t.amount_minor,
      currency: t.currency,
      adjustment_direction: t.adjustment_direction,
      reverses_transaction_id: t.reverses_transaction_id ?? null,
      category_id: t.category_id,
      deleted_at: t.deleted_at,
    }));

    const splitCategoryRefs = ownerTxs.flatMap((t) =>
      (t.splits ?? []).map((s) => ({
        transaction_id: t.id,
        category_id: s.category_id ?? null,
      }))
    );

    const periodTransactions = ownerTxs.filter(
      (t) =>
        t.local_date >= input.periodStartDate &&
        t.local_date <= input.periodEndDate
    );
    const drafts = ownerTxs.filter((t) => t.status === "draft");
    const recentPosted = ownerTxs
      .filter((t) => t.status === "posted" && !t.voided_at && !t.reverses_transaction_id)
      .slice(0, recentLimit);

    const byId = new Map(ownerTxs.map((t) => [t.id, t]));
    const contextMap = new Map<string, Transaction>();
    for (const tx of drafts) contextMap.set(tx.id, tx);
    for (const tx of recentPosted) contextMap.set(tx.id, tx);
    for (const tx of Array.from(contextMap.values())) {
      for (const linkedId of [tx.reverses_transaction_id, tx.reversal_transaction_id]) {
        if (!linkedId || contextMap.has(linkedId)) continue;
        const linked = byId.get(linkedId);
        if (linked) contextMap.set(linked.id, linked);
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

  async getReportsReadModel(
    ownerId: string,
    input: ReportsReadModelInput
  ): Promise<ReportsReadModel> {
    const store = this.readStore();
    const ownerTxs = store.transactions
      .filter((t) => t.owner_id === ownerId && !t.deleted_at)
      .sort(compareTransactionsDesc);

    const balanceLedgerRows = ownerTxs.map((t) => ({
      id: t.id,
      owner_id: t.owner_id,
      local_date: t.local_date,
      type: t.type,
      status: t.status,
      is_expected: t.is_expected,
      is_refund: t.is_refund,
      account_id: t.account_id,
      destination_account_id: t.destination_account_id,
      amount_minor: t.amount_minor,
      currency: t.currency,
      adjustment_direction: t.adjustment_direction,
      reverses_transaction_id: t.reverses_transaction_id ?? null,
      category_id: t.category_id,
      deleted_at: t.deleted_at,
    }));

    const splitAmountRefs = input.includeSplitAmounts
      ? ownerTxs.flatMap((t) =>
          (t.splits ?? []).map((s) => ({
            transaction_id: t.id,
            category_id: s.category_id ?? null,
            amount_minor: s.amount_minor,
          }))
        )
      : [];

    const periodTransactions = ownerTxs.filter(
      (t) =>
        t.local_date >= input.periodStartDate &&
        t.local_date <= input.periodEndDate
    );
    const periodIds = new Set(periodTransactions.map((t) => t.id));
    const byId = new Map(ownerTxs.map((t) => [t.id, t]));
    const linkedMap = new Map<string, Transaction>();
    for (const tx of periodTransactions) {
      for (const linkedId of [tx.reverses_transaction_id, tx.reversal_transaction_id]) {
        if (!linkedId || periodIds.has(linkedId) || linkedMap.has(linkedId)) continue;
        const linked = byId.get(linkedId);
        if (linked) linkedMap.set(linked.id, linked);
      }
    }

    return {
      balance_ledger_rows: balanceLedgerRows,
      split_amount_refs: splitAmountRefs,
      period_transactions: periodTransactions,
      linked_transactions: Array.from(linkedMap.values()),
    };
  }

  async getTransaction(ownerId: string, txId: string): Promise<Transaction | null> {
    const store = this.readStore();
    return (
      store.transactions.find(
        (t) => t.owner_id === ownerId && t.id === txId && !t.deleted_at
      ) ?? null
    );
  }

  async findTransactionByIdempotency(
    ownerId: string,
    idempotencyKey: string
  ): Promise<Transaction | null> {
    const store = this.readStore();
    return (
      store.transactions.find(
        (t) =>
          t.owner_id === ownerId &&
          t.idempotency_key === idempotencyKey &&
          !t.deleted_at
      ) ?? null
    );
  }

  async findTransactionByProvenance(
    ownerId: string,
    sourceSystem: string,
    sourceExternalId: string
  ): Promise<Transaction | null> {
    const sys = sourceSystem.trim();
    const ext = sourceExternalId.trim();
    if (!sys || !ext) return null;
    const store = this.readStore();
    return (
      store.transactions.find(
        (t) =>
          t.owner_id === ownerId &&
          t.source_system === sys &&
          t.source_external_id === ext &&
          !t.deleted_at
      ) ?? null
    );
  }

  async createTransaction(
    ownerId: string,
    input: CreateTransactionInput,
    actor = ownerId
  ): Promise<{ transaction: Transaction; deduplicated: boolean }> {
    return this.withLock(() => {
      const store = this.readStore();
      const provenance = normalizeTransactionProvenance(input);

      if (provenance.source_system && provenance.source_external_id) {
        const existingByProvenance = store.transactions.find(
          (t) =>
            t.owner_id === ownerId &&
            t.source_system === provenance.source_system &&
            t.source_external_id === provenance.source_external_id &&
            !t.deleted_at
        );
        if (existingByProvenance) {
          const existingChecksum = existingByProvenance.source_checksum ?? null;
          if (existingChecksum !== provenance.source_checksum) {
            throw new ConflictError(
              "Transaksi impor untuk sumber ini sudah ada dengan checksum berbeda.",
              "provenance_checksum_mismatch"
            );
          }
          return { transaction: existingByProvenance, deduplicated: true };
        }
      }

      if (input.idempotency_key) {
        const existing = store.transactions.find(
          (t) =>
            t.owner_id === ownerId &&
            t.idempotency_key === input.idempotency_key &&
            !t.deleted_at
        );
        if (existing) {
          return { transaction: existing, deduplicated: true };
        }
      }

      if (
        input.type === "adjustment" &&
        !(input.description || "").trim() &&
        !(input.notes || "").trim()
      ) {
        throw new Error("Adjustment transaction requires an explicit reason.");
      }

      const sourceAcc = store.accounts.find(
        (a) => a.id === input.account_id && a.owner_id === ownerId
      );
      if (!sourceAcc) throw new Error("Source account not found or unauthorized");

      let destAccId: string | null = null;
      let transferGroupId: string | null = null;
      if (input.type === "transfer") {
        if (!input.destination_account_id || input.destination_account_id === input.account_id) {
          throw new Error("Transfer requires a distinct destination account");
        }
        const destAcc = store.accounts.find(
          (a) => a.id === input.destination_account_id && a.owner_id === ownerId
        );
        if (!destAcc) throw new Error("Destination account not found or unauthorized");
        destAccId = destAcc.id;
        transferGroupId = crypto.randomUUID();
      }

      let categorySnapshot: string | null = null;
      if (input.category_id && input.type !== "transfer") {
        const cat = store.categories.find(
          (c) => c.id === input.category_id && c.owner_id === ownerId
        );
        if (!cat) throw new Error("Category not found or unauthorized");
        categorySnapshot = cat.name;
      }

      if (input.receipt_id) {
        const rec = store.receipt_uploads.find(
          (r) => r.id === input.receipt_id && r.owner_id === ownerId
        );
        if (!rec) throw new Error("Receipt not found or unauthorized");
      }

      const amountMinor = assertIntegerMinor(input.amount_minor, "amount_minor");
      if (amountMinor <= 0) throw new Error("amount_minor must be > 0");

      const txId = crypto.randomUUID();
      const splits = (input.splits ?? []).map((s) => {
        let catName: string | null = null;
        if (s.category_id) {
          const scat = store.categories.find(
            (c) => c.id === s.category_id && c.owner_id === ownerId
          );
          if (!scat) throw new Error("Split category not found or unauthorized");
          catName = scat.name;
        }
        return {
          id: crypto.randomUUID(),
          owner_id: ownerId,
          transaction_id: txId,
          category_id: s.category_id ?? null,
          category_name_snapshot: catName,
          amount_minor: assertIntegerMinor(s.amount_minor, "split.amount_minor"),
          description: s.description ?? "",
        };
      });

      if (splits.length > 0) {
        const splitTotal = splits.reduce((acc, s) => acc + s.amount_minor, 0);
        if (splitTotal !== amountMinor) {
          throw new Error("Split amounts must equal transaction amount");
        }
      }

      const ts = nowIso();
      const tx: Transaction = {
        id: txId,
        owner_id: ownerId,
        occurred_at: input.occurred_at ?? localDateToJakartaNoonIso(input.local_date),
        local_date: input.local_date,
        type: input.type,
        status: input.status,
        is_expected: Boolean(input.is_expected),
        is_refund: Boolean(input.is_refund),
        adjustment_direction:
          input.type === "adjustment" ? input.adjustment_direction ?? "credit" : null,
        account_id: sourceAcc.id,
        destination_account_id: destAccId,
        transfer_group_id: transferGroupId,
        amount_minor: amountMinor,
        currency: input.currency ?? sourceAcc.currency ?? "IDR",
        category_id: input.type === "transfer" ? null : input.category_id ?? null,
        category_name_snapshot: input.type === "transfer" ? null : categorySnapshot,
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
        tags: input.tags ?? [],
        splits,
        deleted_at: null,
        edited_at: null,
        edited_by: null,
        edit_count: 0,
        last_correction_key: null,
        created_at: ts,
        updated_at: ts,
      };

      store.transactions.push(tx);
      this.appendAudit(
        store,
        ownerId,
        "transaction",
        tx.id,
        tx.status === "posted" ? "post" : "create",
        actor,
        { type: tx.type, amount_minor: tx.amount_minor, status: tx.status },
        null,
        tx as unknown as Record<string, unknown>
      );
      this.writeStore(store);
      return { transaction: tx, deduplicated: false };
    });
  }

  async updateTransaction(
    ownerId: string,
    txId: string,
    input: UpdateTransactionInput,
    actor = ownerId
  ): Promise<Transaction | null> {
    const isSimplePost =
      input.status === "posted" &&
      Object.keys(input).every((k) => k === "status" || (input as Record<string, unknown>)[k] === undefined);

    if (isSimplePost) {
      return this.postDraft(ownerId, txId, actor);
    }

    return this.withLock(() => {
      const store = this.readStore();
      const idx = store.transactions.findIndex(
        (t) => t.owner_id === ownerId && t.id === txId && !t.deleted_at
      );
      if (idx < 0) return null;
      const prev = store.transactions[idx];

      assertCanEditTransaction(prev);

      const nextType = input.type ?? prev.type;
      const nextDesc = input.description !== undefined ? input.description : prev.description;
      const nextNotes = input.notes !== undefined ? input.notes : prev.notes;
      if (nextType === "adjustment" && !nextDesc.trim() && !nextNotes.trim()) {
        throw new Error("Adjustment transaction requires an explicit reason.");
      }

      const nextAccountId = input.account_id ?? prev.account_id;
      const acc = store.accounts.find(
        (a) => a.id === nextAccountId && a.owner_id === ownerId
      );
      if (!acc) throw new Error("Account not found or unauthorized");
      if (acc.currency !== prev.currency) {
        throw new ValidationError("Mata uang akun tidak sesuai dengan draf.", "currency_mismatch");
      }
      if (acc.is_archived && acc.id !== prev.account_id) {
        throw new ValidationError("Akun yang diarsipkan tidak dapat dipilih.", "archived_account");
      }

      let nextDestId =
        input.destination_account_id !== undefined
          ? input.destination_account_id
          : prev.destination_account_id;
      let nextTransferGroup = prev.transfer_group_id;

      if (nextType === "transfer") {
        if (!nextDestId || nextDestId === nextAccountId) {
          throw new Error("Transfer requires a distinct destination account");
        }
        const destAcc = store.accounts.find(
          (a) => a.id === nextDestId && a.owner_id === ownerId
        );
        if (!destAcc) throw new Error("Destination account not found or unauthorized");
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
        nextTransferGroup = nextTransferGroup ?? crypto.randomUUID();
      } else {
        nextDestId = null;
        nextTransferGroup = null;
      }

      let nextCatId =
        input.category_id !== undefined ? input.category_id : prev.category_id;
      let nextCatSnap = prev.category_name_snapshot;
      if (nextType === "transfer") {
        nextCatId = null;
        nextCatSnap = null;
      } else if (nextCatId) {
        const cat = store.categories.find(
          (c) => c.id === nextCatId && c.owner_id === ownerId
        );
        if (!cat) throw new Error("Category not found or unauthorized");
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
        nextCatSnap = cat.name;
      } else {
        nextCatSnap = null;
      }

      const nextAmount =
        input.amount_minor !== undefined
          ? assertIntegerMinor(input.amount_minor, "amount_minor")
          : prev.amount_minor;
      if (nextAmount <= 0) throw new Error("amount_minor must be > 0");

      const nextLocalDate = input.local_date ?? prev.local_date;
      const nextStatus = input.status ?? prev.status;

      const updatedSplits = input.splits
        ? input.splits.map((s) => {
            let catName: string | null = null;
            if (s.category_id) {
              const scat = store.categories.find(
                (c) => c.id === s.category_id && c.owner_id === ownerId
              );
              if (!scat) throw new Error("Split category not found or unauthorized");
              catName = scat.name;
            }
            return {
              id: crypto.randomUUID(),
              owner_id: ownerId,
              transaction_id: prev.id,
              category_id: s.category_id ?? null,
              category_name_snapshot: catName,
              amount_minor: assertIntegerMinor(s.amount_minor, "split.amount_minor"),
              description: s.description ?? "",
            };
          })
        : prev.splits;

      if (updatedSplits.length > 0) {
        const sum = updatedSplits.reduce((a, s) => a + s.amount_minor, 0);
        if (sum !== nextAmount) {
          throw new Error("Split amounts must equal transaction amount");
        }
      }

      const updated: Transaction = {
        ...prev,
        type: nextType,
        status: nextStatus,
        local_date: nextLocalDate,
        occurred_at:
          input.occurred_at ??
          (input.local_date ? localDateToJakartaNoonIso(nextLocalDate) : prev.occurred_at),
        is_expected:
          input.is_expected !== undefined ? input.is_expected : prev.is_expected,
        is_refund: input.is_refund !== undefined ? input.is_refund : prev.is_refund,
        adjustment_direction:
          nextType === "adjustment"
            ? input.adjustment_direction ?? prev.adjustment_direction ?? "credit"
            : null,
        account_id: nextAccountId,
        destination_account_id: nextDestId,
        transfer_group_id: nextTransferGroup,
        amount_minor: nextAmount,
        category_id: nextCatId,
        category_name_snapshot: nextCatSnap,
        merchant: input.merchant !== undefined ? input.merchant : prev.merchant,
        description: nextDesc,
        notes: nextNotes,
        tags: input.tags !== undefined ? input.tags : prev.tags,
        splits: updatedSplits,
        updated_at: nowIso(),
      };

      store.transactions[idx] = updated;
      const action = prev.status === "draft" && updated.status === "posted" ? "post" : "edit";
      this.appendAudit(
        store,
        ownerId,
        "transaction",
        txId,
        action,
        actor,
        { status: updated.status, amount_minor: updated.amount_minor },
        prev as unknown as Record<string, unknown>,
        updated as unknown as Record<string, unknown>
      );
      this.writeStore(store);
      return updated;
    });
  }

  async postDraft(
    ownerId: string,
    txId: string,
    actor = ownerId
  ): Promise<Transaction | null> {
    const res = await this.postDraftIfPending(ownerId, txId, actor);
    return res ? res.transaction : null;
  }

  async postDraftIfPending(
    ownerId: string,
    txId: string,
    actor = ownerId
  ): Promise<{ transaction: Transaction; already_posted: boolean } | null> {
    return this.withLock(() => {
      const store = this.readStore();
      const idx = store.transactions.findIndex(
        (t) => t.owner_id === ownerId && t.id === txId && !t.deleted_at
      );
      if (idx < 0) return null;
      const prev = store.transactions[idx];
      assertCanPostTransaction(prev);
      // Idempotent guard: already posted -> return unchanged without extra audit write
      if (prev.status === "posted") {
        return { transaction: prev, already_posted: true };
      }

      validateDraftForPosting({
        tx: prev,
        accounts: store.accounts.filter((a) => a.owner_id === ownerId),
        categories: store.categories.filter((c) => c.owner_id === ownerId),
      });

      const updated: Transaction = {
        ...prev,
        status: "posted",
        updated_at: nowIso(),
      };
      store.transactions[idx] = updated;
      this.appendAudit(
        store,
        ownerId,
        "transaction",
        txId,
        "post",
        actor,
        { status: "posted" },
        prev as unknown as Record<string, unknown>,
        updated as unknown as Record<string, unknown>
      );
      this.writeStore(store);
      return { transaction: updated, already_posted: false };
    });
  }

  async voidTransaction(
    ownerId: string,
    txId: string,
    reason: string,
    actor = ownerId
  ): Promise<{ original: Transaction; reversal: Transaction }> {
    return this.withLock(() => {
      const store = this.readStore();
      const idx = store.transactions.findIndex(
        (t) => t.owner_id === ownerId && t.id === txId && !t.deleted_at
      );
      if (idx < 0) {
        throw new NotFoundError("Transaksi tidak ditemukan.");
      }
      const prev = store.transactions[idx];
      const cleanReason = assertCanVoidTransaction(prev, reason);

      const ts = nowIso();
      const revId = crypto.randomUUID();
      const revSpec = buildReversalTransactionInput(prev, cleanReason);

      const reversal: Transaction = {
        ...prev,
        ...revSpec,
        id: revId,
        voided_at: null,
        voided_by: null,
        void_reason: null,
        reversal_transaction_id: null,
        reverses_transaction_id: prev.id,
        edited_at: null,
        edited_by: null,
        edit_count: 0,
        last_correction_key: null,
        idempotency_key: null,
        external_id: null,
        source_system: null,
        source_external_id: null,
        migration_batch_id: null,
        source_checksum: null,
        deleted_at: null,
        splits: prev.splits.map((s) => ({
          ...s,
          id: crypto.randomUUID(),
          transaction_id: revId,
        })),
        created_at: ts,
        updated_at: ts,
      };

      const originalUpdated: Transaction = {
        ...prev,
        voided_at: ts,
        voided_by: actor,
        void_reason: cleanReason,
        reversal_transaction_id: revId,
        updated_at: ts,
      };

      store.transactions[idx] = originalUpdated;
      store.transactions.push(reversal);

      this.appendAudit(
        store,
        ownerId,
        "transaction",
        prev.id,
        "void",
        actor,
        {
          original_transaction_id: prev.id,
          reversal_transaction_id: revId,
          void_reason: cleanReason,
        },
        prev as unknown as Record<string, unknown>,
        originalUpdated as unknown as Record<string, unknown>,
        cleanReason
      );
      this.appendAudit(
        store,
        ownerId,
        "transaction",
        revId,
        "post",
        actor,
        {
          reverses_transaction_id: prev.id,
          void_reason: cleanReason,
        },
        null,
        reversal as unknown as Record<string, unknown>,
        cleanReason
      );

      this.writeStore(store);
      return { original: originalUpdated, reversal };
    });
  }

  async correctTransaction(
    ownerId: string,
    txId: string,
    input: CorrectTransactionInput,
    actor = ownerId
  ): Promise<CorrectTransactionResult> {
    return this.withLock(() => {
      const store = this.readStore();
      const idx = store.transactions.findIndex(
        (t) => t.owner_id === ownerId && t.id === txId && !t.deleted_at
      );
      if (idx < 0) {
        throw new NotFoundError("Transaksi tidak ditemukan.");
      }
      const prev = store.transactions[idx];
      const idemKey = input.idempotency_key?.trim() || null;
      const reason = input.reason?.trim() || null;

      if (idemKey && idemKey.length > 128) {
        throw new ValidationError(
          "Idempotency-Key maksimal 128 karakter.",
          "invalid_idempotency_key"
        );
      }
      if (reason && reason.length > 300) {
        throw new ValidationError(
          "Alasan koreksi maksimal 300 karakter.",
          "invalid_reason"
        );
      }

      // Idempotency check BEFORE status/version checks so retries never double-apply
      if (
        idemKey &&
        (prev.last_correction_key === idemKey ||
          store.audit_logs.some(
            (log) =>
              log.owner_id === ownerId &&
              log.entity_id === prev.id &&
              (log.entity_type === "transactions" || log.entity_type === "transaction") &&
              log.action === "edit" &&
              (log.metadata as Record<string, unknown> | null)
                ?.correction_idempotency_key === idemKey
          ))
      ) {
        return {
          transaction: prev,
          deduplicated: true,
          no_op: false,
          strategy: "idempotent_replay",
          changed_fields: [],
        };
      }

      assertCanCorrectTransaction(prev);

      const currentEditCount = prev.edit_count ?? 0;
      if (
        input.expected_edit_count !== undefined &&
        currentEditCount !== input.expected_edit_count
      ) {
        throw new ConflictError(
          "Transaksi telah diubah oleh permintaan lain. Muat ulang detail transaksi lalu coba lagi.",
          "concurrent_edit_conflict"
        );
      }
      if (
        input.expected_updated_at !== undefined &&
        prev.updated_at !== input.expected_updated_at
      ) {
        throw new ConflictError(
          "Transaksi telah diubah oleh permintaan lain. Muat ulang detail transaksi lalu coba lagi.",
          "concurrent_edit_conflict"
        );
      }

      const plan = planTransactionCorrection({
        original: prev,
        input,
        accounts: store.accounts.filter((a) => a.owner_id === ownerId),
        categories: store.categories.filter((c) => c.owner_id === ownerId),
      });

      if (plan.no_op) {
        return {
          transaction: prev,
          deduplicated: false,
          no_op: true,
          strategy: plan.strategy,
          changed_fields: [],
        };
      }

      const ts = nowIso();
      const nextEditCount = currentEditCount + 1;
      const updated: Transaction = {
        ...prev,
        amount_minor: plan.next_values.amount_minor,
        description: plan.next_values.description,
        account_id: plan.next_values.account_id,
        destination_account_id: plan.next_values.destination_account_id,
        category_id: plan.next_values.category_id,
        category_name_snapshot: plan.next_values.category_name_snapshot,
        local_date: plan.next_values.local_date,
        occurred_at: plan.next_values.occurred_at,
        edited_at: ts,
        edited_by: actor,
        edit_count: nextEditCount,
        last_correction_key: idemKey ?? prev.last_correction_key ?? null,
        updated_at: ts,
      };

      store.transactions[idx] = updated;
      const auditMeta: Record<string, unknown> = {
        original_transaction_id: prev.id,
        correction_strategy: plan.strategy,
        changed_fields: plan.changed_fields,
        before_values: plan.before_values,
        after_values: plan.after_values,
        financial_impact: plan.financial_impact.accounts.map((acc) => ({
          account_id: acc.account_id,
          delta_minor: acc.delta_minor,
        })),
        edit_version: nextEditCount,
      };
      if (idemKey) {
        auditMeta.correction_idempotency_key = idemKey;
      }

      this.appendAudit(
        store,
        ownerId,
        "transactions",
        prev.id,
        "edit",
        actor,
        auditMeta,
        prev as unknown as Record<string, unknown>,
        updated as unknown as Record<string, unknown>,
        reason
      );

      this.writeStore(store);
      return {
        transaction: updated,
        deduplicated: false,
        no_op: false,
        strategy: plan.strategy,
        changed_fields: plan.changed_fields,
      };
    });
  }

  async softDeleteTransaction(
    ownerId: string,
    txId: string,
    actor = ownerId
  ): Promise<boolean> {
    return this.withLock(() => {
      const store = this.readStore();
      const idx = store.transactions.findIndex(
        (t) => t.owner_id === ownerId && t.id === txId && !t.deleted_at
      );
      if (idx < 0) return false;
      const prev = store.transactions[idx];
      assertCanDeleteTransaction(prev);

      const ts = nowIso();
      const linkedReceiptId = prev.receipt_id;
      const updated: Transaction = {
        ...prev,
        receipt_id: null,
        deleted_at: ts,
        updated_at: ts,
      };
      store.transactions[idx] = updated;

      if (linkedReceiptId) {
        const stillReferenced = store.transactions.some(
          (t) => t.owner_id === ownerId && t.id !== txId && !t.deleted_at && t.receipt_id === linkedReceiptId
        );
        if (!stillReferenced) {
          const recIdx = store.receipt_uploads.findIndex(
            (r) => r.owner_id === ownerId && r.id === linkedReceiptId
          );
          if (recIdx >= 0) {
            const rec = store.receipt_uploads[recIdx];
            if (rec.storage_path) {
              const resolved = this.resolveSafeReceiptPath(ownerId, rec.storage_path);
              if (fs.existsSync(resolved)) {
                fs.unlinkSync(resolved);
              }
            }
            store.receipt_uploads[recIdx] = {
              ...rec,
              storage_path: null,
              status: "deleted",
              deleted_at: ts,
              updated_at: ts,
            };
          }
        }
      }

      this.appendAudit(
        store,
        ownerId,
        "transaction",
        txId,
        "delete",
        actor,
        { status: "draft", receipt_unlinked: Boolean(linkedReceiptId) },
        prev as unknown as Record<string, unknown>,
        updated as unknown as Record<string, unknown>
      );
      this.writeStore(store);
      return true;
    });
  }

  async listBudgets(ownerId: string, monthKey?: string): Promise<Budget[]> {
    const store = this.readStore();
    return store.budgets.filter(
      (b) => b.owner_id === ownerId && (!monthKey || b.month_key === monthKey)
    );
  }

  async getBudget(ownerId: string, budgetId: string): Promise<Budget | null> {
    const store = this.readStore();
    return store.budgets.find((b) => b.owner_id === ownerId && b.id === budgetId) ?? null;
  }

  async upsertBudget(
    ownerId: string,
    input: { category_id: string; month_key: string; amount_minor: number }
  ): Promise<Budget> {
    return this.withLock(() => {
      const store = this.readStore();
      const cat = store.categories.find(
        (c) => c.id === input.category_id && c.owner_id === ownerId
      );
      if (!cat) throw new ValidationError("Category not found or unauthorized");
      const amt = assertIntegerMinor(input.amount_minor, "amount_minor");
      if (amt <= 0) throw new ValidationError("amount_minor must be > 0");
      const ts = nowIso();
      const idx = store.budgets.findIndex(
        (b) =>
          b.owner_id === ownerId &&
          b.category_id === input.category_id &&
          b.month_key === input.month_key
      );
      if (idx >= 0) {
        const prev = store.budgets[idx];
        const updated: Budget = {
          ...prev,
          amount_minor: amt,
          updated_at: ts,
        };
        store.budgets[idx] = updated;
        this.appendAudit(
          store,
          ownerId,
          "budget",
          updated.id,
          "edit",
          ownerId,
          { month_key: updated.month_key, category_id: updated.category_id },
          prev as unknown as Record<string, unknown>,
          updated as unknown as Record<string, unknown>
        );
        this.writeStore(store);
        return updated;
      }
      const created: Budget = {
        id: crypto.randomUUID(),
        owner_id: ownerId,
        category_id: input.category_id,
        month_key: input.month_key,
        amount_minor: amt,
        currency: "IDR",
        created_at: ts,
        updated_at: ts,
      };
      store.budgets.push(created);
      this.appendAudit(
        store,
        ownerId,
        "budget",
        created.id,
        "create",
        ownerId,
        { month_key: created.month_key, category_id: created.category_id },
        null,
        created as unknown as Record<string, unknown>
      );
      this.writeStore(store);
      return created;
    });
  }

  async updateBudget(
    ownerId: string,
    budgetId: string,
    amountMinor: number
  ): Promise<Budget | null> {
    return this.withLock(() => {
      const store = this.readStore();
      const idx = store.budgets.findIndex((b) => b.owner_id === ownerId && b.id === budgetId);
      if (idx < 0) return null;
      const amt = assertIntegerMinor(amountMinor, "amount_minor");
      if (amt <= 0) throw new ValidationError("amount_minor must be > 0");
      const prev = store.budgets[idx];
      const updated: Budget = {
        ...prev,
        amount_minor: amt,
        updated_at: nowIso(),
      };
      store.budgets[idx] = updated;
      this.appendAudit(
        store,
        ownerId,
        "budget",
        budgetId,
        "edit",
        ownerId,
        { month_key: updated.month_key },
        prev as unknown as Record<string, unknown>,
        updated as unknown as Record<string, unknown>
      );
      this.writeStore(store);
      return updated;
    });
  }

  async deleteBudget(ownerId: string, budgetId: string): Promise<boolean> {
    return this.withLock(() => {
      const store = this.readStore();
      const idx = store.budgets.findIndex((b) => b.owner_id === ownerId && b.id === budgetId);
      if (idx < 0) return false;
      const prev = store.budgets[idx];
      store.budgets.splice(idx, 1);
      this.appendAudit(
        store,
        ownerId,
        "budget",
        budgetId,
        "delete",
        ownerId,
        { month_key: prev.month_key, category_id: prev.category_id },
        prev as unknown as Record<string, unknown>,
        null
      );
      this.writeStore(store);
      return true;
    });
  }

  async listSavingsGoals(
    ownerId: string,
    includeArchived = false
  ): Promise<SavingsGoal[]> {
    const store = this.readStore();
    return store.savings_goals
      .filter((g) => g.owner_id === ownerId && (includeArchived || !g.is_archived))
      .map((g) => ({
        ...g,
        icon: g.icon ?? null,
        color: g.color ?? null,
        status: g.status ?? (g.is_archived ? "archived" : "active"),
      }));
  }

  async getSavingsGoal(ownerId: string, goalId: string): Promise<SavingsGoal | null> {
    const store = this.readStore();
    const g = store.savings_goals.find((x) => x.owner_id === ownerId && x.id === goalId);
    if (!g) return null;
    return {
      ...g,
      icon: g.icon ?? null,
      color: g.color ?? null,
      status: g.status ?? (g.is_archived ? "archived" : "active"),
    };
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
    return this.withLock(() => {
      const store = this.readStore();
      if (input.linked_account_id) {
        const acc = store.accounts.find(
          (a) => a.id === input.linked_account_id && a.owner_id === ownerId
        );
        if (!acc) throw new ValidationError("Linked account not found");
      }
      const ts = nowIso();
      const goal: SavingsGoal = {
        id: crypto.randomUUID(),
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
        currency: "IDR",
        icon: input.icon ?? DEFAULT_TARGET_ICON,
        color: input.color ?? DEFAULT_TARGET_COLOR,
        status: "active",
        completed_at: null,
        cancelled_at: null,
        is_archived: false,
        created_at: ts,
        updated_at: ts,
      };
      store.savings_goals.push(goal);
      this.appendAudit(
        store,
        ownerId,
        "savings_goal",
        goal.id,
        "create",
        ownerId,
        { name: goal.name },
        null,
        goal as unknown as Record<string, unknown>
      );
      this.writeStore(store);
      return goal;
    });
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
    return this.withLock(() => {
      const store = this.readStore();
      const idx = store.savings_goals.findIndex(
        (g) => g.owner_id === ownerId && g.id === goalId
      );
      if (idx < 0) return null;
      const prev = store.savings_goals[idx];
      if (patch.linked_account_id) {
        const acc = store.accounts.find(
          (a) => a.id === patch.linked_account_id && a.owner_id === ownerId
        );
        if (!acc) throw new ValidationError("Linked account not found or unauthorized");
      }

      const ts = nowIso();
      const transition = validateSavingsGoalTransition(prev, patch, ts);

      const updated: SavingsGoal = {
        ...prev,
        ...patch,
        name: patch.name !== undefined ? patch.name.trim() : prev.name,
        icon: patch.icon !== undefined ? patch.icon : (prev.icon ?? null),
        color: patch.color !== undefined ? patch.color : (prev.color ?? null),
        target_amount_minor:
          patch.target_amount_minor !== undefined
            ? assertIntegerMinor(patch.target_amount_minor, "target_amount_minor")
            : prev.target_amount_minor,
        current_saved_minor:
          patch.current_saved_minor !== undefined
            ? assertIntegerMinor(patch.current_saved_minor, "current_saved_minor")
            : prev.current_saved_minor,
        status: transition.status,
        is_archived: transition.is_archived,
        completed_at: transition.completed_at,
        cancelled_at: transition.cancelled_at,
        updated_at: ts,
      };
      store.savings_goals[idx] = updated;
      const action: AuditLog["action"] =
        updated.is_archived && !prev.is_archived
          ? "archive"
          : !updated.is_archived && prev.is_archived
            ? "unarchive"
            : "edit";
      this.appendAudit(
        store,
        ownerId,
        "savings_goal",
        goalId,
        action,
        ownerId,
        { status: updated.status },
        prev as unknown as Record<string, unknown>,
        updated as unknown as Record<string, unknown>
      );
      this.writeStore(store);
      return updated;
    });
  }

  async deleteSavingsGoal(ownerId: string, goalId: string): Promise<boolean> {
    return this.withLock(() => {
      const store = this.readStore();
      const idx = store.savings_goals.findIndex(
        (g) => g.owner_id === ownerId && g.id === goalId
      );
      if (idx < 0) return false;
      const prev = store.savings_goals[idx];
      assertCanDeleteSavingsGoal(prev);
      store.savings_goals.splice(idx, 1);
      this.appendAudit(
        store,
        ownerId,
        "savings_goal",
        goalId,
        "delete",
        ownerId,
        { name: prev.name },
        prev as unknown as Record<string, unknown>,
        null
      );
      this.writeStore(store);
      return true;
    });
  }

  async listRecurringRules(ownerId: string): Promise<RecurringRule[]> {
    const store = this.readStore();
    return store.recurring_rules.filter((r) => r.owner_id === ownerId);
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
    return this.withLock(() => {
      const store = this.readStore();
      const ts = nowIso();
      const receiptId = crypto.randomUUID();
      let storagePath: string | null = null;
      let deletedAt: string | null = null;
      let finalStatus = params.status;

      if (params.retention_policy !== "delete_after_extraction") {
        const ownerFolder = path.join(this.receiptsDir, ownerId);
        fs.mkdirSync(ownerFolder, { recursive: true });
        const ext =
          params.mime_type === "image/png"
            ? "png"
            : params.mime_type === "image/webp"
              ? "webp"
              : params.mime_type === "application/pdf"
                ? "pdf"
                : "jpg";
        const fileName = `${receiptId}.${ext}`;
        storagePath = `${ownerId}/${fileName}`;
        fs.writeFileSync(path.join(ownerFolder, fileName), params.bytes);
      } else {
        deletedAt = ts;
        finalStatus = "deleted";
      }

      const row: ReceiptUpload = {
        id: receiptId,
        owner_id: ownerId,
        storage_path: storagePath,
        mime_type: params.mime_type,
        file_size_bytes: params.file_size_bytes,
        original_filename: params.original_filename,
        retention_policy: params.retention_policy,
        status: finalStatus,
        extracted_payload: params.extracted_payload,
        deleted_at: deletedAt,
        created_at: ts,
        updated_at: ts,
      };

      store.receipt_uploads.push(row);
      this.appendAudit(store, ownerId, "receipt", receiptId, "create", ownerId, {
        retention_policy: params.retention_policy,
      });
      this.writeStore(store);
      return row;
    });
  }

  async listReceiptUploads(ownerId: string): Promise<ReceiptWithLink[]> {
    const store = this.readStore();
    return store.receipt_uploads
      .filter((r) => r.owner_id === ownerId && !r.deleted_at)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((r) => {
        const linked = store.transactions.find(
          (t) => t.owner_id === ownerId && !t.deleted_at && t.receipt_id === r.id
        );
        return {
          ...r,
          linked_transaction_id: linked?.id ?? null,
          linked_transaction_status: linked?.status ?? null,
        };
      });
  }

  async getReceiptUpload(
    ownerId: string,
    receiptId: string
  ): Promise<ReceiptUpload | null> {
    const store = this.readStore();
    return (
      store.receipt_uploads.find(
        (r) => r.owner_id === ownerId && r.id === receiptId
      ) ?? null
    );
  }

  async getReceiptWithLink(
    ownerId: string,
    receiptId: string
  ): Promise<ReceiptWithLink | null> {
    const store = this.readStore();
    const rec = store.receipt_uploads.find(
      (r) => r.owner_id === ownerId && r.id === receiptId
    );
    if (!rec) return null;
    const linked = store.transactions.find(
      (t) => t.owner_id === ownerId && !t.deleted_at && t.receipt_id === rec.id
    );
    return {
      ...rec,
      linked_transaction_id: linked?.id ?? null,
      linked_transaction_status: linked?.status ?? null,
    };
  }

  async updateReceiptMetadata(
    ownerId: string,
    receiptId: string,
    patch: { original_filename?: string; retention_policy?: ReceiptRetentionPolicy }
  ): Promise<ReceiptUpload | null> {
    return this.withLock(() => {
      const store = this.readStore();
      const idx = store.receipt_uploads.findIndex(
        (r) => r.owner_id === ownerId && r.id === receiptId && !r.deleted_at
      );
      if (idx < 0) return null;
      const prev = store.receipt_uploads[idx];
      const updated: ReceiptUpload = {
        ...prev,
        ...(patch.original_filename !== undefined
          ? { original_filename: patch.original_filename.trim() }
          : {}),
        ...(patch.retention_policy !== undefined
          ? { retention_policy: patch.retention_policy }
          : {}),
        updated_at: nowIso(),
      };
      store.receipt_uploads[idx] = updated;
      this.appendAudit(
        store,
        ownerId,
        "receipt",
        receiptId,
        "edit",
        ownerId,
        patch as Record<string, unknown>,
        prev as unknown as Record<string, unknown>,
        updated as unknown as Record<string, unknown>
      );
      this.writeStore(store);
      return updated;
    });
  }

  async createSignedReceiptUrl(
    ownerId: string,
    receiptId: string,
    expiresInSeconds = 60
  ): Promise<{ signed_url: string; expires_in_seconds: number } | null> {
    const receipt = await this.getReceiptUpload(ownerId, receiptId);
    if (!receipt || !receipt.storage_path || receipt.deleted_at) return null;
    const { token, expiresInSeconds: ttl } = signReceiptDownloadToken({
      receiptId,
      ownerId,
      expiresInSeconds,
    });
    return {
      signed_url: `/api/receipts/${receiptId}?token=${encodeURIComponent(token)}`,
      expires_in_seconds: ttl,
    };
  }

  private resolveSafeReceiptPath(ownerId: string, storagePath: string): string {
    if (storagePath.includes("\0") || storagePath.startsWith("/") || storagePath.includes("..")) {
      throw new ValidationError("Invalid receipt storage path.", "invalid_storage_path");
    }
    const ownerBase = path.resolve(this.receiptsDir, ownerId);
    const resolved = path.resolve(this.receiptsDir, storagePath);
    if (!resolved.startsWith(ownerBase + path.sep)) {
      throw new ValidationError("Invalid receipt storage path.", "invalid_storage_path");
    }
    return resolved;
  }

  async readReceiptBytes(
    ownerId: string,
    receiptId: string
  ): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
    const receipt = await this.getReceiptUpload(ownerId, receiptId);
    if (!receipt || !receipt.storage_path || receipt.deleted_at) return null;
    const ownerBase = path.resolve(this.receiptsDir, ownerId);
    const resolved = path.resolve(this.receiptsDir, receipt.storage_path);
    if (!resolved.startsWith(ownerBase + path.sep)) {
      return null;
    }
    if (!fs.existsSync(resolved)) return null;
    return {
      bytes: new Uint8Array(fs.readFileSync(resolved)),
      mimeType: receipt.mime_type,
    };
  }

  async deleteReceiptBinary(
    ownerId: string,
    receiptId: string,
    status: ReceiptUpload["status"] = "deleted"
  ): Promise<boolean> {
    return this.withLock(() => {
      const store = this.readStore();
      const idx = store.receipt_uploads.findIndex(
        (r) => r.owner_id === ownerId && r.id === receiptId
      );
      if (idx < 0) return false;
      const receipt = store.receipt_uploads[idx];
      if (receipt.storage_path) {
        const resolved = this.resolveSafeReceiptPath(ownerId, receipt.storage_path);
        if (fs.existsSync(resolved)) {
          fs.unlinkSync(resolved);
        }
      }
      store.receipt_uploads[idx] = {
        ...receipt,
        storage_path: null,
        status,
        deleted_at: nowIso(),
        updated_at: nowIso(),
      };
      this.appendAudit(store, ownerId, "receipt", receiptId, "delete", ownerId, {
        status,
      });
      this.writeStore(store);
      return true;
    });
  }

  async deleteReceiptSafe(ownerId: string, receiptId: string): Promise<boolean> {
    return this.withLock(() => {
      const store = this.readStore();
      const idx = store.receipt_uploads.findIndex(
        (r) => r.owner_id === ownerId && r.id === receiptId
      );
      if (idx < 0) return false;
      const receipt = store.receipt_uploads[idx];

      const linkedPosted = store.transactions.some(
        (t) =>
          t.owner_id === ownerId &&
          !t.deleted_at &&
          t.receipt_id === receiptId &&
          t.status === "posted"
      );
      if (linkedPosted) {
        throw new ConflictError(
          "Struk terhubung ke transaksi posted dan tidak dapat dihapus.",
          "receipt_linked_to_posted"
        );
      }

      const ts = nowIso();
      let unlinkedDraftCount = 0;
      store.transactions = store.transactions.map((t) => {
        if (t.owner_id === ownerId && !t.deleted_at && t.receipt_id === receiptId && t.status === "draft") {
          unlinkedDraftCount += 1;
          return { ...t, receipt_id: null, updated_at: ts };
        }
        return t;
      });

      if (receipt.storage_path) {
        const resolved = this.resolveSafeReceiptPath(ownerId, receipt.storage_path);
        if (fs.existsSync(resolved)) {
          fs.unlinkSync(resolved);
        }
      }

      store.receipt_uploads.splice(idx, 1);
      this.appendAudit(
        store,
        ownerId,
        "receipt",
        receiptId,
        "delete",
        ownerId,
        { unlinked_drafts: unlinkedDraftCount, storage_removed: Boolean(receipt.storage_path) },
        receipt as unknown as Record<string, unknown>,
        null
      );
      this.writeStore(store);
      return true;
    });
  }

  async logAiExtractionJob(
    ownerId: string,
    job: Omit<AiExtractionJob, "id" | "owner_id" | "created_at">
  ): Promise<AiExtractionJob> {
    return this.withLock(() => {
      const store = this.readStore();
      const record: AiExtractionJob = {
        id: crypto.randomUUID(),
        owner_id: ownerId,
        ...job,
        created_at: nowIso(),
      };
      store.ai_extraction_jobs.push(record);
      this.writeStore(store);
      return record;
    });
  }

  async logImportJob(
    ownerId: string,
    job: Omit<ImportJob, "id" | "owner_id" | "created_at">
  ): Promise<ImportJob> {
    return this.withLock(() => {
      const store = this.readStore();
      const record: ImportJob = {
        id: crypto.randomUUID(),
        owner_id: ownerId,
        ...job,
        created_at: nowIso(),
      };
      store.import_jobs.push(record);
      this.appendAudit(store, ownerId, "import_job", record.id, "import", ownerId, {
        imported_rows: job.imported_rows,
        duplicate_rows: job.duplicate_rows,
        error_rows: job.error_rows,
      });
      this.writeStore(store);
      return record;
    });
  }

  async listPersonalTokens(ownerId: string): Promise<PersonalApiToken[]> {
    const store = this.readStore();
    return store.personal_api_tokens
      .filter((t) => t.owner_id === ownerId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  async createPersonalToken(
    ownerId: string,
    input: { label: string; token_hash: string; token_prefix: string }
  ): Promise<PersonalApiToken> {
    return this.withLock(() => {
      const store = this.readStore();
      const token: PersonalApiToken = {
        id: crypto.randomUUID(),
        owner_id: ownerId,
        label: input.label.trim() || "iPhone Shortcut",
        token_hash: input.token_hash,
        token_prefix: input.token_prefix,
        last_used_at: null,
        revoked_at: null,
        created_at: nowIso(),
      };
      store.personal_api_tokens.push(token);
      this.appendAudit(
        store,
        ownerId,
        "personal_api_token",
        token.id,
        "create",
        ownerId,
        { label: token.label, token_prefix: token.token_prefix }
      );
      this.writeStore(store);
      return token;
    });
  }

  async revokePersonalToken(ownerId: string, tokenId: string): Promise<boolean> {
    return this.withLock(() => {
      const store = this.readStore();
      const idx = store.personal_api_tokens.findIndex(
        (t) => t.owner_id === ownerId && t.id === tokenId && !t.revoked_at
      );
      if (idx < 0) return false;
      store.personal_api_tokens[idx] = {
        ...store.personal_api_tokens[idx],
        revoked_at: nowIso(),
      };
      this.appendAudit(
        store,
        ownerId,
        "personal_api_token",
        tokenId,
        "revoke",
        ownerId,
        null
      );
      this.writeStore(store);
      return true;
    });
  }

  async verifyPersonalTokenHash(
    tokenHash: string
  ): Promise<{ token: PersonalApiToken; owner_id: string } | null> {
    const store = this.readStore();
    const tok = store.personal_api_tokens.find(
      (t) => t.token_hash === tokenHash && !t.revoked_at
    );
    if (!tok) return null;
    return { token: tok, owner_id: tok.owner_id };
  }

  async touchPersonalToken(tokenId: string): Promise<void> {
    return this.withLock(() => {
      const store = this.readStore();
      const idx = store.personal_api_tokens.findIndex((t) => t.id === tokenId);
      if (idx >= 0) {
        store.personal_api_tokens[idx] = {
          ...store.personal_api_tokens[idx],
          last_used_at: nowIso(),
        };
        this.writeStore(store);
      }
    });
  }

  async checkAndIncrementRateLimit(
    bucketKey: string,
    limit: number,
    windowSeconds: number
  ): Promise<boolean> {
    return this.withLock(() => {
      const store = this.readStore();
      const nowMs = Date.now();
      const existing = store.rate_limits[bucketKey];
      if (!existing || nowMs - existing.windowStartMs > windowSeconds * 1000) {
        store.rate_limits[bucketKey] = { windowStartMs: nowMs, count: 1 };
        this.writeStore(store);
        return true;
      }
      if (existing.count >= limit) {
        return false;
      }
      store.rate_limits[bucketKey] = {
        windowStartMs: existing.windowStartMs,
        count: existing.count + 1,
      };
      this.writeStore(store);
      return true;
    });
  }

  async listAuditLogs(
    ownerId: string,
    limit = 50,
    filters?: { entityType?: string; entityId?: string }
  ): Promise<AuditLog[]> {
    const store = this.readStore();
    return store.audit_logs
      .filter((l) => {
        if (l.owner_id !== ownerId) return false;
        if (filters?.entityType) {
          const matchesExact = l.entity_type === filters.entityType;
          const matchesTxAlias =
            (filters.entityType === "transactions" && l.entity_type === "transaction") ||
            (filters.entityType === "transaction" && l.entity_type === "transactions");
          if (!matchesExact && !matchesTxAlias) return false;
        }
        if (filters?.entityId && l.entity_id !== filters.entityId) return false;
        return true;
      })
      .slice(0, limit)
      .map((l) => Object.freeze({ ...l }));
  }

  // Explicit immutability guards matching PostgreSQL trg_audit_logs_immutable
  async updateAuditLog(): Promise<never> {
    throw new Error("audit_logs are immutable and cannot be updated");
  }

  async deleteAuditLog(): Promise<never> {
    throw new Error("audit_logs are immutable and cannot be deleted");
  }

  async getAiProviderConfig(ownerId: string): Promise<AiProviderConfigRecord | null> {
    const store = this.readStore();
    const list = store.ai_provider_configs ?? [];
    return list.find((item) => item.owner_id === ownerId) ?? null;
  }

  async upsertAiProviderConfig(
    ownerId: string,
    input: UpsertAiProviderConfigInput,
    _actor?: string
  ): Promise<AiProviderConfigRecord> {
    return this.withLock(() => {
      const store = this.readStore();
      store.ai_provider_configs ??= [];
      const ts = nowIso();
      const idx = store.ai_provider_configs.findIndex((item) => item.owner_id === ownerId);
      if (idx >= 0) {
        const updated: AiProviderConfigRecord = {
          ...store.ai_provider_configs[idx],
          ...input,
          updated_at: ts,
        };
        store.ai_provider_configs[idx] = updated;
        this.writeStore(store);
        return updated;
      }
      const created: AiProviderConfigRecord = {
        id: crypto.randomUUID(),
        owner_id: ownerId,
        ...input,
        created_at: ts,
        updated_at: ts,
      };
      store.ai_provider_configs.push(created);
      this.writeStore(store);
      return created;
    });
  }

  async updateAiProviderTestStatus(
    ownerId: string,
    patch: {
      status: "verified" | "invalid";
      last_tested_at: string;
      last_error_code: string | null;
    },
    _actor?: string
  ): Promise<AiProviderConfigRecord | null> {
    return this.withLock(() => {
      const store = this.readStore();
      store.ai_provider_configs ??= [];
      const idx = store.ai_provider_configs.findIndex((item) => item.owner_id === ownerId);
      if (idx < 0) return null;
      const updated: AiProviderConfigRecord = {
        ...store.ai_provider_configs[idx],
        status: patch.status,
        last_tested_at: patch.last_tested_at,
        last_error_code: patch.last_error_code,
        updated_at: nowIso(),
      };
      store.ai_provider_configs[idx] = updated;
      this.writeStore(store);
      return updated;
    });
  }

  async deleteAiProviderConfig(ownerId: string, _actor?: string): Promise<boolean> {
    return this.withLock(() => {
      const store = this.readStore();
      store.ai_provider_configs ??= [];
      const idx = store.ai_provider_configs.findIndex((item) => item.owner_id === ownerId);
      if (idx < 0) return false;
      store.ai_provider_configs.splice(idx, 1);
      this.writeStore(store);
      return true;
    });
  }

  async logAiConfigAudit(
    ownerId: string,
    params: {
      entityId: string;
      action: "create" | "edit" | "delete" | "rotate";
      event: string;
      provider: UpsertAiProviderConfigInput["provider"];
      model: string;
      key_hint: string | null;
      status: string;
    },
    actor?: string
  ): Promise<void> {
    return this.withLock(() => {
      const store = this.readStore();
      this.appendAudit(
        store,
        ownerId,
        "ai_provider_config",
        params.entityId,
        params.action,
        actor || ownerId,
        {
          event: params.event,
          provider: params.provider,
          model: params.model,
          key_hint: params.key_hint,
          status: params.status,
        }
      );
      this.writeStore(store);
    });
  }

  async listReconciliations(
    ownerId: string,
    accountId?: string,
    context?: ReconciliationReadContext
  ): Promise<AccountReconciliationWithWarning[]> {
    const store = this.readStore();
    const allRecs = (store.account_reconciliations ?? []).filter(
      (r) => r.owner_id === ownerId
    );
    const filtered = allRecs
      .filter((r) => !accountId || r.account_id === accountId)
      .sort((a, b) => {
        const diff = Date.parse(b.cutoff_at) - Date.parse(a.cutoff_at);
        if (diff !== 0) return diff;
        return Date.parse(b.created_at) - Date.parse(a.created_at);
      });
    if (filtered.length === 0) {
      return [];
    }
    const needsWarningCheck =
      context?.includeWarnings !== false &&
      filtered.some((rec) => rec.status === "posted" && !rec.reversal_of);
    if (!needsWarningCheck) {
      return filtered.map((rec) => ({
        ...rec,
        backdated_warning: null,
      }));
    }
    const [accountsRaw, transactionsRaw] = await Promise.all([
      context?.accounts
        ? Promise.resolve(context.accounts)
        : Promise.resolve(store.accounts.filter((a) => a.owner_id === ownerId)),
      context?.transactions
        ? Promise.resolve(context.transactions)
        : Promise.resolve(store.transactions.filter((t) => t.owner_id === ownerId)),
    ]);
    const accountsById = new Map(
      accountsRaw.filter((a) => a.owner_id === ownerId).map((a) => [a.id, a])
    );
    const ownerTxs = transactionsRaw.filter((t) => t.owner_id === ownerId);

    return filtered.map((rec) => {
      const acc = accountsById.get(rec.account_id);
      const warning =
        acc && rec.status === "posted" && !rec.reversal_of
          ? detectBackdatedReconciliationWarning({
              reconciliation: rec,
              account: acc,
              transactions: ownerTxs,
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
    const store = this.readStore();
    const row = (store.account_reconciliations ?? []).find(
      (r) => r.owner_id === ownerId && r.id === reconciliationId
    );
    return row ?? null;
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
    const store = this.readStore();
    const acc = store.accounts.find(
      (a) => a.owner_id === ownerId && a.id === input.account_id
    );
    if (!acc) {
      throw new NotFoundError("Akun tidak ditemukan.", "account_not_found");
    }
    const ownerTxs = store.transactions.filter((t) => t.owner_id === ownerId);
    const ownerRecs = (store.account_reconciliations ?? []).filter(
      (r) => r.owner_id === ownerId
    );
    return buildReconciliationPreview({
      account: acc,
      transactions: ownerTxs,
      reconciliations: ownerRecs,
      cutoffInput: input.cutoff_at,
      businessTimezone: input.business_timezone ?? DEFAULT_BUSINESS_TIMEZONE,
      realBalanceMinor: input.real_balance_minor,
    });
  }

  async createReconciliationDraft(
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
  ): Promise<AccountReconciliation> {
    return this.withLock(() => {
      const store = this.readStore();
      store.account_reconciliations ??= [];
      const acc = store.accounts.find(
        (a) => a.owner_id === ownerId && a.id === input.account_id
      );
      if (!acc) {
        throw new NotFoundError("Akun tidak ditemukan.", "account_not_found");
      }
      const tz = input.business_timezone ?? DEFAULT_BUSINESS_TIMEZONE;
      const cutoffIso = parseBusinessCutoffToIso(input.cutoff_at, tz);
      const validReal = assertIntegerMinor(input.real_balance_minor, "real_balance_minor");
      const ownerTxs = store.transactions.filter((t) => t.owner_id === ownerId);
      const ownerRecs = store.account_reconciliations.filter((r) => r.owner_id === ownerId);
      const state = computeAccountCutoffState({
        account: acc,
        transactions: ownerTxs,
        reconciliations: ownerRecs,
        cutoffAtIso: cutoffIso,
        businessTimezone: tz,
      });
      const ts = nowIso();
      const draft: AccountReconciliation = {
        id: crypto.randomUUID(),
        owner_id: ownerId,
        account_id: acc.id,
        cutoff_at: state.cutoff_at,
        business_timezone: tz,
        ledger_balance_minor: state.ledger_balance_minor,
        real_balance_minor: validReal,
        difference_minor: assertIntegerMinor(validReal - state.ledger_balance_minor, "difference_minor"),
        ledger_transaction_count: state.ledger_transaction_count,
        ledger_fingerprint: state.ledger_fingerprint,
        status: "draft",
        reason_code: input.reason_code,
        note: (input.note ?? "").trim(),
        version: 1,
        created_at: ts,
        updated_at: ts,
        posted_at: null,
        reversed_at: null,
        reversal_of: null,
        reversed_by_id: null,
        created_by: actor ?? ownerId,
        posted_by: null,
        reversed_by: null,
      };
      store.account_reconciliations.push(draft);
      this.appendAudit(
        store,
        ownerId,
        "account_reconciliations",
        draft.id,
        "create",
        actor ?? ownerId,
        { account_id: draft.account_id, cutoff_at: draft.cutoff_at, difference_minor: draft.difference_minor },
        null,
        draft as unknown as Record<string, unknown>,
        draft.note || draft.reason_code
      );
      this.writeStore(store);
      return draft;
    });
  }

  async postReconciliation(
    ownerId: string,
    reconciliationId: string,
    input: {
      expected_ledger_balance_minor: number;
      expected_real_balance_minor: number;
      expected_version: number;
      expected_fingerprint: string;
    },
    actor?: string
  ): Promise<AccountReconciliation> {
    return this.withLock(() => {
      const store = this.readStore();
      store.account_reconciliations ??= [];
      const idx = store.account_reconciliations.findIndex(
        (r) => r.owner_id === ownerId && r.id === reconciliationId
      );
      if (idx < 0) {
        throw new NotFoundError("Rekonsiliasi tidak ditemukan.", "reconciliation_not_found");
      }
      const draft = store.account_reconciliations[idx];
      assertCanPostReconciliation(draft);

      if (draft.version !== input.expected_version) {
        throw new ConflictError("Versi draft rekonsiliasi sudah berubah.", "reconciliation_stale_preview");
      }
      if (draft.real_balance_minor !== input.expected_real_balance_minor) {
        throw new ConflictError("Saldo real berbeda dari preview yang ditinjau.", "reconciliation_stale_preview");
      }

      const duplicateCutoff = store.account_reconciliations.some(
        (r) =>
          r.owner_id === ownerId &&
          r.account_id === draft.account_id &&
          r.cutoff_at === draft.cutoff_at &&
          r.status === "posted" &&
          !r.reversal_of
      );
      if (duplicateCutoff) {
        throw new ConflictError(
          "Sudah ada rekonsiliasi posted aktif untuk akun dan cutoff yang sama.",
          "reconciliation_duplicate_cutoff"
        );
      }

      const acc = store.accounts.find(
        (a) => a.owner_id === ownerId && a.id === draft.account_id
      );
      if (!acc) {
        throw new NotFoundError("Akun tidak ditemukan.", "account_not_found");
      }
      const ownerTxs = store.transactions.filter((t) => t.owner_id === ownerId);
      const ownerRecs = store.account_reconciliations.filter((r) => r.owner_id === ownerId);
      const liveState = computeAccountCutoffState({
        account: acc,
        transactions: ownerTxs,
        reconciliations: ownerRecs,
        cutoffAtIso: draft.cutoff_at,
        businessTimezone: draft.business_timezone,
        excludeReconciliationId: draft.id,
      });

      if (
        liveState.ledger_balance_minor !== input.expected_ledger_balance_minor ||
        liveState.ledger_balance_minor !== draft.ledger_balance_minor ||
        liveState.ledger_transaction_count !== draft.ledger_transaction_count ||
        liveState.ledger_fingerprint !== input.expected_fingerprint ||
        liveState.ledger_fingerprint !== draft.ledger_fingerprint
      ) {
        throw new ConflictError(
          "Saldo buku berubah sejak preview. Muat ulang preview sebelum memposting.",
          "reconciliation_stale_preview"
        );
      }

      const ts = nowIso();
      const posted: AccountReconciliation = {
        ...draft,
        status: "posted",
        posted_at: ts,
        posted_by: actor ?? ownerId,
        version: draft.version + 1,
        updated_at: ts,
      };
      store.account_reconciliations[idx] = posted;
      this.appendAudit(
        store,
        ownerId,
        "account_reconciliations",
        posted.id,
        "post",
        actor ?? ownerId,
        { account_id: posted.account_id, cutoff_at: posted.cutoff_at, difference_minor: posted.difference_minor },
        draft as unknown as Record<string, unknown>,
        posted as unknown as Record<string, unknown>,
        posted.note || posted.reason_code
      );
      this.writeStore(store);
      return posted;
    });
  }

  async reverseReconciliation(
    ownerId: string,
    reconciliationId: string,
    reason: string,
    actor?: string
  ): Promise<{ original: AccountReconciliation; reversal: AccountReconciliation }> {
    return this.withLock(() => {
      const store = this.readStore();
      store.account_reconciliations ??= [];
      const idx = store.account_reconciliations.findIndex(
        (r) => r.owner_id === ownerId && r.id === reconciliationId
      );
      if (idx < 0) {
        throw new NotFoundError("Rekonsiliasi tidak ditemukan.", "reconciliation_not_found");
      }
      const orig = store.account_reconciliations[idx];
      const cleanReason = assertCanReverseReconciliation(orig, reason);
      const ts = nowIso();

      const reversal: AccountReconciliation = {
        id: crypto.randomUUID(),
        owner_id: ownerId,
        account_id: orig.account_id,
        cutoff_at: orig.cutoff_at,
        business_timezone: orig.business_timezone,
        ledger_balance_minor: orig.real_balance_minor,
        real_balance_minor: orig.ledger_balance_minor,
        difference_minor: -orig.difference_minor,
        ledger_transaction_count: orig.ledger_transaction_count,
        ledger_fingerprint: orig.ledger_fingerprint,
        status: "posted",
        reason_code: "reversal",
        note: cleanReason,
        version: 1,
        created_at: ts,
        updated_at: ts,
        posted_at: ts,
        reversed_at: null,
        reversal_of: orig.id,
        reversed_by_id: null,
        created_by: actor ?? ownerId,
        posted_by: actor ?? ownerId,
        reversed_by: null,
      };
      const updatedOrig: AccountReconciliation = {
        ...orig,
        status: "reversed",
        reversed_at: ts,
        reversed_by_id: reversal.id,
        reversed_by: actor ?? ownerId,
        version: orig.version + 1,
        updated_at: ts,
      };
      store.account_reconciliations[idx] = updatedOrig;
      store.account_reconciliations.push(reversal);
      this.appendAudit(
        store,
        ownerId,
        "account_reconciliations",
        reversal.id,
        "post",
        actor ?? ownerId,
        { reversal_of: orig.id, difference_minor: reversal.difference_minor },
        null,
        reversal as unknown as Record<string, unknown>,
        cleanReason
      );
      this.appendAudit(
        store,
        ownerId,
        "account_reconciliations",
        orig.id,
        "void",
        actor ?? ownerId,
        { reversed_by_id: reversal.id },
        orig as unknown as Record<string, unknown>,
        updatedOrig as unknown as Record<string, unknown>,
        cleanReason
      );
      this.writeStore(store);
      return { original: updatedOrig, reversal };
    });
  }

  async globalSearch(
    ownerId: string,
    input: { query: string; amountMinor: number | null; limit: number }
  ): Promise<Omit<GlobalSearchResult, "query">> {
    const store = this.readStore();
    return runGlobalSearchInMemory({
      query: input.query,
      amountMinor: input.amountMinor,
      limit: input.limit,
      accounts: store.accounts.filter((a) => a.owner_id === ownerId),
      categories: store.categories.filter((c) => c.owner_id === ownerId),
      transactions: store.transactions.filter((t) => t.owner_id === ownerId),
    });
  }

  async getFeatureEntitlement(
    userId: string,
    featureKey: string
  ): Promise<boolean> {
    const store = this.readStore();
    const record = (store.user_feature_entitlements ?? []).find(
      (row) => row.user_id === userId && row.feature_key === featureKey
    );
    return record?.enabled === true;
  }

  async listFeatureEntitlements(
    userId: string
  ): Promise<FeatureEntitlementRecord[]> {
    const store = this.readStore();
    return (store.user_feature_entitlements ?? []).filter(
      (row) => row.user_id === userId
    );
  }

  async setFeatureEntitlement(
    userId: string,
    featureKey: string,
    enabled: boolean
  ): Promise<FeatureEntitlementRecord> {
    return this.withLock(async () => {
      const store = this.readStore();
      if (!store.user_feature_entitlements) {
        store.user_feature_entitlements = [];
      }
      const ts = new Date().toISOString();
      const idx = store.user_feature_entitlements.findIndex(
        (row) => row.user_id === userId && row.feature_key === featureKey
      );
      if (idx >= 0) {
        const prev = store.user_feature_entitlements[idx];
        const updated: FeatureEntitlementRecord = {
          ...prev,
          enabled,
          granted_at: enabled ? prev.granted_at ?? ts : prev.granted_at,
          updated_at: ts,
        };
        store.user_feature_entitlements[idx] = updated;
        this.writeStore(store);
        return updated;
      }
      const created: FeatureEntitlementRecord = {
        user_id: userId,
        feature_key: featureKey,
        enabled,
        granted_at: enabled ? ts : null,
        updated_at: ts,
      };
      store.user_feature_entitlements.push(created);
      this.writeStore(store);
      return created;
    });
  }

  async getAccountControl(userId: string): Promise<UserAccountControl> {
    const store = this.readStore();
    const existing = store.user_account_controls?.[userId];
    if (existing) return existing;
    const ts = nowIso();
    return {
      user_id: userId,
      role: userId === DEFAULT_DEMO_ID && isDemoAuthEnabled() ? "admin" : "member",
      status: "active",
      suspended_at: null,
      suspended_by: null,
      suspension_reason: null,
      must_change_password: false,
      created_at: ts,
      updated_at: ts,
    };
  }

  async setAccountControl(
    userId: string,
    patch: Partial<
      Pick<
        UserAccountControl,
        | "role"
        | "status"
        | "suspended_at"
        | "suspended_by"
        | "suspension_reason"
        | "must_change_password"
      >
    >
  ): Promise<UserAccountControl> {
    return this.withLock(() => {
      const store = this.readStore();
      if (!store.user_account_controls) {
        store.user_account_controls = {};
      }
      const ts = nowIso();
      const prev: UserAccountControl = store.user_account_controls[userId] ?? {
        user_id: userId,
        role: userId === DEFAULT_DEMO_ID && isDemoAuthEnabled() ? "admin" : "member",
        status: "active",
        suspended_at: null,
        suspended_by: null,
        suspension_reason: null,
        must_change_password: false,
        created_at: ts,
        updated_at: ts,
      };
      const next: UserAccountControl = {
        ...prev,
        ...patch,
        user_id: userId,
        updated_at: ts,
      };
      store.user_account_controls[userId] = next;
      this.writeStore(store);
      return next;
    });
  }

  async findLocalUserById(userId: string): Promise<LocalAuthUser | null> {
    const store = this.readStore();
    return store.users.find((u) => u.id === userId) ?? null;
  }

  async listLocalUsersForAdmin(): Promise<AdminUserSummary[]> {
    const store = this.readStore();
    const controls = store.user_account_controls ?? {};
    const entitlements = store.user_feature_entitlements ?? [];
    const profiles = store.profiles ?? [];
    const profileMap = new Map(profiles.map((p) => [p.id, p]));
    const aiSet = new Set(
      entitlements
        .filter((e) => e.feature_key === "ai_receipt_scan" && e.enabled)
        .map((e) => e.user_id)
    );

    return store.users.map((u) => {
      const prof = profileMap.get(u.id);
      const ctrl = controls[u.id];
      const isDemoOwner = u.id === DEFAULT_DEMO_ID && isDemoAuthEnabled();
      return {
        id: u.id,
        display_name: prof?.display_name || u.email.split("@")[0] || "Member",
        email: u.email,
        created_at: u.created_at,
        last_sign_in_at: u.last_sign_in_at ?? null,
        email_verified: u.email_verified ?? true,
        role: ctrl?.role ?? (isDemoOwner ? "admin" : "member"),
        status: ctrl?.status ?? "active",
        suspended_at: ctrl?.suspended_at ?? null,
        suspension_reason: ctrl?.suspension_reason ?? null,
        must_change_password: ctrl?.must_change_password ?? false,
        ai_receipt_scan: aiSet.has(u.id),
        is_initial_owner: isDemoOwner,
      };
    });
  }

  async createLocalUserByAdmin(input: {
    email: string;
    password: string;
    displayName: string;
    aiReceiptScan: boolean;
  }): Promise<AdminUserSummary> {
    return this.withLock(() => {
      const store = this.readStore();
      const normalized = input.email.trim().toLowerCase();
      if (store.users.some((u) => u.email.toLowerCase() === normalized)) {
        throw new ConflictError("Email sudah terdaftar.");
      }
      const id = crypto.randomUUID();
      const ts = nowIso();
      store.users.push({
        id,
        email: normalized,
        password_hash: hashPassword(input.password),
        created_at: ts,
        last_sign_in_at: null,
        email_verified: true,
      });
      this.seedOwnerData(store, id, normalized, input.displayName, false);
      if (!store.user_account_controls) {
        store.user_account_controls = {};
      }
      store.user_account_controls[id] = {
        user_id: id,
        role: "member",
        status: "active",
        suspended_at: null,
        suspended_by: null,
        suspension_reason: null,
        must_change_password: true,
        created_at: ts,
        updated_at: ts,
      };
      if (input.aiReceiptScan) {
        if (!store.user_feature_entitlements) {
          store.user_feature_entitlements = [];
        }
        store.user_feature_entitlements.push({
          user_id: id,
          feature_key: "ai_receipt_scan",
          enabled: true,
          granted_at: ts,
          updated_at: ts,
        });
      }
      this.writeStore(store);
      return {
        id,
        display_name: input.displayName,
        email: normalized,
        created_at: ts,
        last_sign_in_at: null,
        email_verified: true,
        role: "member",
        status: "active",
        suspended_at: null,
        suspension_reason: null,
        must_change_password: true,
        ai_receipt_scan: input.aiReceiptScan,
        is_initial_owner: false,
      };
    });
  }

  async appendAdminAuditLog(
    entry: Omit<LocalAdminAuditRecord, "id" | "created_at">
  ): Promise<LocalAdminAuditRecord> {
    return this.withLock(() => {
      const store = this.readStore();
      if (!store.admin_audit_logs) {
        store.admin_audit_logs = [];
      }
      const created: LocalAdminAuditRecord = {
        id: crypto.randomUUID(),
        created_at: nowIso(),
        ...entry,
      };
      store.admin_audit_logs.unshift(created);
      this.writeStore(store);
      return created;
    });
  }

  async listAdminAuditLogs(): Promise<LocalAdminAuditRecord[]> {
    const store = this.readStore();
    return [...(store.admin_audit_logs ?? [])].sort(
      (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)
    );
  }
}
