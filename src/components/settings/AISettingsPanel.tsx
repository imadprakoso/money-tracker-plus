"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Blocks,
  CheckCircle2,
  ChevronRight,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Trash2,
} from "lucide-react";
import { useApp } from "@/components/Providers";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { InlineFeedback } from "@/components/ui/Feedback";
import { Modal } from "@/components/ui/Modal";
import {
  PUBLIC_AI_PROVIDERS,
  clonePublicProviderDefinition,
  deriveAiConfigUiState,
  getModelCapabilities,
  type AiCapabilities,
  type AiProviderId,
  type PublicAiProviderDefinition,
} from "@/lib/ai/model-catalog";

type ProviderId = AiProviderId;

type ProviderOption = PublicAiProviderDefinition;

interface AiConfigView {
  configured: boolean;
  available: boolean;
  source: "user_web" | "deployment_default" | "local_test" | "none";
  provider: string;
  provider_label: string;
  model: string | null;
  key_hint: string | null;
  status: string;
  capabilities: AiCapabilities;
  last_tested_at: string | null;
  last_error_code: string | null;
  encryption_ready: boolean;
}

const DEFAULT_PROVIDERS: ProviderOption[] = PUBLIC_AI_PROVIDERS.map(
  clonePublicProviderDefinition
);

