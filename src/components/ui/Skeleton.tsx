import React from "react";

export function SkeletonCard({ className = "h-24" }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`rounded-card border border-cardBorder/60 bg-muted animate-pulse ${className}`}
    />
  );
}

export function SkeletonList({ rows = 4 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label="Memuat data..." className="space-y-3 p-5">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center justify-between gap-3 py-1.5">
          <div className="w-10 h-10 rounded-full bg-muted animate-pulse shrink-0" />
          <div className="space-y-1.5 flex-1">
            <div className="h-3.5 w-2/5 rounded-full bg-muted animate-pulse" />
            <div className="h-3 w-3/5 rounded-full bg-muted animate-pulse" />
          </div>
          <div className="h-4 w-20 rounded-full bg-muted animate-pulse shrink-0" />
        </div>
      ))}
    </div>
  );
}
