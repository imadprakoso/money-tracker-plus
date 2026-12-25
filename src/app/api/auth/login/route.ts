import { NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ConfigurationError, isProduction, resolveDataProvider } from "@/lib/config";
import { getRepository } from "@/lib/data";
import { LOCAL_SESSION_COOKIE } from "@/lib/auth";
import { signSessionToken } from "@/lib/security";
import { noStoreJson, verifySameOrigin } from "@/lib/http";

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
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data.user) {
      return noStoreJson(
        { error: error?.message || "Login gagal." },
        { status: 401 }
      );
    }
    const repo = await getRepository();
    await repo.ensureDefaultUserData(data.user.id, data.user.email ?? email);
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
