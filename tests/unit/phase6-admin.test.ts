import { describe, expect, it } from "vitest";
import {
  computeOverviewMetrics,
  filterSortPaginateUsers,
  generateSecureInitialPassword,
  INITIAL_OWNER_ADMIN_UUID,
  isInitialOwnerAdmin,
  sanitizeAdminAuditPayload,
  type AdminUserSummary,
} from "@/lib/admin/types";
import { classifyHttpSyncError } from "@/lib/offline/error-classification";

function makeUser(overrides: Partial<AdminUserSummary> & { id: string }): AdminUserSummary {
  return {
    display_name: "User",
    email: `${overrides.id}@example.com`,
    created_at: "2026-12-20T00:00:00.000Z",
    last_sign_in_at: null,
    email_verified: true,
    role: "member",
    status: "active",
    suspended_at: null,
    suspension_reason: null,
    must_change_password: false,
    ai_receipt_scan: false,
    is_initial_owner: false,
    ...overrides,
  };
}

describe("Phase 6 Admin V1 pure helpers", () => {
  it("identifies the exact initial owner UUID", () => {
    expect(isInitialOwnerAdmin(INITIAL_OWNER_ADMIN_UUID)).toBe(true);
    expect(isInitialOwnerAdmin("00000000-0000-0000-0000-000000000000")).toBe(false);
    expect(isInitialOwnerAdmin(null)).toBe(false);
  });

  it("computes honest distinct overview metrics and daily/monthly growth series", () => {
    const now = new Date("2026-12-30T12:00:00.000Z");
    const users: AdminUserSummary[] = [
      makeUser({
        id: "u1",
        created_at: "2026-10-05T00:00:00.000Z",
        last_sign_in_at: "2026-12-29T10:00:00.000Z",
        ai_receipt_scan: true,
      }),
      makeUser({
        id: "u2",
        created_at: "2026-12-15T00:00:00.000Z",
        last_sign_in_at: "2026-12-10T10:00:00.000Z",
      }),
      makeUser({
        id: "u3",
        created_at: "2026-12-28T00:00:00.000Z",
        status: "suspended",
        last_sign_in_at: null,
      }),
      // Duplicate ID must not double-count
      makeUser({
        id: "u1",
        created_at: "2026-10-05T00:00:00.000Z",
        last_sign_in_at: "2026-12-29T10:00:00.000Z",
        ai_receipt_scan: true,
      }),
    ];

    const daily = computeOverviewMetrics(users, "30d", now);
    expect(daily.metric_basis).toBe("last_sign_in_at");
    expect(daily.total_registered_users).toBe(3);
    expect(daily.signed_in_last_7d).toBe(1);
    expect(daily.signed_in_last_30d).toBe(2);
    expect(daily.new_users_last_30d).toBe(2);
    expect(daily.active_accounts).toBe(2);
    expect(daily.suspended_accounts).toBe(1);
    expect(daily.ai_receipt_enabled_users).toBe(1);
    expect(daily.growth_granularity).toBe("daily");
    expect(daily.growth_series).toHaveLength(30);
    expect(daily.growth_series[29]?.cumulative).toBe(3);

    const monthly90 = computeOverviewMetrics(users, "90d", now);
    expect(monthly90.growth_granularity).toBe("monthly");
    expect(monthly90.growth_series).toHaveLength(3);
    expect(monthly90.growth_series[2]?.cumulative).toBe(3);

    const all = computeOverviewMetrics(users, "all", now);
    expect(all.growth_granularity).toBe("monthly");
    expect(all.growth_series[all.growth_series.length - 1]?.cumulative).toBe(3);
  });

  it("filters, sorts, and paginates users accurately", () => {
    const users = [
      makeUser({ id: "a", display_name: "Alice", created_at: "2026-12-01T00:00:00Z", ai_receipt_scan: true }),
      makeUser({ id: "b", display_name: "Budi", created_at: "2026-12-02T00:00:00Z", status: "suspended" }),
      makeUser({ id: "c", display_name: "Citra", created_at: "2026-12-03T00:00:00Z" }),
    ];

    expect(filterSortPaginateUsers(users, { search: "budi" }).users.map((u) => u.id)).toEqual(["b"]);
    expect(filterSortPaginateUsers(users, { status: "suspended" }).total).toBe(1);
    expect(filterSortPaginateUsers(users, { ai: "enabled" }).users.map((u) => u.id)).toEqual(["a"]);
    expect(filterSortPaginateUsers(users, { sort: "oldest", page: 1, pageSize: 2 }).users.map((u) => u.id)).toEqual(["a", "b"]);
    expect(filterSortPaginateUsers(users, { sort: "newest", page: 2, pageSize: 2 }).users.map((u) => u.id)).toEqual(["a"]);
  });

  it("strips all secrets and financial fields from admin audit payloads", () => {
    const sanitized = sanitizeAdminAuditPayload({
      status: "suspended",
      role: "member",
      password: "secret",
      api_key: "AIza...",
      personal_token: "mtp_live_xxx",
      balance_minor: 5000000,
      amount_minor: 15000,
      receipt_url: "https://...",
      description: "Coffee",
      authorization: "Bearer xyz",
      nested: { secret: "nope", feature_key: "ai_receipt_scan", enabled: true },
    });
    expect(sanitized).toEqual({
      status: "suspended",
      role: "member",
      nested: { feature_key: "ai_receipt_scan", enabled: true },
    });
  });

  it("generates strong random initial passwords", () => {
    const pw1 = generateSecureInitialPassword(16);
    const pw2 = generateSecureInitialPassword(16);
    expect(pw1).toHaveLength(16);
    expect(pw1).not.toBe(pw2);
    expect(pw1).toMatch(/[A-Z]/);
    expect(pw1).toMatch(/[a-z]/);
    expect(pw1).toMatch(/[0-9]/);
    expect(pw1).toMatch(/[!@#$%&*\-_]/);
  });

  it("maps 403 account_suspended in offline sync to auth_required and halts batch without deleting drafts", () => {
    expect(
      classifyHttpSyncError({ httpStatus: 403, serverCode: "account_suspended" })
    ).toEqual({
      status: "auth_required",
      code: "auth_required",
      retryAfterMs: null,
      shouldHaltBatch: true,
    });
  });
});
