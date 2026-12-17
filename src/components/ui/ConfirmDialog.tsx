"use client";

import React from "react";
import { useApp } from "@/components/Providers";
import { Modal } from "./Modal";

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  cancelLabel = "Batal",
  destructive = false,
  busy = false,
  onConfirm,
  onCancel,
  children,
}: {
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: React.ReactNode;
}) {
  const { t } = useApp();
  return (
    <Modal title={title} close={onCancel}>
      <div className="space-y-4">
        {message && (
          <p className="text-sm leading-6 text-secondary">{t(message)}</p>
        )}
        {children}
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            className="quiet"
            disabled={busy}
            onClick={onCancel}
          >
            {t(cancelLabel)}
          </button>
          <button
            type="button"
            className={destructive ? "cta bg-expense text-white" : "cta"}
            disabled={busy}
            onClick={onConfirm}
          >
            {t(confirmLabel)}
          </button>
        </div>
      </div>
    </Modal>
  );
}
