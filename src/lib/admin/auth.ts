import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  isProduction,
  requireServiceRoleConfigured,
  resolveDataProvider,
} from "@/lib/config";
import { getLocalRepository } from "@/lib/data";
import { noStoreJson, verifySameOrigin } from "@/lib/http";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import type {
  AccountRole,
  AccountStatus,
  UserAccountControl,
} from "@/lib/admin/types";

if (typeof window !== "undefined") {
  throw new Error(
    "src/lib/admin/auth.ts is server-only and must never run in the browser."
  );
}

export interface AdminUserContext {
  id: string;
  email: string;
  control: UserAccountControl;
}

export const ACCOUNT_SUSPENDED_CODE = "account_suspended" as const;
export const ACCOUNT_SUSPENDED_MESSAGE =
  "Akun Anda sedang dinonaktifkan. Hubungi administrator.";

export const ADMIN_FORBIDDEN_CODE = "admin_forbidden" as const;
export const ADMIN_FORBIDDEN_MESSAGE = "Akses administrator ditolak.";

export const ADMIN_AUTH_UNAVAILABLE_CODE = "admin_auth_unavailable" as const;
export const ACCOUNT_STATUS_UNAVAILABLE_CODE = "account_status_unavailable" as const;

export interface AccountControlLookup {
  control: UserAccountControl;
  serviceUnavailable: boolean;
  dbError: boolean;
}

function defaultMemberControl(userId: string): UserAccountControl {
  const ts = new Date().toISOString();
  return {
    user_id: userId,
    role: "member",
    status: "active",
    suspended_at: null,
    suspended_by: null,
    suspension_reason: null,
    must_change_password: false,
    created_at: ts,
    updated_at: ts,
  };
}

function getPrivilegedClientOrNull(): SupabaseClient | null {
  try {
    requireServiceRoleConfigured();
    return createSupabaseServiceClient();
  } catch {
    return null;
  }
}

function isMissingControlsTableError(
  error: { code?: string; message?: string } | null
): boolean {
  if (!error) return false;
  return error.code === "42P01" || error.code === "PGRST205";
}

/**
 * Authoritative server-side lookup for a user's role, account status, and
 * initial-password flag. Never reads editable user_metadata or client state.
 * Distinguishes missing table (42P01 / PGRST205) from real DB errors and
 * unavailable privileged configuration so callers can fail closed.
 */
export async function lookupUserAccountControl(
  userId: string | null | undefined
): Promise<AccountControlLookup> {
  if (!userId || !userId.trim()) {
    return {
      control: defaultMemberControl(""),
      serviceUnavailable: false,
      dbError: false,
    };
  }

  if (resolveDataProvider() === "supabase") {
    const svc = getPrivilegedClientOrNull();
    if (!svc) {
      return {
        control: defaultMemberControl(userId),
        serviceUnavailable: true,
        dbError: false,
      };
    }
    try {
      const { data, error } = await svc
        .from("user_account_controls")
        .select("*")
        .eq("user_id", userId)
        .maybeSingle();

      if (error) {
        if (isMissingControlsTableError(error)) {
          return {
            control: defaultMemberControl(userId),
            serviceUnavailable: false,
            dbError: false,
          };
        }
        return {
          control: defaultMemberControl(userId),
          serviceUnavailable: false,
          dbError: true,
        };
      }

      if (!data) {
        return {
          control: defaultMemberControl(userId),
          serviceUnavailable: false,
          dbError: false,
        };
      }

      return {
        control: {
          user_id: data.user_id,
          role: data.role === "admin" ? "admin" : "member",
          status: data.status === "suspended" ? "suspended" : "active",
          suspended_at: data.suspended_at ?? null,
          suspended_by: data.suspended_by ?? null,
          suspension_reason: data.suspension_reason ?? null,
          must_change_password: data.must_change_password === true,
          created_at: data.created_at,
          updated_at: data.updated_at,
        },
        serviceUnavailable: false,
        dbError: false,
      };
    } catch {
      return {
        control: defaultMemberControl(userId),
        serviceUnavailable: false,
        dbError: true,
      };
    }
  }

  return {
    control: await getLocalRepository().getAccountControl(userId),
    serviceUnavailable: false,
    dbError: false,
  };
}

