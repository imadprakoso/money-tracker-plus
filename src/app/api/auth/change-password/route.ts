import { NextRequest } from "next/server";
import { z } from "zod";
import {
  createSupabaseServerClient,
  isSupabaseTransportError,
} from "@/lib/supabase/server";
import { ConfigurationError, resolveDataProvider } from "@/lib/config";
import { requireSessionUser } from "@/lib/auth";
import { clearMustChangePasswordBestEffort } from "@/lib/admin/auth";
import { getRepository } from "@/lib/data";
import { applyNoStoreHeaders, noStoreJson, verifySameOrigin } from "@/lib/http";

const AUTH_UNAVAILABLE_MESSAGE =
  "Layanan autentikasi sedang tidak merespons. Silakan coba lagi beberapa saat.";

// IMPORTANT: Do NOT trim passwords — whitespace can be an intentional part of a user's password.
const ChangePasswordSchema = z.object({
  new_password: z.string().min(8).max(128),
  confirm_password: z.string().min(1).max(128),
  nonce: z.string().trim().min(4).max(32).optional(),
});

function isReauthenticationRequiredError(error: {
  code?: string;
  message?: string;
  status?: number;
}): boolean {
  const code = (error.code ?? "").toLowerCase();
  const msg = (error.message ?? "").toLowerCase();
  return (
    code === "reauthentication_needed" ||
    msg.includes("reauthentication needed") ||
    msg.includes("reauthenticate")
  );
}

function isInvalidNonceError(error: {
  code?: string;
  message?: string;
}): boolean {
  const code = (error.code ?? "").toLowerCase();
  const msg = (error.message ?? "").toLowerCase();
  return (
    code === "reauthentication_not_valid" ||
    (msg.includes("nonce") && (msg.includes("invalid") || msg.includes("expired")))
  );
}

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

  const parsed = ChangePasswordSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return noStoreJson(
      {
        code: "weak_password",
        error: "Kata sandi baru minimal 8 karakter.",
      },
      { status: 400 }
    );
  }

  const { new_password, confirm_password, nonce } = parsed.data;
  if (new_password !== confirm_password) {
    return noStoreJson(
      {
        code: "password_mismatch",
        error: "Konfirmasi kata sandi tidak cocok.",
      },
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

  if (provider === "supabase") {
    const supabase = await createSupabaseServerClient();
    const updatePayload = nonce
      ? { password: new_password, nonce }
      : { password: new_password };

    let error: Awaited<ReturnType<typeof supabase.auth.updateUser>>["error"];
    try {
      const result = await supabase.auth.updateUser(updatePayload);
      error = result.error;
    } catch (err) {
      console.warn("[auth/change-password] updateUser transport failure", {
        name: err instanceof Error ? err.name : "unknown",
      });
      return noStoreJson(
        { code: "auth_service_unavailable", error: AUTH_UNAVAILABLE_MESSAGE },
        { status: 503 }
      );
    }

    if (error && isSupabaseTransportError(error)) {
      console.warn("[auth/change-password] updateUser service error", {
        name: error.name,
        status: error.status,
      });
      return noStoreJson(
        { code: "auth_service_unavailable", error: AUTH_UNAVAILABLE_MESSAGE },
        { status: 503 }
      );
    }

    if (error) {
      if (isReauthenticationRequiredError(error)) {
        return noStoreJson(
          {
            code: "reauthentication_needed",
            requires_reauthentication: true,
            error:
              "Sesi Anda memerlukan verifikasi ulang sebelum mengganti kata sandi. Kirim kode verifikasi ke email terverifikasi Anda.",
          },
          { status: 403 }
        );
      }
      if (isInvalidNonceError(error)) {
        return noStoreJson(
          {
            code: "reauthentication_not_valid",
            error: "Kode verifikasi tidak valid atau sudah kedaluwarsa.",
          },
          { status: 400 }
        );
      }
      const msgLower = (error.message ?? "").toLowerCase();
      if (msgLower.includes("same password") || msgLower.includes("different from the old")) {
        return noStoreJson(
          {
            code: "same_password",
            error: "Kata sandi baru harus berbeda dari kata sandi sebelumnya.",
          },
          { status: 400 }
        );
      }
      return noStoreJson(
        {
          code: "password_update_failed",
          error: error.message || "Gagal memperbarui kata sandi.",
        },
        { status: 400 }
      );
    }

    // Best-effort revocation of other active sessions while preserving the current session.
    let otherSessionsRevoked = false;
    try {
      const signOutRes = await supabase.auth.signOut({ scope: "others" });
      if (!signOutRes.error) {
        otherSessionsRevoked = true;
      }
    } catch {
      otherSessionsRevoked = false;
    }

    await clearMustChangePasswordBestEffort(auth.user.id);

    return noStoreJson({
      ok: true,
      other_sessions_revoked: otherSessionsRevoked,
      mode: "supabase",
    });
  }

  const repo = await getRepository();
  const updated = await repo.updateUserPassword?.(auth.user.id, new_password);
  if (!updated) {
    return noStoreJson(
      { code: "user_not_found", error: "Akun tidak ditemukan." },
      { status: 404 }
    );
  }

  await clearMustChangePasswordBestEffort(auth.user.id);

  return noStoreJson({
    ok: true,
    other_sessions_revoked: false,
    mode: "local",
  });
}
