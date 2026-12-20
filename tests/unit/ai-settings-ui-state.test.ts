import { describe, expect, it } from "vitest";
import { deriveAiConfigUiState } from "@/lib/ai/model-catalog";

describe("deriveAiConfigUiState", () => {
  it("treats unknown/retired saved model as unavailable even when status is verified", () => {
    const state = deriveAiConfigUiState({
      configured: true,
      available: false,
      source: "user_web",
      provider: "deepseek",
      provider_label: "DeepSeek",
      model: "deepseek-v4-flash-vision-exp",
      status: "verified",
      capabilities: { text: false, receipt_vision: false },
      encryption_ready: true,
    });

    expect(state.isStaleModel).toBe(true);
    expect(state.isUnavailableConfigured).toBe(true);
    expect(state.isAvailableTextOnly).toBe(false);
    expect(state.canUseReceiptVision).toBe(false);
    expect(state.modelKnownInCatalog).toBe(false);
    expect(state.statusLabel).toBe("Model tidak tersedia");
    expect(state.modalBadgeLabel).toBe("Model tidak tersedia");
    expect(state.modalBadgeTone).toBe("expense");
    expect(state.summaryDescription).toContain("deepseek-v4-flash-vision-exp");
    expect(state.summaryDescription).toContain("tidak lagi tersedia");
    expect(state.summaryDescription).toContain("simpan konfigurasi");
    expect(state.summaryDescription).not.toContain("aktif untuk pemrosesan teks saja");
  });

  it("keeps known legacy deepseek-chat available for text-only", () => {
    const state = deriveAiConfigUiState({
      configured: true,
      available: true,
      source: "user_web",
      provider: "deepseek",
      provider_label: "DeepSeek",
      model: "deepseek-chat",
      status: "verified",
      capabilities: { text: true, receipt_vision: false },
      encryption_ready: true,
    });

    expect(state.isStaleModel).toBe(false);
    expect(state.isUnavailableConfigured).toBe(false);
    expect(state.isAvailableTextOnly).toBe(true);
    expect(state.canUseReceiptVision).toBe(false);
    expect(state.modelKnownInCatalog).toBe(true);
    expect(state.statusLabel).toBe("Terverifikasi");
    expect(state.modalBadgeTone).toBe("income");
    expect(state.summaryDescription).toContain("teks saja");
  });

  it("enables receipt vision for valid available deepseek-flash", () => {
    const state = deriveAiConfigUiState({
      configured: true,
      available: true,
      source: "user_web",
      provider: "deepseek",
      provider_label: "DeepSeek",
      model: "deepseek-flash",
      status: "verified",
      capabilities: { text: true, receipt_vision: true },
      encryption_ready: true,
    });

    expect(state.isStaleModel).toBe(false);
    expect(state.isAvailableTextOnly).toBe(false);
    expect(state.canUseReceiptVision).toBe(true);
    expect(state.modelKnownInCatalog).toBe(true);
    expect(state.statusLabel).toBe("Terverifikasi");
    expect(state.modalBadgeTone).toBe("income");
  });

  it("reports invalid saved key distinctly from stale model", () => {
    const state = deriveAiConfigUiState({
      configured: true,
      available: false,
      source: "user_web",
      provider: "gemini",
      provider_label: "Gemini",
      model: "gemini-2.5-flash",
      status: "invalid",
      capabilities: { text: false, receipt_vision: false },
      encryption_ready: true,
    });

    expect(state.isStaleModel).toBe(false);
    expect(state.isUnavailableConfigured).toBe(true);
    expect(state.canUseReceiptVision).toBe(false);
    expect(state.statusLabel).toBe("Kunci perlu diperbarui");
    expect(state.modalBadgeLabel).toBe("Perlu uji ulang");
    expect(state.modalBadgeTone).toBe("expense");
  });

  it("handles unconfigured state cleanly", () => {
    const state = deriveAiConfigUiState({
      configured: false,
      available: false,
      source: "none",
      provider: "disabled",
      provider_label: "Belum dikonfigurasi",
      model: null,
      status: "unconfigured",
      capabilities: { text: false, receipt_vision: false },
      encryption_ready: true,
    });

    expect(state.isStaleModel).toBe(false);
    expect(state.isUnavailableConfigured).toBe(false);
    expect(state.isAvailableTextOnly).toBe(false);
    expect(state.canUseReceiptVision).toBe(false);
    expect(state.modalBadgeTone).toBe("secondary");
  });

  it("preserves non-production local_test mock availability for /add receipt flow without marking configured", () => {
    const state = deriveAiConfigUiState({
      configured: false,
      available: true,
      source: "local_test",
      provider: "mock",
      provider_label: "Lokal",
      model: "deterministic-local-v1",
      status: "unconfigured",
      capabilities: { text: true, receipt_vision: true },
      encryption_ready: false,
    });

    expect(state.isStaleModel).toBe(false);
    expect(state.isUnavailableConfigured).toBe(false);
    expect(state.canUseReceiptVision).toBe(true);
    expect(state.statusLabel).toBe("Belum dikonfigurasi");
    expect(state.modalBadgeTone).toBe("secondary");
  });
});
