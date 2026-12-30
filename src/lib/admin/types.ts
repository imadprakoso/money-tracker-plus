import { z } from "zod";

export const INITIAL_OWNER_ADMIN_UUID =
  "db87ed62-a502-4f86-b0df-10fb70c318c9" as const;

export type AccountRole = "admin" | "member";
export type AccountStatus = "active" | "suspended";
export type AdminPeriod = "30d" | "90d" | "all";

export const ADMIN_AUDIT_ACTIONS = [
  "USER_CREATED",
  "USER_SUSPENDED",
  "USER_REACTIVATED",
  "PASSWORD_RESET_REQUESTED",
  "FEATURE_ACCESS_GRANTED",
  "FEATURE_ACCESS_REVOKED",
] as const;
export type AdminAuditAction = (typeof ADMIN_AUDIT_ACTIONS)[number];
export type AdminAuditOutcome = "success" | "failure";

export interface UserAccountControl {
  user_id: string;
  role: AccountRole;
  status: AccountStatus;
  suspended_at: string | null;
  suspended_by: string | null;
  suspension_reason: string | null;
  must_change_password: boolean;
  created_at: string;
  updated_at: string;
}

export interface AdminUserSummary {
  id: string;
  display_name: string;
  email: string;
  created_at: string;
  last_sign_in_at: string | null;
  email_verified: boolean;
  role: AccountRole;
  status: AccountStatus;
  suspended_at: string | null;
  suspension_reason: string | null;
  must_change_password: boolean;
  ai_receipt_scan: boolean;
  is_initial_owner: boolean;
}

export interface AdminGrowthPoint {
  bucket: string;
  label: string;
  registrations: number;
  cumulative: number;
}

export interface AdminOverviewResponse {
  period: AdminPeriod;
  total_registered_users: number;
  signed_in_last_7d: number;
  signed_in_last_30d: number;
  new_users_last_30d: number;
  active_accounts: number;
  suspended_accounts: number;
  ai_receipt_enabled_users: number;
  growth_granularity: "daily" | "monthly";
  growth_series: AdminGrowthPoint[];
  recent_users: AdminUserSummary[];
  metric_basis: "last_sign_in_at";
  generated_at: string;
}

