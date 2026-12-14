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
  Moon,
  PlusCircle,
  Settings,
  Sun,
  Wallet,
} from "lucide-react";
import { useTheme } from "./Providers";

interface SessionInfo {
  authenticated: boolean;
  mode: "local" | "supabase";
  ai_provider: string;
  user?: { id: string; email: string };
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const [session, setSession] = useState<SessionInfo | null>(null);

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

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  };

  const tab = searchParams.get("tab");
  const isReceiptActive = pathname === "/add" && tab === "receipt";
  const isQuickAddActive = pathname === "/add" && tab !== "receipt";

  // Mobile priority order from specification:
  // 1. Quick Add, 2. Scan Receipt, 3. Dashboard, 4. Transaction History, 5. Accounts
  const mobileNav = [
    { href: "/add", label: "Catat", icon: PlusCircle, active: isQuickAddActive },
    { href: "/add?tab=receipt", label: "Struk", icon: Camera, active: isReceiptActive },
    { href: "/", label: "Ringkas", icon: LayoutDashboard, active: pathname === "/" },
    { href: "/transactions", label: "Riwayat", icon: History, active: pathname === "/transactions" },
    { href: "/accounts", label: "Akun", icon: Wallet, active: pathname === "/accounts" },
  ];

  const desktopNav = [
    ...mobileNav,
    { href: "/import", label: "Import CSV", icon: FileSpreadsheet, active: pathname === "/import" },
    { href: "/settings", label: "Pengaturan", icon: Settings, active: pathname === "/settings" },
  ];

  if (pathname === "/login") {
    return <main className="min-h-screen">{children}</main>;
  }

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-background text-foreground">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-60 md:flex-col md:border-r md:border-cardBorder md:bg-card md:p-4 md:justify-between shrink-0">
        <div>
          <div className="flex items-center justify-between mb-6 px-2">
            <div>
              <span className="text-base font-bold tracking-tight">Money Tracker+</span>
              <div className="text-xs text-mutedForeground mt-0.5">
                {session?.mode === "supabase" ? "Supabase Live" : "Local Dev Mode"} •{" "}
                {session?.ai_provider === "gemini" ? "Gemini AI" : "Mock AI"}
              </div>
            </div>
          </div>
          <nav className="space-y-1" aria-label="Navigasi Utama">
            {desktopNav.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium touch-target transition-colors focus:outline-none focus:ring-2 focus:ring-primary ${
                    item.active
                      ? "bg-primary text-primaryForeground"
                      : "text-mutedForeground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="pt-4 border-t border-cardBorder space-y-2">
          {session?.user?.email && (
            <div className="px-2 text-xs text-mutedForeground truncate" title={session.user.email}>
              {session.user.email}
            </div>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              className="flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-cardBorder text-xs font-medium hover:bg-muted touch-target"
              aria-label="Ubah tema terang atau gelap"
            >
              {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              <span>{theme === "dark" ? "Terang" : "Gelap"}</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="flex items-center justify-center px-3 py-2 rounded-lg border border-cardBorder text-xs text-mutedForeground hover:bg-muted touch-target"
              aria-label="Keluar"
              title="Keluar"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="md:hidden sticky top-0 z-20 flex items-center justify-between px-3 py-2 bg-card/95 backdrop-blur border-b border-cardBorder">
        <div className="min-w-0">
          <div className="text-sm font-bold leading-tight truncate">Money Tracker+</div>
          <div className="text-[11px] text-mutedForeground truncate">
            {session?.mode === "supabase" ? "Supabase" : "Local Dev Mode"}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <Link
            href="/import"
            className="flex items-center justify-center rounded-lg px-2.5 text-mutedForeground hover:bg-muted touch-target"
            aria-label="Import CSV"
          >
            <FileSpreadsheet className="w-4 h-4" />
          </Link>
          <Link
            href="/settings"
            className="flex items-center justify-center rounded-lg px-2.5 text-mutedForeground hover:bg-muted touch-target"
            aria-label="Pengaturan"
          >
            <Settings className="w-4 h-4" />
          </Link>
          <button
            type="button"
            onClick={toggleTheme}
            className="flex items-center justify-center rounded-lg px-2.5 text-mutedForeground hover:bg-muted touch-target"
            aria-label="Ubah tema"
          >
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 min-w-0 pb-24 md:pb-8">
        <div className="max-w-5xl mx-auto px-3 sm:px-6 py-4 md:py-6">{children}</div>
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-card/95 backdrop-blur border-t border-cardBorder grid grid-cols-5"
        aria-label="Navigasi Mobile"
      >
        {mobileNav.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center justify-center py-1.5 text-[11px] font-medium touch-target ${
                item.active ? "text-primary font-semibold" : "text-mutedForeground"
              }`}
            >
              <Icon className="w-5 h-5 mb-0.5" />
              <span className="truncate max-w-full px-0.5">{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
