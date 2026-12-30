"use client";

import React from "react";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { useApp } from "@/components/Providers";

export function AdminAccessDenied() {
  const { t } = useApp();
  return (
    <div
      data-testid="admin-access-denied"
      className="mx-auto flex max-w-md flex-col items-center gap-4 py-14 text-center"
    >
      <span className="grid size-14 place-items-center rounded-2xl bg-muted text-[var(--expense-text)]">
        <ShieldAlert size={26} aria-hidden="true" />
      </span>
      <div className="space-y-1.5">
        <h1 className="text-xl font-medium tracking-tight text-foreground">
          {t("Akses ditolak")}
        </h1>
        <p className="text-sm text-secondary">
          {t("Halaman ini hanya tersedia untuk administrator yang berwenang.")}
        </p>
      </div>
      <Link href="/" className="cta min-h-11 px-5 text-sm">
        {t("Kembali ke DuitPlus")}
      </Link>
    </div>
  );
}
