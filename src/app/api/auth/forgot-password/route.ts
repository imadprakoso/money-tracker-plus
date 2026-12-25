import { NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ConfigurationError, resolveDataProvider } from "@/lib/config";
import { noStoreJson, verifySameOrigin } from "@/lib/http";
import { buildAuthCallbackUrl, resolveSafeAuthOrigin } from "@/lib/auth-redirect";

const ForgotPasswordSchema = z.object({
  email: z.string().trim().email(),
});

const GENERIC_SUCCESS_MESSAGE =
  "Jika email terdaftar, tautan atur ulang kata sandi telah dikirim.";

function isRateLimitError(error: { status?: number; message?: string } | null): boolean {
  if (!error) return false;
  if (error.status === 429) return true;
  const msg = (error.message ?? "").toLowerCase();
  return msg.includes("rate limit") || msg.includes("too many");
}

export async function POST(req: NextRequest) {
  if (!verifySameOrigin(req)) {
    return noStoreJson(
      { code: "forbidden_origin", error: "Asal permintaan tidak diizinkan." },
      { status: 403 }
    );
  }

  const parsed = ForgotPasswordSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return noStoreJson({ error: "Masukkan alamat email yang valid." }, { status: 400 });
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
    return noStoreJson({
      ok: true,
      message: GENERIC_SUCCESS_MESSAGE,
      mode: "local",
    });
  }

  const supabase = await createSupabaseServerClient();
  const redirectTo = buildAuthCallbackUrl(
    resolveSafeAuthOrigin(req),
    "/login?mode=reset"
  );
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo,
  });

  if (error && isRateLimitError(error)) {
    return noStoreJson(
      {
        error:
          "Batas pengiriman email tercapai. Tunggu beberapa saat lalu coba kembali.",
      },
      { status: 429 }
    );
  }

  // Always return generic 200 for non-rate-limit outcomes to avoid leaking account existence.
  return noStoreJson({
    ok: true,
    message: GENERIC_SUCCESS_MESSAGE,
    mode: "supabase",
  });
}
