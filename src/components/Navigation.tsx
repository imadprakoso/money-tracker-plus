"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Camera,
  ChartNoAxesCombined,
  ChevronRight,
  CirclePlus,
  FileUp,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Settings,
  Sun,
  WalletCards,
} from "lucide-react";
import { useApp, useTheme } from "@/components/Providers";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Modal } from "@/components/ui/Modal";
import { VisibilityButton } from "@/components/ui/VisibilityButton";

const PRIMARY_NAV = [
  { href: "/", label: "Ringkas", icon: LayoutDashboard },
  { href: "/add", label: "Catat", icon: CirclePlus },
  { href: "/add?tab=receipt", label: "Struk", icon: Camera },
  { href: "/transactions", label: "Riwayat", icon: History },
  { href: "/reports", label: "Laporan", icon: ChartNoAxesCombined },
  { href: "/accounts", label: "Akun", icon: WalletCards },
];

const SECONDARY_NAV = [
  { href: "/import", label: "Impor CSV", icon: FileUp },
  { href: "/settings", label: "Pengaturan", icon: Settings },
];

const MOBILE_TABS = [
  { href: "/", label: "Ringkas", icon: LayoutDashboard },
  { href: "/add", label: "Catat", icon: CirclePlus },
  { href: "/transactions", label: "Riwayat", icon: History },
  { href: "/accounts", label: "Akun", icon: WalletCards },
];

export function BrandMark({ className = "" }: { className?: string }) {
  const { t } = useApp();
  return (
    <span
      role="img"
      aria-label={t("Money Tracker+")}
      className={`brand-mark grid size-10 place-items-center rounded-[14px] ${className}`}
    >
      <WalletCards size={21} aria-hidden="true" />
    </span>
  );
}

export function ThemeSwitch() {
  const { theme, setTheme } = useTheme();
  const { t } = useApp();
  return (
    <div className="segment" aria-label={t("Tema")} role="group">
      <button
        type="button"
        className="option"
        aria-pressed={theme !== "dark"}
        onClick={() => setTheme("light")}
      >
        <Sun size={18} aria-hidden="true" />
        <span>{t("Terang")}</span>
      </button>
      <button
        type="button"
        className="option"
        aria-pressed={theme === "dark"}
        onClick={() => setTheme("dark")}
      >
        <Moon size={18} aria-hidden="true" />
        <span>{t("Gelap")}</span>
      </button>
    </div>
  );
}

export function CompactThemeSwitch() {
  const { theme, toggleTheme } = useTheme();
  const { t } = useApp();
  const Icon = theme === "dark" ? Sun : Moon;
  return (
    <button
      type="button"
      className="round bg-muted text-foreground"
      onClick={toggleTheme}
      aria-label={t(theme === "dark" ? "Gunakan tema terang" : "Gunakan tema gelap")}
      title={t(theme === "dark" ? "Tema terang" : "Tema gelap")}
    >
      <Icon size={19} aria-hidden="true" />
    </button>
  );
}

