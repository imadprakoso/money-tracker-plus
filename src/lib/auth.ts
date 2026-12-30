import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ConfigurationError, resolveDataProvider } from "@/lib/config";
import {
  ACCOUNT_STATUS_UNAVAILABLE_CODE,
  ACCOUNT_SUSPENDED_CODE,
  ACCOUNT_SUSPENDED_MESSAGE,
  lookupUserAccountControl,
} from "@/lib/admin/auth";
import { noStoreJson } from "@/lib/http";
import { verifySessionToken } from "@/lib/security";

export const LOCAL_SESSION_COOKIE = "mtp_local_session";

export interface SessionUser {
  id: string;
  email: string;
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const provider = resolveDataProvider();

  if (provider === "supabase") {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return null;
    return {
      id: data.user.id,
      email: data.user.email ?? "",
    };
  }

  const cookieStore = await cookies();
  const raw = cookieStore.get(LOCAL_SESSION_COOKIE)?.value;
  if (!raw) return null;
  const verified = verifySessionToken(raw);
  if (!verified) return null;
  return { id: verified.userId, email: verified.email };
}

export async function requireSessionUser(): Promise<
  { user: SessionUser } | { response: NextResponse }
> {
  try {
    const user = await getSessionUser();
    if (!user) {
      return {
        response: noStoreJson({ error: "Unauthorized" }, { status: 401 }),
      };
    }
    const lookup = await lookupUserAccountControl(user.id);
    if (lookup.dbError) {
      return {
        response: noStoreJson(
          {
            code: ACCOUNT_STATUS_UNAVAILABLE_CODE,
            error: "Layanan verifikasi status akun sedang tidak tersedia.",
          },
          { status: 503 }
        ),
      };
    }
    if (lookup.control.status === "suspended") {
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
    return { user };
  } catch (err) {
    if (err instanceof ConfigurationError) {
      return {
        response: noStoreJson(
          { code: err.code, error: err.message },
          { status: err.statusCode }
        ),
      };
    }
    throw err;
  }
}
