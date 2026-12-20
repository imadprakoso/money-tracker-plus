import { isProduction } from "@/lib/config";
import {
  clonePublicProviderDefinition,
  getModelCapabilities,
  getModelDefinition,
  getPublicProviderDefinition,
  isAllowedProvider,
  isReceiptMimeSupported,
  PUBLIC_AI_PROVIDERS,
  type AiCapabilities,
  type AiModelDefinition,
  type AiProviderId,
  type PublicAiProviderDefinition,
} from "./model-catalog";

export type {
  AiCapabilities,
  AiModelDefinition,
  AiProviderId,
  PublicAiProviderDefinition,
};

export {
  getModelCapabilities,
  getModelDefinition,
  isAllowedProvider,
  isReceiptMimeSupported,
  PUBLIC_AI_PROVIDERS,
};

export interface AiProviderDefinition extends PublicAiProviderDefinition {
  endpoint_origin: string;
}

export const AI_PROVIDER_REGISTRY: Record<AiProviderId, AiProviderDefinition> = {
  gemini: {
    ...getPublicProviderDefinition("gemini"),
    endpoint_origin: "https://generativelanguage.googleapis.com",
  },
  deepseek: {
    ...getPublicProviderDefinition("deepseek"),
    endpoint_origin: "https://api.deepseek.com",
  },
};

export function getProviderDefinition(provider: AiProviderId): AiProviderDefinition {
  return AI_PROVIDER_REGISTRY[provider];
}

export function isAllowedModel(provider: AiProviderId, model: unknown): model is string {
  if (typeof model !== "string") return false;
  return Boolean(getModelDefinition(provider, model));
}

export function getPublicProviderRegistry(): PublicAiProviderDefinition[] {
  return PUBLIC_AI_PROVIDERS.map(clonePublicProviderDefinition);
}

/**
 * Deterministic stub mode for automated non-production tests (never allowed in production).
 */
export function isAiConfigTestStubEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (isProduction(env)) return false;
  return env.AI_CONFIG_TEST_MODE?.trim().toLowerCase() === "stub";
}
