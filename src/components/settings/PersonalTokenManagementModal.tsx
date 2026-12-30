"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Copy,
  KeyRound,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import { useApp } from "@/components/Providers";
import { Modal } from "@/components/ui/Modal";
import {
  copyTextToClipboard,
  DEFAULT_SHORTCUT_TOKEN_LABEL,
} from "@/lib/shortcuts/official-shortcut";

export interface ShortcutTokenItem {
  id: string;
  label: string;
  token_prefix: string;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export function splitPersonalTokens(tokens: ShortcutTokenItem[]): {
  active: ShortcutTokenItem[];
  revoked: ShortcutTokenItem[];
} {
  const active: ShortcutTokenItem[] = [];
  const revoked: ShortcutTokenItem[] = [];
  for (const tok of tokens) {
    if (tok.revoked_at) {
      revoked.push(tok);
    } else {
      active.push(tok);
    }
  }
  return { active, revoked };
}

interface PersonalTokenManagementModalProps {
  tokens: ShortcutTokenItem[];
  onTokensChanged: () => Promise<void>;
  onError: (message: string | null) => void;
  onClose: () => void;
  onBackToGuide?: () => void;
}

export function PersonalTokenManagementModal({
  tokens,
  onTokensChanged,
  onError,
  onClose,
  onBackToGuide,
}: PersonalTokenManagementModalProps) {
  const { t } = useApp();
  const [tokenLabel, setTokenLabel] = useState(DEFAULT_SHORTCUT_TOKEN_LABEL);
  const [newlyCreatedToken, setNewlyCreatedToken] = useState<string | null>(
    null
  );
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">(
    "idle"
  );
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{
    kind: "rotate" | "revoke";
    token: ShortcutTokenItem;
  } | null>(null);
  const [pendingExit, setPendingExit] = useState<"close" | "back" | null>(null);

  const { active: activeTokens, revoked: revokedTokens } = useMemo(
    () => splitPersonalTokens(tokens),
    [tokens]
  );

  const hasUncopiedSecret = Boolean(newlyCreatedToken && copyState !== "copied");

