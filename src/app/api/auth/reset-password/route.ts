import { NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ConfigurationError, resolveDataProvider } from "@/lib/config";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { applyNoStoreHeaders, noStoreJson, verifySameOrigin } from "@/lib/http";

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
  const { error } = await supabase.auth.updateUser({
    password: parsed.data.password,
  });

  if (error) {
    return noStoreJson(
      { error: error.message || "Gagal memperbarui kata sandi." },
      { status: 400 }
    );
  }

  const repo = await getRepository();
  await repo.ensureDefaultUserData(auth.user.id, auth.user.email);

  return noStoreJson({ ok: true });
}
