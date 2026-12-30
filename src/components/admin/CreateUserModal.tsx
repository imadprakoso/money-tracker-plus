"use client";

import React, { useRef, useState } from "react";
import { Check, Copy, RefreshCw, ShieldAlert } from "lucide-react";
import { useApp } from "@/components/Providers";
import { Modal } from "@/components/ui/Modal";
import {
  generateSecureInitialPassword,
  type AdminUserSummary,
} from "@/lib/admin/types";
import { copyTextToClipboard } from "@/lib/shortcuts/official-shortcut";

interface CreateUserModalProps {
  onClose: () => void;
  onCreated: (user: AdminUserSummary) => void;
}

export function CreateUserModal({ onClose, onCreated }: CreateUserModalProps) {
  const { t } = useApp();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [aiReceiptScan, setAiReceiptScan] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdResult, setCreatedResult] = useState<{
    user: AdminUserSummary;
    oneTimePassword: string;
  } | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">(
    "idle"
  );
  const idemKeyRef = useRef<string>(
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? `adm_${crypto.randomUUID()}`
      : `adm_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
  );

  const clearSecretsAndClose = () => {
    setPassword("");
    setConfirmPassword("");
    setCreatedResult(null);
    setCopyState("idle");
    onClose();
  };

  const handleGenerate = () => {
    const generated = generateSecureInitialPassword(16);
    setPassword(generated);
    setConfirmPassword(generated);
    setError(null);
  };

  const handleCopy = async () => {
    if (!createdResult) return;
    const ok = await copyTextToClipboard(createdResult.oneTimePassword);
    setCopyState(ok ? "copied" : "failed");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);

    if (password.length < 8) {
      setError(t("Kata sandi minimal 8 karakter."));
      return;
    }
    if (password !== confirmPassword) {
      setError(t("Konfirmasi kata sandi tidak cocok."));
      return;
    }

    const submittedPassword = password;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idemKeyRef.current,
        },
        body: JSON.stringify({
          full_name: fullName,
          email,
          password: submittedPassword,
          confirm_password: confirmPassword,
          ai_receipt_scan: aiReceiptScan,
          idempotency_key: idemKeyRef.current,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        user?: AdminUserSummary;
        error?: string;
      };
      if (!res.ok || !json.user) {
        setError(json.error || t("Gagal membuat akun pengguna."));
        return;
      }

      setPassword("");
      setConfirmPassword("");
      setCreatedResult({
        user: json.user,
        oneTimePassword: submittedPassword,
      });
      onCreated(json.user);
    } catch {
      setError(t("Gagal menghubungi server. Silakan coba lagi."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Tambah Pengguna"
      drawer
      close={() => !busy && clearSecretsAndClose()}
      dismissDisabled={busy}
      maxWidthClass="max-w-md"
    >
      {createdResult ? (
        <div data-testid="create-user-success" className="space-y-4">
          <div className="space-y-1">
            <p className="text-sm font-medium text-[var(--income-text)]">
              {t("Akun berhasil dibuat")}
            </p>
            <p className="text-xs text-secondary">
              {createdResult.user.display_name} · {createdResult.user.email}
            </p>
          </div>

          <div className="space-y-2 rounded-2xl border border-line bg-muted/40 p-3.5 text-xs">
            <div className="flex items-start gap-1.5 font-medium text-[var(--warning)]">
              <ShieldAlert
                size={15}
                className="mt-0.5 shrink-0"
                aria-hidden="true"
              />
              <span>
                {t(
                  "Kata sandi awal hanya tampil sekali. Bagikan secara aman dan minta pengguna segera menggantinya."
                )}
              </span>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <code
                data-testid="create-user-onetime-password"
                className="min-w-0 flex-1 break-all rounded-xl border border-line bg-card p-2.5 font-mono text-foreground"
              >
                {createdResult.oneTimePassword}
              </code>
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="quiet min-h-10 shrink-0 px-3 text-xs"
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
              <p role="alert" className="text-xs text-[var(--expense-text)]">
                {t("Gagal menyalin otomatis. Salin secara manual.")}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={clearSecretsAndClose}
            className="cta min-h-11 w-full text-sm"
          >
            {t("Selesai")}
          </button>
        </div>
      ) : (
        <form
          data-testid="create-user-modal"
          onSubmit={handleSubmit}
          className="space-y-3.5"
        >
          {error && (
            <p
              role="alert"
              className="rounded-xl border border-[var(--expense)]/30 bg-[var(--expense)]/10 px-3 py-2 text-xs text-[var(--expense-text)]"
            >
              {error}
            </p>
          )}

          <label className="field">
            <span>{t("Nama lengkap")}</span>
            <input
              type="text"
              data-testid="create-user-name"
              required
              maxLength={80}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="control"
              autoComplete="off"
            />
          </label>

          <label className="field">
            <span>{t("Alamat email")}</span>
            <input
              type="email"
              data-testid="create-user-email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="control"
              autoComplete="off"
            />
          </label>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="admin-create-password"
                className="text-sm font-medium text-foreground"
              >
                {t("Kata sandi awal")}
              </label>
              <button
                type="button"
                data-testid="create-user-generate-pw"
                onClick={handleGenerate}
                className="inline-flex min-h-8 items-center gap-1 rounded-full border border-line bg-muted px-2.5 text-[11px] font-medium text-foreground hover:bg-active"
              >
                <RefreshCw size={12} aria-hidden="true" />
                <span>{t("Buat Kata Sandi Acak")}</span>
              </button>
            </div>
            <input
              id="admin-create-password"
              type="password"
              data-testid="create-user-password"
              required
              minLength={8}
              maxLength={128}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="control"
              autoComplete="new-password"
            />
          </div>

          <label className="field">
            <span>{t("Konfirmasi kata sandi awal")}</span>
            <input
              type="password"
              data-testid="create-user-confirm-password"
              required
              minLength={8}
              maxLength={128}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="control"
              autoComplete="new-password"
            />
          </label>

          <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-muted/35 px-3.5 py-2.5">
            <div className="min-w-0">
              <p className="text-xs font-medium text-foreground">
                {t("Peran akun")}
              </p>
              <p className="text-[11px] text-secondary">
                {t("Akun baru selalu dibuat sebagai Member.")}
              </p>
            </div>
            <span className="shrink-0 rounded-full border border-line bg-card px-2.5 py-0.5 text-[11px] font-medium text-secondary">
              Member
            </span>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-card px-3.5 py-2.5">
            <div className="min-w-0">
              <p className="text-xs font-medium text-foreground">
                {t("Akses Pindai Struk AI")}
              </p>
              <p className="text-[11px] text-secondary">
                {t("Nonaktif secara bawaan. Tidak membagikan kunci API Anda.")}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={aiReceiptScan}
              data-testid="create-user-ai-toggle"
              onClick={() => setAiReceiptScan((prev) => !prev)}
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border border-line transition-colors ${
                aiReceiptScan ? "bg-primary" : "bg-muted"
              }`}
            >
              <span
                className={`inline-block size-5 transform rounded-full bg-card shadow-sm transition-transform ${
                  aiReceiptScan ? "translate-x-6" : "translate-x-1"
                }`}
              />
            </button>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={clearSecretsAndClose}
              className="quiet min-h-11 px-4 text-sm"
            >
              {t("Batal")}
            </button>
            <button
              type="submit"
              disabled={busy}
              data-testid="create-user-submit"
              className="cta min-h-11 px-5 text-sm"
            >
              {busy ? t("Menyimpan…") : t("Tambah Pengguna")}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
