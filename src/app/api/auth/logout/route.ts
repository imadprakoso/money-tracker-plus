import { createSupabaseServerClient, isSupabaseConfigured } from "@/lib/supabase/server";
import { LOCAL_SESSION_COOKIE } from "@/lib/auth";
import { noStoreJson } from "@/lib/http";

export async function POST() {
  try {
    if (isSupabaseConfigured()) {
      const supabase = await createSupabaseServerClient();
      await supabase.auth.signOut();
    }
  } catch {
    // Still clear local session cookie safely
  }
  const res = noStoreJson({ ok: true });
  res.cookies.set(LOCAL_SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return res;
}
