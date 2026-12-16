"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Camera,
  FileSpreadsheet,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Plus,
  PlusCircle,
  Settings,
  Sun,
  Wallet,
  WalletCards,
  X,
} from "lucide-react";
import { useTheme } from "./Providers";

interface SessionInfo {
  authenticated: boolean;
  mode: "local" | "supabase";
  ai_provider: string;
  ai_available?: boolean;
  user?: { id: string; email: string };
}

export function BrandMark({ className = "" }: { className?: string }) {
  return (
    <span
      className={`brand-mark grid size-10 shrink-0 place-items-center rounded-[14px] ${className}`}
      aria-hidden="true"
    >
      <WalletCards className="w-5 h-5" />
    </span>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/session")
      .then((r) => r.json())
      .then((data: SessionInfo) => {
        if (cancelled) return;
        setSession(data);
        if (!data.authenticated && pathname !== "/login") {
          router.replace("/login");
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [pathname, router]);

  useEffect(() => {
    setMoreOpen(false);
  }, [pathname, searchParams]);

  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMoreOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [moreOpen]);

  const handleLogout = async () => {
    setMoreOpen(false);
    await fetch("/api/auth/logout", { method: "POST" });
    setSession(null);
    router.replace("/login");
  };

  const tab = searchParams.get("tab");
  const isAddPage = pathname === "/add";
  const isSecondaryRoute =
    pathname === "/import" || pathname === "/settings" || (pathname === "/add" && tab === "receipt");

  const primaryDesktopNav = [
    { href: "/", label: "Ringkasan", icon: LayoutDashboard, active: pathname === "/" },
    { href: "/transactions", label: "Riwayat", icon: History, active: pathname === "/transactions" },
    { href: "/accounts", label: "Akun & Anggaran", icon: Wallet, active: pathname === "/accounts" },
  ];

  const secondaryDesktopNav = [
    {
      href: "/add?tab=receipt",
      label: "Upload Struk",
      icon: Camera,
      active: pathname === "/add" && tab === "receipt",
    },
    { href: "/import", label: "Import CSV", icon: FileSpreadsheet, active: pathname === "/import" },
    { href: "/settings", label: "Pengaturan", icon: Settings, active: pathname === "/settings" },
  ];

  const mobileNav = [
    { href: "/", label: "Ringkas", icon: LayoutDashboard, active: pathname === "/" },
    { href: "/add", label: "Catat", icon: PlusCircle, active: isAddPage && tab !== "receipt", featured: true },
    { href: "/transactions", label: "Riwayat", icon: History, active: pathname === "/transactions" },
    { href: "/accounts", label: "Akun", icon: Wallet, active: pathname === "/accounts" },
  ];

  if (pathname === "/login") {
    return <main className="min-h-screen">{children}</main>;
  }

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      {/* Desktop Sidebar (240px / w-60) */}
      <aside
        className="hidden md:fixed md:inset-y-0 md:left-0 md:z-30 md:flex md:w-60 md:flex-col md:justify-between bg-card px-4 py-6 border-r border-cardBorder/60"
        style={{ boxShadow: "8px 0 32px rgba(33, 33, 33, 0.04)" }}
      >
        <div className="space-y-6">
          <Link
            href="/"
            aria-label="Money Tracker+"
            className="flex items-center gap-3 px-2 py-1 rounded-2xl hover:bg-muted/70 transition-colors"
          >
            <BrandMark />
            <div className="min-w-0">
              <div className="text-sm font-semibold tracking-tight text-foreground truncate">
                Money Tracker+
              </div>
              <div className="text-[11px] text-mutedForeground truncate">Keuangan Pribadi</div>
            </div>
          </Link>

          <Link href="/add" className="cta w-full touch-target">
            <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Catat Transaksi</span>
          </Link>

          <div className="space-y-5">
            <nav className="space-y-1.5" aria-label="Menu Utama">
              {primaryDesktopNav.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={item.active ? "page" : undefined}
                    className={`flex items-center gap-3 px-4 py-2.5 rounded-full text-sm touch-target transition-colors ${
                      item.active
                        ? "bg-active text-foreground font-semibold"
                        : "text-mutedForeground font-medium hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="border-t border-cardBorder/60 pt-4">
              <div className="px-4 mb-1.5 text-[11px] font-medium uppercase tracking-wider text-mutedForeground">
                Alat
              </div>
              <nav className="space-y-1.5" aria-label="Alat dan Pengaturan">
                {secondaryDesktopNav.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={item.active ? "page" : undefined}
                      className={`flex items-center gap-3 px-4 py-2.5 rounded-full text-sm touch-target transition-colors ${
                        item.active
                          ? "bg-active text-foreground font-semibold"
                          : "text-mutedForeground font-medium hover:bg-muted hover:text-foreground"
                      }`}
                    >
                      <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
            </div>
          </div>
        </div>

        <div className="pt-4 border-t border-cardBorder/60 space-y-2">
          {session?.user?.email && (
            <div className="px-3 text-xs text-mutedForeground truncate" title={session.user.email}>
              {session.user.email}
            </div>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              className="quiet flex-1 text-xs py-2 px-3 touch-target"
              aria-label="Ubah tema terang atau gelap"
            >
              {theme === "dark" ? (
                <Sun className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{theme === "dark" ? "Tema Terang" : "Tema Gelap"}</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="round border border-cardBorder/70 hover:text-expense touch-target"
              aria-label="Keluar dari akun"
              title="Keluar"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </aside>

      {/* Sticky 64px Top Header */}
      <header className="sticky top-0 z-20 h-16 border-b border-cardBorder/50 bg-background/90 backdrop-blur-xl md:ml-60">
        <div className="mx-auto flex h-full max-w-[1340px] items-center justify-between gap-3 px-4 sm:px-8 xl:px-10">
          <Link href="/" className="flex items-center gap-2.5 min-w-0 md:hidden">
            <BrandMark className="size-9 rounded-xl" />
            <div className="min-w-0">
              <div className="text-sm font-semibold leading-tight truncate text-foreground">
                Money Tracker+
              </div>
              <div className="text-[11px] text-mutedForeground truncate">Keuangan Pribadi</div>
            </div>
          </Link>
          <span aria-hidden="true" className="hidden md:block" />
          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/add"
              aria-label="Catat transaksi baru"
              title="Catat transaksi baru"
              className="round border border-cardBorder/70 bg-card text-foreground md:hidden touch-target"
            >
              <Plus className="w-5 h-5" aria-hidden="true" />
            </Link>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Ganti ke tema terang" : "Ganti ke tema gelap"}
              title={theme === "dark" ? "Tema terang" : "Tema gelap"}
              className="round bg-muted text-foreground touch-target"
            >
              {theme === "dark" ? (
                <Sun className="w-5 h-5" aria-hidden="true" />
              ) : (
                <Moon className="w-5 h-5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 min-w-0 md:ml-60 pb-28 md:pb-12">
        <div className="mx-auto max-w-[1340px] px-4 pt-5 sm:px-8 md:pt-7 xl:px-10">
          {session?.authenticated ? (
            children
          ) : (
            <div aria-busy="true" aria-label="Memeriksa sesi..." className="space-y-5">
              <div className="h-9 w-48 rounded-full bg-muted animate-pulse" />
              <div className="grid gap-4 md:grid-cols-[1.15fr_1.4fr]">
                <div className="h-[218px] rounded-card bg-muted animate-pulse" />
                <div className="h-[218px] rounded-card bg-muted animate-pulse" />
              </div>
            </div>
          )}
        </div>
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-card/95 backdrop-blur-xl border-t border-cardBorder/60 grid grid-cols-5 pb-safe"
        style={{ boxShadow: "0 -10px 30px rgba(33, 33, 33, 0.08)" }}
        aria-label="Navigasi Mobile"
      >
        {mobileNav.map((item) => {
          const Icon = item.icon;
          const featured = Boolean(item.featured);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={item.active ? "page" : undefined}
              className={`flex flex-col items-center justify-center py-1.5 text-[11px] touch-target ${
                item.active ? "text-foreground font-semibold" : "text-mutedForeground font-medium"
              }`}
            >
              {featured ? (
                <span className="grid size-8 place-items-center rounded-full bg-primary text-primaryForeground mb-0.5 shadow-sm">
                  <Icon className="w-4 h-4" aria-hidden="true" />
                </span>
              ) : (
                <Icon className="w-5 h-5 mb-0.5" aria-hidden="true" />
              )}
              <span className="truncate max-w-full px-0.5">{item.label}</span>
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          aria-expanded={moreOpen}
          aria-controls="mobile-more-sheet"
          className={`flex flex-col items-center justify-center py-1.5 text-[11px] touch-target ${
            moreOpen || isSecondaryRoute
              ? "text-foreground font-semibold"
              : "text-mutedForeground font-medium"
          }`}
        >
          <Menu className="w-5 h-5 mb-0.5" aria-hidden="true" />
          <span className="truncate max-w-full px-0.5">Lainnya</span>
        </button>
      </nav>

      {/* Mobile "Lainnya" Bottom Sheet */}
      {moreOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 flex items-end backdrop-blur-sm"
          style={{ backgroundColor: "var(--overlay)" }}
          onClick={() => setMoreOpen(false)}
        >
          <div
            id="mobile-more-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Menu Lainnya"
            onClick={(e) => e.stopPropagation()}
            className="w-full rounded-t-card bg-card border-t border-cardBorder p-5 pb-safe space-y-3 shadow-xl"
          >
            <div className="flex items-center justify-between px-1">
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-foreground">Menu Lainnya</h2>
                {session?.user?.email && (
                  <p className="text-xs text-mutedForeground truncate">{session.user.email}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Tutup menu lainnya"
                className="round border border-cardBorder touch-target"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-1.5">
              <Link
                href="/add?tab=receipt"
                className="flex items-center gap-3 px-4 py-2.5 rounded-full hover:bg-muted text-sm font-medium touch-target"
              >
                <Camera className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                <span>Upload Struk</span>
              </Link>
              <Link
                href="/import"
                className="flex items-center gap-3 px-4 py-2.5 rounded-full hover:bg-muted text-sm font-medium touch-target"
              >
                <FileSpreadsheet className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                <span>Import CSV</span>
              </Link>
              <Link
                href="/settings"
                className="flex items-center gap-3 px-4 py-2.5 rounded-full hover:bg-muted text-sm font-medium touch-target"
              >
                <Settings className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                <span>Pengaturan &amp; Shortcut</span>
              </Link>
              <button
                type="button"
                onClick={toggleTheme}
                className="w-full flex items-center gap-3 px-4 py-2.5 rounded-full hover:bg-muted text-sm font-medium text-left touch-target"
              >
                {theme === "dark" ? (
                  <Sun className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                ) : (
                  <Moon className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                )}
                <span>{theme === "dark" ? "Ganti ke Tema Terang" : "Ganti ke Tema Gelap"}</span>
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center gap-3 px-4 py-2.5 rounded-full hover:bg-red-50 dark:hover:bg-red-950/30 text-sm font-medium text-expense text-left touch-target"
              >
                <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Keluar</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
