import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/auth";
import { ConfigurationError } from "@/lib/config";
import {
  getAiConfigStatusForUser,
  instantiateAiProvider,
} from "@/lib/ai";
import { getAiConfigStore } from "@/lib/ai/config-store";
import {
  decryptAiSecret,
  encryptAiSecret,
  formatKeyHint,
  getAiEncryptionKey,
} from "@/lib/ai/crypto";
import {
  getPublicProviderRegistry,
  isAllowedModel,
  isAllowedProvider,
} from "@/lib/ai/registry";
import {
  FEATURE_AI_RECEIPT_SCAN,
  hasFeatureEntitlement,
  requireFeatureEntitlement,
} from "@/lib/entitlements";
import { applyNoStoreHeaders, noStoreJson, verifySameOrigin } from "@/lib/http";

const MAX_CONFIG_BODY_BYTES = 8 * 1024;

const UpsertAiConfigSchema = z
  .object({
    provider: z.enum(["gemini", "deepseek"]),
    model: z.string().trim().min(1).max(80),
    api_key: z.string().trim().min(8).max(512).optional(),
  })
  .strict();

async function readBoundedJson(req: NextRequest): Promise<{ ok: true; data: unknown } | { ok: false; status: number; error: string }> {
  const contentLength = Number(req.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_CONFIG_BODY_BYTES) {
    return { ok: false, status: 413, error: "Ukuran payload terlalu besar." };
  }
  const text = await req.text().catch(() => "");
  if (Buffer.byteLength(text, "utf8") > MAX_CONFIG_BODY_BYTES) {
    return { ok: false, status: 413, error: "Ukuran payload terlalu besar." };
  }
  try {
    return { ok: true, data: text ? JSON.parse(text) : null };
  } catch {
    return { ok: false, status: 400, error: "Format JSON tidak valid." };
  }
}

function mapConnectionFailureStatus(errorCode?: string): number {
  if (errorCode === "rate_limited") return 429;
  if (errorCode === "timeout" || errorCode === "provider_unavailable") return 502;
  return 422;
}

export async function GET() {
  const auth = await requireSessionUser();
  if ("response" in auth) return applyNoStoreHeaders(auth.response);

  try {
    const entitled = await hasFeatureEntitlement(
      auth.user.id,
      FEATURE_AI_RECEIPT_SCAN
    );
    if (!entitled) {
      const redacted = await getAiConfigStatusForUser(null);
      return noStoreJson({
        entitled: false,
        config: redacted,
        providers: getPublicProviderRegistry(),
      });
    }
    const config = await getAiConfigStatusForUser(auth.user.id, {
      failClosedOnStorageUnavailable: true,
    });
    return noStoreJson({
      entitled: true,
      config,
      providers: getPublicProviderRegistry(),
    });
  } catch (err) {
    if (err instanceof ConfigurationError) {
      return noStoreJson(
        { code: err.code, error: err.message },
        { status: err.statusCode }
      );
    }
    return noStoreJson(
      { code: "config_unavailable", error: "Gagal membaca konfigurasi AI." },
      { status: 503 }
    );
  }
}

