import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/auth";
import { ConfigurationError } from "@/lib/config";
import { instantiateAiProvider } from "@/lib/ai";
import { getAiConfigStore } from "@/lib/ai/config-store";
import { decryptAiSecret } from "@/lib/ai/crypto";
import { isAllowedModel, isAllowedProvider } from "@/lib/ai/registry";
import {
  FEATURE_AI_RECEIPT_SCAN,
  requireFeatureEntitlement,
} from "@/lib/entitlements";
import { applyNoStoreHeaders, noStoreJson, verifySameOrigin } from "@/lib/http";

const MAX_TEST_BODY_BYTES = 8 * 1024;

const TestAiConfigSchema = z
  .object({
    provider: z.enum(["gemini", "deepseek"]),
    model: z.string().trim().min(1).max(80),
    api_key: z.string().trim().min(8).max(512).optional(),
  })
  .strict();

function getClientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) {
    return fwd.split(",")[0].trim() || "unknown";
  }
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

export async function POST(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return applyNoStoreHeaders(auth.response);

  if (!verifySameOrigin(req)) {
    return noStoreJson(
      { code: "forbidden_origin", error: "Asal permintaan tidak diizinkan." },
      { status: 403 }
    );
  }

  const denied = await requireFeatureEntitlement(
    auth.user.id,
    FEATURE_AI_RECEIPT_SCAN
  );
  if (denied) return denied;

  const contentLength = Number(req.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_TEST_BODY_BYTES) {
    return noStoreJson({ error: "Ukuran payload terlalu besar." }, { status: 413 });
  }
  const rawText = await req.text().catch(() => "");
  if (Buffer.byteLength(rawText, "utf8") > MAX_TEST_BODY_BYTES) {
    return noStoreJson({ error: "Ukuran payload terlalu besar." }, { status: 413 });
  }

  let body: unknown = null;
  try {
    body = rawText ? JSON.parse(rawText) : null;
  } catch {
    return noStoreJson({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const parsed = TestAiConfigSchema.safeParse(body);
  if (!parsed.success) {
    return noStoreJson(
      {
        code: "validation_error",
        error: "Pilih penyedia, model, dan kunci API minimal 8 karakter.",
      },
      { status: 400 }
    );
  }

  const { provider, model, api_key: providedKey } = parsed.data;
  if (!isAllowedProvider(provider) || !isAllowedModel(provider, model)) {
    return noStoreJson(
      {
        code: "model_not_allowed",
        error: "Model yang dipilih tidak tersedia dalam daftar resmi penyedia.",
      },
      { status: 400 }
    );
  }

  const aiStore = getAiConfigStore();
  try {
    const [userAllowed, ipAllowed] = await Promise.all([
      aiStore.checkRateLimit(`ai-cfg-test:${auth.user.id}`, 12, 60),
      aiStore.checkRateLimit(`ai-cfg-test-ip:${getClientIp(req)}`, 24, 60),
    ]);
    if (!userAllowed || !ipAllowed) {
      return noStoreJson(
        {
          ok: false,
          status: "invalid",
          error_code: "rate_limited",
          error: "Terlalu banyak pengujian koneksi AI. Tunggu sebentar.",
          message: "Terlalu banyak pengujian koneksi AI. Tunggu sebentar.",
        },
        { status: 429 }
      );
    }

    const existing = await aiStore.getForOwner(auth.user.id);
    const isTestingExactSavedConfig = Boolean(
      !providedKey &&
        existing &&
        existing.provider === provider &&
        existing.model === model
    );

    let keyToTest: string;
    if (providedKey) {
      keyToTest = providedKey;
    } else if (existing && existing.provider === provider) {
      keyToTest = decryptAiSecret({
        encrypted_api_key: existing.encrypted_api_key,
        key_iv: existing.key_iv,
        key_auth_tag: existing.key_auth_tag,
        key_version: existing.key_version,
      });
    } else {
      return noStoreJson(
        {
          ok: false,
          status: "invalid",
          error_code: "api_key_required",
          error: "Masukkan kunci API terlebih dahulu untuk diuji.",
          message: "Masukkan kunci API terlebih dahulu untuk diuji.",
        },
        { status: 400 }
      );
    }

    const instance = instantiateAiProvider(provider, keyToTest, model);
    const result = await instance.testConnection();
    const testedAt = new Date().toISOString();

    if (isTestingExactSavedConfig && existing) {
      await aiStore.updateTestStatusForOwner(auth.user.id, {
        status: result.ok ? "verified" : "invalid",
        last_tested_at: testedAt,
        last_error_code: result.error_code ?? null,
      });

      await aiStore.logAuditForOwner(
        auth.user.id,
        {
          entityId: existing.id,
          action: "edit",
          event: "ai_config.test",
          provider,
          model,
          key_hint: existing.key_hint,
          status: result.status,
        },
        auth.user.id
      );
    }

    return noStoreJson({
      ok: result.ok,
      status: result.status,
      error_code: result.error_code ?? null,
      message: result.message,
      error: result.ok ? undefined : result.message,
      provider,
      model,
      capabilities: instance.capabilities,
      last_tested_at: testedAt,
    });
  } catch (err) {
    if (err instanceof ConfigurationError) {
      return noStoreJson(
        { code: err.code, error: err.message, message: err.message },
        { status: err.statusCode }
      );
    }
    return noStoreJson(
      {
        ok: false,
        status: "invalid",
        error_code: "failed",
        error: "Gagal menguji koneksi penyedia AI.",
        message: "Gagal menguji koneksi penyedia AI.",
      },
      { status: 500 }
    );
  }
}
