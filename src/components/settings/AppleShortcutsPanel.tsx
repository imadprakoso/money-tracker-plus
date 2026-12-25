"use client";

import React, { useState } from "react";
import {
  Check,
  ChevronDown,
  Code2,
  Copy,
  ExternalLink,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  Smartphone,
} from "lucide-react";
import { useApp } from "@/components/Providers";
import {
  copyTextToClipboard,
  DEFAULT_SHORTCUT_TOKEN_LABEL,
  OFFICIAL_APPLE_SHORTCUT_NAME,
  OFFICIAL_APPLE_SHORTCUT_URL,
  OFFICIAL_APPLE_SHORTCUT_VERSION,
  OFFICIAL_SHORTCUT_CAPABILITIES,
  OFFICIAL_SHORTCUT_INSTALL_STEPS,
  OFFICIAL_SHORTCUT_RELEASE_NOTES,
} from "@/lib/shortcuts/official-shortcut";

export interface ShortcutTokenItem {
  id: string;
  label: string;
  token_prefix: string;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

interface AppleShortcutsPanelProps {
  tokens: ShortcutTokenItem[];
  onTokensChanged: () => Promise<void>;
  onError: (message: string | null) => void;
}

export function AppleShortcutsPanel({
  tokens,
  onTokensChanged,
  onError,
}: AppleShortcutsPanelProps) {
  const { t } = useApp();
  const [tokenLabel, setTokenLabel] = useState(DEFAULT_SHORTCUT_TOKEN_LABEL);
  const [newlyCreatedToken, setNewlyCreatedToken] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const [busy, setBusy] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [devOpen, setDevOpen] = useState(false);

  const generateToken = async (rotateId?: string, rotateLabel?: string) => {
    onError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label:
            rotateLabel?.trim() ||
            tokenLabel.trim() ||
            DEFAULT_SHORTCUT_TOKEN_LABEL,
          rotate_token_id: rotateId,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && typeof json.raw_token === "string") {
        setNewlyCreatedToken(json.raw_token);
        setCopyState("idle");
        await onTokensChanged();
      } else {
        onError(t("Gagal membuat token."));
      }
    } catch {
      onError(t("Gagal membuat token."));
    } finally {
      setBusy(false);
    }
  };

  const revokeToken = async (id: string) => {
    onError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/tokens/${id}`, { method: "DELETE" });
      if (res.ok) {
        await onTokensChanged();
      } else {
        onError(t("Gagal mencabut token."));
      }
    } catch {
      onError(t("Gagal mencabut token."));
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    if (!newlyCreatedToken) return;
    const ok = await copyTextToClipboard(newlyCreatedToken);
    setCopyState(ok ? "copied" : "failed");
  };

  return (
    <div className="space-y-5 py-5" data-testid="apple-shortcuts-panel">
      {/* Header & capabilities */}
      <div className="space-y-3">
        <div className="flex items-start gap-3">
          <Smartphone
            size={20}
            className="mt-0.5 shrink-0 text-secondary"
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-medium">{t("Apple Shortcuts")}</h3>
              <span className="inline-flex items-center rounded-full border border-line bg-muted px-2 py-0.5 text-[11px] font-medium text-secondary tabular-nums">
                {OFFICIAL_APPLE_SHORTCUT_VERSION}
              </span>
            </div>
            <p className="text-sm text-secondary">
              {t(
                "Catat transaksi, transfer, dan struk langsung dari aplikasi Apple Shortcuts pada perangkat Apple Anda. Integrasi ini independen dan bukan produk tersertifikasi oleh Apple."
              )}
            </p>
          </div>
        </div>

        <ul className="flex flex-wrap gap-1.5 sm:pl-8" aria-label="Capabilities">
          {OFFICIAL_SHORTCUT_CAPABILITIES.map((cap) => (
            <li
              key={cap}
              className="rounded-full border border-line bg-muted px-2.5 py-1 text-xs text-secondary"
            >
              {t(cap)}
            </li>
          ))}
        </ul>

        <p className="text-xs text-secondary sm:pl-8">
          {t(
            "Akun dan kategori diambil secara dinamis saat alur kerja dijalankan. Anda tidak perlu mengedit shortcut secara manual saat menambahkan akun atau kategori baru."
          )}
        </p>
      </div>

      {/* Onboarding Steps */}
      <div className="grid gap-3 sm:pl-8">
        {/* Step 1: Generate personal token */}
        <div className="min-w-0 space-y-3 rounded-2xl border border-line bg-muted/40 p-4">
          <div className="space-y-1">
            <h4 className="text-sm font-medium">
              {t("Langkah 1 — Buat token personal")}
            </h4>
            <p className="text-xs text-secondary">
              {t(
                "Token bersifat privat dan hanya tampil sekali saat dibuat. Salin sekarang sebelum meninggalkan halaman ini."
              )}
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              aria-label={t("Label perangkat Shortcut")}
              value={tokenLabel}
              onChange={(e) => setTokenLabel(e.target.value)}
              placeholder={t("Label perangkat (mis. iPhone Shortcut)")}
              className="control w-full min-w-0 sm:flex-1"
            />
            <button
              type="button"
              onClick={() => void generateToken()}
              disabled={busy}
              className="cta w-full shrink-0 sm:w-auto"
            >
              <KeyRound size={16} aria-hidden="true" />
              <span>{t("Buat Token Baru")}</span>
            </button>
          </div>

          {newlyCreatedToken && (
            <div
              className="space-y-2 rounded-xl border border-line bg-card p-3.5 text-xs"
              data-testid="raw-token-banner"
            >
              <div className="flex items-start gap-1.5 font-semibold text-[var(--warning)]">
                <ShieldAlert
                  size={15}
                  className="mt-0.5 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  {t("Salin token ini sekarang — tidak akan ditampilkan lagi:")}
                </span>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <code className="min-w-0 flex-1 break-all rounded-xl border border-line bg-muted p-2.5 font-mono text-foreground">
                  {newlyCreatedToken}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="quiet min-h-10 w-full shrink-0 sm:w-auto"
                >
                  {copyState === "copied" ? (
                    <Check size={14} aria-hidden="true" />
                  ) : (
                    <Copy size={14} aria-hidden="true" />
                  )}
                  <span>{copyState === "copied" ? t("Tersalin") : t("Salin")}</span>
                </button>
              </div>
              {copyState === "failed" && (
                <p
                  role="alert"
                  className="text-xs text-expense"
                  data-testid="copy-error"
                >
                  {t(
                    "Gagal menyalin otomatis. Pilih dan salin token secara manual."
                  )}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Step 2: Install Apple Shortcut */}
        <div className="min-w-0 space-y-3 rounded-2xl border border-line bg-muted/40 p-4">
          <div className="space-y-1">
            <h4 className="text-sm font-medium">
              {t("Langkah 2 — Pasang Apple Shortcut")}
            </h4>
            <p className="text-xs text-secondary">
              {t(
                "Saat memasang shortcut, tempel token personal Anda tanpa awalan Bearer. Tautan ini tidak menyertakan token atau kredensial apa pun."
              )}
            </p>
          </div>
          <a
            href={OFFICIAL_APPLE_SHORTCUT_URL}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="install-shortcut-link"
            className="cta w-full text-sm sm:w-fit"
          >
            <ExternalLink size={16} aria-hidden="true" />
            <span>{t("Dapatkan Apple Shortcut")}</span>
          </a>
        </div>

        {/* Expandable Installation Guide */}
        <div className="min-w-0 rounded-2xl border border-line bg-card">
          <button
            type="button"
            aria-expanded={guideOpen}
            aria-controls="apple-shortcut-guide"
            onClick={() => setGuideOpen((prev) => !prev)}
            className="flex min-h-11 w-full items-center justify-between gap-2 px-4 py-3 text-left text-sm font-medium"
          >
            <span>{t("Panduan Pemasangan")}</span>
            <ChevronDown
              size={16}
              aria-hidden="true"
              className={`shrink-0 text-secondary transition-transform ${
                guideOpen ? "rotate-180" : ""
              }`}
            />
          </button>
          {guideOpen && (
            <div
              id="apple-shortcut-guide"
              className="space-y-3 border-t border-line px-4 py-3.5 text-xs text-secondary"
            >
              <ol className="list-decimal space-y-1.5 pl-4 text-foreground/90">
                {OFFICIAL_SHORTCUT_INSTALL_STEPS.map((step) => (
                  <li key={step}>{t(step)}</li>
                ))}
              </ol>
              <p className="text-secondary">
                {t(
                  "Memerlukan perangkat Apple yang mendukung aplikasi Apple Shortcuts."
                )}
              </p>
            </div>
          )}
        </div>

        {/* Expandable Release Notes */}
        <div className="min-w-0 rounded-2xl border border-line bg-card">
          <button
            type="button"
            aria-expanded={notesOpen}
            aria-controls="apple-shortcut-release-notes"
            onClick={() => setNotesOpen((prev) => !prev)}
            className="flex min-h-11 w-full items-center justify-between gap-2 px-4 py-3 text-left text-sm font-medium"
          >
            <span>
              {t("Catatan Rilis")} — {OFFICIAL_SHORTCUT_RELEASE_NOTES.version}
            </span>
            <ChevronDown
              size={16}
              aria-hidden="true"
              className={`shrink-0 text-secondary transition-transform ${
                notesOpen ? "rotate-180" : ""
              }`}
            />
          </button>
          {notesOpen && (
            <div
              id="apple-shortcut-release-notes"
              className="space-y-2.5 border-t border-line px-4 py-3.5 text-xs text-secondary"
            >
              <div className="space-y-0.5">
                <p className="font-medium text-foreground">
                  {OFFICIAL_APPLE_SHORTCUT_NAME} · {t(OFFICIAL_SHORTCUT_RELEASE_NOTES.title)}
                </p>
                <p className="text-secondary">
                  {t(OFFICIAL_SHORTCUT_RELEASE_NOTES.releaseDate)}
                </p>
              </div>
              <ul className="list-disc space-y-1 pl-4 text-foreground/90">
                {OFFICIAL_SHORTCUT_RELEASE_NOTES.changes.map((item) => (
                  <li key={item}>{t(item)}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Collapsed Advanced / Developer Details */}
        <div className="min-w-0 rounded-2xl border border-line bg-card">
          <button
            type="button"
            aria-expanded={devOpen}
            aria-controls="apple-shortcut-dev-details"
            onClick={() => setDevOpen((prev) => !prev)}
            className="flex min-h-11 w-full items-center justify-between gap-2 px-4 py-3 text-left text-sm font-medium text-secondary"
          >
            <span className="inline-flex items-center gap-2">
              <Code2 size={15} aria-hidden="true" />
              <span>{t("Detail Teknis / Pengembang")}</span>
            </span>
            <ChevronDown
              size={16}
              aria-hidden="true"
              className={`shrink-0 text-secondary transition-transform ${
                devOpen ? "rotate-180" : ""
              }`}
            />
          </button>
          {devOpen && (
            <div
              id="apple-shortcut-dev-details"
              className="space-y-2 border-t border-line px-4 py-3.5 text-xs text-secondary"
            >
              <p>
                {t(
                  "Hanya hash SHA-256 yang disimpan di database. Token mentah tidak pernah disimpan atau ditampilkan ulang."
                )}
              </p>
              <div className="space-y-1 overflow-x-auto rounded-xl bg-muted p-3 font-mono text-[11px] leading-relaxed text-secondary">
                <div className="break-all">
                  GET /api/shortcut/options
                </div>
                <div className="break-all">
                  POST /api/shortcut/ingest (atau Supabase Edge Function /functions/v1/shortcut-ingest)
                </div>
                <div className="break-all">
                  Headers: Authorization: Bearer &lt;token&gt;, Idempotency-Key: &lt;UUID&gt;
                </div>
                <div className="break-all">
                  JSON: {"{ \"mode\": \"shortcut_text\", \"text\": \"Kopi 25 ribu pakai BCA\" }"}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Compact Personal Token Management */}
      <div className="space-y-2 border-t border-line pt-4 sm:ml-8">
        <h4 className="text-xs font-medium text-secondary">
          {t("Token Personal Tersimpan")}
        </h4>
        <div className="divide-y" data-testid="shortcut-token-list">
          {tokens.length === 0 ? (
            <p className="py-2 text-xs text-secondary">
              {t("Belum ada token aktif.")}
            </p>
          ) : (
            tokens.map((tok) => {
              const isRevoked = Boolean(tok.revoked_at);
              return (
                <div
                  key={tok.id}
                  data-testid="shortcut-token-row"
                  className="flex flex-col gap-2 py-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate font-medium text-foreground">
                        {tok.label}
                      </p>
                      <code className="text-secondary">
                        ({tok.token_prefix}...)
                      </code>
                      <span
                        className={`inline-flex items-center rounded-full border border-line px-2 py-0.5 text-[11px] font-medium ${
                          isRevoked
                            ? "bg-muted text-secondary"
                            : "bg-muted text-income"
                        }`}
                      >
                        {isRevoked ? t("Dicabut") : t("Aktif")}
                      </span>
                    </div>
                    <p className="text-secondary">
                      {tok.revoked_at
                        ? `${t("Dicabut pada")} ${tok.revoked_at.slice(0, 10)}`
                        : tok.last_used_at
                          ? `${t("Terakhir dipakai")} ${tok.last_used_at.slice(0, 16).replace("T", " ")}`
                          : t("Belum pernah dipakai")}
                    </p>
                  </div>
                  {!isRevoked && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void generateToken(tok.id, tok.label)}
                        className="quiet min-h-10 px-3 py-1.5 text-xs"
                      >
                        <RefreshCw size={14} aria-hidden="true" />
                        <span>{t("Rotate")}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void revokeToken(tok.id)}
                        className="quiet min-h-10 px-3 py-1.5 text-xs text-expense"
                      >
                        {t("Cabut")}
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
