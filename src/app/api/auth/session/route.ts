import { NextRequest } from "next/server";
import { z } from "zod";
import { ConfigurationError, isDemoAuthEnabled, resolveDataProvider } from "@/lib/config";
import { getSessionUser, LOCAL_SESSION_COOKIE, requireSessionUser } from "@/lib/auth";
import {
  ACCOUNT_SUSPENDED_CODE,
  ACCOUNT_SUSPENDED_MESSAGE,
  getUserAccountControl,
} from "@/lib/admin/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getRepository } from "@/lib/data";
import { getAiConfigStatusForUser } from "@/lib/ai";
import {
  DEFAULT_FEATURE_ENTITLEMENTS,
  getFeatureEntitlementsForUser,
} from "@/lib/entitlements";
import { applyNoStoreHeaders, noStoreJson, verifySameOrigin } from "@/lib/http";

export async function GET() {
  try {
    const user = await getSessionUser();
    const repo = await getRepository();
    if (!user) {
      const unauthAi = await getAiConfigStatusForUser(null);
      return noStoreJson({
        authenticated: false,
        mode: repo.mode,
        allow_demo_login: isDemoAuthEnabled(),
        entitlements: { ...DEFAULT_FEATURE_ENTITLEMENTS },
        ai_provider: unauthAi.provider,
        ai_provider_label: unauthAi.provider_label,
        ai_model: unauthAi.model,
        ai_available: unauthAi.available,
        ai_configured: unauthAi.configured,
        ai_source: unauthAi.source,
        ai_capabilities: unauthAi.capabilities,
        ai_key_hint: null,
        ai_status: unauthAi.status,
      });
    }
    const [profile, entitlements, control] = await Promise.all([
      repo.getProfile(user.id),
      getFeatureEntitlementsForUser(user.id),
      getUserAccountControl(user.id),
    ]);
    if (control.status === "suspended") {
      if (resolveDataProvider() === "supabase") {
        try {
          const supabase = await createSupabaseServerClient();
          await supabase.auth.signOut();
        } catch {
          // Ignore signOut transport failure when returning suspended state.
        }
      }
      const unauthAi = await getAiConfigStatusForUser(null);
      const suspendedRes = noStoreJson({
        authenticated: false,
        code: ACCOUNT_SUSPENDED_CODE,
        error: ACCOUNT_SUSPENDED_MESSAGE,
        mode: repo.mode,
        allow_demo_login: isDemoAuthEnabled(),
        entitlements: { ...DEFAULT_FEATURE_ENTITLEMENTS },
        role: "member",
        account_status: "suspended",
        must_change_password: false,
        ai_provider: unauthAi.provider,
        ai_provider_label: unauthAi.provider_label,
        ai_model: unauthAi.model,
        ai_available: unauthAi.available,
        ai_configured: unauthAi.configured,
        ai_source: unauthAi.source,
        ai_capabilities: unauthAi.capabilities,
        ai_key_hint: null,
        ai_status: unauthAi.status,
      });
      if (resolveDataProvider() === "local") {
        suspendedRes.cookies.delete(LOCAL_SESSION_COOKIE);
      }
      return suspendedRes;
    }
    const ai = entitlements.ai_receipt_scan
      ? await getAiConfigStatusForUser(user.id)
      : await getAiConfigStatusForUser(null);
    return noStoreJson({
      authenticated: true,
      user,
      profile,
      role: control.role,
      account_status: control.status,
      must_change_password: control.must_change_password,
      mode: repo.mode,
      allow_demo_login: isDemoAuthEnabled(),
      entitlements,
      ai_provider: ai.provider,
      ai_provider_label: ai.provider_label,
      ai_model: ai.model,
      ai_available: ai.available,
      ai_configured: ai.configured,
      ai_source: ai.source,
      ai_capabilities: ai.capabilities,
      ai_key_hint: ai.key_hint,
      ai_status: ai.status,
    });
  } catch (err) {
    if (err instanceof ConfigurationError) {
      return noStoreJson(
        {
          authenticated: false,
          code: err.code,
          error: err.message,
          allow_demo_login: false,
        },
        { status: err.statusCode }
      );
    }
    throw err;
  }
}

const ProfilePatchSchema = z.object({
  display_name: z.string().min(1).max(80).optional(),
  default_currency: z.enum(["IDR", "USD", "SGD", "JPY"]).optional(),
  timezone: z.string().min(3).max(60).optional(),
  monthly_cycle_type: z.enum(["calendar", "payday"]).optional(),
  payday_day: z.number().int().min(1).max(31).optional(),
  monthly_savings_target_minor: z.number().int().nonnegative().optional(),
});

export async function PATCH(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return applyNoStoreHeaders(auth.response);

  if (!verifySameOrigin(req)) {
    return noStoreJson(
      { code: "forbidden_origin", error: "Asal permintaan tidak diizinkan." },
      { status: 403 }
    );
  }

  const parsed = ProfilePatchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return noStoreJson({ error: parsed.error.flatten() }, { status: 400 });
  }
  const repo = await getRepository();
  const profile = await repo.updateProfile(auth.user.id, parsed.data);
  return noStoreJson({ profile });
}
