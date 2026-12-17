"use client";

import React from "react";
import { Eye, EyeOff } from "lucide-react";
import { useApp } from "@/components/Providers";
import type { CurrencyCode } from "@/domain/types";

export function VisibilityButton() {
  const { hidden, toggleHidden, t } = useApp();
  const Icon = hidden ? EyeOff : Eye;
  return (
    <button
      type="button"
      aria-label={t(hidden ? "Tampilkan saldo" : "Sembunyikan saldo")}
      aria-pressed={hidden}
      className="touch-visibility grid size-8 place-items-center rounded-full text-secondary hover:bg-muted"
      onClick={toggleHidden}
    >
      <Icon size={18} aria-hidden="true" />
    </button>
  );
}

export function PrivateMoney({
  minor,
  currency,
  signed = false,
  compact = false,
  className = "",
  showSignPrefix = false,
}: {
  minor: number;
  currency?: CurrencyCode | string;
  signed?: boolean;
  compact?: boolean;
  className?: string;
  showSignPrefix?: boolean;
}) {
  const { hidden, formatMoney } = useApp();
  if (hidden) {
    return (
      <span className={`amount ${className}`} aria-label="Disembunyikan">
        ••••••
      </span>
    );
  }
  const text = formatMoney(minor, {
    signed: signed || showSignPrefix,
    compact,
    currency,
  });
  return (
    <span className={`amount ${className}`} title={text}>
      {text}
    </span>
  );
}
