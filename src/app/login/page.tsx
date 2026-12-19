"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Lock, Mail, User } from "lucide-react";
import { useApp } from "@/components/Providers";
import { BrandMark, CompactThemeSwitch } from "@/components/Navigation";
import { InlineFeedback } from "@/components/ui/Feedback";

export default function LoginPage() {
  const router = useRouter();
  const { refreshSession, t } = useApp();
  const [tab, setTab] = useState<"login" | "register">("login");
  const [mode, setMode] = useState<"local" | "supabase">("supabase");
  const [allowDemoLogin, setAllowDemoLogin] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState("Owner");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/auth/session", { cache: "no-store" })
      .then(async (r) => ({ ok: r.ok, data: await r.json() }))
      .then(({ ok, data }) => {
        if (!ok && data.error) {
          setError(data.error);
          return;
        }
        if (data.mode) setMode(data.mode);
        setAllowDemoLogin(Boolean(data.allow_demo_login));
        if (data.authenticated) router.replace("/");
      })
      .catch(() => {});
  }, [router]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);

    try {
      const endpoint = tab === "login" ? "/api/auth/login" : "/api/auth/register";
      const payload =
        tab === "login"
          ? { email, password }
          : { email, password, display_name: displayName };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Autentikasi gagal.");
        setLoading(false);
        return;
      }
      if (data.needs_confirmation) {
        setNotice("Akun dibuat. Cek email konfirmasi dari Supabase sebelum login.");
        setLoading(false);
        return;
      }
      await refreshSession();
      router.replace("/");
    } catch {
      setError("Koneksi gagal. Coba lagi.");
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header
        className="sticky top-0 z-20 border-b backdrop-blur-xl"
        style={{
          backgroundColor: "color-mix(in srgb, var(--background) 88%, transparent)",
          borderColor: "color-mix(in srgb, var(--card-border) 42%, transparent)",
        }}
      >
        <div className="mx-auto flex h-16 max-w-[1340px] items-center justify-between px-4 sm:px-8 xl:px-12">
          <div className="flex items-center gap-3">
            <BrandMark />
            <span className="font-semibold tracking-tight">Money Tracker+</span>
          </div>
          <CompactThemeSwitch />
        </div>
      </header>

      <main className="mx-auto flex min-h-[calc(100dvh-65px)] max-w-md items-center px-4 py-10 sm:px-6">
        <section className="panel w-full space-y-6 p-6 sm:p-8">
          <div className="space-y-2">
            <p className="inline-flex items-center rounded-full bg-muted px-3 py-1 text-xs font-medium text-secondary">
              {mode === "supabase" ? "Supabase Auth" : "Local Dev Mode"}
            </p>
            <h1 className="text-[24px] font-medium tracking-tight">Money Tracker+</h1>
            <p className="text-sm leading-6 text-secondary">
              Buku kas pribadi dengan saldo integer, draf yang dapat ditinjau, dan riwayat audit.
            </p>
          </div>

          <div className="segment" role="group" aria-label={t("Masuk")}>
            <button
              type="button"
              aria-pressed={tab === "login"}
              onClick={() => {
                setTab("login");
                setError(null);
              }}
              className="option"
            >
              {t("Masuk")}
            </button>
            <button
              type="button"
              aria-pressed={tab === "register"}
              onClick={() => {
                setTab("register");
                setError(null);
              }}
              className="option"
            >
              {t("Daftar")}
            </button>
          </div>

          {error && <InlineFeedback kind="error">{error}</InlineFeedback>}
          {notice && <InlineFeedback kind="success">{notice}</InlineFeedback>}

          <form onSubmit={submit} className="space-y-4">
            {tab === "register" && (
              <label className="field" htmlFor="login-display-name">
                <span>{t("Nama tampilan")}</span>
                <div className="relative">
                  <User
                    size={18}
                    aria-hidden="true"
                    className="pointer-events-none absolute left-4 top-3.5 text-secondary"
                  />
                  <input
                    id="login-display-name"
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="control pl-11"
                  />
                </div>
              </label>
            )}

            <label className="field" htmlFor="login-email">
              <span>{t("Email")}</span>
              <div className="relative">
                <Mail
                  size={18}
                  aria-hidden="true"
                  className="pointer-events-none absolute left-4 top-3.5 text-secondary"
                />
                <input
                  id="login-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@email.com"
                  className="control pl-11"
                />
              </div>
            </label>

            <div className="field">
              <label htmlFor="login-password">{t("Kata sandi")}</label>
              <div className="relative">
                <Lock
                  size={18}
                  aria-hidden="true"
                  className="pointer-events-none absolute left-4 top-3.5 text-secondary"
                />
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={6}
                  autoComplete={tab === "login" ? "current-password" : "new-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  className="control pl-11 pr-12"
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                  onClick={() => setShowPassword((v) => !v)}
                  className="round absolute right-1 top-1 size-10"
                >
                  {showPassword ? (
                    <EyeOff size={18} aria-hidden="true" />
                  ) : (
                    <Eye size={18} aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="cta w-full"
            >
              {loading
                ? t("Memeriksa…")
                : tab === "login"
                  ? "Masuk ke Ledger"
                  : "Buat Akun"}
            </button>
          </form>

          {allowDemoLogin && tab === "login" && (
            <button
              type="button"
              onClick={() => {
                setEmail("demo@moneytracker.local");
                setPassword("DemoPass123!");
              }}
              className="quiet w-full"
            >
              Isi Akun Demo Lokal (Dev/Test)
            </button>
          )}
        </section>
      </main>
    </div>
  );
}
