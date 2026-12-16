"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Lock, Mail, Moon, Sun, User } from "lucide-react";
import { useTheme } from "@/components/Providers";
import { BrandMark } from "@/components/AppShell";
import { InlineFeedback } from "@/components/ui/InlineFeedback";

export default function LoginPage() {
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const [tab, setTab] = useState<"login" | "register">("login");
  const [allowDemoLogin, setAllowDemoLogin] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    email?: string;
    password?: string;
    displayName?: string;
  }>({});
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/auth/session")
      .then(async (r) => ({ ok: r.ok, data: await r.json() }))
      .then(({ ok, data }) => {
        if (!ok && data.error) {
          setError(data.error);
          return;
        }
        setAllowDemoLogin(Boolean(data.allow_demo_login));
        if (data.authenticated) router.replace("/");
      })
      .catch(() => {});
  }, [router]);

  const validate = () => {
    const next: { email?: string; password?: string; displayName?: string } = {};
    if (!email.trim() || !email.includes("@")) {
      next.email = "Masukkan alamat email yang valid.";
    }
    if (password.length < 6) {
      next.password = "Kata sandi minimal 6 karakter.";
    }
    if (tab === "register" && !displayName.trim()) {
      next.displayName = "Nama tampilan wajib diisi.";
    }
    setFieldErrors(next);
    return Object.keys(next).length === 0;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!validate()) return;

    setLoading(true);
    try {
      const endpoint = tab === "login" ? "/api/auth/login" : "/api/auth/register";
      const payload =
        tab === "login"
          ? { email: email.trim(), password }
          : { email: email.trim(), password, display_name: displayName.trim() };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const rawErr = typeof data.error === "string" ? data.error : "";
        if (rawErr.toLowerCase().includes("invalid login")) {
          setError("Email atau kata sandi belum cocok. Periksa kembali lalu coba lagi.");
        } else {
          setError(rawErr || "Gagal masuk. Periksa data kamu dan coba lagi.");
        }
        setLoading(false);
        return;
      }
      if (data.needs_confirmation) {
        setNotice(
          "Akun berhasil dibuat. Periksa kotak masuk email kamu untuk mengonfirmasi akun sebelum masuk."
        );
        setLoading(false);
        return;
      }
      router.replace("/");
    } catch {
      setError("Koneksi terganggu. Periksa internet kamu lalu coba lagi.");
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-center px-4 py-8 bg-background text-foreground">
      <div className="w-full max-w-sm mx-auto space-y-5">
        <div className="flex items-center justify-between">
          <div className="inline-flex items-center gap-2.5 text-sm font-semibold text-foreground">
            <BrandMark className="size-9 rounded-xl" />
            <span>Money Tracker+</span>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Ganti ke tema terang" : "Ganti ke tema gelap"}
            className="round bg-muted text-foreground touch-target"
          >
            {theme === "dark" ? (
              <Sun className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>

        <div className="panel p-6 space-y-5">
          <div className="space-y-1.5">
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              Kelola keuanganmu dengan lebih rapi
            </h1>
            <p className="text-xs sm:text-sm text-mutedForeground leading-relaxed">
              Catat pemasukan, pengeluaran, dan perpindahan saldo dalam satu tempat.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Pilih cara masuk atau daftar"
            className="segment"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === "login"}
              onClick={() => {
                setTab("login");
                setError(null);
                setNotice(null);
                setFieldErrors({});
              }}
              className="option touch-target"
            >
              Masuk
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "register"}
              onClick={() => {
                setTab("register");
                setError(null);
                setNotice(null);
                setFieldErrors({});
              }}
              className="option touch-target"
            >
              Buat Akun
            </button>
          </div>

          {error && (
            <InlineFeedback
              variant="error"
              message={error}
              onDismiss={() => setError(null)}
            />
          )}
          {notice && (
            <InlineFeedback
              variant="success"
              message={notice}
              onDismiss={() => setNotice(null)}
            />
          )}

          <form onSubmit={submit} noValidate className="space-y-4">
            {tab === "register" && (
              <div className="space-y-1.5">
                <label htmlFor="login-display-name" className="block text-xs font-medium text-mutedForeground">
                  Nama Tampilan
                </label>
                <div className="relative flex items-center">
                  <User
                    className="w-4 h-4 absolute left-3.5 text-mutedForeground pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="login-display-name"
                    type="text"
                    autoComplete="name"
                    value={displayName}
                    onChange={(e) => {
                      setDisplayName(e.target.value);
                      if (fieldErrors.displayName) {
                        setFieldErrors({ ...fieldErrors, displayName: undefined });
                      }
                    }}
                    placeholder="Contoh: Imad"
                    aria-invalid={Boolean(fieldErrors.displayName)}
                    className="control pl-10 touch-target"
                  />
                </div>
                {fieldErrors.displayName && (
                  <p role="alert" className="text-xs text-expense">
                    {fieldErrors.displayName}
                  </p>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="login-email" className="block text-xs font-medium text-mutedForeground">
                Email
              </label>
              <div className="relative flex items-center">
                <Mail
                  className="w-4 h-4 absolute left-3.5 text-mutedForeground pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (fieldErrors.email) setFieldErrors({ ...fieldErrors, email: undefined });
                  }}
                  placeholder="nama@email.com"
                  aria-invalid={Boolean(fieldErrors.email)}
                  className="control pl-10 touch-target"
                />
              </div>
              {fieldErrors.email && (
                <p role="alert" className="text-xs text-expense">
                  {fieldErrors.email}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="login-password" className="block text-xs font-medium text-mutedForeground">
                Kata Sandi
              </label>
              <div className="relative flex items-center">
                <Lock
                  className="w-4 h-4 absolute left-3.5 text-mutedForeground pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={tab === "login" ? "current-password" : "new-password"}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (fieldErrors.password) {
                      setFieldErrors({ ...fieldErrors, password: undefined });
                    }
                  }}
                  placeholder="Minimal 6 karakter"
                  aria-invalid={Boolean(fieldErrors.password)}
                  className="control pl-10 pr-12 touch-target"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                  className="absolute right-1 inline-flex items-center justify-center rounded-full text-mutedForeground hover:text-foreground touch-target"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              {fieldErrors.password && (
                <p role="alert" className="text-xs text-expense">
                  {fieldErrors.password}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={loading}
              className="cta w-full py-3 touch-target disabled:opacity-60"
            >
              {loading
                ? tab === "login"
                  ? "Sedang masuk..."
                  : "Membuat akun..."
                : tab === "login"
                  ? "Masuk"
                  : "Buat Akun"}
            </button>
          </form>

          {allowDemoLogin && tab === "login" && (
            <button
              type="button"
              onClick={() => {
                setEmail("demo@moneytracker.local");
                setPassword("DemoPass123!");
                setFieldErrors({});
                setError(null);
              }}
              className="quiet w-full text-xs touch-target"
            >
              Isi Akun Demo Lokal (Dev/Test)
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
