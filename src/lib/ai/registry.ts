import { isProduction } from "@/lib/config";

export type AiProviderId = "gemini" | "deepseek";

export interface AiCapabilities {
  text: boolean;
  receipt_vision: boolean;
}

export interface AiProviderDefinition {
  id: AiProviderId;
  display_name: string;
  default_model: string;
  models: readonly string[];
  capabilities: AiCapabilities;
  endpoint_origin: string;
}

export const AI_PROVIDER_REGISTRY: Record<AiProviderId, AiProviderDefinition> = {
  gemini: {
    id: "gemini",
    display_name: "Gemini",
    default_model: "gemini-2.5-flash",
    models: ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash"] as const,
    capabilities: {
      text: true,
      receipt_vision: true,
    },
    endpoint_origin: "https://generativelanguage.googleapis.com",
  },
  deepseek: {
    id: "deepseek",
    display_name: "DeepSeek",
    default_model: "deepseek-chat",
    models: ["deepseek-chat", "deepseek-reasoner"] as const,
    capabilities: {
      text: true,
      receipt_vision: false,
    },
    endpoint_origin: "https://api.deepseek.com",
  },
};

export function isAllowedProvider(value: unknown): value is AiProviderId {
  return typeof value === "string" && (value === "gemini" || value === "deepseek");
}

export function getProviderDefinition(provider: AiProviderId): AiProviderDefinition {
  return AI_PROVIDER_REGISTRY[provider];
}

export function isAllowedModel(provider: AiProviderId, model: unknown): model is string {
  if (typeof model !== "string") return false;
  return AI_PROVIDER_REGISTRY[provider].models.includes(model.trim());
}

export function getPublicProviderRegistry(): Array<
  Omit<AiProviderDefinition, "endpoint_origin">
> {
  return Object.values(AI_PROVIDER_REGISTRY).map((item) => ({
    id: item.id,
    display_name: item.display_name,
    default_model: item.default_model,
    models: [...item.models],
    capabilities: { ...item.capabilities },
  }));
}

/**
 * Deterministic stub mode for automated non-production tests (never allowed in production).
 */
export function isAiConfigTestStubEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (isProduction(env)) return false;
  return env.AI_CONFIG_TEST_MODE?.trim().toLowerCase() === "stub";
}
