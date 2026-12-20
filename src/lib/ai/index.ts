import {
  AiUnavailableError,
  ConfigurationError,
  isProduction,
  resolveAiProviderMode,
} from "@/lib/config";
import {
  getAiConfigStore,
  type AiConfigStatus,
  type AiProviderConfigRecord,
} from "./config-store";
import { decryptAiSecret, isAiEncryptionConfigured } from "./crypto";
import { DeepSeekAiProvider } from "./deepseek-provider";
import { GeminiAiProvider } from "./gemini-provider";
import { MockAiProvider } from "./mock-provider";
import {
  getModelCapabilities,
  getProviderDefinition,
  isAllowedModel,
  isAllowedProvider,
  type AiCapabilities,
  type AiProviderId,
} from "./registry";
import type { AiExtractionProvider } from "./types";

export interface SanitizedAiConfigStatus {
  configured: boolean;
  available: boolean;
  source: "user_web" | "deployment_default" | "local_test" | "none";
  provider: AiProviderId | "mock" | "disabled";
  provider_label: string;
  model: string | null;
  key_hint: string | null;
  status: AiConfigStatus | "unconfigured";
  capabilities: AiCapabilities;
  last_tested_at: string | null;
  last_error_code: string | null;
  encryption_ready: boolean;
}

export function instantiateAiProvider(
  provider: AiProviderId,
  apiKey: string,
  model?: string
): AiExtractionProvider {
  const def = getProviderDefinition(provider);
  const chosenModel = model && isAllowedModel(provider, model) ? model : def.default_model;
  if (provider === "deepseek") {
    return new DeepSeekAiProvider(apiKey, chosenModel);
  }
  return new GeminiAiProvider(apiKey, chosenModel);
}

/**
 * Legacy environment-only resolver kept for synchronous non-user contexts.
 */
export function getAiProvider(): AiExtractionProvider {
  const mode = resolveAiProviderMode();
  if (mode === "gemini") {
    return new GeminiAiProvider(process.env.GEMINI_API_KEY!);
  }
  return new MockAiProvider();
}

export async function getAiConfigStatusForUser(
  ownerId: string | null,
  opts?: { failClosedOnStorageUnavailable?: boolean }
): Promise<SanitizedAiConfigStatus> {
  const encryptionReady = isAiEncryptionConfigured();

  // Unauthenticated callers must NEVER see a user's stored AI configuration or deployment keys
  if (!ownerId) {
    return {
      configured: false,
      available: false,
      source: "none",
      provider: "disabled",
      provider_label: "Belum dikonfigurasi",
      model: null,
      key_hint: null,
      status: "unconfigured",
      capabilities: { text: false, receipt_vision: false },
      last_tested_at: null,
      last_error_code: null,
      encryption_ready: encryptionReady,
    };
  }

  let userConfig: AiProviderConfigRecord | null = null;
  try {
    userConfig = await getAiConfigStore().getForOwner(ownerId);
  } catch (err) {
    if (err instanceof ConfigurationError && !opts?.failClosedOnStorageUnavailable) {
      userConfig = null;
    } else {
      throw err;
    }
  }

  if (userConfig && userConfig.status !== "disabled" && isAllowedProvider(userConfig.provider)) {
    const def = getProviderDefinition(userConfig.provider);
    const modelAllowed = isAllowedModel(userConfig.provider, userConfig.model);
    const capabilities = modelAllowed
      ? getModelCapabilities(userConfig.provider, userConfig.model)
      : { text: false, receipt_vision: false };
    return {
      configured: true,
      available: userConfig.status !== "invalid" && encryptionReady && modelAllowed,
      source: "user_web",
      provider: userConfig.provider,
      provider_label: def.display_name,
      model: userConfig.model,
      key_hint: userConfig.key_hint,
      status: userConfig.status,
      capabilities,
      last_tested_at: userConfig.last_tested_at,
      last_error_code: userConfig.last_error_code,
      encryption_ready: encryptionReady,
    };
  }

  // Fallback 1: optional deployment environment key (never exposed to browser)
  const envGeminiKey = process.env.GEMINI_API_KEY?.trim();
  if (envGeminiKey) {
    const def = getProviderDefinition("gemini");
    const envModel = process.env.GEMINI_MODEL || def.default_model;
    return {
      configured: true,
      available: isAllowedModel("gemini", envModel),
      source: "deployment_default",
      provider: "gemini",
      provider_label: def.display_name,
      model: envModel,
      key_hint: null,
      status: "configured",
      capabilities: getModelCapabilities("gemini", envModel),
      last_tested_at: null,
      last_error_code: null,
      encryption_ready: encryptionReady,
    };
  }

  // Fallback 2: deterministic local/test mock ONLY when non-production
  if (!isProduction()) {
    try {
      const mode = resolveAiProviderMode();
      if (mode === "mock") {
        return {
          configured: false,
          available: true,
          source: "local_test",
          provider: "mock",
          provider_label: "Lokal",
          model: "deterministic-local-v1",
          key_hint: null,
          status: "unconfigured",
          capabilities: { text: true, receipt_vision: true },
          last_tested_at: null,
          last_error_code: null,
          encryption_ready: encryptionReady,
        };
      }
    } catch {
      // fall through to disabled
    }
  }

  return {
    configured: false,
    available: false,
    source: "none",
    provider: "disabled",
    provider_label: "Belum dikonfigurasi",
    model: null,
    key_hint: null,
    status: "unconfigured",
    capabilities: { text: false, receipt_vision: false },
    last_tested_at: null,
    last_error_code: null,
    encryption_ready: encryptionReady,
  };
}

export async function getAiProviderForUser(
  ownerId: string
): Promise<AiExtractionProvider> {
  let userConfig: AiProviderConfigRecord | null = null;
  try {
    userConfig = await getAiConfigStore().getForOwner(ownerId);
  } catch (err) {
    if (err instanceof ConfigurationError) {
      userConfig = null;
    } else {
      throw err;
    }
  }

  if (userConfig && userConfig.status !== "disabled") {
    if (!isAllowedProvider(userConfig.provider) || !isAllowedModel(userConfig.provider, userConfig.model)) {
      throw new AiUnavailableError("Konfigurasi penyedia AI tidak valid.");
    }
    if (userConfig.status === "invalid") {
      throw new AiUnavailableError(
        "Kunci API AI tersimpan berstatus tidak valid. Uji atau ganti kunci di Pengaturan."
      );
    }
    const plainKey = decryptAiSecret({
      encrypted_api_key: userConfig.encrypted_api_key,
      key_iv: userConfig.key_iv,
      key_auth_tag: userConfig.key_auth_tag,
      key_version: userConfig.key_version,
    });
    return instantiateAiProvider(userConfig.provider, plainKey, userConfig.model);
  }

  return getAiProvider();
}
