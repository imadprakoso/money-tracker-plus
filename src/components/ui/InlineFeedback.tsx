import React from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from "lucide-react";

type FeedbackVariant = "success" | "error" | "warning" | "info";

const STYLES: Record<FeedbackVariant, string> = {
  success:
    "border-emerald-300 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-200",
  error:
    "border-red-300 bg-red-50 text-red-900 dark:bg-red-950/40 dark:border-red-800 dark:text-red-200",
  warning:
    "border-amber-300 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-200",
  info:
    "border-cardBorder bg-muted text-foreground",
};

interface InlineFeedbackProps {
  variant: FeedbackVariant;
  message: string;
  onDismiss?: () => void;
}

export function InlineFeedback({ variant, message, onDismiss }: InlineFeedbackProps) {
  const isAlert = variant === "error" || variant === "warning";
  const Icon =
    variant === "error"
      ? AlertCircle
      : variant === "warning"
        ? AlertTriangle
        : variant === "success"
          ? CheckCircle2
          : Info;

  return (
    <div
      role={isAlert ? "alert" : "status"}
      aria-live={isAlert ? "assertive" : "polite"}
      className={`px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm flex items-center justify-between gap-2 ${STYLES[variant]}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span className="break-words">{message}</span>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Tutup pesan"
          className="inline-flex items-center justify-center rounded-lg p-1.5 hover:bg-black/5 dark:hover:bg-white/10 touch-target shrink-0"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
