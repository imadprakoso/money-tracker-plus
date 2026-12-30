"use client";

import React, { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, EyeOff, Lock, Mail, User } from "lucide-react";
import { useApp } from "@/components/Providers";
import { BrandMark, CompactThemeSwitch } from "@/components/Navigation";
import { InlineFeedback } from "@/components/ui/Feedback";
import { pickLang } from "@/lib/landing/demo-data";
import { resolveDocumentTitle } from "@/lib/brand-metadata";
import { sanitizeAuthNextPath } from "@/lib/auth-redirect";

type AuthView = "login" | "register" | "forgot" | "reset";

const AUTH_REQUEST_TIMEOUT_MS = 15_000;
const NAV_RECOVERY_TIMEOUT_MS = 6_000;

function LoginPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { session, sessionLoading, refreshSession, language, setLanguage, t } = useApp();

  const urlMode = searchParams.get("mode");
  const authNotice = searchParams.get("auth_notice");
  const authError = searchParams.get("auth_error");
  const shareError = searchParams.get("share_error");
  const postAuthRedirect = sanitizeAuthNextPath(searchParams.get("next"), "/");

  const [view, setView] = useState<AuthView>(() =>
    urlMode === "reset" ? "reset" : urlMode === "register" ? "register" : "login"
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState("Owner");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const submittingRef = useRef(false);
  const mountedRef = useRef(true);
  const activeAbortRef = useRef<AbortController | null>(null);
  const navFallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      activeAbortRef.current?.abort();
      activeAbortRef.current = null;
      if (navFallbackTimerRef.current) {
        clearTimeout(navFallbackTimerRef.current);
        navFallbackTimerRef.current = null;
      }
    };
  }, []);

  const mode = session?.mode ?? "supabase";
  const allowDemoLogin = Boolean(session?.allow_demo_login);

  const callbackError =
    authError === "link_invalid"
      ? t("Tautan konfirmasi atau atur ulang kata sandi tidak valid atau sudah kedaluwarsa.")
      : null;
  const callbackNotice =
    shareError === "login_required"
      ? t("Silakan masuk terlebih dahulu, lalu bagikan ulang foto struk Anda.")
      : authNotice === "pkce"
        ? t("Jika tautan email dibuka pada browser atau perangkat berbeda, silakan masuk langsung dengan email dan kata sandi Anda.")
        : null;

  const effectiveError =
    error ?? callbackError ?? (!sessionLoading ? session?.error ?? null : null);
  const effectiveNotice = notice ?? callbackNotice;

  useEffect(() => {
    if (urlMode === "reset") {
      setView("reset");
    } else if (urlMode === "register") {
      setView("register");
    }
  }, [urlMode]);

  useEffect(() => {
    const nextTitle = resolveDocumentTitle({
      pathname: "/login",
      authenticated: false,
      language,
      authView: view,
    });
    document.title = nextTitle;
    const raf = window.requestAnimationFrame(() => {
      document.title = nextTitle;
    });
    return () => window.cancelAnimationFrame(raf);
  }, [language, view, sessionLoading]);

  useEffect(() => {
    if (!sessionLoading && session?.authenticated && view !== "reset") {
      router.replace(postAuthRedirect);
    }
  }, [postAuthRedirect, router, session, sessionLoading, view]);

  const releaseLoading = () => {
    submittingRef.current = false;
    if (mountedRef.current) {
      setLoading(false);
    }
  };

  const scheduleNavigationRecovery = () => {
    if (navFallbackTimerRef.current) {
      clearTimeout(navFallbackTimerRef.current);
    }
    navFallbackTimerRef.current = setTimeout(() => {
      navFallbackTimerRef.current = null;
      if (mountedRef.current && submittingRef.current) {
        submittingRef.current = false;
        setLoading(false);
        setError(
          pickLang(language, {
            id: "Pengalihan ke ringkasan terlalu lama. Muat ulang halaman atau coba lagi.",
            en: "Redirecting to the summary took too long. Reload the page or try again.",
          })
        );
      }
    }, NAV_RECOVERY_TIMEOUT_MS);
  };

  const switchView = (next: AuthView) => {
    if (activeAbortRef.current) {
      activeAbortRef.current.abort();
      activeAbortRef.current = null;
    }
    if (navFallbackTimerRef.current) {
      clearTimeout(navFallbackTimerRef.current);
      navFallbackTimerRef.current = null;
    }
    submittingRef.current = false;
    setLoading(false);
    setView(next);
    setError(null);
    setNotice(null);
    setPassword("");
    setConfirmPassword("");
  };

  const resolveHttpErrorMessage = (status: number, serverMessage?: unknown) => {
    if (typeof serverMessage === "string" && serverMessage.trim().length > 0) {
      return serverMessage;
    }
    if (status >= 500) {
      return pickLang(language, {
        id: "Layanan autentikasi sedang tidak tersedia. Silakan coba lagi beberapa saat.",
        en: "Authentication service is temporarily unavailable. Please try again shortly.",
      });
    }
    return pickLang(language, {
      id: "Autentikasi gagal. Periksa kembali data Anda.",
      en: "Authentication failed. Please check your details.",
    });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;

    submittingRef.current = true;
    setLoading(true);
    setError(null);
    setNotice(null);

    if (view === "reset" && password !== confirmPassword) {
      setError(t("Konfirmasi kata sandi tidak cocok."));
      releaseLoading();
      return;
    }

    const controller = new AbortController();
    activeAbortRef.current = controller;
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, AUTH_REQUEST_TIMEOUT_MS);

    let navigating = false;

    try {
      if (view === "forgot") {
        const res = await fetch("/api/auth/forgot-password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email }),
          signal: controller.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (!mountedRef.current || activeAbortRef.current !== controller) return;
        if (!res.ok) {
          setError(
            resolveHttpErrorMessage(
              res.status,
              data.error || t("Gagal mengirim tautan atur ulang kata sandi.")
            )
          );
          return;
        }
        setNotice(
          data.message ||
            t("Jika email terdaftar, tautan atur ulang kata sandi telah dikirim.")
        );
        return;
      }

      if (view === "reset") {
        const res = await fetch("/api/auth/reset-password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password }),
          signal: controller.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (!mountedRef.current || activeAbortRef.current !== controller) return;
        if (!res.ok) {
          setError(
            resolveHttpErrorMessage(
              res.status,
              data.error || t("Gagal memperbarui kata sandi.")
            )
          );
          return;
        }
        navigating = true;
        await refreshSession();
        router.replace(postAuthRedirect);
        router.refresh();
        scheduleNavigationRecovery();
        return;
      }

      const endpoint = view === "login" ? "/api/auth/login" : "/api/auth/register";
      const payload =
        view === "login"
          ? { email, password }
          : { email, password, display_name: displayName };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (!mountedRef.current || activeAbortRef.current !== controller) return;
      if (!res.ok) {
        setError(resolveHttpErrorMessage(res.status, data.error));
        return;
      }
      if (data.needs_confirmation) {
        setNotice(
          pickLang(language, {
            id: "Akun dibuat. Cek email konfirmasi Anda sebelum masuk.",
            en: "Account created. Check your confirmation email before signing in.",
          })
        );
        return;
      }
      navigating = true;
      void refreshSession();
      router.replace(postAuthRedirect);
      router.refresh();
      scheduleNavigationRecovery();
    } catch (err) {
      if (!mountedRef.current || activeAbortRef.current !== controller) return;
      const isAbort = err instanceof Error && err.name === "AbortError";
      if (timedOut || isAbort) {
        setError(
          pickLang(language, {
            id: "Permintaan masuk terlalu lama. Periksa koneksi Anda lalu coba lagi.",
            en: "Sign-in request timed out. Check your connection and try again.",
          })
        );
      } else {
        setError(
          pickLang(language, {
            id: "Koneksi gagal. Periksa internet Anda lalu coba lagi.",
            en: "Connection failed. Check your internet and try again.",
          })
        );
      }
    } finally {
      clearTimeout(timeoutId);
      if (activeAbortRef.current === controller) {
        activeAbortRef.current = null;
      }
      if (!navigating) {
        releaseLoading();
      }
    }
  };

  const resetNeedsSession =
    view === "reset" && !sessionLoading && !session?.authenticated;

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header
        className="sticky top-0 z-20 border-b pt-[env(safe-area-inset-top)] backdrop-blur-xl"
        style={{
          backgroundColor: "color-mix(in srgb, var(--background) 88%, transparent)",
          borderColor: "color-mix(in srgb, var(--card-border) 50%, transparent)",
        }}
      >
        <div className="mx-auto flex h-16 max-w-[1160px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <Link
            href="/"
            prefetch={false}
            className="flex items-center gap-2.5 rounded-xl focus-visible:outline-offset-4"
            aria-label="DuitPlus"
          >
            <BrandMark />
            <span className="text-[16px] font-semibold tracking-[-0.025em] text-foreground">
              DuitPlus
            </span>
          </Link>
          <div className="flex items-center gap-2">
            <div
              role="group"
              aria-label={pickLang(language, { id: "Bahasa", en: "Language" })}
              className="inline-flex items-center rounded-full border landing-border-hairline landing-surface-soft p-0.5 text-[11px] font-medium"
            >
              <button
                type="button"
                onClick={() => setLanguage("id")}
                aria-pressed={language === "id"}
                className={`min-h-7 min-w-8 rounded-full px-2.5 transition-colors ${
                  language === "id"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-secondary hover:text-foreground"
                }`}
              >
                ID
              </button>
              <button
                type="button"
                onClick={() => setLanguage("en")}
                aria-pressed={language === "en"}
                className={`min-h-7 min-w-8 rounded-full px-2.5 transition-colors ${
                  language === "en"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-secondary hover:text-foreground"
                }`}
              >
                EN
              </button>
            </div>
            <CompactThemeSwitch />
          </div>
        </div>
      </header>

      <main className="mx-auto flex min-h-[calc(100dvh-65px)] max-w-[440px] items-center px-4 py-10 sm:px-6">
        <section className="landing-card w-full space-y-6 p-6 sm:p-8">
          <div className="space-y-2">
            {mode !== "supabase" && (
              <p className="inline-flex items-center rounded-full border landing-border-hairline landing-surface-soft px-3 py-1 text-[11px] font-medium text-secondary">
                Local Dev Mode
              </p>
            )}
            <h1 className="text-[28px] font-semibold leading-[1.12] tracking-[-0.03em] text-foreground">
              DuitPlus
            </h1>
            <p className="text-sm leading-relaxed text-secondary">
              {pickLang(language, {
                id: "Catat transaksi, kelola akun, dan pahami keuanganmu di satu tempat.",
                en: "Track transactions, manage accounts, and understand your finances in one place.",
              })}
            </p>
          </div>

          {(view === "login" || view === "register") && (
            <div className="segment" role="group" aria-label={t("Masuk")}>
              <button
                type="button"
                aria-pressed={view === "login"}
                onClick={() => switchView("login")}
                className="option"
              >
                {t("Masuk")}
              </button>
              <button
                type="button"
                aria-pressed={view === "register"}
                onClick={() => switchView("register")}
                className="option"
              >
                {t("Daftar")}
              </button>
            </div>
          )}

          {view === "forgot" && (
            <div className="space-y-1">
              <h2 className="text-base font-medium">{t("Atur ulang kata sandi")}</h2>
              <p className="text-xs text-secondary">
                {t("Masukkan email akun Anda untuk menerima tautan pembuatan kata sandi baru.")}
              </p>
            </div>
          )}

          {view === "reset" && (
            <div className="space-y-1">
              <h2 className="text-base font-medium">{t("Buat kata sandi baru")}</h2>
              <p className="text-xs text-secondary">
                {t("Gunakan minimal 8 karakter untuk mengamankan akun Anda.")}
              </p>
            </div>
          )}

          {effectiveError && <InlineFeedback kind="error">{effectiveError}</InlineFeedback>}
          {effectiveNotice && <InlineFeedback kind="success">{effectiveNotice}</InlineFeedback>}

          {resetNeedsSession ? (
            <div className="space-y-3">
              <InlineFeedback kind="error">
                {t("Sesi pemulihan tidak aktif atau sudah kedaluwarsa. Minta tautan baru untuk mengatur kata sandi.")}
              </InlineFeedback>
              <button
                type="button"
                onClick={() => switchView("forgot")}
                className="cta w-full"
              >
                {t("Minta tautan baru")}
              </button>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              {view === "register" && (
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

              {(view === "login" || view === "register" || view === "forgot") && (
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
              )}

              {(view === "login" || view === "register" || view === "reset") && (
                <div className="field">
                  <label htmlFor="login-password">
                    {view === "reset" ? t("Kata sandi baru") : t("Kata sandi")}
                  </label>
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
                      minLength={view === "login" ? 6 : 8}
                      autoComplete={
                        view === "login" ? "current-password" : "new-password"
                      }
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        view === "login"
                          ? "Minimal 6 karakter"
                          : "Minimal 8 karakter"
                      }
                      className="control pl-11 pr-12"
                    />
                    <button
                      type="button"
                      aria-label={
                        showPassword
                          ? "Sembunyikan kata sandi"
                          : "Tampilkan kata sandi"
                      }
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
              )}

              {view === "reset" && (
                <div className="field">
                  <label htmlFor="login-confirm-password">
                    {t("Konfirmasi kata sandi baru")}
                  </label>
                  <div className="relative">
                    <Lock
                      size={18}
                      aria-hidden="true"
                      className="pointer-events-none absolute left-4 top-3.5 text-secondary"
                    />
                    <input
                      id="login-confirm-password"
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Minimal 8 karakter"
                      className="control pl-11"
                    />
                  </div>
                </div>
              )}

              <button type="submit" disabled={loading} className="cta w-full">
                {loading
                  ? t("Memeriksa…")
                  : view === "login"
                    ? pickLang(language, {
                        id: "Masuk ke DuitPlus",
                        en: "Sign in to DuitPlus",
                      })
                    : view === "register"
                      ? pickLang(language, {
                          id: "Buat Akun",
                          en: "Create Account",
                        })
                      : view === "forgot"
                        ? t("Kirim Tautan Reset")
                        : t("Simpan Kata Sandi Baru")}
              </button>
            </form>
          )}

          {view === "login" && (
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => switchView("forgot")}
                className="quiet w-full text-sm"
              >
                {t("Lupa kata sandi?")}
              </button>
              {allowDemoLogin && (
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
            </div>
          )}

          {view === "forgot" && (
            <button
              type="button"
              onClick={() => switchView("login")}
              className="quiet w-full text-sm"
            >
              {t("Kembali ke Masuk")}
            </button>
          )}
        </section>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-background" />}>
      <LoginPageContent />
    </Suspense>
  );
}
