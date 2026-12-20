export type AiProviderId = "gemini" | "deepseek";

export interface AiCapabilities {
  text: boolean;
  receipt_vision: boolean;
}

export interface AiModelDefinition {
  id: string;
  label: string;
  capabilities: AiCapabilities;
  supported_receipt_mimes: readonly string[];
  legacy?: boolean;
}

export interface PublicAiProviderDefinition {
  id: AiProviderId;
  display_name: string;
  default_model: string;
  models: readonly string[];
  model_definitions: readonly AiModelDefinition[];
  capabilities: AiCapabilities;
}

const GEMINI_RECEIPT_MIMES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
] as const;

const DEEPSEEK_FLASH_RECEIPT_MIMES = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
] as const;

const GEMINI_MODELS: readonly AiModelDefinition[] = [
  {
    id: "gemini-2.5-flash",
    label: "gemini-2.5-flash",
    capabilities: { text: true, receipt_vision: true },
    supported_receipt_mimes: GEMINI_RECEIPT_MIMES,
  },
  {
    id: "gemini-2.5-flash-lite",
    label: "gemini-2.5-flash-lite",
    capabilities: { text: true, receipt_vision: true },
    supported_receipt_mimes: GEMINI_RECEIPT_MIMES,
  },
  {
    id: "gemini-2.0-flash",
    label: "gemini-2.0-flash",
    capabilities: { text: true, receipt_vision: true },
    supported_receipt_mimes: GEMINI_RECEIPT_MIMES,
  },
];

const DEEPSEEK_MODELS: readonly AiModelDefinition[] = [
  {
    id: "deepseek-flash",
    label: "deepseek-flash (Teks + Vision gambar)",
    capabilities: { text: true, receipt_vision: true },
    supported_receipt_mimes: DEEPSEEK_FLASH_RECEIPT_MIMES,
  },
  {
    id: "deepseek-chat",
    label: "deepseek-chat (Teks saja · legacy)",
    capabilities: { text: true, receipt_vision: false },
    supported_receipt_mimes: [],
    legacy: true,
  },
  {
    id: "deepseek-reasoner",
    label: "deepseek-reasoner (Teks saja · legacy)",
    capabilities: { text: true, receipt_vision: false },
    supported_receipt_mimes: [],
    legacy: true,
  },
];

const PROVIDER_CATALOG: Record<AiProviderId, PublicAiProviderDefinition> = {
  gemini: {
    id: "gemini",
    display_name: "Gemini",
    default_model: "gemini-2.5-flash",
    models: GEMINI_MODELS.map((m) => m.id),
    model_definitions: GEMINI_MODELS,
    capabilities: { text: true, receipt_vision: true },
  },
  deepseek: {
    id: "deepseek",
    display_name: "DeepSeek",
    default_model: "deepseek-flash",
    models: DEEPSEEK_MODELS.map((m) => m.id),
    model_definitions: DEEPSEEK_MODELS,
    capabilities: { text: true, receipt_vision: true },
  },
};

export const PUBLIC_AI_PROVIDERS: readonly PublicAiProviderDefinition[] = [
  PROVIDER_CATALOG.gemini,
  PROVIDER_CATALOG.deepseek,
];

export function isAllowedProvider(value: unknown): value is AiProviderId {
  return typeof value === "string" && (value === "gemini" || value === "deepseek");
}

export function getPublicProviderDefinition(
  provider: AiProviderId
): PublicAiProviderDefinition {
  return PROVIDER_CATALOG[provider];
}

export function getModelDefinition(
  provider: AiProviderId,
  model: string | null | undefined
): AiModelDefinition | null {
  if (!model || typeof model !== "string") return null;
  const trimmed = model.trim();
  return (
    PROVIDER_CATALOG[provider].model_definitions.find((m) => m.id === trimmed) ?? null
  );
}

export function getModelCapabilities(
  provider: AiProviderId,
  model: string | null | undefined
): AiCapabilities {
  const def = getModelDefinition(provider, model);
  if (!def) {
    return { text: false, receipt_vision: false };
  }
  return { ...def.capabilities };
}

export function isReceiptMimeSupported(
  provider: AiProviderId,
  model: string | null | undefined,
  mimeType: string | null | undefined
): boolean {
  if (!mimeType || typeof mimeType !== "string") return false;
  const def = getModelDefinition(provider, model);
  if (!def || !def.capabilities.receipt_vision) return false;
  return def.supported_receipt_mimes.includes(mimeType.trim().toLowerCase());
}

export function clonePublicProviderDefinition(
  item: PublicAiProviderDefinition
): PublicAiProviderDefinition {
  return {
    id: item.id,
    display_name: item.display_name,
    default_model: item.default_model,
    models: [...item.models],
    model_definitions: item.model_definitions.map((m) => ({
      id: m.id,
      label: m.label,
      capabilities: { ...m.capabilities },
      supported_receipt_mimes: [...m.supported_receipt_mimes],
      ...(m.legacy ? { legacy: true } : {}),
    })),
    capabilities: { ...item.capabilities },
  };
}
