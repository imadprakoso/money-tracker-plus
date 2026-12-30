"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Camera,
  ChartNoAxesCombined,
  CirclePlus,
  FileUp,
  History,
  LayoutDashboard,
  Lock,
  LogOut,
  Moon,
  PencilLine,
  Plus,
  Settings,
  Shield,
  Sun,
  WalletCards,
  X,
} from "lucide-react";
import { useApp, useTheme } from "@/components/Providers";
import { LogoutPendingDialog } from "@/components/offline/LogoutPendingDialog";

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

const MOBILE_SIDE_TABS_LEFT = [
  { href: "/", label: "Ringkas", icon: LayoutDashboard },
  { href: "/transactions", label: "Riwayat", icon: History },
];

const MOBILE_SIDE_TABS_RIGHT = [
  { href: "/reports", label: "Laporan", icon: ChartNoAxesCombined },
  { href: "/accounts", label: "Akun", icon: WalletCards },
];

export function BrandMark({ className = "" }: { className?: string }) {
  return (
    <span
      role="img"
      aria-label="DuitPlus"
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
  const { session, sessionLoading, currency, clearSession, t } = useApp();
  const receiptLocked =
    !sessionLoading && !session?.entitlements?.ai_receipt_scan;

  const [logoutOpen, setLogoutOpen] = useState(false);
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [addSheetClosing, setAddSheetClosing] = useState(false);
  const addSheetRef = useRef<HTMLDialogElement>(null);
  const catatTriggerRef = useRef<HTMLButtonElement>(null);
  const manualOptionRef = useRef<HTMLButtonElement>(null);
  const sheetTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const restoreFocusOnCloseRef = useRef(true);

  const tabParam = searchParams.get("tab");
  const current =
    pathname === "/add" && tabParam === "receipt" ? "/add?tab=receipt" : pathname;

  const dismissAddSheet = useCallback((restoreFocus = true) => {
    if (addSheetClosing) return;
    restoreFocusOnCloseRef.current = restoreFocus;
    const finish = () => {
      if (addSheetRef.current?.open) {
        addSheetRef.current.close();
      }
      setAddSheetOpen(false);
      setAddSheetClosing(false);
      if (restoreFocus && catatTriggerRef.current?.isConnected) {
        catatTriggerRef.current.focus({ preventScroll: true });
      }
    };
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      finish();
      return;
    }
    setAddSheetClosing(true);
    sheetTimerRef.current = setTimeout(finish, 160);
  }, [addSheetClosing]);

  useEffect(() => {
    const el = addSheetRef.current;
    const triggerEl = catatTriggerRef.current;
    if (!addSheetOpen || !el) return;
    restoreFocusOnCloseRef.current = true;
    if (!el.open) {
      el.showModal();
    }
    manualOptionRef.current?.focus({ preventScroll: true });
    return () => {
      if (sheetTimerRef.current) clearTimeout(sheetTimerRef.current);
      if (el.open) el.close();
      if (restoreFocusOnCloseRef.current && triggerEl?.isConnected) {
        triggerEl.focus({ preventScroll: true });
      }
    };
  }, [addSheetOpen]);

  function navigateFromSheet(href: string) {
    restoreFocusOnCloseRef.current = false;
    if (sheetTimerRef.current) clearTimeout(sheetTimerRef.current);
    if (addSheetRef.current?.open) {
      addSheetRef.current.close();
    }
    setAddSheetClosing(false);
    setAddSheetOpen(false);
    router.push(href);
  }

  async function performLogout() {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      clearSession();
      setLogoutOpen(false);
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
          title="DuitPlus"
          aria-label={t("DuitPlus — Ringkasan")}
          className="pressable mb-10 flex w-fit items-center gap-3 pl-1"
        >
          <BrandMark />
          <span className="text-base font-semibold tracking-tight text-foreground">
            DuitPlus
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
                {item.href === "/add?tab=receipt" && receiptLocked && (
                  <Lock
                    size={14}
                    className="ml-auto shrink-0 text-secondary"
                    aria-hidden="true"
                  />
                )}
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
          {!sessionLoading && session?.role === "admin" && (
            <Link
              href="/admin"
              data-testid="desktop-nav-admin"
              aria-current={pathname.startsWith("/admin") ? "page" : undefined}
              className={`pressable flex h-[48px] items-center gap-3.5 rounded-full px-5 ${
                pathname.startsWith("/admin")
                  ? "bg-active font-medium text-primary"
                  : "text-secondary hover:bg-muted"
              }`}
            >
              <Shield size={21} aria-hidden="true" />
              <span>{t("Admin")}</span>
            </Link>
          )}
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
        <div className="mx-auto grid h-[72px] w-full max-w-xl grid-cols-5 items-center">
          {MOBILE_SIDE_TABS_LEFT.map((item) => {
            const Icon = item.icon;
            const active = current === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`pressable flex min-h-11 min-w-11 flex-col items-center justify-center gap-1 text-[12px] ${
                  active ? "font-medium text-primary" : "text-secondary"
                }`}
              >
                <Icon size={21} aria-hidden="true" />
                <span>{t(item.label)}</span>
              </Link>
            );
          })}

          <div className="flex items-center justify-center">
            <button
              ref={catatTriggerRef}
              type="button"
              aria-haspopup="dialog"
              aria-expanded={addSheetOpen}
              aria-controls="mobile-catat-sheet"
              aria-label={t("Catat")}
              onClick={() => {
                setAddSheetClosing(false);
                setAddSheetOpen(true);
              }}
              className={`pressable flex min-h-11 min-w-11 flex-col items-center justify-center gap-0.5 px-2 text-[12px] ${
                pathname === "/add" || addSheetOpen
                  ? "font-medium text-primary"
                  : "text-foreground"
              }`}
            >
              <span className="grid size-11 place-items-center rounded-full bg-primary text-onprimary shadow-sm">
                <Plus size={22} aria-hidden="true" />
              </span>
              <span className="leading-none">{t("Catat")}</span>
            </button>
          </div>

          {MOBILE_SIDE_TABS_RIGHT.map((item) => {
            const Icon = item.icon;
            const active = current === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`pressable flex min-h-11 min-w-11 flex-col items-center justify-center gap-1 text-[12px] ${
                  active ? "font-medium text-primary" : "text-secondary"
                }`}
              >
                <Icon size={21} aria-hidden="true" />
                <span>{t(item.label)}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      {addSheetOpen && (
        <dialog
          ref={addSheetRef}
          id="mobile-catat-sheet"
          aria-labelledby="mobile-catat-sheet-title"
          onCancel={(e) => {
            e.preventDefault();
            dismissAddSheet(true);
          }}
          onClick={(e) => {
            if (e.target === addSheetRef.current) dismissAddSheet(true);
          }}
          className={`catat-sheet panel overflow-x-hidden ${
            addSheetClosing ? "modal-exit" : ""
          }`}
        >
          <div className="space-y-3 p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 id="mobile-catat-sheet-title" className="text-base font-medium">
                {t("Pilih metode pencatatan")}
              </h2>
              <button
                type="button"
                aria-label={t("Tutup")}
                className="round"
                onClick={() => dismissAddSheet(true)}
              >
                <X size={19} aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                ref={manualOptionRef}
                type="button"
                onClick={() => navigateFromSheet("/add")}
                className="pressable flex min-h-11 flex-col items-center gap-2 rounded-2xl border bg-card p-4 text-center hover:bg-muted"
              >
                <span className="grid size-12 place-items-center rounded-full bg-active text-primary">
                  <PencilLine size={22} aria-hidden="true" />
                </span>
                <span className="text-sm font-medium text-foreground">
                  {t("Manual")}
                </span>
                <span className="text-xs leading-snug text-secondary">
                  {t("Input pemasukan, pengeluaran, atau transfer")}
                </span>
              </button>

              <button
                type="button"
                onClick={() => navigateFromSheet("/add?tab=receipt")}
                className="pressable flex min-h-11 flex-col items-center gap-2 rounded-2xl border bg-card p-4 text-center hover:bg-muted"
              >
                <span className="grid size-12 place-items-center rounded-full bg-active text-primary">
                  <Camera size={22} aria-hidden="true" />
                </span>
                <span className="text-sm font-medium text-foreground">
                  {t("Struk")}
                </span>
                <span className="text-xs leading-snug text-secondary">
                  {t("Foto atau unggah struk jadi draf")}
                </span>
              </button>
            </div>
          </div>
        </dialog>
      )}

      {logoutOpen && (
        <LogoutPendingDialog
          onPerformLogout={performLogout}
          onCancel={() => setLogoutOpen(false)}
        />
      )}
    </>
  );
}
