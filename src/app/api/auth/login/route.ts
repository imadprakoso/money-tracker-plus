import { NextRequest } from "next/server";
import { z } from "zod";
import {
  createSupabaseServerClient,
  isSupabaseTransportError,
} from "@/lib/supabase/server";
import { ConfigurationError, isProduction, resolveDataProvider } from "@/lib/config";
import {
  ACCOUNT_SUSPENDED_CODE,
  ACCOUNT_SUSPENDED_MESSAGE,
  isUserSuspended,
} from "@/lib/admin/auth";
import { getRepository } from "@/lib/data";
import { SupabaseLedgerRepository } from "@/lib/data/supabase-repository";
import { LOCAL_SESSION_COOKIE } from "@/lib/auth";
import { signSessionToken } from "@/lib/security";
import { noStoreJson, verifySameOrigin } from "@/lib/http";

const AUTH_UNAVAILABLE_MESSAGE =
  "Layanan autentikasi sedang tidak merespons. Silakan coba lagi beberapa saat.";

const LoginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(6),
});

export async function POST(req: NextRequest) {
  if (!verifySameOrigin(req)) {
    return noStoreJson(
      { code: "forbidden_origin", error: "Asal permintaan tidak diizinkan." },
      { status: 403 }
    );
  }

  const parsed = LoginSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return noStoreJson(
      { error: "Email atau password tidak valid." },
      { status: 400 }
    );
  }

  let provider: "local" | "supabase";
  try {
    provider = resolveDataProvider();
  } catch (err) {
    if (err instanceof ConfigurationError) {
      return noStoreJson(
        { code: err.code, error: err.message },
        { status: err.statusCode }
      );
    }
    throw err;
  }

  const { email, password } = parsed.data;

  if (provider === "supabase") {
    const supabase = await createSupabaseServerClient();
    let data: Awaited<ReturnType<typeof supabase.auth.signInWithPassword>>["data"];
    let error: Awaited<ReturnType<typeof supabase.auth.signInWithPassword>>["error"];
    try {
      const result = await supabase.auth.signInWithPassword({ email, password });
      data = result.data;
      error = result.error;
    } catch (err) {
      console.warn("[auth/login] signInWithPassword transport failure", {
        name: err instanceof Error ? err.name : "unknown",
      });
      return noStoreJson(
        { code: "auth_service_unavailable", error: AUTH_UNAVAILABLE_MESSAGE },
        { status: 503 }
      );
    }

    if (error && isSupabaseTransportError(error)) {
      console.warn("[auth/login] signInWithPassword service error", {
        name: error.name,
        status: error.status,
      });
      return noStoreJson(
        { code: "auth_service_unavailable", error: AUTH_UNAVAILABLE_MESSAGE },
        { status: 503 }
      );
    }

    if (error || !data.user) {
      return noStoreJson(
        { error: error?.message || "Login gagal." },
        { status: 401 }
      );
    }

    if (await isUserSuspended(data.user.id)) {
      try {
        await supabase.auth.signOut();
      } catch {
        // Ignore signOut failure while denying suspended login.
      }
      return noStoreJson(
        { code: ACCOUNT_SUSPENDED_CODE, error: ACCOUNT_SUSPENDED_MESSAGE },
        { status: 403 }
      );
    }

    // Reuse the authenticated Supabase client instead of creating a second server client.
    // Default user data seeding is best-effort on login so a transient PostgREST issue
    // never blocks an already-authenticated user from entering the app.
    try {
      const repo = new SupabaseLedgerRepository(supabase);
      await repo.ensureDefaultUserData(data.user.id, data.user.email ?? email);
    } catch (err) {
      console.warn("[auth/login] ensureDefaultUserData deferred", {
        name: err instanceof Error ? err.name : "unknown",
      });
    }

    return noStoreJson({
      user: { id: data.user.id, email: data.user.email },
      mode: "supabase",
    });
  }

  const repo = await getRepository();
  const user = await repo.authenticateUser?.(email, password);
  if (!user) {
    return noStoreJson(
      { error: "Email atau password salah." },
      { status: 401 }
    );
  }

  if (await isUserSuspended(user.id)) {
    return noStoreJson(
      { code: ACCOUNT_SUSPENDED_CODE, error: ACCOUNT_SUSPENDED_MESSAGE },
      { status: 403 }
    );
  }

  const token = signSessionToken({ userId: user.id, email: user.email });
  const res = noStoreJson({ user, mode: "local" });
  res.cookies.set(LOCAL_SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isProduction(),
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 14,
  });
  return res;
}
