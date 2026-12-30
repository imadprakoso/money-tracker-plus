"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { CurrencyCode, Profile } from "@/domain/types";
import { clearRecentSearchQueries } from "@/domain/search";
import {
  translate,
  type CurrencyBook,
  type Language,
} from "@/components/i18n/translations";
import { formatCurrencyMinor } from "@/components/ui/formatters";
import { initPwaInstallCapture } from "@/lib/pwa/install";
import {
  clearAllShareHandoffs,
  purgeShareHandoffsForOtherUsers,
} from "@/lib/pwa/share-target";
import { lockOfflineStateOnLogout } from "@/lib/offline/trusted-device";
import { OfflineSyncProvider } from "@/components/offline/OfflineSyncProvider";

export type Theme = "light" | "dark";

export interface SessionState {
  authenticated: boolean;
  mode: "local" | "supabase";
  allow_demo_login?: boolean;
  role?: "admin" | "member";
  account_status?: "active" | "suspended";
  must_change_password?: boolean;
  entitlements?: { ai_receipt_scan: boolean };
  ai_provider: string;
  ai_provider_label?: string;
  ai_model?: string | null;
  ai_available?: boolean;
  ai_configured?: boolean;
  ai_source?: "user_web" | "deployment_default" | "local_test" | "none";
  ai_capabilities?: { text: boolean; receipt_vision: boolean };
  ai_key_hint?: string | null;
  ai_status?: string;
  user?: { id: string; email: string };
  profile?: Profile | null;
  error?: string;
}

interface AppContextValue {
  theme: Theme;
  setTheme: (next: Theme) => void;
  toggleTheme: () => void;
  hidden: boolean;
  toggleHidden: () => void;
  language: Language;
  setLanguage: (next: Language) => void;
  currency: CurrencyBook;
  setCurrencyBook: (next: CurrencyBook) => Promise<boolean>;
  session: SessionState | null;
  sessionLoading: boolean;
  refreshSession: () => Promise<SessionState | null>;
  clearSession: () => void;
  t: (text: string) => string;
  formatMoney: (
    minor: number,
    opts?: { signed?: boolean; compact?: boolean; currency?: CurrencyCode | string }
  ) => string;
}

const AppContext = createContext<AppContextValue>({
  theme: "light",
  setTheme: () => {},
  toggleTheme: () => {},
  hidden: false,
  toggleHidden: () => {},
  language: "id",
  setLanguage: () => {},
  currency: "IDR",
  setCurrencyBook: async () => false,
  session: null,
  sessionLoading: true,
  refreshSession: async () => null,
  clearSession: () => {},
  t: (text) => text,
  formatMoney: (minor) => formatCurrencyMinor(minor, "IDR", "id"),
});

export function useTheme() {
  const ctx = useContext(AppContext);
  return { theme: ctx.theme, setTheme: ctx.setTheme, toggleTheme: ctx.toggleTheme };
}

