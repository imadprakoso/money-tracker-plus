import React from "react";
import {
  Archive,
  Ban,
  CheckCircle2,
  Clock,
  Info,
  RotateCcw,
} from "lucide-react";

export type StatusTone =
  | "draft"
  | "posted"
  | "voided"
  | "reversal"
  | "expected"
  | "active"
  | "completed"
  | "cancelled"
  | "archived";

const TONE_CLASSES: Record<StatusTone, string> = {
  draft:
    "bg-amber-100 text-amber-900 border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800",
  posted:
    "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-800",
  voided:
    "bg-red-50 text-red-800 border-red-200 dark:bg-red-950/50 dark:text-red-200 dark:border-red-800",
  reversal:
    "bg-muted text-foreground border-cardBorder",
  expected:
    "bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/50 dark:text-sky-200 dark:border-sky-800",
  active:
    "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-800",
  completed:
    "bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-700",
  cancelled:
    "bg-red-50 text-red-800 border-red-200 dark:bg-red-950/50 dark:text-red-200 dark:border-red-800",
  archived: "bg-muted text-mutedForeground border-cardBorder",
};

function renderToneIcon(tone: StatusTone) {
  switch (tone) {
    case "draft":
      return <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />;
    case "posted":
    case "active":
    case "completed":
      return <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />;
    case "voided":
    case "cancelled":
      return <Ban className="w-3 h-3 shrink-0" aria-hidden="true" />;
    case "reversal":
      return <RotateCcw className="w-3 h-3 shrink-0" aria-hidden="true" />;
    case "archived":
      return <Archive className="w-3 h-3 shrink-0" aria-hidden="true" />;
    default:
      return <Info className="w-3 h-3 shrink-0" aria-hidden="true" />;
  }
}

interface StatusBadgeProps {
  tone: StatusTone;
  label: string;
}

export function StatusBadge({ tone, label }: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-semibold whitespace-nowrap ${TONE_CLASSES[tone]}`}
    >
      {renderToneIcon(tone)}
      <span>{label}</span>
    </span>
  );
}
