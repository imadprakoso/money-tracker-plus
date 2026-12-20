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

export interface AiConfigUiInput {
  configured: boolean;
  available: boolean;
  source: string;
  provider: string;
  provider_label: string;
  model: string | null;
  status?: string;
  capabilities: AiCapabilities;
  encryption_ready?: boolean;
}

export interface AiConfigUiState {
  isStaleModel: boolean;
  isUnavailableConfigured: boolean;
  isAvailableTextOnly: boolean;
  canUseReceiptVision: boolean;
  modelKnownInCatalog: boolean;
  statusLabel: string;
  modalBadgeLabel: string;
  modalBadgeTone: "income" | "expense" | "secondary";
  summaryDescription: string;
}

export function deriveAiConfigUiState(
  config: AiConfigUiInput | null | undefined,
  providers?: readonly PublicAiProviderDefinition[]
): AiConfigUiState {
  if (!config || !config.configured) {
    const isLocalTestAvailable = Boolean(
      config && config.source === "local_test" && config.available
    );
    return {
      isStaleModel: false,
      isUnavailableConfigured: false,
      isAvailableTextOnly: Boolean(
        isLocalTestAvailable &&
          config?.capabilities.text &&
          !config?.capabilities.receipt_vision
      ),
      canUseReceiptVision: Boolean(
        isLocalTestAvailable && config?.capabilities.receipt_vision
      ),
      modelKnownInCatalog: false,
      statusLabel: "Belum dikonfigurasi",
      modalBadgeLabel: "Belum dikonfigurasi",
      modalBadgeTone: "secondary",
      summaryDescription:
        "AI belum diaktifkan. Input manual, laporan, dan buku kas tetap berjalan normal.",
    };
  }

  const providerKnown = isAllowedProvider(config.provider);
  const modelKnownInCatalog = Boolean(
    config.model &&
      providerKnown &&
      (providers
        ? providers.find((p) => p.id === config.provider)?.models.includes(config.model)
        : Boolean(getModelDefinition(config.provider as AiProviderId, config.model)))
  );

  const encryptionMissing = config.encryption_ready === false;
  const isInvalid = config.status === "invalid";
  const isManagedSource =
    config.source === "user_web" || config.source === "deployment_default";

  const isStaleModel = Boolean(
    isManagedSource &&
      (!config.available || !config.capabilities.text || !modelKnownInCatalog) &&
      !isInvalid &&
      !encryptionMissing
  );
  const isUnavailableConfigured = Boolean(config.configured && !config.available);
  const isAvailableTextOnly = Boolean(
    config.available &&
      config.capabilities.text &&
      !config.capabilities.receipt_vision &&
      modelKnownInCatalog
  );
  const canUseReceiptVision = Boolean(
    config.available &&
      config.capabilities.receipt_vision &&
      modelKnownInCatalog
  );

  let statusLabel = "Terkonfigurasi";
  let modalBadgeLabel = "Terkonfigurasi";
  let modalBadgeTone: "income" | "expense" | "secondary" = "secondary";

  if (isStaleModel) {
    statusLabel = "Model tidak tersedia";
    modalBadgeLabel = "Model tidak tersedia";
    modalBadgeTone = "expense";
  } else if (encryptionMissing) {
    statusLabel = "Enkripsi belum siap";
    modalBadgeLabel = "Enkripsi belum siap";
    modalBadgeTone = "expense";
  } else if (isInvalid) {
    statusLabel = "Kunci perlu diperbarui";
    modalBadgeLabel = "Perlu uji ulang";
    modalBadgeTone = "expense";
  } else if (config.available && config.status === "verified") {
    statusLabel = "Terverifikasi";
    modalBadgeLabel = "Terverifikasi";
    modalBadgeTone = "income";
  }

  let summaryDescription: string;
  if (isStaleModel) {
    summaryDescription = `Model tersimpan (${config.provider_label} · ${config.model ?? "tidak dikenal"}) tidak lagi tersedia. Pilih model yang didukung (seperti deepseek-flash atau Gemini) lalu simpan konfigurasi.`;
  } else if (encryptionMissing) {
    summaryDescription =
      "Kunci enkripsi server belum dikonfigurasi pada deployment ini. Pencatatan manual tetap berjalan normal.";
  } else if (isInvalid || !config.available) {
    summaryDescription = `Konfigurasi ${config.provider_label} (${config.model ?? "tidak dikenal"}) sedang tidak aktif atau perlu diuji ulang. Pencatatan manual tetap berjalan normal.`;
  } else if (isAvailableTextOnly) {
    summaryDescription = `${config.provider_label} (${config.model}) aktif untuk pemrosesan teks saja. Pilih model dengan dukungan vision (seperti deepseek-flash atau Gemini) untuk membaca gambar struk.`;
  } else if (config.provider === "deepseek") {
    summaryDescription = `Penyedia ${config.provider_label} (${config.model}) aktif untuk teks dan gambar struk (PDF memerlukan Gemini). Setiap hasil AI selalu menjadi draf yang wajib ditinjau.`;
  } else {
    summaryDescription = `Penyedia ${config.provider_label} (${config.model}) aktif. Setiap hasil AI selalu menjadi draf yang wajib ditinjau sebelum diposting.`;
  }

  return {
    isStaleModel,
    isUnavailableConfigured,
    isAvailableTextOnly,
    canUseReceiptVision,
    modelKnownInCatalog,
    statusLabel,
    modalBadgeLabel,
    modalBadgeTone,
    summaryDescription,
  };
}
