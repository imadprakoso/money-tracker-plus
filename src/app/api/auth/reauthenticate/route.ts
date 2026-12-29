import { NextRequest } from "next/server";
import {
  createSupabaseServerClient,
  isSupabaseTransportError,
} from "@/lib/supabase/server";
import { ConfigurationError, resolveDataProvider } from "@/lib/config";
import { requireSessionUser } from "@/lib/auth";
import { applyNoStoreHeaders, noStoreJson, verifySameOrigin } from "@/lib/http";

const AUTH_UNAVAILABLE_MESSAGE =
  "Layanan autentikasi sedang tidak merespons. Silakan coba lagi beberapa saat.";

export async function POST(req: NextRequest) {
  if (!verifySameOrigin(req)) {
    return noStoreJson(
      { code: "forbidden_origin", error: "Asal permintaan tidak diizinkan." },
      { status: 403 }
    );
  }

  const auth = await requireSessionUser();
  if ("response" in auth) {
    return applyNoStoreHeaders(auth.response);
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
      message: "Kode verifikasi dikirim (mode lokal).",
      mode: "local",
    });
  }

  const supabase = await createSupabaseServerClient();
  let error: Awaited<ReturnType<typeof supabase.auth.reauthenticate>>["error"];
  try {
    const result = await supabase.auth.reauthenticate();
    error = result.error;
  } catch (err) {
    console.warn("[auth/reauthenticate] transport failure", {
      name: err instanceof Error ? err.name : "unknown",
    });
    return noStoreJson(
      { code: "auth_service_unavailable", error: AUTH_UNAVAILABLE_MESSAGE },
      { status: 503 }
    );
  }

  if (error && isSupabaseTransportError(error)) {
    console.warn("[auth/reauthenticate] service error", {
      name: error.name,
      status: error.status,
    });
    return noStoreJson(
      { code: "auth_service_unavailable", error: AUTH_UNAVAILABLE_MESSAGE },
      { status: 503 }
    );
  }

  if (error) {
    if (
      error.status === 429 ||
      (error.message ?? "").toLowerCase().includes("rate limit")
    ) {
      return noStoreJson(
        {
          code: "rate_limited",
          error:
            "Batas pengiriman kode tercapai. Tunggu beberapa saat lalu coba lagi.",
        },
        { status: 429 }
      );
    }
    return noStoreJson(
      {
        code: "reauthentication_failed",
        error: error.message || "Gagal mengirim kode verifikasi.",
      },
      { status: 400 }
    );
  }

  return noStoreJson({
    ok: true,
    message: "Kode verifikasi telah dikirim ke email terverifikasi Anda.",
    mode: "supabase",
  });
}
