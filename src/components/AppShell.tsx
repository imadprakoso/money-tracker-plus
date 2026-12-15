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
    { href: "/add?tab=receipt", label: "Upload Struk", icon: Camera, active: pathname === "/add" && tab === "receipt" },
    { href: "/import", label: "Import CSV", icon: FileSpreadsheet, active: pathname === "/import" },
    { href: "/settings", label: "Pengaturan", icon: Settings, active: pathname === "/settings" },
  ];

  const mobileNav = [
    { href: "/", label: "Ringkasan", icon: LayoutDashboard, active: pathname === "/" },
    { href: "/add", label: "Catat", icon: PlusCircle, active: isAddPage && tab !== "receipt" },
    { href: "/transactions", label: "Riwayat", icon: History, active: pathname === "/transactions" },
    { href: "/accounts", label: "Akun", icon: Wallet, active: pathname === "/accounts" },
  ];

  if (pathname === "/login") {
    return <main className="min-h-screen">{children}</main>;
  }

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-background text-foreground">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:border-r md:border-cardBorder md:bg-card md:p-4 md:justify-between shrink-0">
        <div className="space-y-6">
          <div className="px-2 pt-1">
            <Link href="/" className="inline-block rounded-lg">
              <span className="text-base font-bold tracking-tight text-foreground">
                Money Tracker+
              </span>
            </Link>
            <p className="text-xs text-mutedForeground mt-0.5">Catatan Keuangan Pribadi</p>
          </div>

          <Link
            href="/add"
            className="flex items-center justify-center gap-2 w-full px-4 py-2.5 rounded-xl bg-primary text-primaryForeground text-sm font-semibold shadow-sm hover:opacity-95 transition-opacity touch-target"
          >
            <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Catat Transaksi</span>
          </Link>

          <div className="space-y-5">
            <div>
              <div className="px-3 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-mutedForeground">
                Menu Utama
              </div>
              <nav className="space-y-1" aria-label="Menu Utama">
                {primaryDesktopNav.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={item.active ? "page" : undefined}
                      className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium touch-target transition-colors ${
                        item.active
                          ? "bg-primary/10 text-primary font-semibold"
                          : "text-mutedForeground hover:bg-muted hover:text-foreground"
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
            </div>

            <div>
              <div className="px-3 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-mutedForeground">
                Alat &amp; Pengaturan
              </div>
              <nav className="space-y-1" aria-label="Alat dan Pengaturan">
                {secondaryDesktopNav.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={item.active ? "page" : undefined}
                      className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium touch-target transition-colors ${
                        item.active
                          ? "bg-primary/10 text-primary font-semibold"
                          : "text-mutedForeground hover:bg-muted hover:text-foreground"
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
            </div>
          </div>
        </div>

        <div className="pt-4 border-t border-cardBorder space-y-2.5">
          {session?.user?.email && (
            <div
              className="px-2 text-xs text-mutedForeground truncate"
              title={session.user.email}
            >
              {session.user.email}
            </div>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              className="flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-cardBorder text-xs font-medium text-mutedForeground hover:text-foreground hover:bg-muted touch-target"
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
              className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-cardBorder text-xs font-medium text-mutedForeground hover:text-red-600 hover:bg-muted touch-target"
              aria-label="Keluar dari akun"
              title="Keluar"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="md:hidden sticky top-0 z-20 flex items-center justify-between px-4 py-2.5 bg-card/95 backdrop-blur border-b border-cardBorder">
        <Link href="/" className="min-w-0">
          <div className="text-sm font-bold leading-tight truncate text-foreground">
            Money Tracker+
          </div>
          <div className="text-[11px] text-mutedForeground truncate">
            Catatan Keuangan Pribadi
          </div>
        </Link>
        <div className="flex items-center gap-1 shrink-0">
          <Link
            href="/add"
            aria-label="Catat transaksi baru"
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-primary text-primaryForeground text-xs font-semibold touch-target"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Catat</span>
          </Link>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 min-w-0 pb-28 md:pb-10">
        <div className="max-w-5xl mx-auto px-3 sm:px-6 py-4 md:py-6">{children}</div>
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-card/95 backdrop-blur border-t border-cardBorder grid grid-cols-5 pb-safe"
        aria-label="Navigasi Mobile"
      >
        {mobileNav.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={item.active ? "page" : undefined}
              className={`flex flex-col items-center justify-center py-1.5 text-[11px] touch-target ${
                item.active ? "text-primary font-semibold" : "text-mutedForeground font-medium"
              }`}
            >
              <Icon className="w-5 h-5 mb-0.5" aria-hidden="true" />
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
              ? "text-primary font-semibold"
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
          className="md:hidden fixed inset-0 z-40 bg-black/45 flex items-end"
          onClick={() => setMoreOpen(false)}
        >
          <div
            id="mobile-more-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Menu Lainnya"
            onClick={(e) => e.stopPropagation()}
            className="w-full rounded-t-2xl bg-card border-t border-cardBorder p-4 pb-safe space-y-3 shadow-xl"
          >
            <div className="flex items-center justify-between px-1">
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-foreground">Menu Lainnya</h2>
                {session?.user?.email && (
                  <p className="text-xs text-mutedForeground truncate">{session.user.email}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Tutup menu lainnya"
                className="p-2 rounded-xl border border-cardBorder text-mutedForeground touch-target flex items-center justify-center"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-1.5">
              <Link
                href="/add?tab=receipt"
                className="flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-muted text-sm font-medium touch-target"
              >
                <Camera className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                <span>Upload Struk</span>
              </Link>
              <Link
                href="/import"
                className="flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-muted text-sm font-medium touch-target"
              >
                <FileSpreadsheet className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                <span>Import CSV</span>
              </Link>
              <Link
                href="/settings"
                className="flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-muted text-sm font-medium touch-target"
              >
                <Settings className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                <span>Pengaturan &amp; Shortcut</span>
              </Link>
              <button
                type="button"
                onClick={toggleTheme}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-muted text-sm font-medium text-left touch-target"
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
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-red-50 dark:hover:bg-red-950/30 text-sm font-medium text-red-600 dark:text-red-400 text-left touch-target"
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
