import type { SupabaseClient, User } from "@supabase/supabase-js";
import { buildAuthCallbackUrl } from "@/lib/auth-redirect";
import {
  requireServiceRoleConfigured,
  resolveDataProvider,
} from "@/lib/config";
import { getLocalRepository } from "@/lib/data";
import { ConflictError, NotFoundError, ValidationError } from "@/domain/errors";
import { FEATURE_AI_RECEIPT_SCAN, type FeatureKey } from "@/lib/entitlements";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import {
  computeOverviewMetrics,
  filterSortPaginateUsers,
  isInitialOwnerAdmin,
  sanitizeAdminAuditPayload,
  type AccountStatus,
  type AdminActivityItem,
  type AdminActivityListResponse,
  type AdminAuditAction,
  type AdminAuditOutcome,
  type AdminOverviewResponse,
  type AdminPeriod,
  type AdminUserSummary,
  type AdminUsersListResponse,
} from "@/lib/admin/types";

if (typeof window !== "undefined") {
  throw new Error(
    "src/lib/admin/service.ts is server-only and must never run in the browser."
  );
}

const DEFAULT_CATEGORIES = [
  { name: "Salary", kind: "income", color: "#059669", icon: "briefcase" },
  { name: "Bonus", kind: "income", color: "#10b981", icon: "sparkles" },
  { name: "Food & Dining", kind: "expense", color: "#ea580c", icon: "utensils" },
  { name: "Coffee & Drinks", kind: "expense", color: "#92400e", icon: "coffee" },
  { name: "Transport", kind: "expense", color: "#2563eb", icon: "car" },
  { name: "Bills & Utilities", kind: "expense", color: "#7c3aed", icon: "zap" },
  { name: "Shopping", kind: "expense", color: "#db2777", icon: "shopping-bag" },
] as const;

// Short-lived in-process idempotency cache for ambiguous retry protection on user creation.
const createIdemCache = new Map<
  string,
  { expiresAt: number; user: AdminUserSummary }
>();

function pruneCreateIdemCache() {
  const now = Date.now();
  for (const [k, v] of createIdemCache.entries()) {
    if (v.expiresAt <= now) {
      createIdemCache.delete(k);
    }
  }
}

function getServiceClient(): SupabaseClient {
  requireServiceRoleConfigured();
  return createSupabaseServiceClient();
}

async function listAllSupabaseAuthUsers(svc: SupabaseClient): Promise<User[]> {
  const all: User[] = [];
  let page = 1;
  const perPage = 200;
  for (let i = 0; i < 25; i += 1) {
    const { data, error } = await svc.auth.admin.listUsers({
      page,
      perPage,
    });
    if (error) {
      throw new Error("Gagal memuat daftar pengguna dari Auth.");
    }
    const batch = data?.users ?? [];
    all.push(...batch);
    if (batch.length < perPage) break;
    page += 1;
  }
  return all;
}

async function recordAdminAudit(params: {
  adminUserId: string;
  targetUserId: string | null;
  action: AdminAuditAction;
  outcome: AdminAuditOutcome;
  beforeState?: Record<string, unknown> | null;
  afterState?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
}): Promise<void> {
  const cleanBefore = sanitizeAdminAuditPayload(params.beforeState ?? null);
  const cleanAfter = sanitizeAdminAuditPayload(params.afterState ?? null);
  const cleanMeta = sanitizeAdminAuditPayload(params.metadata ?? null);

  if (resolveDataProvider() === "supabase") {
    const svc = getServiceClient();
    const { error } = await svc.from("admin_audit_logs").insert({
      admin_user_id: params.adminUserId,
      target_user_id: params.targetUserId,
      action: params.action,
      outcome: params.outcome,
      before_state: cleanBefore,
      after_state: cleanAfter,
      metadata: cleanMeta,
    });
    if (error) {
      console.warn("[admin/audit] failed to record admin_audit_logs", {
        code: error.code,
        action: params.action,
      });
    }
    return;
  }

  await getLocalRepository().appendAdminAuditLog({
    admin_user_id: params.adminUserId,
    target_user_id: params.targetUserId,
    action: params.action,
    outcome: params.outcome,
    before_state: cleanBefore,
    after_state: cleanAfter,
    metadata: cleanMeta,
  });
}

