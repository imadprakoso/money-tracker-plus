"use client";

import React, { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { useApp } from "@/components/Providers";

export function Modal({
  title,
  close,
  children,
  drawer = false,
  maxWidthClass = "max-w-md",
  dismissDisabled = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  drawer?: boolean;
  maxWidthClass?: string;
  dismissDisabled?: boolean;
}) {
  const { t } = useApp();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const previous =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!el.open) {
      el.showModal();
    }
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      if (el.open) el.close();
      if (previous?.isConnected) {
        previous.focus({ preventScroll: true });
      }
    };
  }, []);

  function dismiss() {
    if (closing || dismissDisabled) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      close();
      return;
    }
    setClosing(true);
    timeoutRef.current = setTimeout(close, 160);
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
      onClick={(e) => {
        if (e.target === ref.current) dismiss();
      }}
      className={`${drawer ? "sheet " : ""}panel m-auto max-h-[90dvh] w-[calc(100%-32px)] overflow-y-auto ${maxWidthClass} ${
        closing ? "modal-exit" : ""
      }`}
    >
      <div className="p-6">
        <div className="mb-5 flex items-center justify-between gap-2">
          <h2 id={titleId} className="text-lg font-medium">
            {t(title)}
          </h2>
          <button
            type="button"
            aria-label={t("Tutup")}
            disabled={dismissDisabled}
            className="round"
            onClick={dismiss}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
