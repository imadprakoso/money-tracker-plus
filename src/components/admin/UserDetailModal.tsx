"use client";

import React, { useEffect, useState } from "react";
import { Mail, ShieldBan, ShieldCheck } from "lucide-react";
import { useApp } from "@/components/Providers";
import { Modal } from "@/components/ui/Modal";
import type { AdminActivityItem, AdminUserSummary } from "@/lib/admin/types";

interface UserDetailModalProps {
  user: AdminUserSummary;
  currentAdminId: string;
  onClose: () => void;
  onUserUpdated: (updated: AdminUserSummary) => void;
}

export function UserDetailModal({
  user: initialUser,
  currentAdminId,
  onClose,
  onUserUpdated,
}: UserDetailModalProps) {
  const { t } = useApp();
  const [user, setUser] = useState<AdminUserSummary>(initialUser);
  const [activity, setActivity] = useState<AdminActivityItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);
  const [confirmSuspend, setConfirmSuspend] = useState(false);
  const [reason, setReason] = useState("");

  useEffect(() => {
    setUser(initialUser);
    let active = true;
    fetch(`/api/admin/users/${encodeURIComponent(initialUser.id)}`, {
      cache: "no-store",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: {
            user?: AdminUserSummary;
            recent_activity?: AdminActivityItem[];
          } | null
        ) => {
          if (!active || !data) return;
          if (data.user) setUser(data.user);
          if (Array.isArray(data.recent_activity)) {
            setActivity(data.recent_activity);
          }
        }
      )
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [initialUser]);

  const isProtected =
    user.id === currentAdminId || user.is_initial_owner || user.role === "admin";

  const handleToggleAi = async () => {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    const nextEnabled = !user.ai_receipt_scan;
    try {
      const res = await fetch(
        `/api/admin/users/${encodeURIComponent(user.id)}/entitlements`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            feature_key: "ai_receipt_scan",
            enabled: nextEnabled,
          }),
        }
      );
      const json = (await res.json().catch(() => ({}))) as {
        user?: AdminUserSummary;
        error?: string;
      };
      if (!res.ok || !json.user) {
        setFeedback({
          kind: "error",
          text: json.error || t("Gagal memperbarui akses fitur."),
        });
        return;
      }
      setUser(json.user);
      onUserUpdated(json.user);
      setFeedback({
        kind: "success",
        text: nextEnabled
          ? t("Akses Pindai Struk AI diaktifkan.")
          : t("Akses Pindai Struk AI dicabut."),
      });
    } catch {
      setFeedback({ kind: "error", text: t("Gagal menghubungi server.") });
    } finally {
      setBusy(false);
    }
  };

  const handleSendReset = async () => {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/admin/users/${encodeURIComponent(user.id)}/reset-password`,
        { method: "POST" }
      );
      const json = (await res.json().catch(() => ({}))) as {
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({
          kind: "error",
          text: json.error || t("Gagal mengirim email reset kata sandi."),
        });
        return;
      }
      setFeedback({
        kind: "success",
        text: json.message || t("Tautan atur ulang kata sandi telah dikirim."),
      });
    } catch {
      setFeedback({ kind: "error", text: t("Gagal menghubungi server.") });
    } finally {
      setBusy(false);
    }
  };

  const handleStatusChange = async (nextStatus: "active" | "suspended") => {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/admin/users/${encodeURIComponent(user.id)}/status`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: nextStatus,
            ...(nextStatus === "suspended" && reason.trim()
              ? { reason: reason.trim() }
              : {}),
          }),
        }
      );
      const json = (await res.json().catch(() => ({}))) as {
        user?: AdminUserSummary;
        error?: string;
      };
      if (!res.ok || !json.user) {
        setFeedback({
          kind: "error",
          text: json.error || t("Gagal memperbarui status akun."),
        });
        return;
      }
      setUser(json.user);
      setConfirmSuspend(false);
      setReason("");
      onUserUpdated(json.user);
      setFeedback({
        kind: "success",
        text:
          nextStatus === "suspended"
            ? t("Akun dinonaktifkan.")
            : t("Akun diaktifkan kembali."),
      });
    } catch {
      setFeedback({ kind: "error", text: t("Gagal menghubungi server.") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={user.display_name}
      drawer
      close={() => !busy && onClose()}
      dismissDisabled={busy}
      maxWidthClass="max-w-lg"
    >
      <div data-testid="admin-user-detail-modal" className="space-y-4">
        {/* Identity & metadata — strictly zero financial data */}
        <div className="divide-y rounded-2xl border border-line bg-muted/35 px-4 text-xs">
          <div className="flex items-center justify-between gap-2 py-2.5">
            <span className="text-secondary">{t("Email")}</span>
            <span className="truncate font-medium text-foreground">
              {user.email}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 py-2.5">
            <span className="text-secondary">{t("Peran")}</span>
            <span className="rounded-full border border-line bg-card px-2 py-0.5 font-medium capitalize text-foreground">
              {user.role}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 py-2.5">
            <span className="text-secondary">{t("Status")}</span>
            <span
              data-testid="detail-user-status"
              className={`rounded-full px-2 py-0.5 font-medium ${
                user.status === "suspended"
                  ? "bg-[var(--expense)]/15 text-[var(--expense-text)]"
                  : "bg-[var(--income)]/15 text-[var(--income-text)]"
              }`}
            >
              {user.status === "suspended" ? t("Dinonaktifkan") : t("Aktif")}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 py-2.5">
            <span className="text-secondary">{t("Verifikasi email")}</span>
            <span className="font-medium text-foreground">
              {user.email_verified ? t("Terverifikasi") : t("Belum")}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 py-2.5">
            <span className="text-secondary">{t("Terdaftar")}</span>
            <span className="tabular-nums text-foreground">
              {user.created_at.slice(0, 10)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 py-2.5">
            <span className="text-secondary">{t("Masuk terakhir")}</span>
            <span className="tabular-nums text-foreground">
              {user.last_sign_in_at
                ? user.last_sign_in_at.slice(0, 16).replace("T", " ")
                : t("Belum pernah")}
            </span>
          </div>
        </div>

        {feedback && (
          <p
            role={feedback.kind === "error" ? "alert" : "status"}
            className={`rounded-xl border px-3 py-2 text-xs ${
              feedback.kind === "error"
                ? "border-[var(--expense)]/30 bg-[var(--expense)]/10 text-[var(--expense-text)]"
                : "border-[var(--income)]/30 bg-[var(--income)]/10 text-[var(--income-text)]"
            }`}
          >
            {feedback.text}
          </p>
        )}

        {/* Feature Entitlement Control */}
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-card px-4 py-3.5">
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground">
              {t("Pindai Struk AI")}
            </p>
            <p className="text-xs text-secondary">
              {t(
                "Tidak membagikan kunci API Anda. Pengguna mengatur konfigurasi sendiri."
              )}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={user.ai_receipt_scan}
            disabled={busy}
            data-testid="detail-ai-toggle"
            onClick={() => void handleToggleAi()}
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border border-line transition-colors ${
              user.ai_receipt_scan ? "bg-primary" : "bg-muted"
            }`}
          >
            <span
              className={`inline-block size-5 transform rounded-full bg-card shadow-sm transition-transform ${
                user.ai_receipt_scan ? "translate-x-6" : "translate-x-1"
              }`}
            />
          </button>
        </div>

        {/* Recovery & Status Controls */}
        <div className="space-y-2.5">
          <button
            type="button"
            disabled={busy}
            data-testid="detail-reset-password-btn"
            onClick={() => void handleSendReset()}
            className="quiet min-h-11 w-full justify-center gap-2 text-xs font-medium"
          >
            <Mail size={15} aria-hidden="true" />
            <span>{t("Kirim Email Reset Kata Sandi")}</span>
          </button>

          {isProtected ? (
            <p className="rounded-xl border border-line bg-muted/35 px-3 py-2 text-center text-[11px] text-secondary">
              {t("Akun administrator dilindungi dari penonaktifan.")}
            </p>
          ) : user.status === "suspended" ? (
            <button
              type="button"
              disabled={busy}
              data-testid="detail-reactivate-btn"
              onClick={() => void handleStatusChange("active")}
              className="cta min-h-11 w-full justify-center gap-2 text-xs font-medium"
            >
              <ShieldCheck size={15} aria-hidden="true" />
              <span>{t("Aktifkan Kembali Akun")}</span>
            </button>
          ) : confirmSuspend ? (
            <div
              data-testid="detail-suspend-confirm"
              className="space-y-2.5 rounded-2xl border border-[var(--expense)]/30 bg-[var(--expense)]/5 p-3.5 text-xs"
            >
              <p className="font-medium text-foreground">
                {t(
                  "Nonaktifkan akun ini? Sesi aktif dan token API akan diblokir; data keuangan tetap utuh."
                )}
              </p>
              <input
                type="text"
                maxLength={240}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t("Alasan (opsional)")}
                className="control"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setConfirmSuspend(false);
                    setReason("");
                  }}
                  className="quiet min-h-9 px-3 text-xs"
                >
                  {t("Batal")}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  data-testid="detail-suspend-confirm-btn"
                  onClick={() => void handleStatusChange("suspended")}
                  className="quiet min-h-9 px-3 text-xs font-medium text-[var(--expense-text)]"
                >
                  {t("Ya, Nonaktifkan")}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={busy}
              data-testid="detail-suspend-btn"
              onClick={() => setConfirmSuspend(true)}
              className="quiet min-h-11 w-full justify-center gap-2 text-xs font-medium text-[var(--expense-text)]"
            >
              <ShieldBan size={15} aria-hidden="true" />
              <span>{t("Nonaktifkan Akun")}</span>
            </button>
          )}
        </div>

        {/* Target admin activity (non-financial) */}
        {activity.length > 0 && (
          <div className="space-y-1.5 border-t border-line pt-3">
            <p className="text-xs font-medium text-secondary">
              {t("Aktivitas Admin Terbaru")}
            </p>
            <div className="divide-y text-xs">
              {activity.slice(0, 5).map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 py-2"
                >
                  <span className="truncate font-medium text-foreground">
                    {item.action}
                  </span>
                  <span className="shrink-0 tabular-nums text-secondary">
                    {item.created_at.slice(0, 16).replace("T", " ")}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
