"use client";

import React from "react";
import {
  ArrowLeftRight,
  Ban,
  CheckCircle2,
  FileClock,
  Pencil,
  RotateCcw,
} from "lucide-react";
import { useApp } from "@/components/Providers";

const STATUS_CONFIG = {
  posted: { label: "Tercatat", icon: CheckCircle2, tone: "text-secondary" },
  draft: { label: "Draf", icon: FileClock, tone: "text-[var(--warning)]" },
  voided: { label: "Dibatalkan", icon: Ban, tone: "text-expense" },
  reversal: { label: "Pembalik", icon: RotateCcw, tone: "text-secondary" },
  transfer: { label: "Transfer", icon: ArrowLeftRight, tone: "text-secondary" },
  edited: { label: "Diedit", icon: Pencil, tone: "text-secondary" },
} as const;

export type TransactionStatusVisual = keyof typeof STATUS_CONFIG;

export function StatusChip({ status }: { status: TransactionStatusVisual }) {
  const { t } = useApp();
  const { label, icon: Icon, tone } = STATUS_CONFIG[status];
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1.5 rounded-full border bg-muted px-2.5 py-1 text-xs font-medium ${tone}`}
      style={{ borderColor: "color-mix(in srgb, var(--card-border) 60%, transparent)" }}
    >
      <Icon size={14} aria-hidden="true" />
      <span className="truncate">{t(label)}</span>
    </span>
  );
}
