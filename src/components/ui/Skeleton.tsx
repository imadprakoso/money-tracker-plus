import React from "react";

export function SkeletonCard({ className = "h-24" }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`rounded-xl border border-cardBorder bg-card animate-pulse ${className}`}
    />
  );
}

export function SkeletonList({ rows = 4 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label="Memuat data..." className="space-y-2.5 p-4">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center justify-between gap-3 py-1">
          <div className="space-y-1.5 flex-1">
            <div className="h-3.5 w-2/5 rounded bg-muted animate-pulse" />
            <div className="h-3 w-3/5 rounded bg-muted animate-pulse" />
          </div>
          <div className="h-4 w-20 rounded bg-muted animate-pulse shrink-0" />
        </div>
      ))}
    </div>
  );
}
