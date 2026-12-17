"use client";

import React, { useEffect, useRef, type ReactNode } from "react";
import { Info } from "lucide-react";

export function ReportKpiCard({
  label,
  value,
  tone = "",
  comparison,
  note,
  info,
}: {
  label: string;
  value: ReactNode;
  tone?: string;
  comparison?: ReactNode;
  note?: ReactNode;
  info?: {
    id: string;
    ariaLabel: string;
    text: string;
    expanded: boolean;
    onToggle: () => void;
    onClose: () => void;
  };
}) {
  const cardRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!info?.expanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") info.onClose();
    };
    const onPointerDown = (e: PointerEvent) => {
      if (cardRef.current && !cardRef.current.contains(e.target as Node)) {
        info.onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [info]);

  return (
    <article
      ref={cardRef}
      className="panel report-kpi-card min-w-0 space-y-2 p-4 last:col-span-2 xl:last:col-span-1"
    >
      <div className="report-kpi-label text-sm text-secondary">
        <span className="truncate">{label}</span>
        {info && (
          <button
            type="button"
            className="round report-kpi-info"
            aria-label={info.ariaLabel}
            aria-expanded={info.expanded}
            aria-controls={info.id}
            aria-describedby={info.expanded ? info.id : undefined}
            onClick={info.onToggle}
          >
            <Info size={15} aria-hidden="true" />
          </button>
        )}
      </div>

      <p
        className={`report-kpi-value break-words text-lg font-medium tracking-tight ${tone}`}
      >
        {value}
      </p>

      {comparison}
      {note}

      {info?.expanded && (
        <p
          id={info.id}
          role="tooltip"
          className="report-kpi-tooltip text-xs leading-5 text-secondary"
        >
          {info.text}
        </p>
      )}
    </article>
  );
}
