import { NextRequest, NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ConfigurationError, resolveDataProvider } from "@/lib/config";
import { getRepository } from "@/lib/data";
import { applyNoStoreHeaders } from "@/lib/http";
import {
  classifyAuthCallbackError,
  sanitizeAuthNextPath,
} from "@/lib/auth-redirect";

const ALLOWED_OTP_TYPES = new Set<EmailOtpType>([
  "signup",
  "recovery",
  "email",
  "magiclink",
  "invite",
  "email_change",
]);

function redirectNoStore(target: URL): NextResponse {
  return applyNoStoreHeaders(NextResponse.redirect(target, { status: 302 }));
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const code = sp.get("code")?.trim() || "";
  const tokenHash = sp.get("token_hash")?.trim() || "";
  const typeParam = sp.get("type")?.trim() || "";
  const nextPath = sanitizeAuthNextPath(sp.get("next"), "/");

  const validOtpType = ALLOWED_OTP_TYPES.has(typeParam as EmailOtpType)
    ? (typeParam as EmailOtpType)
    : null;

  if (!code && !(tokenHash && validOtpType)) {
    return redirectNoStore(new URL("/login?auth_error=link_invalid", req.nextUrl.origin));
  }

  let provider: "local" | "supabase";
  try {
    provider = resolveDataProvider();
  } catch (err) {
    if (err instanceof ConfigurationError) {
      return redirectNoStore(new URL("/login?auth_error=link_invalid", req.nextUrl.origin));
    }
    throw err;
  }

  if (provider !== "supabase") {
    return redirectNoStore(new URL(nextPath, req.nextUrl.origin));
  }

  const supabase = await createSupabaseServerClient();
  const result = code
    ? await supabase.auth.exchangeCodeForSession(code)
    : await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: validOtpType!,
      });

  if (result.error || !result.data.user) {
    const kind = classifyAuthCallbackError(result.error?.message);
    const param = kind === "pkce" ? "auth_notice=pkce" : "auth_error=link_invalid";
    return redirectNoStore(new URL(`/login?${param}`, req.nextUrl.origin));
  }

  const user = result.data.user;
  const displayName =
    typeof user.user_metadata?.display_name === "string"
      ? user.user_metadata.display_name
      : undefined;

  const repo = await getRepository();
  await repo.ensureDefaultUserData(user.id, user.email ?? "", displayName);

  return redirectNoStore(new URL(nextPath, req.nextUrl.origin));
}