  const generateToken = async (rotateId?: string, rotateLabel?: string) => {
    setLocalError(null);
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
        setConfirmAction(null);
        await onTokensChanged();
      } else {
        const msg = t("Gagal membuat token.");
        setLocalError(msg);
        onError(msg);
      }
    } catch {
      const msg = t("Gagal membuat token.");
      setLocalError(msg);
      onError(msg);
    } finally {
      setBusy(false);
    }
  };

  const revokeToken = async (id: string) => {
    setLocalError(null);
    onError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/tokens/${id}`, { method: "DELETE" });
      if (res.ok) {
        setConfirmAction(null);
        await onTokensChanged();
      } else {
        const msg = t("Gagal mencabut token.");
        setLocalError(msg);
        onError(msg);
      }
    } catch {
      const msg = t("Gagal mencabut token.");
      setLocalError(msg);
      onError(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    if (!newlyCreatedToken) return;
    const ok = await copyTextToClipboard(newlyCreatedToken);
    setCopyState(ok ? "copied" : "failed");
  };

  const requestExit = (target: "close" | "back") => {
    if (busy) return;
    if (hasUncopiedSecret) {
      setPendingExit(target);
      return;
    }
    if (target === "back" && onBackToGuide) {
      onBackToGuide();
    } else {
      onClose();
    }
  };

  const confirmExit = () => {
    const target = pendingExit;
    setPendingExit(null);
    if (target === "back" && onBackToGuide) {
      onBackToGuide();
    } else {
      onClose();
    }
  };

  return (
    <Modal
      title="Token Personal"
      drawer
      close={() => requestExit("close")}
      dismissDisabled={busy}
      maxWidthClass="max-w-lg"
    >
      <div data-testid="personal-token-modal" className="space-y-4">
        {onBackToGuide && (
          <button
            type="button"
            data-testid="token-modal-back-guide"
            onClick={() => requestExit("back")}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-2 text-xs font-medium text-secondary hover:bg-muted hover:text-foreground"
          >
            <ArrowLeft size={14} aria-hidden="true" />
            <span>{t("Kembali ke Apple Shortcuts")}</span>
          </button>
        )}

        {pendingExit && (
          <div
            data-testid="uncopied-token-warning"
            role="alert"
            className="space-y-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs"
          >
            <p className="font-medium text-foreground">
              {t("Token belum disalin. Yakin ingin menutup?")}
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingExit(null)}
                className="quiet min-h-9 px-3 text-xs"
              >
                {t("Tetap di sini")}
              </button>
              <button
                type="button"
                data-testid="uncopied-token-confirm-close"
                onClick={confirmExit}
                className="cta min-h-9 px-3 text-xs"
              >
                {t("Tutup saja")}
              </button>
            </div>
          </div>
        )}

        {localError && (
          <p role="alert" className="text-xs text-[var(--expense-text)]">
            {localError}
          </p>
        )}

        {/* Create token */}
        <div className="space-y-2.5 rounded-2xl border border-line bg-muted/40 p-4">
          <p className="text-xs text-secondary">
            {t(
              "Token bersifat privat dan hanya tampil sekali saat dibuat. Salin sekarang sebelum meninggalkan halaman ini."
            )}
          </p>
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
              className="cta min-h-11 w-full shrink-0 sm:w-auto"
            >
              <KeyRound size={16} aria-hidden="true" />
              <span>{t("Buat Token Baru")}</span>
            </button>
          </div>
        </div>

        {/* One-time raw token reveal */}
        {newlyCreatedToken && (
          <div
            className="space-y-2 rounded-2xl border border-line bg-card p-3.5 text-xs"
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
                <span>
                  {copyState === "copied" ? t("Tersalin") : t("Salin")}
                </span>
              </button>
            </div>
            {copyState === "failed" && (
              <p
                role="alert"
                className="text-xs text-[var(--expense-text)]"
                data-testid="copy-error"
              >
                {t(
                  "Gagal menyalin otomatis. Pilih dan salin token secara manual."
                )}
              </p>
            )}
          </div>
        )}

        {/* Active tokens */}
        <div className="space-y-2">
          <h3 className="text-xs font-medium text-secondary">
            {t("Token Aktif")} ({activeTokens.length})
          </h3>
          <div className="divide-y" data-testid="shortcut-token-list">
            {activeTokens.length === 0 ? (
              <p className="py-2 text-xs text-secondary">
                {t("Belum ada token aktif.")}
              </p>
            ) : (
              activeTokens.map((tok) => {
                const isConfirming = confirmAction?.token.id === tok.id;
                return (
                  <div
                    key={tok.id}
                    data-testid="shortcut-token-row"
                    className="space-y-2.5 py-3 text-xs"
                  >
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="truncate font-medium text-foreground">
                            {tok.label}
                          </p>
                          <code className="text-secondary">
                            ({tok.token_prefix}...)
                          </code>
                          <span className="inline-flex items-center rounded-full border border-line bg-muted px-2 py-0.5 text-[11px] font-medium text-[var(--income-text)]">
                            {t("Aktif")}
                          </span>
                        </div>
                        <p className="text-secondary">
                          {tok.last_used_at
                            ? `${t("Terakhir dipakai")} ${tok.last_used_at.slice(0, 16).replace("T", " ")}`
                            : t("Belum pernah dipakai")}
                        </p>
                      </div>
                      {!isConfirming && (
                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              setConfirmAction({ kind: "rotate", token: tok })
                            }
                            className="quiet min-h-10 px-3 py-1.5 text-xs"
                          >
                            <RefreshCw size={14} aria-hidden="true" />
                            <span>{t("Rotate")}</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              setConfirmAction({ kind: "revoke", token: tok })
                            }
                            className="quiet min-h-10 px-3 py-1.5 text-xs text-[var(--expense-text)]"
                          >
                            {t("Cabut")}
                          </button>
                        </div>
                      )}
                    </div>

                    {isConfirming && (
                      <div
                        data-testid={`token-confirm-${confirmAction.kind}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-muted/45 px-3 py-2.5"
                      >
                        <span className="text-foreground">
                          {confirmAction.kind === "rotate"
                            ? t("Buat token baru dan cabut token ini?")
                            : t("Cabut akses token ini?")}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmAction(null)}
                            className="quiet min-h-9 px-3 text-xs"
                          >
                            {t("Batal")}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            data-testid={`token-confirm-${confirmAction.kind}-btn`}
                            onClick={() => {
                              if (confirmAction.kind === "rotate") {
                                void generateToken(tok.id, tok.label);
                              } else {
                                void revokeToken(tok.id);
                              }
                            }}
                            className={
                              confirmAction.kind === "revoke"
                                ? "quiet min-h-9 px-3 text-xs font-medium text-[var(--expense-text)]"
                                : "cta min-h-9 px-3 text-xs"
                            }
                          >
                            {confirmAction.kind === "rotate"
                              ? t("Ya, Rotate")
                              : t("Ya, Cabut")}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Collapsed Revoked Token History */}
        {revokedTokens.length > 0 && (
          <div className="min-w-0 rounded-2xl border border-line bg-card">
            <button
              type="button"
              data-testid="revoked-token-history-toggle"
              aria-expanded={historyOpen}
              aria-controls="revoked-token-history-panel"
              onClick={() => setHistoryOpen((prev) => !prev)}
              className="flex min-h-11 w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-xs font-medium text-secondary"
            >
              <span>
                {t("Riwayat Token")} ({revokedTokens.length})
              </span>
              <ChevronDown
                size={15}
                aria-hidden="true"
                className={`shrink-0 transition-transform ${
                  historyOpen ? "rotate-180" : ""
                }`}
              />
            </button>
            {historyOpen && (
              <div
                id="revoked-token-history-panel"
                data-testid="revoked-token-history-panel"
                className="divide-y border-t border-line px-4 py-1 text-xs"
              >
                {revokedTokens.map((tok) => (
                  <div
                    key={tok.id}
                    data-testid="revoked-token-row"
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate font-medium text-foreground">
                          {tok.label}
                        </span>
                        <code className="text-secondary">
                          ({tok.token_prefix}...)
                        </code>
                        <span className="inline-flex items-center rounded-full border border-line bg-muted px-2 py-0.5 text-[10px] font-medium text-secondary">
                          {t("Dicabut")}
                        </span>
                      </div>
                      <p className="text-secondary">
                        {t("Dicabut pada")} {tok.revoked_at?.slice(0, 10)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