/**
 * Loads strictly administrative user metadata ONLY (no transactions, balances,
 * receipts, personal API tokens, AI keys, or passwords).
 */
async function loadAllAdminUsers(): Promise<AdminUserSummary[]> {
  if (resolveDataProvider() !== "supabase") {
    return getLocalRepository().listLocalUsersForAdmin();
  }

  const svc = getServiceClient();
  const [authUsers, profilesRes, controlsRes, entitlementsRes] =
    await Promise.all([
      listAllSupabaseAuthUsers(svc),
      svc.from("profiles").select("id, display_name"),
      svc
        .from("user_account_controls")
        .select(
          "user_id, role, status, suspended_at, suspension_reason, must_change_password"
        ),
      svc
        .from("user_feature_entitlements")
        .select("user_id, enabled")
        .eq("feature_key", FEATURE_AI_RECEIPT_SCAN),
    ]);

  const profileMap = new Map<string, string>();
  for (const p of profilesRes.data ?? []) {
    profileMap.set(p.id as string, String(p.display_name ?? ""));
  }

  const controlMap = new Map<
    string,
    {
      role: "admin" | "member";
      status: AccountStatus;
      suspended_at: string | null;
      suspension_reason: string | null;
      must_change_password: boolean;
    }
  >();
  for (const c of controlsRes.data ?? []) {
    controlMap.set(c.user_id as string, {
      role: c.role === "admin" ? "admin" : "member",
      status: c.status === "suspended" ? "suspended" : "active",
      suspended_at: (c.suspended_at as string | null) ?? null,
      suspension_reason: (c.suspension_reason as string | null) ?? null,
      must_change_password: c.must_change_password === true,
    });
  }

  const aiSet = new Set<string>();
  for (const e of entitlementsRes.data ?? []) {
    if (e.enabled === true) {
      aiSet.add(e.user_id as string);
    }
  }

  return authUsers.map((u) => {
    const email = u.email ?? "";
    const metaName =
      typeof u.user_metadata?.display_name === "string"
        ? u.user_metadata.display_name.trim()
        : "";
    const displayName =
      profileMap.get(u.id)?.trim() ||
      metaName ||
      email.split("@")[0] ||
      "Member";
    const ctrl = controlMap.get(u.id);
    const bannedUntil =
      "banned_until" in u && typeof u.banned_until === "string"
        ? u.banned_until
        : null;
    const isBanned = Boolean(bannedUntil && Date.parse(bannedUntil) > Date.now());
    const status: AccountStatus =
      ctrl?.status === "suspended" || isBanned ? "suspended" : "active";

    return {
      id: u.id,
      display_name: displayName,
      email,
      created_at: u.created_at,
      last_sign_in_at: u.last_sign_in_at ?? null,
      email_verified: Boolean(u.email_confirmed_at),
      role: ctrl?.role ?? "member",
      status,
      suspended_at: ctrl?.suspended_at ?? null,
      suspension_reason: ctrl?.suspension_reason ?? null,
      must_change_password: ctrl?.must_change_password ?? false,
      ai_receipt_scan: aiSet.has(u.id),
      is_initial_owner: isInitialOwnerAdmin(u.id),
    };
  });
}

export async function getAdminOverview(
  period: AdminPeriod
): Promise<AdminOverviewResponse> {
  const users = await loadAllAdminUsers();
  return computeOverviewMetrics(users, period);
}

export async function getAdminUsersPage(params: {
  search?: string;
  status?: "all" | AccountStatus;
  ai?: "all" | "enabled" | "disabled";
  sort?: "newest" | "oldest";
  page?: number;
  pageSize?: number;
}): Promise<AdminUsersListResponse> {
  const users = await loadAllAdminUsers();
  return filterSortPaginateUsers(users, params);
}

