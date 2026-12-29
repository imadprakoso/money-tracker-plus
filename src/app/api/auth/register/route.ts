import { NextRequest } from "next/server";
import { z } from "zod";
import {
  createSupabaseServerClient,
  isSupabaseTransportError,
} from "@/lib/supabase/server";
import { ConfigurationError, isProduction, resolveDataProvider } from "@/lib/config";
import { getRepository } from "@/lib/data";
import { SupabaseLedgerRepository } from "@/lib/data/supabase-repository";
import { LOCAL_SESSION_COOKIE } from "@/lib/auth";
import { signSessionToken } from "@/lib/security";
import { noStoreJson, verifySameOrigin } from "@/lib/http";
import { buildAuthCallbackUrl, resolveSafeAuthOrigin } from "@/lib/auth-redirect";

const AUTH_UNAVAILABLE_MESSAGE =
  "Layanan autentikasi sedang tidak merespons. Silakan coba lagi beberapa saat.";

const RegisterSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(8),
  display_name: z.string().min(1).max(80).default("Owner"),
});

export async function POST(req: NextRequest) {
  if (!verifySameOrigin(req)) {
    return noStoreJson(
      { code: "forbidden_origin", error: "Asal permintaan tidak diizinkan." },
      { status: 403 }
    );
  }

  const parsed = RegisterSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return noStoreJson(
      { error: "Isi email valid dan password minimal 8 karakter." },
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

  const { email, password, display_name } = parsed.data;

  if (provider === "supabase") {
    const supabase = await createSupabaseServerClient();
    const emailRedirectTo = buildAuthCallbackUrl(resolveSafeAuthOrigin(req), "/");
    let data: Awaited<ReturnType<typeof supabase.auth.signUp>>["data"];
    let error: Awaited<ReturnType<typeof supabase.auth.signUp>>["error"];
    try {
      const result = await supabase.auth.signUp({
        email,
        password,
        options: { data: { display_name }, emailRedirectTo },
      });
      data = result.data;
      error = result.error;
    } catch (err) {
      console.warn("[auth/register] signUp transport failure", {
        name: err instanceof Error ? err.name : "unknown",
      });
      return noStoreJson(
        { code: "auth_service_unavailable", error: AUTH_UNAVAILABLE_MESSAGE },
        { status: 503 }
      );
    }

    if (error && isSupabaseTransportError(error)) {
      console.warn("[auth/register] signUp service error", {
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
        { error: error?.message || "Registrasi gagal." },
        { status: 400 }
      );
    }
    if (data.session) {
      try {
        const repo = new SupabaseLedgerRepository(supabase);
        await repo.ensureDefaultUserData(data.user.id, email, display_name);
      } catch (err) {
        console.warn("[auth/register] ensureDefaultUserData deferred", {
          name: err instanceof Error ? err.name : "unknown",
        });
      }
    }
    return noStoreJson(
      {
        user: { id: data.user.id, email: data.user.email },
        needs_confirmation: !data.session,
        mode: "supabase",
      },
      { status: 201 }
    );
  }

  try {
    const repo = await getRepository();
    const user = await repo.registerUser?.(email, password, display_name);
    if (!user) {
      return noStoreJson({ error: "Registrasi tidak didukung" }, { status: 400 });
    }
    const token = signSessionToken({ userId: user.id, email: user.email });
    const res = noStoreJson({ user, mode: "local" }, { status: 201 });
    res.cookies.set(LOCAL_SESSION_COOKIE, token, {
      httpOnly: true,
      secure: isProduction(),
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 14,
    });
    return res;
  } catch (err) {
    return noStoreJson(
      { error: err instanceof Error ? err.message : "Registrasi gagal" },
      { status: 409 }
    );
  }
}