export function Navigation() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { session, currency, clearSession, t, hidden } = useApp();

  const [moreOpen, setMoreOpen] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const tabParam = searchParams.get("tab");
  const current =
    pathname === "/add" && tabParam === "receipt" ? "/add?tab=receipt" : pathname;

  const isMoreRouteActive = ["/reports", "/import", "/settings"].includes(pathname) ||
    (pathname === "/add" && tabParam === "receipt");

  async function performLogout() {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      clearSession();
      setLoggingOut(false);
      setLogoutOpen(false);
      setMoreOpen(false);
      router.replace("/login");
    }
  }

  return (
    <>
      <aside
        className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col overflow-y-auto bg-card px-5 py-7 lg:flex"
        style={{ boxShadow: "8px 0 35px rgba(33, 33, 33, .045)" }}
      >
        <Link
          href="/"
          title={t("Money Tracker+")}
          aria-label={t("Money Tracker+ — Ringkasan")}
          className="pressable mb-10 flex w-fit items-center gap-3 pl-1"
        >
          <BrandMark />
          <span className="text-base font-semibold tracking-tight text-foreground">
            Money Tracker+
          </span>
        </Link>

        <nav aria-label={t("Menu utama")} className="space-y-1.5">
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            const active = current === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`pressable flex h-[48px] items-center gap-3.5 rounded-full px-5 ${
                  active
                    ? "bg-active font-medium text-primary"
                    : "text-secondary hover:bg-muted"
                }`}
              >
                <Icon size={21} aria-hidden="true" />
                <span>{t(item.label)}</span>
              </Link>
            );
          })}
        </nav>

        <nav
          aria-label={t("Menu lainnya")}
          className="mt-6 space-y-1.5 border-t pt-5"
          style={{ borderColor: "color-mix(in srgb, var(--card-border) 50%, transparent)" }}
        >
          {SECONDARY_NAV.map((item) => {
            const Icon = item.icon;
            const active = current === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`pressable flex h-[48px] items-center gap-3.5 rounded-full px-5 ${
                  active
                    ? "bg-active font-medium text-primary"
                    : "text-secondary hover:bg-muted"
                }`}
              >
                <Icon size={21} aria-hidden="true" />
                <span>{t(item.label)}</span>
              </Link>
            );
          })}
        </nav>

        <footer className="mt-auto pt-8 text-xs leading-5 text-secondary">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate font-medium text-foreground">
                {session?.user?.email ?? "Ledger"}
              </p>
              <p className="truncate">
                {currency} · Asia/Jakarta
              </p>
            </div>
            <button
              type="button"
              aria-label={t("Keluar")}
              title={t("Keluar")}
              className="round"
              onClick={() => setLogoutOpen(true)}
            >
              <LogOut size={18} aria-hidden="true" />
            </button>
          </div>
        </footer>
      </aside>

      <nav
        aria-label={t("Navigasi ponsel")}
        className="fixed inset-x-0 bottom-0 z-30 flex bg-card pb-[env(safe-area-inset-bottom)] lg:hidden"
        style={{ boxShadow: "0 -10px 32px rgba(33, 33, 33, .08)" }}
      >
        <div className="mx-auto flex h-[72px] w-full max-w-xl">
          {MOBILE_TABS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/add"
                ? pathname === "/add" && tabParam !== "receipt"
                : current === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`pressable flex flex-1 flex-col items-center justify-center gap-1 text-[12px] ${
                  active ? "font-medium text-primary" : "text-secondary"
                }`}
              >
                <Icon size={21} aria-hidden="true" />
                <span>{t(item.label)}</span>
              </Link>
            );
          })}
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={moreOpen}
            className={`pressable flex flex-1 flex-col items-center justify-center gap-1 text-[12px] ${
              isMoreRouteActive ? "font-medium text-primary" : "text-secondary"
            }`}
            onClick={() => setMoreOpen(true)}
          >
            <Menu size={21} aria-hidden="true" />
            <span>{t("Lainnya")}</span>
          </button>
        </div>
      </nav>

      {moreOpen && (
        <Modal
          drawer
          title={t("Menu tambahan")}
          close={() => setMoreOpen(false)}
        >
          <div className="space-y-5">
            <nav aria-label={t("Menu lainnya")} className="divide-y">
              {[
                { href: "/add?tab=receipt", text: "Struk", icon: Camera },
                { href: "/reports", text: "Laporan", icon: ChartNoAxesCombined },
                { href: "/import", text: "Impor CSV", icon: FileUp },
                { href: "/settings", text: "Pengaturan", icon: Settings },
              ].map(({ href, text, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setMoreOpen(false)}
                  className="flex min-h-12 items-center gap-3 py-3 hover:text-primary"
                >
                  <Icon size={19} aria-hidden="true" />
                  <span>{t(text)}</span>
                  <ChevronRight
                    size={18}
                    className="ml-auto text-secondary"
                    aria-hidden="true"
                  />
                </Link>
              ))}
            </nav>

            <div className="space-y-3 border-t pt-4">
              <ThemeSwitch />
              <div className="flex items-center justify-between py-1 text-sm">
                <span>
                  {t(hidden ? "Nominal disembunyikan" : "Nominal ditampilkan")}
                </span>
                <VisibilityButton />
              </div>
            </div>

            <button
              type="button"
              className="flex min-h-12 w-full items-center gap-3 border-t pt-4 text-left text-expense"
              onClick={() => {
                setMoreOpen(false);
                setLogoutOpen(true);
              }}
            >
              <LogOut size={19} aria-hidden="true" />
              <span>{t("Keluar")}</span>
            </button>
          </div>
        </Modal>
      )}

      {logoutOpen && (
        <ConfirmDialog
          title="Keluar dari akun?"
          message="Anda dapat masuk kembali kapan saja dengan akun Anda."
          confirmLabel="Keluar"
          destructive
          busy={loggingOut}
          onConfirm={performLogout}
          onCancel={() => setLogoutOpen(false)}
        />
      )}
    </>
  );
}
