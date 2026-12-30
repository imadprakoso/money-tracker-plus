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
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    Boolean(error.message && error.message.includes("user_account_controls"))
  );
}

/**
 * Authoritative server-side lookup for a user's role, account status, and
 * initial-password flag. Never reads editable user_metadata or client state.
 * Fails closed to member (never grants admin on missing table or error).
 */
export async function getUserAccountControl(
  userId: string | null | undefined
): Promise<UserAccountControl> {
  if (!userId || !userId.trim()) {
    return defaultMemberControl("");
  }

  if (resolveDataProvider() === "supabase") {
    const svc = getPrivilegedClientOrNull();
    if (!svc) return defaultMemberControl(userId);
    try {
      const { data, error } = await svc
        .from("user_account_controls")
        .select("*")
        .eq("user_id", userId)
        .maybeSingle();

      if (error || !data) {
        if (isMissingControlsTableError(error)) {
          return defaultMemberControl(userId);
        }
        return defaultMemberControl(userId);
      }

      return {
        user_id: data.user_id,
        role: data.role === "admin" ? "admin" : "member",
        status: data.status === "suspended" ? "suspended" : "active",
        suspended_at: data.suspended_at ?? null,
        suspended_by: data.suspended_by ?? null,
        suspension_reason: data.suspension_reason ?? null,
        must_change_password: data.must_change_password === true,
        created_at: data.created_at,
        updated_at: data.updated_at,
      };
    } catch {
      return defaultMemberControl(userId);
    }
  }

  return getLocalRepository().getAccountControl(userId);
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

  const control = await getUserAccountControl(auth.user.id);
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
