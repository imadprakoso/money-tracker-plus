"use client";

import React from "react";
import { useApp } from "@/components/Providers";

export function Skeleton({ className = "h-4 w-full rounded-full" }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden="true" />;
}

export function DashboardSkeleton() {
  const { t } = useApp();
  return (
    <div aria-busy="true" aria-label={t("Memuat ringkasan")} role="status" className="space-y-6">
      <div className="grid gap-4 md:grid-cols-[1.15fr_1.4fr] xl:grid-cols-[1.05fr_1.45fr] xl:gap-5">
        <div className="skeleton h-[218px] rounded-card" />
        <div className="flex min-w-0 gap-4 overflow-hidden xl:gap-5">
          <div className="skeleton min-h-[188px] w-[77%] shrink-0 rounded-card sm:w-[calc(50%-8px)] xl:w-[calc(50%-10px)]" />
          <div className="skeleton min-h-[188px] w-[77%] shrink-0 rounded-card sm:w-[calc(50%-8px)] xl:w-[calc(50%-10px)]" />
        </div>
      </div>
      <section className="panel space-y-4 p-5 sm:p-7">
        <div className="skeleton h-6 w-44 rounded-full" />
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex items-center gap-3">
            <div className="skeleton size-11 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="skeleton h-4 w-2/3 rounded-full" />
              <div className="skeleton h-3 w-1/3 rounded-full" />
            </div>
            <div className="skeleton h-4 w-20 shrink-0 rounded-full" />
          </div>
        ))}
      </section>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="skeleton h-48 rounded-card" />
        <div className="skeleton h-48 rounded-card" />
      </div>
    </div>
  );
}