export async function getAdminUserDetail(userId: string): Promise<{
  user: AdminUserSummary;
  recent_activity: AdminActivityItem[];
}> {
  const users = await loadAllAdminUsers();
  const user = users.find((u) => u.id === userId);
  if (!user) {
    throw new NotFoundError("Pengguna tidak ditemukan.");
  }
  const activity = await listAdminActivity({
    targetUserId: userId,
    page: 1,
    pageSize: 10,
    cachedUsers: users,
  });
  return { user, recent_activity: activity.items };
}

export async function adminCreateUser(params: {
  adminUserId: string;
  fullName: string;
  email: string;
  password: string;
  aiReceiptScan: boolean;
  idempotencyKey?: string;
}): Promise<{ user: AdminUserSummary; deduplicated: boolean }> {
  pruneCreateIdemCache();
  const cacheKey = params.idempotencyKey
    ? `${params.adminUserId}:${params.idempotencyKey}`
    : null;
  if (cacheKey) {
    const cached = createIdemCache.get(cacheKey);
    if (cached) {
      return { user: cached.user, deduplicated: true };
    }
  }

  const normalizedEmail = params.email.trim().toLowerCase();
  const cleanName = params.fullName.trim();

  if (resolveDataProvider() !== "supabase") {
    const created = await getLocalRepository().createLocalUserByAdmin({
      email: normalizedEmail,
      password: params.password,
      displayName: cleanName,
      aiReceiptScan: params.aiReceiptScan,
    });
    await recordAdminAudit({
      adminUserId: params.adminUserId,
      targetUserId: created.id,
      action: "USER_CREATED",
      outcome: "success",
      afterState: {
        role: "member",
        status: "active",
        ai_receipt_scan: params.aiReceiptScan,
      },
      metadata: {
        email: normalizedEmail,
        must_change_password: true,
      },
    });
    if (cacheKey) {
      createIdemCache.set(cacheKey, {
        expiresAt: Date.now() + 5 * 60 * 1000,
        user: created,
      });
    }
    return { user: created, deduplicated: false };
  }

  const svc = getServiceClient();
  const { data: createdAuth, error: createError } =
    await svc.auth.admin.createUser({
      email: normalizedEmail,
      password: params.password,
      // Trusted manual provisioning by verified owner admin permits direct login;
      // public self-registration remains completely unchanged.
      email_confirm: true,
      user_metadata: { display_name: cleanName },
    });

  if (createError || !createdAuth?.user) {
    const msg = (createError?.message ?? "").toLowerCase();
    if (
      msg.includes("already") ||
      msg.includes("duplicate") ||
      msg.includes("exists") ||
      createError?.status === 422
    ) {
      throw new ConflictError("Email sudah terdaftar.");
    }
    await recordAdminAudit({
      adminUserId: params.adminUserId,
      targetUserId: null,
      action: "USER_CREATED",
      outcome: "failure",
      metadata: { email: normalizedEmail },
    });
    throw new Error("Gagal membuat akun pengguna.");
  }

  const newUserId = createdAuth.user.id;
  try {
    // Initialize profile, default categories, authoritative member control, and optional entitlement.
    const { error: profErr } = await svc.from("profiles").upsert({
      id: newUserId,
      display_name: cleanName,
      default_currency: "IDR",
      timezone: "Asia/Jakarta",
    });
    if (profErr) throw new Error(`profile_init_failed:${profErr.code}`);

    const { data: existingCats } = await svc
      .from("categories")
      .select("id")
      .eq("owner_id", newUserId)
      .limit(1);
    if (!existingCats || existingCats.length === 0) {
      const { error: catErr } = await svc.from("categories").insert(
        DEFAULT_CATEGORIES.map((c) => ({
          owner_id: newUserId,
          name: c.name,
          kind: c.kind,
          color: c.color,
          icon: c.icon,
        }))
      );
      if (catErr) throw new Error(`category_init_failed:${catErr.code}`);
    }

    const { error: ctrlErr } = await svc.from("user_account_controls").upsert({
      user_id: newUserId,
      role: "member",
      status: "active",
      must_change_password: true,
    });
    if (ctrlErr) throw new Error(`control_init_failed:${ctrlErr.code}`);

    if (params.aiReceiptScan) {
      const { error: entErr } = await svc
        .from("user_feature_entitlements")
        .upsert({
          user_id: newUserId,
          feature_key: FEATURE_AI_RECEIPT_SCAN,
          enabled: true,
          granted_at: new Date().toISOString(),
        });
      if (entErr) throw new Error(`entitlement_init_failed:${entErr.code}`);
    }
  } catch (initErr) {
    // Compensating rollback so we never leave a partially initialized account behind.
    try {
      await svc.auth.admin.deleteUser(newUserId);
    } catch {
      console.warn("[admin/createUser] rollback deleteUser failed", {
        userId: newUserId,
      });
    }
    await recordAdminAudit({
      adminUserId: params.adminUserId,
      targetUserId: null,
      action: "USER_CREATED",
      outcome: "failure",
      metadata: {
        email: normalizedEmail,
        reason: initErr instanceof Error ? initErr.message : "init_failed",
      },
    });
    throw new Error(
      "Inisialisasi profil pengguna gagal dan perubahan telah dibatalkan. Silakan coba lagi."
    );
  }

  const summary: AdminUserSummary = {
    id: newUserId,
    display_name: cleanName,
    email: normalizedEmail,
    created_at: createdAuth.user.created_at,
    last_sign_in_at: null,
    email_verified: Boolean(createdAuth.user.email_confirmed_at),
    role: "member",
    status: "active",
    suspended_at: null,
    suspension_reason: null,
    must_change_password: true,
    ai_receipt_scan: params.aiReceiptScan,
    is_initial_owner: false,
  };

  await recordAdminAudit({
    adminUserId: params.adminUserId,
    targetUserId: newUserId,
    action: "USER_CREATED",
    outcome: "success",
    afterState: {
      role: "member",
      status: "active",
      ai_receipt_scan: params.aiReceiptScan,
    },
    metadata: {
      email: normalizedEmail,
      must_change_password: true,
    },
  });

  if (cacheKey) {
    createIdemCache.set(cacheKey, {
      expiresAt: Date.now() + 5 * 60 * 1000,
      user: summary,
    });
  }

  return { user: summary, deduplicated: false };
}

