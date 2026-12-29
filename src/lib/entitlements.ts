import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  isProduction,
  requireServiceRoleConfigured,
  resolveDataProvider,
} from "@/lib/config";
import { getLocalRepository } from "@/lib/data";
import { noStoreJson } from "@/lib/http";
import { createSupabaseServiceClient } from "@/lib/supabase/server";

if (typeof window !== "undefined") {
  throw new Error(
    "src/lib/entitlements.ts is server-only and must never run in the browser."
  );
}

export const FEATURE_AI_RECEIPT_SCAN = "ai_receipt_scan" as const;

export type FeatureKey = typeof FEATURE_AI_RECEIPT_SCAN;

export interface FeatureEntitlementMap {
  ai_receipt_scan: boolean;
}

export const DEFAULT_FEATURE_ENTITLEMENTS: FeatureEntitlementMap = Object.freeze({
  ai_receipt_scan: false,
});

export const FEATURE_NOT_ENABLED_CODE = "feature_not_enabled" as const;
export const FEATURE_NOT_ENABLED_ERROR_ID =
  "Fitur ini belum tersedia untuk akun Anda.";
export const FEATURE_NOT_ENABLED_MESSAGE_EN =
  "This feature is not available for your account.";

function isMissingEntitlementTableError(
  error: { code?: string; message?: string } | null
): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    Boolean(error.message && error.message.includes("user_feature_entitlements"))
  );
}

function getPrivilegedClientOrNull(): SupabaseClient | null {
  try {
    requireServiceRoleConfigured();
    return createSupabaseServiceClient();
  } catch {
    return null;
  }
}

export async function hasFeatureEntitlement(
  userId: string | null | undefined,
  featureKey: FeatureKey
): Promise<boolean> {
  if (!userId || typeof userId !== "string" || !userId.trim()) {
    return false;
  }

  if (resolveDataProvider() === "supabase") {
    const svc = getPrivilegedClientOrNull();
    if (!svc) return false;
    try {
      const { data, error } = await svc
        .from("user_feature_entitlements")
        .select("enabled")
        .eq("user_id", userId)
        .eq("feature_key", featureKey)
        .maybeSingle();

      if (error) {
        if (isMissingEntitlementTableError(error)) {
          return false;
        }
        return false;
      }
      return data?.enabled === true;
    } catch {
      return false;
    }
  }

  return getLocalRepository().getFeatureEntitlement(userId, featureKey);
}

export async function getFeatureEntitlementsForUser(
  userId: string | null | undefined
): Promise<FeatureEntitlementMap> {
  if (!userId) {
    return { ...DEFAULT_FEATURE_ENTITLEMENTS };
  }
  const aiReceiptScan = await hasFeatureEntitlement(
    userId,
    FEATURE_AI_RECEIPT_SCAN
  );
  return {
    ai_receipt_scan: aiReceiptScan,
  };
}

export async function requireFeatureEntitlement(
  userId: string | null | undefined,
  featureKey: FeatureKey,
  opts?: { shortcutFormat?: boolean }
): Promise<NextResponse | null> {
  const allowed = await hasFeatureEntitlement(userId, featureKey);
  if (allowed) return null;

  return noStoreJson(
    {
      code: FEATURE_NOT_ENABLED_CODE,
      error: FEATURE_NOT_ENABLED_ERROR_ID,
      ...(opts?.shortcutFormat ? { message: FEATURE_NOT_ENABLED_MESSAGE_EN } : {}),
    },
    { status: 403 }
  );
}

export async function setFeatureEntitlementForLocalTest(
  userId: string,
  featureKey: FeatureKey,
  enabled: boolean
): Promise<void> {
  if (resolveDataProvider() === "supabase" || isProduction()) {
    throw new Error(
      "setFeatureEntitlementForLocalTest is strictly forbidden in Supabase/production mode."
    );
  }
  await getLocalRepository().setFeatureEntitlement(userId, featureKey, enabled);
}
