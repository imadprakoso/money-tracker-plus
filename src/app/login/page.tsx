"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Lock, Mail, User } from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const [tab, setTab] = useState<"login" | "register">("login");
  const [mode, setMode] = useState<"local" | "supabase">("supabase");
  const [allowDemoLogin, setAllowDemoLogin] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("Owner");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/auth/session")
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
      const data = await res.json();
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
      router.replace("/");
    } catch {
      setError("Koneksi gagal. Coba lagi.");
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-8 bg-background text-foreground">
      <div className="w-full max-w-sm bg-card border border-cardBorder rounded-2xl p-6 shadow-sm">
        <div className="mb-5">
          <div className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-muted text-mutedForeground mb-2">
            {mode === "supabase" ? "Supabase Auth" : "Local Dev Mode"}
          </div>
          <h1 className="text-xl font-bold tracking-tight">Money Tracker+</h1>
          <p className="text-xs text-mutedForeground mt-1">
            Buku kas pribadi cepat dengan saldo integer &amp; draft reviewable.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-muted mb-4">
          <button
            type="button"
            onClick={() => {
              setTab("login");
              setError(null);
            }}
            className={`py-2 rounded-lg text-xs font-semibold touch-target ${
              tab === "login" ? "bg-card text-foreground shadow-sm" : "text-mutedForeground"
            }`}
          >
            Masuk
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("register");
              setError(null);
            }}
            className={`py-2 rounded-lg text-xs font-semibold touch-target ${
              tab === "register" ? "bg-card text-foreground shadow-sm" : "text-mutedForeground"
            }`}
          >
            Daftar Baru
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-lg border border-red-300 bg-red-50 dark:bg-red-950/30 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
        {notice && (
          <div className="mb-4 p-3 rounded-lg border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-700 dark:text-emerald-300">
            {notice}
          </div>
        )}

        <form onSubmit={submit} className="space-y-3">
          {tab === "register" && (
            <div>
              <label className="block text-xs font-medium mb-1">Nama Tampilan</label>
              <div className="relative">
                <User className="w-4 h-4 absolute left-3 top-3 text-mutedForeground" />
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-cardBorder bg-background text-sm touch-target focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium mb-1">Email</label>
            <div className="relative">
              <Mail className="w-4 h-4 absolute left-3 top-3 text-mutedForeground" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nama@email.com"
                className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-cardBorder bg-background text-sm touch-target focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Password</label>
            <div className="relative">
              <Lock className="w-4 h-4 absolute left-3 top-3 text-mutedForeground" />
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimal 6 karakter"
                className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-cardBorder bg-background text-sm touch-target focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-lg bg-primary text-primaryForeground font-semibold text-sm touch-target disabled:opacity-60"
          >
            {loading ? "Memproses..." : tab === "login" ? "Masuk ke Ledger" : "Buat Akun"}
          </button>
        </form>

        {allowDemoLogin && tab === "login" && (
          <button
            type="button"
            onClick={() => {
              setEmail("demo@moneytracker.local");
              setPassword("DemoPass123!");
            }}
            className="mt-3 w-full py-2 rounded-lg border border-cardBorder text-xs font-medium text-mutedForeground hover:bg-muted touch-target"
          >
            Isi Akun Demo Lokal (Dev/Test)
          </button>
        )}
      </div>
    </div>
  );
}