export async function adminSetUserStatus(params: {
  adminUserId: string;
  targetUserId: string;
  nextStatus: AccountStatus;
  reason?: string;
}): Promise<AdminUserSummary> {
  if (params.targetUserId === params.adminUserId) {
    throw new ValidationError(
      "Anda tidak dapat menonaktifkan akun administrator Anda sendiri."
    );
  }
  if (isInitialOwnerAdmin(params.targetUserId)) {
    throw new ValidationError(
      "Akun pemilik utama tidak dapat dinonaktifkan."
    );
  }

  const users = await loadAllAdminUsers();
  const target = users.find((u) => u.id === params.targetUserId);
  if (!target) {
    throw new NotFoundError("Pengguna tidak ditemukan.");
  }
  if (target.role === "admin" && params.nextStatus === "suspended") {
    throw new ValidationError(
      "Akun administrator tidak dapat dinonaktifkan dari Admin V1."
    );
  }

  const prevStatus = target.status;
  const cleanReason =
    params.nextStatus === "suspended"
      ? (params.reason?.trim() || null)
      : null;
  const suspendedAt =
    params.nextStatus === "suspended" ? new Date().toISOString() : null;

  if (resolveDataProvider() === "supabase") {
    const svc = getServiceClient();
    const { error: ctrlErr } = await svc.from("user_account_controls").upsert({
      user_id: params.targetUserId,
      role: target.role,
      status: params.nextStatus,
      suspended_at: suspendedAt,
      suspended_by:
        params.nextStatus === "suspended" ? params.adminUserId : null,
      suspension_reason: cleanReason,
    });
    if (ctrlErr) {
      throw new Error("Gagal memperbarui status akun.");
    }
    // Ban in Supabase Auth so existing refresh tokens and new logins are blocked immediately.
    const { error: banErr } = await svc.auth.admin.updateUserById(
      params.targetUserId,
      {
        ban_duration: params.nextStatus === "suspended" ? "876000h" : "none",
      }
    );
    if (banErr) {
      // Attempt rollback on control row to keep Auth and control status aligned.
      await svc.from("user_account_controls").upsert({
        user_id: params.targetUserId,
        role: target.role,
        status: prevStatus,
        suspended_at: target.suspended_at,
        suspension_reason: target.suspension_reason,
      });
      throw new Error("Gagal menyinkronkan status akses Auth.");
    }
  } else {
    await getLocalRepository().setAccountControl(params.targetUserId, {
      status: params.nextStatus,
      suspended_at: suspendedAt,
      suspended_by:
        params.nextStatus === "suspended" ? params.adminUserId : null,
      suspension_reason: cleanReason,
    });
  }

  const action: AdminAuditAction =
    params.nextStatus === "suspended" ? "USER_SUSPENDED" : "USER_REACTIVATED";

  await recordAdminAudit({
    adminUserId: params.adminUserId,
    targetUserId: params.targetUserId,
    action,
    outcome: "success",
    beforeState: { status: prevStatus },
    afterState: { status: params.nextStatus },
    metadata: cleanReason ? { reason: cleanReason } : null,
  });

  return {
    ...target,
    status: params.nextStatus,
    suspended_at: suspendedAt,
    suspension_reason: cleanReason,
  };
}

