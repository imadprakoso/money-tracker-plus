import React from "react";
import Link from "next/link";

interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  actionHref?: string;
  onAction?: () => void;
}

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  actionHref,
  onAction,
}: EmptyStateProps) {
  return (
    <div className="py-8 px-4 text-center flex flex-col items-center justify-center space-y-2.5">
      {icon && (
        <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center text-mutedForeground">
          {icon}
        </div>
      )}
      <div className="space-y-1 max-w-sm">
        <div className="text-sm font-semibold text-foreground">{title}</div>
        <p className="text-xs text-mutedForeground">{description}</p>
      </div>
      {actionLabel && actionHref && (
        <Link
          href={actionHref}
          className="inline-flex items-center justify-center px-4 py-2 rounded-xl bg-primary text-primaryForeground text-xs font-semibold touch-target mt-1"
        >
          {actionLabel}
        </Link>
      )}
      {actionLabel && onAction && !actionHref && (
        <button
          type="button"
          onClick={onAction}
          className="inline-flex items-center justify-center px-4 py-2 rounded-xl border border-cardBorder bg-card hover:bg-muted text-xs font-semibold touch-target mt-1"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
