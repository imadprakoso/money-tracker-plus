import { NextRequest } from "next/server";
import { z } from "zod";
import {
  createSupabaseServerClient,
  isSupabaseTransportError,
} from "@/lib/supabase/server";
import { ConfigurationError, resolveDataProvider } from "@/lib/config";
import { requireSessionUser } from "@/lib/auth";
import { SupabaseLedgerRepository } from "@/lib/data/supabase-repository";
import { applyNoStoreHeaders, noStoreJson, verifySameOrigin } from "@/lib/http";

const AUTH_UNAVAILABLE_MESSAGE =
  "Layanan autentikasi sedang tidak merespons. Silakan coba lagi beberapa saat.";

const ResetPasswordSchema = z.object({
  password: z.string().min(8).max(128),
});

export async function POST(req: NextRequest) {
  if (!verifySameOrigin(req)) {
    return noStoreJson(
      { code: "forbidden_origin", error: "Asal permintaan tidak diizinkan." },
      { status: 403 }
    );
  }

  const auth = await requireSessionUser();
  if ("response" in auth) return applyNoStoreHeaders(auth.response);

  const parsed = ResetPasswordSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return noStoreJson(
      { error: "Kata sandi baru minimal 8 karakter." },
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

  if (provider !== "supabase") {
    return noStoreJson(
      { error: "Atur ulang kata sandi melalui email hanya tersedia pada mode Supabase." },
      { status: 400 }
    );
  }

  const supabase = await createSupabaseServerClient();
  let error: Awaited<ReturnType<typeof supabase.auth.updateUser>>["error"];
  try {
    const result = await supabase.auth.updateUser({
      password: parsed.data.password,
    });
    error = result.error;
  } catch (err) {
    console.warn("[auth/reset-password] updateUser transport failure", {
      name: err instanceof Error ? err.name : "unknown",
    });
    return noStoreJson(
      { code: "auth_service_unavailable", error: AUTH_UNAVAILABLE_MESSAGE },
      { status: 503 }
    );
  }

  if (error && isSupabaseTransportError(error)) {
    console.warn("[auth/reset-password] updateUser service error", {
      name: error.name,
      status: error.status,
    });
    return noStoreJson(
      { code: "auth_service_unavailable", error: AUTH_UNAVAILABLE_MESSAGE },
      { status: 503 }
    );
  }

  if (error) {
    return noStoreJson(
      { error: error.message || "Gagal memperbarui kata sandi." },
      { status: 400 }
    );
  }

  try {
    const repo = new SupabaseLedgerRepository(supabase);
    await repo.ensureDefaultUserData(auth.user.id, auth.user.email);
  } catch (err) {
    console.warn("[auth/reset-password] ensureDefaultUserData deferred", {
      name: err instanceof Error ? err.name : "unknown",
    });
  }

  return noStoreJson({ ok: true });
}