export async function adminSetFeatureEntitlement(params: {
  adminUserId: string;
  targetUserId: string;
  featureKey: FeatureKey;
  enabled: boolean;
}): Promise<AdminUserSummary> {
  const users = await loadAllAdminUsers();
  const target = users.find((u) => u.id === params.targetUserId);
  if (!target) {
    throw new NotFoundError("Pengguna tidak ditemukan.");
  }

  const prevEnabled = target.ai_receipt_scan;

  if (resolveDataProvider() === "supabase") {
    const svc = getServiceClient();
    const ts = new Date().toISOString();
    const { error } = await svc.from("user_feature_entitlements").upsert(
      {
        user_id: params.targetUserId,
        feature_key: params.featureKey,
        enabled: params.enabled,
        ...(params.enabled ? { granted_at: ts } : {}),
        updated_at: ts,
      },
      { onConflict: "user_id,feature_key" }
    );
    if (error) {
      throw new Error("Gagal memperbarui akses fitur.");
    }
  } else {
    await getLocalRepository().setFeatureEntitlement(
      params.targetUserId,
      params.featureKey,
      params.enabled
    );
  }

  await recordAdminAudit({
    adminUserId: params.adminUserId,
    targetUserId: params.targetUserId,
    action: params.enabled
      ? "FEATURE_ACCESS_GRANTED"
      : "FEATURE_ACCESS_REVOKED",
    outcome: "success",
    beforeState: { feature_key: params.featureKey, enabled: prevEnabled },
    afterState: { feature_key: params.featureKey, enabled: params.enabled },
  });

  return {
    ...target,
    ai_receipt_scan: params.enabled,
  };
}

