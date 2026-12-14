import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ConfigurationError, resolveDataProvider } from "@/lib/config";
import { verifySessionToken } from "@/lib/security";
import { getRepository } from "@/lib/data";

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
    const repo = await getRepository();
    await repo.ensureDefaultUserData(
      data.user.id,
      data.user.email ?? "",
      (data.user.user_metadata?.display_name as string | undefined) ?? undefined
    );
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
        response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
      };
    }
    return { user };
  } catch (err) {
    if (err instanceof ConfigurationError) {
      return {
        response: NextResponse.json(
          { code: err.code, error: err.message },
          { status: err.statusCode }
        ),
      };
    }
    throw err;
  }
}