export function useApp() {
  return useContext(AppContext);
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<Theme>("light");
  const [hidden, setHidden] = useState(false);
  const [language, setLanguageState] = useState<Language>("id");
  const [currency, setCurrencyState] = useState<CurrencyBook>("IDR");
  const [session, setSession] = useState<SessionState | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const refreshIdRef = useRef(0);

  const applyTheme = useCallback((next: Theme) => {
    setThemeState(next);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem("mtp_theme", next);
        window.localStorage.setItem("mtp-theme", next);
      } catch {
        // Ignore storage quota errors cleanly
      }
      document.documentElement.classList.toggle("dark", next === "dark");
    }
  }, []);

  const setLanguage = useCallback((next: Language) => {
    setLanguageState(next);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem("mtp-language", next);
      } catch {
        // Ignore storage errors
      }
      document.documentElement.lang = next;
    }
  }, []);

  const refreshSession = useCallback(async (): Promise<SessionState | null> => {
    const reqId = ++refreshIdRef.current;
    setSessionLoading(true);
    try {
      const res = await fetch("/api/auth/session", { cache: "no-store" });
      if (reqId !== refreshIdRef.current) return null;
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: unknown };
        if (reqId !== refreshIdRef.current) return null;
        setSession({
          authenticated: false,
          mode: "supabase",
          ai_provider: "disabled",
          ai_available: false,
          error: typeof errData.error === "string" ? errData.error : undefined,
        });
        return null;
      }
      const data = (await res.json()) as SessionState;
      if (reqId !== refreshIdRef.current) return null;
      setSession(data);
      if (data.authenticated && data.user?.id) {
        void purgeShareHandoffsForOtherUsers(data.user.id);
      } else {
        void clearAllShareHandoffs();
        void lockOfflineStateOnLogout();
      }
      if (data.authenticated && data.profile?.default_currency) {
        const book: CurrencyBook =
          data.profile.default_currency === "USD" ? "USD" : "IDR";
        setCurrencyState(book);
      }
      return data;
    } catch {
      return null;
    } finally {
      if (reqId === refreshIdRef.current) {
        setSessionLoading(false);
      }
    }
  }, []);

  const setCurrencyBook = useCallback(async (next: CurrencyBook): Promise<boolean> => {
    try {
      const res = await fetch("/api/auth/session", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ default_currency: next }),
      });
      if (!res.ok) return false;
      const json = (await res.json()) as { profile?: Profile };
      setCurrencyState(next);
      setSession((prev) =>
        prev
          ? {
              ...prev,
              profile: json.profile ?? (prev.profile ? { ...prev.profile, default_currency: next } : prev.profile),
            }
          : prev
      );
      return true;
    } catch {
      return false;
    }
  }, []);

  const clearSession = useCallback(() => {
    refreshIdRef.current += 1;
    clearRecentSearchQueries();
    void clearAllShareHandoffs();
    void lockOfflineStateOnLogout();
    setSessionLoading(false);
    setSession((prev) =>
      prev
        ? { ...prev, authenticated: false, user: undefined, profile: null, error: undefined }
        : {
            authenticated: false,
            mode: "supabase",
            ai_provider: "disabled",
            ai_available: false,
            error: undefined,
          }
    );
  }, []);

  useEffect(() => {
    let cancelled = false;
    const rafId = window.requestAnimationFrame(() => {
      if (cancelled) return;
      try {
        const savedTheme =
          window.localStorage.getItem("mtp-theme") ??
          window.localStorage.getItem("mtp_theme");
        const preferredTheme: Theme =
          savedTheme === "dark" || savedTheme === "light"
            ? savedTheme
            : window.matchMedia("(prefers-color-scheme: dark)").matches
              ? "dark"
              : "light";
        applyTheme(preferredTheme);

        const savedLang = window.localStorage.getItem("mtp-language");
        const preferredLang: Language = savedLang === "en" ? "en" : "id";
        setLanguageState(preferredLang);
        document.documentElement.lang = preferredLang;

        const savedHidden = window.localStorage.getItem("mtp-hidden");
        if (savedHidden === "1") setHidden(true);
      } catch {
        // Safe fallback defaults
      }
    });

    void refreshSession();

    const cleanupInstallCapture = initPwaInstallCapture();

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      cleanupInstallCapture();
    };
  }, [applyTheme, refreshSession]);

  const toggleTheme = useCallback(() => {
    applyTheme(theme === "dark" ? "light" : "dark");
  }, [applyTheme, theme]);

  const toggleHidden = useCallback(() => {
    setHidden((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("mtp-hidden", next ? "1" : "0");
      } catch {
        // Ignore
      }
      return next;
    });
  }, []);

  const t = useCallback(
    (text: string) => translate(text, language),
    [language]
  );

  const formatMoney = useCallback(
    (
      minor: number,
      opts?: { signed?: boolean; compact?: boolean; currency?: CurrencyCode | string }
    ) =>
      formatCurrencyMinor(minor, opts?.currency ?? currency, language, {
        signed: opts?.signed,
        compact: opts?.compact,
      }),
    [currency, language]
  );

  return (
    <AppContext.Provider
      value={{
        theme,
        setTheme: applyTheme,
        toggleTheme,
        hidden,
        toggleHidden,
        language,
        setLanguage,
        currency,
        setCurrencyBook,
        session,
        sessionLoading,
        refreshSession,
        clearSession,
        t,
        formatMoney,
      }}
    >
      <OfflineSyncProvider>{children}</OfflineSyncProvider>
    </AppContext.Provider>
  );
}
