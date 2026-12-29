"use client";

import React, { useEffect, useRef, useState } from "react";
import { Eye, EyeOff, Lock, ShieldAlert } from "lucide-react";
import { useApp } from "@/components/Providers";
import { Modal } from "@/components/ui/Modal";
import { InlineFeedback } from "@/components/ui/Feedback";

const PASSWORD_REQUEST_TIMEOUT_MS = 15_000;

export function ChangePasswordModal({
  onClose,
  onSuccess,
}: {
  onClose: () => void;
  onSuccess: (otherSessionsRevoked: boolean) => void;
}) {
  const { t } = useApp();

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [needsReauth, setNeedsReauth] = useState(false);
  const [nonce, setNonce] = useState("");
  const [sendingCode, setSendingCode] = useState(false);
  const [reauthNotice, setReauthNotice] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const submittingRef = useRef(false);
  const activeAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      activeAbortRef.current?.abort();
      activeAbortRef.current = null;
      // Ensure credentials do not linger in component state after unmount
      setNewPassword("");
      setConfirmPassword("");
      setNonce("");
    };
  }, []);

  const handleSendReauthCode = async () => {
    if (sendingCode) return;
    setErrorMsg(null);
    setReauthNotice(null);
    setSendingCode(true);
    try {
      const res = await fetch("/api/auth/reauthenticate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const json = (await res.json().catch(() => ({}))) as {
        message?: string;
        error?: string;
      };
      if (!mountedRef.current) return;
      if (!res.ok) {
        setErrorMsg(json.error || t("Gagal mengirim kode verifikasi."));
        return;
      }
      setReauthNotice(
        json.message ||
          t("Kode verifikasi telah dikirim ke email terverifikasi Anda.")
      );
    } catch {
      if (mountedRef.current) {
        setErrorMsg(t("Koneksi gagal. Coba lagi."));
      }
    } finally {
      if (mountedRef.current) {
        setSendingCode(false);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setErrorMsg(null);
    setReauthNotice(null);

    if (newPassword.length < 8) {
      setErrorMsg(t("Kata sandi baru minimal 8 karakter."));
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg(t("Konfirmasi kata sandi tidak cocok."));
      return;
    }
    if (needsReauth && nonce.trim().length < 4) {
      setErrorMsg(t("Masukkan kode verifikasi dari email Anda."));
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);

    const controller = new AbortController();
    activeAbortRef.current = controller;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, PASSWORD_REQUEST_TIMEOUT_MS);

    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          new_password: newPassword,
          confirm_password: confirmPassword,
          ...(needsReauth && nonce.trim() ? { nonce: nonce.trim() } : {}),
        }),
        signal: controller.signal,
      });

      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        code?: string;
        requires_reauthentication?: boolean;
        other_sessions_revoked?: boolean;
        error?: string;
      };

      if (!mountedRef.current || activeAbortRef.current !== controller) return;

      if (!res.ok) {
        if (json.requires_reauthentication || json.code === "reauthentication_needed") {
          setNeedsReauth(true);
        }
        setErrorMsg(json.error || t("Gagal memperbarui kata sandi."));
        return;
      }

      // Clear sensitive inputs immediately on success
      setNewPassword("");
      setConfirmPassword("");
      setNonce("");
      onSuccess(Boolean(json.other_sessions_revoked));
    } catch (err) {
      if (!mountedRef.current || activeAbortRef.current !== controller) return;
      const isAbort = err instanceof Error && err.name === "AbortError";
      setErrorMsg(
        timedOut || isAbort
          ? t("Permintaan terlalu lama. Periksa koneksi Anda lalu coba lagi.")
          : t("Koneksi gagal. Coba lagi.")
      );
    } finally {
      clearTimeout(timer);
      if (activeAbortRef.current === controller) {
        activeAbortRef.current = null;
      }
      submittingRef.current = false;
      if (mountedRef.current) {
        setSubmitting(false);
      }
    }
  };

  return (
    <Modal
      title="Ganti Kata Sandi"
      close={onClose}
      maxWidthClass="max-w-md"
      dismissDisabled={submitting}
    >
      <form
        data-testid="change-password-modal"
        onSubmit={handleSubmit}
        noValidate
        className="space-y-4 pb-[env(safe-area-inset-bottom)]"
      >
        <p className="text-sm text-secondary">
          {t("Gunakan minimal 8 karakter untuk mengamankan akun Anda.")}
        </p>

        {errorMsg && <InlineFeedback kind="error">{errorMsg}</InlineFeedback>}
        {reauthNotice && (
          <InlineFeedback kind="success">{reauthNotice}</InlineFeedback>
        )}

        <div className="field">
          <label htmlFor="change-pw-new">{t("Kata sandi baru")}</label>
          <div className="relative">
            <Lock
              size={18}
              aria-hidden="true"
              className="pointer-events-none absolute left-4 top-3.5 text-secondary"
            />
            <input
              id="change-pw-new"
              type={showNew ? "text" : "password"}
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder={t("Minimal 8 karakter")}
              className="control pl-11 pr-12"
            />
            <button
              type="button"
              aria-label={
                showNew
                  ? t("Sembunyikan kata sandi baru")
                  : t("Tampilkan kata sandi baru")
              }
              onClick={() => setShowNew((v) => !v)}
              className="round absolute right-1 top-1 size-10"
            >
              {showNew ? (
                <EyeOff size={18} aria-hidden="true" />
              ) : (
                <Eye size={18} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        <div className="field">
          <label htmlFor="change-pw-confirm">
            {t("Konfirmasi kata sandi baru")}
          </label>
          <div className="relative">
            <Lock
              size={18}
              aria-hidden="true"
              className="pointer-events-none absolute left-4 top-3.5 text-secondary"
            />
            <input
              id="change-pw-confirm"
              type={showConfirm ? "text" : "password"}
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder={t("Ulangi kata sandi baru")}
              className="control pl-11 pr-12"
            />
            <button
              type="button"
              aria-label={
                showConfirm
                  ? t("Sembunyikan konfirmasi kata sandi")
                  : t("Tampilkan konfirmasi kata sandi")
              }
              onClick={() => setShowConfirm((v) => !v)}
              className="round absolute right-1 top-1 size-10"
            >
              {showConfirm ? (
                <EyeOff size={18} aria-hidden="true" />
              ) : (
                <Eye size={18} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {needsReauth && (
          <div
            data-testid="reauth-section"
            className="space-y-3 rounded-2xl border bg-muted/35 p-4"
          >
            <div className="flex items-start gap-2 text-xs text-secondary">
              <ShieldAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                {t(
                  "Sesi ini memerlukan verifikasi ulang. Kirim kode ke email terverifikasi Anda, lalu masukkan kodenya di bawah."
                )}
              </span>
            </div>
            <button
              type="button"
              disabled={sendingCode}
              onClick={() => void handleSendReauthCode()}
              className="quiet min-h-10 w-full justify-center text-xs font-medium"
            >
              {sendingCode ? t("Mengirim…") : t("Kirim Kode Verifikasi")}
            </button>
            <label className="field" htmlFor="change-pw-nonce">
              <span>{t("Kode verifikasi")}</span>
              <input
                id="change-pw-nonce"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={nonce}
                onChange={(e) => setNonce(e.target.value)}
                placeholder={t("Masukkan kode dari email")}
                className="control tabular-nums"
              />
            </label>
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="cta min-h-12 w-full"
        >
          {submitting ? t("Menyimpan…") : t("Simpan Kata Sandi")}
        </button>
      </form>
    </Modal>
  );
}