export function AISettingsPanel() {
  const { session, sessionLoading, refreshSession, t } = useApp();
  const [open, setOpen] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [entitled, setEntitled] = useState(false);
  const [lockedNotice, setLockedNotice] = useState(false);

  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<AiConfigView | null>(null);
  const [providers, setProviders] = useState<ProviderOption[]>(DEFAULT_PROVIDERS);

  const [selectedProvider, setSelectedProvider] = useState<ProviderId>("gemini");
  const [selectedModel, setSelectedModel] = useState("gemini-2.5-flash");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [replacingKey, setReplacingKey] = useState(false);

  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/ai/config", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as {
        entitled?: boolean;
        config: AiConfigView;
        providers: ProviderOption[];
      };
      const isEntitled = json.entitled === true;
      setEntitled(isEntitled);
      if (!isEntitled) {
        setConfig(null);
        return;
      }
      setConfig(json.config);
      if (Array.isArray(json.providers) && json.providers.length > 0) {
        setProviders(json.providers);
      }
      if (
        json.config.source === "user_web" &&
        (json.config.provider === "gemini" || json.config.provider === "deepseek")
      ) {
        const providerDef =
          (Array.isArray(json.providers) ? json.providers : DEFAULT_PROVIDERS).find(
            (p) => p.id === json.config.provider
          ) ?? DEFAULT_PROVIDERS[0];
        setSelectedProvider(json.config.provider);
        setSelectedModel(json.config.model || providerDef.default_model);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  useEffect(() => {
    if (!sessionLoading && session?.entitlements?.ai_receipt_scan === false) {
      setEntitled(false);
      setOpen(false);
    }
  }, [session?.entitlements?.ai_receipt_scan, sessionLoading]);

  const activeProviderDef = useMemo(
    () => providers.find((p) => p.id === selectedProvider) ?? providers[0],
    [providers, selectedProvider]
  );

  const selectedModelDef = useMemo(
    () =>
      activeProviderDef.model_definitions?.find((m) => m.id === selectedModel) ??
      null,
    [activeProviderDef, selectedModel]
  );

  const selectedModelCapabilities = useMemo<AiCapabilities>(() => {
    if (selectedModelDef) return selectedModelDef.capabilities;
    return getModelCapabilities(selectedProvider, selectedModel);
  }, [selectedModelDef, selectedProvider, selectedModel]);

  const savedModelMissingFromList = useMemo(
    () =>
      Boolean(selectedModel) &&
      !activeProviderDef.models.includes(selectedModel),
    [activeProviderDef, selectedModel]
  );

  const uiState = useMemo(
    () => deriveAiConfigUiState(config, providers),
    [config, providers]
  );

  const isUserManaged = config?.source === "user_web";
  const sameSavedProvider =
    isUserManaged && config?.provider === selectedProvider;
  const requiresKeyInput = !sameSavedProvider || replacingKey;

  const summarySubtitle = useMemo(() => {
    if (loading && !config) return t("Memuat…");
    if (config?.source === "user_web") {
      return `${config.provider_label} · ${config.model ?? "tidak dikenal"} · ${t(uiState.statusLabel)}`;
    }
    if (config?.source === "deployment_default") {
      return uiState.isStaleModel
        ? `${config.provider_label} · ${config.model ?? "tidak dikenal"} · ${t(uiState.statusLabel)}`
        : `${config.provider_label} · ${config.model}`;
    }
    return t("Belum dikonfigurasi");
  }, [config, loading, t, uiState.isStaleModel, uiState.statusLabel]);

  const summaryDescription = useMemo(() => {
    if (config?.source === "user_web" || config?.source === "deployment_default") {
      return uiState.summaryDescription;
    }
    return `${t("AI belum diaktifkan")}. Input manual, laporan, dan buku kas tetap berjalan normal.`;
  }, [config, t, uiState.summaryDescription]);

  const clearTransientSecrets = () => {
    setApiKeyInput("");
    setShowKey(false);
    setReplacingKey(false);
  };

  const openDialog = () => {
    clearTransientSecrets();
    setFeedback(null);
    if (
      config?.source === "user_web" &&
      (config.provider === "gemini" || config.provider === "deepseek")
    ) {
      setSelectedProvider(config.provider);
      setSelectedModel(
        config.model ||
          providers.find((p) => p.id === config.provider)?.default_model ||
          "gemini-2.5-flash"
      );
    }
    setOpen(true);
  };

  const closeDialog = () => {
    clearTransientSecrets();
    setFeedback(null);
    setOpen(false);
  };

  const handleProviderChange = (nextProvider: ProviderId) => {
    setSelectedProvider(nextProvider);
    const def = providers.find((p) => p.id === nextProvider);
    if (def) {
      setSelectedModel(def.default_model);
    }
    setApiKeyInput("");
    setShowKey(false);
    setReplacingKey(false);
    setFeedback(null);
  };

  const handleTestConnection = async () => {
    setFeedback(null);
    const trimmedKey = apiKeyInput.trim();
    if (requiresKeyInput && trimmedKey.length < 8) {
      setFeedback({
        kind: "error",
        text: "Masukkan kunci API minimal 8 karakter terlebih dahulu.",
      });
      return;
    }

    setTesting(true);
    try {
      const res = await fetch("/api/ai/config/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: selectedProvider,
          model: selectedModel,
          ...(trimmedKey ? { api_key: trimmedKey } : {}),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        setFeedback({
          kind: "error",
          text: json.message || json.error || "Pengujian koneksi gagal.",
        });
      } else {
        setFeedback({
          kind: "success",
          text: json.message || "Koneksi AI berhasil diverifikasi.",
        });
      }
      const isTestingExactSavedConfig =
        !trimmedKey &&
        sameSavedProvider &&
        !replacingKey &&
        config?.model === selectedModel;
      if (isTestingExactSavedConfig) {
        await Promise.all([loadConfig(), refreshSession()]);
      }
    } catch {
      setFeedback({
        kind: "error",
        text: "Gagal menghubungi server untuk menguji koneksi AI.",
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const trimmedKey = apiKeyInput.trim();
    if (requiresKeyInput && trimmedKey.length < 8) {
      setFeedback({
        kind: "error",
        text: "Masukkan kunci API minimal 8 karakter untuk disimpan.",
      });
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/ai/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: selectedProvider,
          model: selectedModel,
          ...(trimmedKey ? { api_key: trimmedKey } : {}),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          kind: "error",
          text: json.error || "Gagal menyimpan konfigurasi AI.",
        });
        return;
      }

      clearTransientSecrets();
      setFeedback({
        kind: "success",
        text: `Konfigurasi ${activeProviderDef.display_name} tersimpan dan terverifikasi.`,
      });
      await Promise.all([loadConfig(), refreshSession()]);
    } catch {
      setFeedback({
        kind: "error",
        text: "Gagal menyimpan konfigurasi AI.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveConfig = async () => {
    setFeedback(null);
    setDeleting(true);
    try {
      const res = await fetch("/api/ai/config", { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      setConfirmRemove(false);
      if (!res.ok) {
        setFeedback({
          kind: "error",
          text: json.error || "Gagal menghapus konfigurasi AI.",
        });
        return;
      }
      clearTransientSecrets();
      setFeedback({
        kind: "success",
        text: "Konfigurasi AI dihapus.",
      });
      await Promise.all([loadConfig(), refreshSession()]);
    } finally {
      setDeleting(false);
    }
  };

  if (!entitled) {
    return (
      <div data-testid="ai-settings-locked" className="space-y-2 py-5">
        <button
          type="button"
          aria-disabled="true"
          onClick={() => setLockedNotice((prev) => !prev)}
          className="flex min-h-12 w-full cursor-not-allowed items-center gap-3 text-left opacity-75"
        >
          <Blocks size={20} className="shrink-0 text-secondary" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block font-medium">{t("AI Assist")}</span>
            <span className="block text-sm text-secondary">
              {loading ? t("Memuat…") : t("Belum tersedia untuk akun Anda")}
            </span>
          </span>
          <Lock size={17} className="shrink-0 text-secondary" aria-hidden="true" />
        </button>
        {lockedNotice && (
          <p role="status" className="text-xs text-secondary">
            {t("Fitur ini belum tersedia untuk akun Anda.")}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3 py-5">
      <button
        type="button"
        onClick={openDialog}
        className="flex min-h-12 w-full items-center gap-3 text-left"
      >
        <Blocks size={20} className="shrink-0 text-secondary" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{t("AI Assist")}</span>
          <span className="block text-sm text-secondary">{summarySubtitle}</span>
        </span>
        <ChevronRight size={18} className="shrink-0 text-secondary" aria-hidden="true" />
      </button>

      <p className="text-sm leading-5 text-secondary">{summaryDescription}</p>

      {open && (
        <Modal title={t("AI Assist")} close={closeDialog}>
          <form onSubmit={handleSaveConfig} className="space-y-4">
            <div className="space-y-2 rounded-2xl bg-muted p-4 text-xs leading-5 text-secondary">
              <p className="flex items-center gap-1.5 font-medium text-foreground">
                <Lock size={14} aria-hidden="true" />
                <span>Penyimpanan Terenkripsi di Server</span>
              </p>
              <p>
                Kunci API dienkripsi dengan AES-256-GCM di server dan tidak pernah disimpan di browser atau ditampilkan kembali setelah tersimpan.
              </p>
              {isUserManaged && config && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-foreground">
                  <span>
                    Tersimpan: <strong>{config.provider_label}</strong> ·{" "}
                    <span className="tabular-nums">{config.key_hint ?? "••••"}</span>
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      uiState.modalBadgeTone === "income"
                        ? "bg-card text-income"
                        : uiState.modalBadgeTone === "expense"
                          ? "bg-card text-expense"
                          : "bg-card text-secondary"
                    }`}
                  >
                    {t(uiState.modalBadgeLabel)}
                  </span>
                </div>
              )}
              {config && !config.encryption_ready && (
                <p className="text-expense">
                  Kunci enkripsi server belum dikonfigurasi pada deployment ini.
                </p>
              )}
            </div>

            {feedback && (
              <InlineFeedback kind={feedback.kind}>{feedback.text}</InlineFeedback>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="field">
                <span>{t("Penyedia AI")}</span>
                <select
                  aria-label={t("Penyedia AI")}
                  value={selectedProvider}
                  onChange={(e) =>
                    handleProviderChange(e.target.value as ProviderId)
                  }
                  className="control"
                >
                  {providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.display_name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>{t("Model")}</span>
                <select
                  aria-label={t("Model")}
                  value={selectedModel}
                  onChange={(e) => {
                    setSelectedModel(e.target.value);
                    setFeedback(null);
                  }}
                  className="control"
                >
                  {savedModelMissingFromList && (
                    <option value={selectedModel}>
                      {selectedModel} (tersimpan · tidak lagi tersedia)
                    </option>
                  )}
                  {(activeProviderDef.model_definitions ?? []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap gap-2 text-xs">
              {savedModelMissingFromList || !selectedModelCapabilities.text ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-expense">
                  <AlertCircle size={14} aria-hidden="true" />
                  <span>Model tersimpan tidak lagi didukung</span>
                </span>
              ) : (
                <>
                  {selectedModelCapabilities.text && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-secondary">
                      <CheckCircle2 size={14} className="text-income" aria-hidden="true" />
                      <span>{t("Mendukung ekstraksi teks")}</span>
                    </span>
                  )}
                  {selectedModelCapabilities.receipt_vision ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-secondary">
                      <CheckCircle2 size={14} className="text-income" aria-hidden="true" />
                      <span>{t("Mendukung Vision Struk")}</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-[var(--warning)]">
                      <AlertCircle size={14} aria-hidden="true" />
                      <span>{t("Tidak mendukung Vision Struk")}</span>
                    </span>
                  )}
                </>
              )}
            </div>

            {savedModelMissingFromList || !selectedModelCapabilities.text ? (
              <p className="text-xs leading-5 text-expense">
                Model tersimpan ({selectedModel}) tidak lagi tersedia. Pilih model yang didukung (seperti{" "}
                <strong>deepseek-flash</strong> atau Gemini) lalu simpan konfigurasi.
              </p>
            ) : (
              <>
                {selectedModelCapabilities.receipt_vision &&
                  selectedProvider === "deepseek" && (
                    <p className="text-xs leading-5 text-secondary">
                      DeepSeek Flash mendukung ekstraksi teks dan gambar struk (JPEG, PNG, WebP). Untuk struk PDF, gunakan Gemini.
                    </p>
                  )}

                {!selectedModelCapabilities.receipt_vision && (
                  <p className="text-xs leading-5 text-secondary">
                    Model {selectedModel} hanya memproses teks dan tidak membaca gambar struk secara langsung. Pilih{" "}
                    <strong>deepseek-flash</strong> atau Gemini untuk Upload Struk.
                  </p>
                )}
              </>
            )}

            {sameSavedProvider && !replacingKey ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-3.5 text-sm">
                <div className="flex items-center gap-2">
                  <KeyRound size={16} className="text-secondary" aria-hidden="true" />
                  <span>
                    {t("Kunci API")}:{" "}
                    <strong className="tabular-nums">
                      {config?.key_hint ?? "••••"}
                    </strong>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setReplacingKey(true);
                    setApiKeyInput("");
                    setFeedback(null);
                  }}
                  className="quiet px-3 py-1.5 text-xs"
                >
                  {t("Ganti kunci")}
                </button>
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="ai-api-key"
                    className="text-sm text-secondary"
                  >
                    {t("Kunci API")} ({activeProviderDef.display_name})
                  </label>
                  {sameSavedProvider && replacingKey && (
                    <button
                      type="button"
                      onClick={() => {
                        setReplacingKey(false);
                        setApiKeyInput("");
                        setShowKey(false);
                      }}
                      className="text-xs text-primary hover:underline"
                    >
                      {t("Batal")}
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    id="ai-api-key"
                    type={showKey ? "text" : "password"}
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    placeholder={`Tempel kunci API ${activeProviderDef.display_name}`}
                    autoComplete="off"
                    spellCheck={false}
                    className="control pr-12"
                  />
                  <button
                    type="button"
                    aria-label={showKey ? "Sembunyikan kunci" : "Lihat kunci sementara"}
                    onClick={() => setShowKey((prev) => !prev)}
                    className="round absolute right-1 top-1/2 -translate-y-1/2"
                  >
                    {showKey ? (
                      <EyeOff size={17} aria-hidden="true" />
                    ) : (
                      <Eye size={17} aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                disabled={testing || saving || deleting || savedModelMissingFromList}
                onClick={handleTestConnection}
                className="quiet"
              >
                {testing ? "Menguji..." : t("Uji koneksi")}
              </button>
              <button
                type="submit"
                disabled={saving || testing || deleting || savedModelMissingFromList}
                className="cta"
              >
                {saving ? "Menyimpan..." : t("Simpan konfigurasi")}
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
              {isUserManaged ? (
                <button
                  type="button"
                  disabled={deleting || saving || testing}
                  onClick={() => setConfirmRemove(true)}
                  className="quiet text-xs text-expense"
                >
                  <Trash2 size={15} aria-hidden="true" />
                  <span>{t("Hapus konfigurasi")}</span>
                </button>
              ) : (
                <span />
              )}

              {Boolean(config?.configured && uiState.canUseReceiptVision) && (
                <Link
                  href="/add?tab=receipt"
                  onClick={closeDialog}
                  className="quiet text-xs"
                >
                  {t("Upload Struk")}
                </Link>
              )}
            </div>
          </form>
        </Modal>
      )}

      {confirmRemove && (
        <ConfirmDialog
          title="Hapus konfigurasi AI?"
          message="Kunci API tersimpan akan dihapus dari server. Fitur pencatatan manual dan laporan tetap berjalan normal."
          confirmLabel="Hapus konfigurasi"
          destructive
          busy={deleting}
          onConfirm={handleRemoveConfig}
          onCancel={() => setConfirmRemove(false)}
        />
      )}
    </div>
  );
}
