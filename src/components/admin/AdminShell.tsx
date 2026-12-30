"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeft,
  ClipboardList,
  LayoutDashboard,
  Shield,
  Users,
} from "lucide-react";
import { useApp } from "@/components/Providers";

const ADMIN_TABS = [
  { href: "/admin", label: "Ringkasan", icon: LayoutDashboard },
  { href: "/admin/users", label: "Pengguna", icon: Users },
  { href: "/admin/activity", label: "Aktivitas", icon: ClipboardList },
] as const;

export function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { t } = useApp();

  return (
    <div className="mx-auto max-w-5xl space-y-4 sm:space-y-5">
      <div className="flex scroll-mt-24 flex-wrap items-center justify-between gap-2.5 pt-0.5">
        <div className="flex items-center gap-2.5 sm:gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-foreground sm:size-10 sm:rounded-2xl">
            <Shield size={18} aria-hidden="true" />
          </span>
          <h1
            data-testid="admin-page-title"
            className="text-[20px] font-medium tracking-tight sm:text-[24px]"
          >
            {t("Administrasi")}
          </h1>
        </div>

        <Link
          href="/"
          data-testid="admin-back-workspace"
          className="quiet min-h-11 gap-1.5 px-3.5 text-xs font-medium"
        >
          <ArrowLeft size={14} aria-hidden="true" />
          <span>{t("Kembali ke DuitPlus")}</span>
        </Link>
      </div>

      <nav
        aria-label={t("Navigasi admin")}
        className="flex flex-wrap items-center gap-1.5 border-b border-line pb-3 sm:gap-2"
      >
        {ADMIN_TABS.map(({ href, label, icon: Icon }) => {
          const active =
            href === "/admin"
              ? pathname === "/admin"
              : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-xs transition-colors sm:gap-2 sm:px-4 sm:text-sm ${
                active
                  ? "bg-active font-medium text-primary"
                  : "text-secondary hover:bg-muted hover:text-foreground"
              }`}
            >
              <Icon size={15} aria-hidden="true" />
              <span>{t(label)}</span>
            </Link>
          );
        })}
      </nav>

      {children}
    </div>
  );
}
