"use client";

import React, { createContext, useContext, useEffect, useState } from "react";

export type Theme = "light" | "dark";

interface ThemeContextValue {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (next: Theme) => void;
  hideBalance: boolean;
  toggleHideBalance: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: "light",
  toggleTheme: () => {},
  setTheme: () => {},
  hideBalance: false,
  toggleHideBalance: () => {},
});

export function useTheme() {
  return useContext(ThemeContext);
}

export function useBalanceVisibility() {
  const { hideBalance, toggleHideBalance } = useContext(ThemeContext);
  return { hideBalance, toggleHideBalance };
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<Theme>("light");
  const [hideBalance, setHideBalance] = useState(false);

  useEffect(() => {
    const saved = window.localStorage.getItem("mtp_theme");
    const preferred: Theme =
      saved === "dark" || saved === "light"
        ? saved
        : window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light";
    setThemeState(preferred);
    document.documentElement.classList.toggle("dark", preferred === "dark");

    const savedHide = window.localStorage.getItem("mtp_hide_balance");
    if (savedHide === "1") {
      setHideBalance(true);
    }

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  const setTheme = (next: Theme) => {
    setThemeState(next);
    window.localStorage.setItem("mtp_theme", next);
    document.documentElement.classList.toggle("dark", next === "dark");
  };

  const toggleTheme = () => {
    setThemeState((prev) => {
      const next: Theme = prev === "dark" ? "light" : "dark";
      window.localStorage.setItem("mtp_theme", next);
      document.documentElement.classList.toggle("dark", next === "dark");
      return next;
    });
  };

  const toggleHideBalance = () => {
    setHideBalance((prev) => {
      const next = !prev;
      window.localStorage.setItem("mtp_hide_balance", next ? "1" : "0");
      return next;
    });
  };

  return (
    <ThemeContext.Provider
      value={{ theme, toggleTheme, setTheme, hideBalance, toggleHideBalance }}
    >
      {children}
    </ThemeContext.Provider>
  );
}
