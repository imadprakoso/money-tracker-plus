"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "primary" | "danger";
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: (reason?: string) => void | Promise<void>;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Konfirmasi",
  cancelLabel = "Batal",
  variant = "danger",
  requireReason = false,
  reasonLabel = "Alasan",
  reasonPlaceholder = "Tuliskan alasan...",
  busy = false,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  const titleId = useId();
  const descId = useId();
  const reasonId = useId();
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);
  const onCancelRef = useRef(onCancel);
  const busyRef = useRef(busy);
  onCancelRef.current = onCancel;
  busyRef.current = busy;

  useEffect(() => {
    if (!open) {
      setReason("");
      setReasonError(null);
      return;
    }
    const prevFocused = document.activeElement as HTMLElement | null;
    const focusTimer = window.setTimeout(() => {
      if (requireReason && inputRef.current) {
        inputRef.current.focus();
      } else {
        cancelBtnRef.current?.focus();
      }
    }, 10);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busyRef.current) {
        e.preventDefault();
        onCancelRef.current();
        return;
      }
      if (e.key === "Tab" && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", handleKeyDown);
      prevFocused?.focus?.();
    };
  }, [open, requireReason]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (requireReason && !reason.trim()) {
      setReasonError("Alasan wajib diisi sebelum melanjutkan.");
      inputRef.current?.focus();
      return;
    }
    setReasonError(null);
    await onConfirm(requireReason ? reason.trim() : undefined);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-[1px]"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border border-cardBorder bg-card p-5 pb-safe sm:pb-5 shadow-lg space-y-4"
      >
        <div className="flex items-start gap-3">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
              variant === "danger"
                ? "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300"
                : "bg-primary/10 text-primary"
            }`}
          >
            <AlertTriangle className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-1">
            <h2 id={titleId} className="text-base font-bold text-foreground">
              {title}
            </h2>
            <p id={descId} className="text-xs sm:text-sm text-mutedForeground leading-relaxed">
              {description}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {requireReason && (
            <div className="space-y-1">
              <label htmlFor={reasonId} className="block text-xs font-semibold text-foreground">
                {reasonLabel}
              </label>
              <input
                ref={inputRef}
                id={reasonId}
                type="text"
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  if (reasonError) setReasonError(null);
                }}
                placeholder={reasonPlaceholder}
                disabled={busy}
                className="w-full px-3 py-2.5 rounded-xl border border-cardBorder bg-background text-sm touch-target"
              />
              {reasonError && (
                <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                  {reasonError}
                </p>
              )}
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
            <button
              ref={cancelBtnRef}
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-cardBorder text-sm font-medium hover:bg-muted touch-target disabled:opacity-50"
            >
              {cancelLabel}
            </button>
            <button
              type="submit"
              disabled={busy}
              className={`w-full sm:w-auto px-4 py-2.5 rounded-xl text-sm font-semibold touch-target disabled:opacity-50 ${
                variant === "danger"
                  ? "bg-red-600 text-white hover:bg-red-700"
                  : "bg-primary text-primaryForeground"
              }`}
            >
              {busy ? "Memproses..." : confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