export async function adminSendPasswordReset(params: {
  adminUserId: string;
  targetUserId: string;
  origin: string;
}): Promise<{ ok: true; email: string }> {
  const users = await loadAllAdminUsers();
  const target = users.find((u) => u.id === params.targetUserId);
  if (!target) {
    throw new NotFoundError("Pengguna tidak ditemukan.");
  }

  if (resolveDataProvider() === "supabase") {
    const svc = getServiceClient();
    const redirectTo = buildAuthCallbackUrl(params.origin, "/login?mode=reset");
    const { error } = await svc.auth.resetPasswordForEmail(target.email, {
      redirectTo,
    });
    if (error) {
      await recordAdminAudit({
        adminUserId: params.adminUserId,
        targetUserId: target.id,
        action: "PASSWORD_RESET_REQUESTED",
        outcome: "failure",
        metadata: { email: target.email },
      });
      throw new Error(
        error.status === 429
          ? "Batas pengiriman email tercapai. Tunggu beberapa saat."
          : "Gagal mengirim email reset kata sandi."
      );
    }
  }

  await recordAdminAudit({
    adminUserId: params.adminUserId,
    targetUserId: target.id,
    action: "PASSWORD_RESET_REQUESTED",
    outcome: "success",
    metadata: { email: target.email },
  });

  return { ok: true, email: target.email };
}

export async function listAdminActivity(params: {
  action?: AdminAuditAction | "all";
  targetUserId?: string;
  page?: number;
  pageSize?: number;
  cachedUsers?: AdminUserSummary[];
}): Promise<AdminActivityListResponse> {
  const users = params.cachedUsers ?? (await loadAllAdminUsers());
  const labelMap = new Map<string, string>();
  for (const u of users) {
    labelMap.set(u.id, u.display_name || u.email);
  }

  const pageSize = Math.max(1, Math.min(50, Math.floor(params.pageSize ?? 25)));
  const page = Math.max(1, Math.floor(params.page ?? 1));

  let rawRows: Array<{
    id: string;
    admin_user_id: string;
    target_user_id: string | null;
    action: string;
    outcome: string;
    before_state: Record<string, unknown> | null;
    after_state: Record<string, unknown> | null;
    metadata: Record<string, unknown> | null;
    created_at: string;
  }> = [];
  let total = 0;

  if (resolveDataProvider() === "supabase") {
    const svc = getServiceClient();
    let q = svc
      .from("admin_audit_logs")
      .select("*", { count: "exact" })
      .order("created_at", { ascending: false });

    if (params.action && params.action !== "all") {
      q = q.eq("action", params.action);
    }
    if (params.targetUserId) {
      q = q.eq("target_user_id", params.targetUserId);
    }

    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;
    const { data, count, error } = await q.range(from, to);
    if (error) {
      throw new Error("Gagal memuat log aktivitas admin.");
    }
    rawRows = (data ?? []) as typeof rawRows;
    total = count ?? rawRows.length;
  } else {
    let localRows = await getLocalRepository().listAdminAuditLogs();
    if (params.action && params.action !== "all") {
      localRows = localRows.filter((r) => r.action === params.action);
    }
    if (params.targetUserId) {
      localRows = localRows.filter(
        (r) => r.target_user_id === params.targetUserId
      );
    }
    total = localRows.length;
    const from = (page - 1) * pageSize;
    rawRows = localRows.slice(from, from + pageSize);
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const items: AdminActivityItem[] = rawRows.map((row) => ({
    id: row.id,
    admin_user_id: row.admin_user_id,
    admin_label:
      labelMap.get(row.admin_user_id) ?? row.admin_user_id.slice(0, 8),
    target_user_id: row.target_user_id,
    target_label: row.target_user_id
      ? (labelMap.get(row.target_user_id) ?? row.target_user_id.slice(0, 8))
      : null,
    action: row.action as AdminAuditAction,
    outcome: row.outcome === "failure" ? "failure" : "success",
    before_state: sanitizeAdminAuditPayload(row.before_state),
    after_state: sanitizeAdminAuditPayload(row.after_state),
    metadata: sanitizeAdminAuditPayload(row.metadata),
    created_at: row.created_at,
  }));

  return {
    items,
    total,
    page: Math.min(page, totalPages),
    page_size: pageSize,
    total_pages: totalPages,
  };
}