export async function PUT(req: NextRequest) {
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

  const bodyRes = await readBoundedJson(req);
  if (!bodyRes.ok) {
    return noStoreJson({ error: bodyRes.error }, { status: bodyRes.status });
  }

  const parsed = UpsertAiConfigSchema.safeParse(bodyRes.data);
  if (!parsed.success) {
    return noStoreJson(
      {
        code: "validation_error",
        error: "Pilih penyedia, model, dan kunci API minimal 8 karakter.",
        details: parsed.error.flatten(),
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
    const allowed = await aiStore.checkRateLimit(
      `ai-cfg-write:${auth.user.id}`,
      15,
      60
    );
    if (!allowed) {
      return noStoreJson(
        { code: "rate_limited", error: "Terlalu banyak perubahan konfigurasi. Tunggu sebentar." },
        { status: 429 }
      );
    }

    // Fail closed if server encryption key is missing or invalid in production
    getAiEncryptionKey();

    const existing = await aiStore.getForOwner(auth.user.id);

    let plainKey: string;
    let encryptedPayload: {
      encrypted_api_key: string;
      key_iv: string;
      key_auth_tag: string;
      key_version: number;
    };
    let keyHint: string;

    if (providedKey) {
      plainKey = providedKey;
      encryptedPayload = encryptAiSecret(plainKey);
      keyHint = formatKeyHint(plainKey);
    } else if (existing && existing.provider === provider) {
      plainKey = decryptAiSecret({
        encrypted_api_key: existing.encrypted_api_key,
        key_iv: existing.key_iv,
        key_auth_tag: existing.key_auth_tag,
        key_version: existing.key_version,
      });
      encryptedPayload = {
        encrypted_api_key: existing.encrypted_api_key,
        key_iv: existing.key_iv,
        key_auth_tag: existing.key_auth_tag,
        key_version: existing.key_version,
      };
      keyHint = existing.key_hint;
    } else {
      return noStoreJson(
        {
          code: "api_key_required",
          error: "Masukkan kunci API untuk penyedia yang dipilih.",
        },
        { status: 400 }
      );
    }

    const instance = instantiateAiProvider(provider, plainKey, model);
    const testResult = await instance.testConnection();
    const testedAt = new Date().toISOString();

    if (!testResult.ok) {
      return noStoreJson(
        {
          code: testResult.error_code ?? "connection_failed",
          error: testResult.message,
          test_result: testResult,
        },
        { status: mapConnectionFailureStatus(testResult.error_code) }
      );
    }

    const saved = await aiStore.upsertForOwner(auth.user.id, {
      provider,
      model,
      ...encryptedPayload,
      key_hint: keyHint,
      status: "verified",
      last_tested_at: testedAt,
      last_error_code: null,
    });

    await aiStore.logAuditForOwner(
      auth.user.id,
      {
        entityId: saved.id,
        action: existing ? (providedKey ? "rotate" : "edit") : "create",
        event: "ai_config.upsert",
        provider,
        model,
        key_hint: keyHint,
        status: "verified",
      },
      auth.user.id
    );

    const config = await getAiConfigStatusForUser(auth.user.id, {
      failClosedOnStorageUnavailable: true,
    });
    return noStoreJson({
      config,
      test_result: testResult,
    });
  } catch (err) {
    if (err instanceof ConfigurationError) {
      return noStoreJson(
        { code: err.code, error: err.message },
        { status: err.statusCode }
      );
    }
    return noStoreJson(
      { code: "save_failed", error: "Gagal menyimpan konfigurasi AI." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return applyNoStoreHeaders(auth.response);

  if (!verifySameOrigin(req)) {
    return noStoreJson(
      { code: "forbidden_origin", error: "Asal permintaan tidak diizinkan." },
      { status: 403 }
    );
  }

  const aiStore = getAiConfigStore();
  try {
    const existing = await aiStore.getForOwner(auth.user.id);
    const deleted = await aiStore.deleteForOwner(auth.user.id);

    if (deleted && existing && isAllowedProvider(existing.provider)) {
      await aiStore.logAuditForOwner(
        auth.user.id,
        {
          entityId: existing.id,
          action: "delete",
          event: "ai_config.delete",
          provider: existing.provider,
          model: existing.model,
          key_hint: existing.key_hint,
          status: "disabled",
        },
        auth.user.id
      );
    }

    const config = await getAiConfigStatusForUser(auth.user.id, {
      failClosedOnStorageUnavailable: true,
    });
    return noStoreJson({ deleted, config });
  } catch (err) {
    if (err instanceof ConfigurationError) {
      return noStoreJson(
        { code: err.code, error: err.message },
        { status: err.statusCode }
      );
    }
    return noStoreJson(
      { code: "delete_failed", error: "Gagal menghapus konfigurasi AI." },
      { status: 500 }
    );
  }
}