/**
 * Authoritative server-side lookup for a user's role, account status, and
 * initial-password flag. Never reads editable user_metadata or client state.
 * Fails closed to member (never grants admin on missing table or error).
 */
export async function getUserAccountControl(
  userId: string | null | undefined
): Promise<UserAccountControl> {
  return (await lookupUserAccountControl(userId)).control;
}

export async function isUserSuspended(
  userId: string | null | undefined
): Promise<boolean> {
  if (!userId || !userId.trim()) return false;
  const control = await getUserAccountControl(userId);
  return control.status === "suspended";
}

export async function clearMustChangePasswordBestEffort(
  userId: string
): Promise<void> {
  try {
    if (resolveDataProvider() === "supabase") {
      const svc = getPrivilegedClientOrNull();
      if (!svc) return;
      await svc
        .from("user_account_controls")
        .update({ must_change_password: false })
        .eq("user_id", userId)
        .eq("must_change_password", true);
      return;
    }
    await getLocalRepository().setAccountControl(userId, {
      must_change_password: false,
    });
  } catch {
    // Best-effort flag cleanup must never fail a completed password update.
  }
}

export async function requireAdminUser(
  req?: NextRequest
): Promise<{ admin: AdminUserContext } | { response: NextResponse }> {
  if (
    req &&
    ["POST", "PATCH", "PUT", "DELETE"].includes(req.method.toUpperCase()) &&
    !verifySameOrigin(req)
  ) {
    return {
      response: noStoreJson(
        { code: "forbidden_origin", error: "Asal permintaan tidak diizinkan." },
        { status: 403 }
      ),
    };
  }

  // Lazy import avoids any circular dependency with src/lib/auth.ts.
  const { requireSessionUser } = await import("@/lib/auth");
  const auth = await requireSessionUser();
  if ("response" in auth) {
    return auth;
  }

  const lookup = await lookupUserAccountControl(auth.user.id);
  if (lookup.serviceUnavailable || lookup.dbError) {
    return {
      response: noStoreJson(
        {
          code: ADMIN_AUTH_UNAVAILABLE_CODE,
          error: "Layanan otorisasi administrator sedang tidak tersedia.",
        },
        { status: 503 }
      ),
    };
  }
  const { control } = lookup;
  if (control.status === "suspended") {
    return {
      response: noStoreJson(
        {
          code: ACCOUNT_SUSPENDED_CODE,
          error: ACCOUNT_SUSPENDED_MESSAGE,
        },
        { status: 403 }
      ),
    };
  }
  if (control.role !== "admin") {
    return {
      response: noStoreJson(
        {
          code: ADMIN_FORBIDDEN_CODE,
          error: ADMIN_FORBIDDEN_MESSAGE,
        },
        { status: 403 }
      ),
    };
  }

  return {
    admin: {
      id: auth.user.id,
      email: auth.user.email,
      control,
    },
  };
}

export async function setUserRoleForLocalTest(
  userId: string,
  role: AccountRole
): Promise<void> {
  if (resolveDataProvider() === "supabase" || isProduction()) {
    throw new Error(
      "setUserRoleForLocalTest is strictly forbidden in Supabase/production mode."
    );
  }
  await getLocalRepository().setAccountControl(userId, { role });
}

export async function setUserStatusForLocalTest(
  userId: string,
  status: AccountStatus
): Promise<void> {
  if (resolveDataProvider() === "supabase" || isProduction()) {
    throw new Error(
      "setUserStatusForLocalTest is strictly forbidden in Supabase/production mode."
    );
  }
  await getLocalRepository().setAccountControl(userId, {
    status,
    suspended_at: status === "suspended" ? new Date().toISOString() : null,
  });
}