export interface AdminUsersListResponse {
  users: AdminUserSummary[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export interface AdminActivityItem {
  id: string;
  admin_user_id: string;
  admin_label: string;
  target_user_id: string | null;
  target_label: string | null;
  action: AdminAuditAction;
  outcome: AdminAuditOutcome;
  before_state: Record<string, unknown> | null;
  after_state: Record<string, unknown> | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

export interface AdminActivityListResponse {
  items: AdminActivityItem[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

// Passwords are NEVER trimmed — whitespace may be intentional.
export const AdminCreateUserSchema = z
  .object({
    full_name: z.string().trim().min(1, "Nama lengkap wajib diisi.").max(80),
    email: z
      .string()
      .trim()
      .email("Masukkan alamat email yang valid.")
      .transform((v) => v.toLowerCase()),
    password: z.string().min(8, "Kata sandi minimal 8 karakter.").max(128),
    confirm_password: z.string().min(1, "Konfirmasi kata sandi wajib diisi.").max(128),
    ai_receipt_scan: z.boolean().default(false),
    idempotency_key: z.string().trim().min(8).max(120).optional(),
  })
  .refine((data) => data.password === data.confirm_password, {
    path: ["confirm_password"],
    message: "Konfirmasi kata sandi tidak cocok.",
  });

export const AdminUpdateStatusSchema = z.object({
  status: z.enum(["active", "suspended"]),
  reason: z.string().trim().max(240).optional(),
});

export const AdminUpdateEntitlementSchema = z.object({
  feature_key: z.literal("ai_receipt_scan"),
  enabled: z.boolean(),
});

export function isInitialOwnerAdmin(userId: string | null | undefined): boolean {
  return Boolean(userId && userId === INITIAL_OWNER_ADMIN_UUID);
}

const SENSITIVE_AUDIT_KEY_RE =
  /password|token|secret|api[_-]?key|key[_-]?hash|balance|amount|receipt|description|cookie|authorization|bearer/i;

export function sanitizeAdminAuditPayload(
  input: unknown
): Record<string, unknown> | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return null;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (SENSITIVE_AUDIT_KEY_RE.test(k)) {
      continue;
    }
    if (
      v === null ||
      typeof v === "boolean" ||
      typeof v === "number" ||
      typeof v === "string"
    ) {
      out[k] = typeof v === "string" ? v.slice(0, 240) : v;
    } else if (typeof v === "object" && !Array.isArray(v)) {
      const nested = sanitizeAdminAuditPayload(v);
      if (nested && Object.keys(nested).length > 0) {
        out[k] = nested;
      }
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

const PASSWORD_UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const PASSWORD_LOWER = "abcdefghijkmnopqrstuvwxyz";
const PASSWORD_DIGITS = "23456789";
const PASSWORD_SYMBOLS = "!@#$%&*-_";
const PASSWORD_ALL =
  PASSWORD_UPPER + PASSWORD_LOWER + PASSWORD_DIGITS + PASSWORD_SYMBOLS;

function randomIndex(max: number): number {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return arr[0] % max;
}

export function generateSecureInitialPassword(length = 16): string {
  const targetLen = Math.max(12, Math.min(32, Math.floor(length)));
  const chars = [
    PASSWORD_UPPER[randomIndex(PASSWORD_UPPER.length)],
    PASSWORD_LOWER[randomIndex(PASSWORD_LOWER.length)],
    PASSWORD_DIGITS[randomIndex(PASSWORD_DIGITS.length)],
    PASSWORD_SYMBOLS[randomIndex(PASSWORD_SYMBOLS.length)],
  ];
  while (chars.length < targetLen) {
    chars.push(PASSWORD_ALL[randomIndex(PASSWORD_ALL.length)]);
  }
  // Fisher-Yates shuffle with CSPRNG
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomIndex(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join("");
}

function toUtcDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function toUtcMonthKey(date: Date): string {
  return date.toISOString().slice(0, 7);
}

export function computeOverviewMetrics(
  users: AdminUserSummary[],
  period: AdminPeriod,
  now: Date = new Date()
): AdminOverviewResponse {
  const nowMs = now.getTime();
  const d7Ms = nowMs - 7 * 24 * 60 * 60 * 1000;
  const d30Ms = nowMs - 30 * 24 * 60 * 60 * 1000;

  // Deduplicate by distinct user id
  const uniqueMap = new Map<string, AdminUserSummary>();
  for (const u of users) {
    uniqueMap.set(u.id, u);
  }
  const uniqueUsers = Array.from(uniqueMap.values());

  let signedIn7d = 0;
  let signedIn30d = 0;
  let newUsers30d = 0;
  let activeAccounts = 0;
  let suspendedAccounts = 0;
  let aiEnabledUsers = 0;

  for (const u of uniqueUsers) {
    if (u.status === "suspended") suspendedAccounts += 1;
    else activeAccounts += 1;

    if (u.ai_receipt_scan) aiEnabledUsers += 1;

    const createdMs = Date.parse(u.created_at);
    if (Number.isFinite(createdMs) && createdMs >= d30Ms && createdMs <= nowMs + 60_000) {
      newUsers30d += 1;
    }

    if (u.last_sign_in_at) {
      const signInMs = Date.parse(u.last_sign_in_at);
      if (Number.isFinite(signInMs) && signInMs >= d30Ms) {
        signedIn30d += 1;
        if (signInMs >= d7Ms) {
          signedIn7d += 1;
        }
      }
    }
  }

  let growthGranularity: "daily" | "monthly" = "daily";
  const growthSeries: AdminGrowthPoint[] = [];

  if (period === "30d") {
    growthGranularity = "daily";
    const bucketCounts = new Map<string, number>();
    const startDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 29));
    const startKey = toUtcDateKey(startDate);
    let baselineBefore = 0;

    for (const u of uniqueUsers) {
      const d = new Date(u.created_at);
      if (!Number.isFinite(d.getTime())) continue;
      const key = toUtcDateKey(d);
      if (key < startKey) {
        baselineBefore += 1;
      } else {
        bucketCounts.set(key, (bucketCounts.get(key) ?? 0) + 1);
      }
    }

    let running = baselineBefore;
    for (let i = 0; i < 30; i += 1) {
      const day = new Date(startDate.getTime() + i * 24 * 60 * 60 * 1000);
      const key = toUtcDateKey(day);
      const regs = bucketCounts.get(key) ?? 0;
      running += regs;
      growthSeries.push({
        bucket: key,
        label: key.slice(5),
        registrations: regs,
        cumulative: running,
      });
    }
  } else {
    growthGranularity = "monthly";
    const bucketCounts = new Map<string, number>();
    const months: string[] = [];

    if (period === "90d") {
      for (let i = 2; i >= 0; i -= 1) {
        const dt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
        months.push(toUtcMonthKey(dt));
      }
    } else {
      let minMonth = toUtcMonthKey(now);
      for (const u of uniqueUsers) {
        const d = new Date(u.created_at);
        if (!Number.isFinite(d.getTime())) continue;
        const m = toUtcMonthKey(d);
        if (m < minMonth) minMonth = m;
      }
      const [sy, sm] = minMonth.split("-").map(Number);
      const [ey, em] = toUtcMonthKey(now).split("-").map(Number);
      let cy = sy;
      let cm = sm;
      while (cy < ey || (cy === ey && cm <= em)) {
        months.push(`${cy}-${String(cm).padStart(2, "0")}`);
        cm += 1;
        if (cm > 12) {
          cm = 1;
          cy += 1;
        }
        if (months.length >= 60) break;
      }
    }

    const firstMonth = months[0] ?? toUtcMonthKey(now);
    let baselineBefore = 0;
    for (const u of uniqueUsers) {
      const d = new Date(u.created_at);
      if (!Number.isFinite(d.getTime())) continue;
      const m = toUtcMonthKey(d);
      if (m < firstMonth) {
        baselineBefore += 1;
      } else {
        bucketCounts.set(m, (bucketCounts.get(m) ?? 0) + 1);
      }
    }

    let running = baselineBefore;
    for (const m of months) {
      const regs = bucketCounts.get(m) ?? 0;
      running += regs;
      growthSeries.push({
        bucket: m,
        label: m,
        registrations: regs,
        cumulative: running,
      });
    }
  }

  const recentUsers = [...uniqueUsers]
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    .slice(0, 8);

  return {
    period,
    total_registered_users: uniqueUsers.length,
    signed_in_last_7d: signedIn7d,
    signed_in_last_30d: signedIn30d,
    new_users_last_30d: newUsers30d,
    active_accounts: activeAccounts,
    suspended_accounts: suspendedAccounts,
    ai_receipt_enabled_users: aiEnabledUsers,
    growth_granularity: growthGranularity,
    growth_series: growthSeries,
    recent_users: recentUsers,
    metric_basis: "last_sign_in_at",
    generated_at: now.toISOString(),
  };
}

export function filterSortPaginateUsers(
  users: AdminUserSummary[],
  query: {
    search?: string;
    status?: "all" | AccountStatus;
    ai?: "all" | "enabled" | "disabled";
    sort?: "newest" | "oldest";
    page?: number;
    pageSize?: number;
  }
): AdminUsersListResponse {
  const q = (query.search ?? "").trim().toLowerCase();
  const status = query.status ?? "all";
  const ai = query.ai ?? "all";
  const sort = query.sort ?? "newest";
  const pageSize = Math.max(1, Math.min(50, Math.floor(query.pageSize ?? 20)));

  const filtered = users.filter((u) => {
    if (status !== "all" && u.status !== status) return false;
    if (ai === "enabled" && !u.ai_receipt_scan) return false;
    if (ai === "disabled" && u.ai_receipt_scan) return false;
    if (q) {
      const nameMatch = u.display_name.toLowerCase().includes(q);
      const emailMatch = u.email.toLowerCase().includes(q);
      if (!nameMatch && !emailMatch) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    const diff = Date.parse(a.created_at) - Date.parse(b.created_at);
    return sort === "oldest" ? diff : -diff;
  });

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.max(1, Math.min(totalPages, Math.floor(query.page ?? 1)));
  const start = (page - 1) * pageSize;

  return {
    users: filtered.slice(start, start + pageSize),
    total,
    page,
    page_size: pageSize,
    total_pages: totalPages,
  };
}
