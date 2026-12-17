"use client";

import React, { type ReactNode } from "react";
import { useApp } from "@/components/Providers";

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  const { t } = useApp();
  return (
    <header className="mb-6 flex min-h-11 flex-wrap items-center gap-3 sm:mb-8">
      <div className="mr-auto min-w-0">
        <h1 className="text-[23px] font-medium tracking-tight max-[359px]:text-xl sm:text-[28px]">
          {t(title)}
        </h1>
        {subtitle && (
          <p className="mt-1 text-sm text-secondary">{t(subtitle)}</p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      )}
    </header>
  );
}
