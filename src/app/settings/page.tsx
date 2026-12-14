"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Copy, KeyRound, RefreshCw, ShieldAlert } from "lucide-react";
import type { Profile } from "@/domain/types";

interface TokenItem {
  id: string;
  label: string;
  token_prefix: string;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export default function SettingsPage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [tokens, setTokens] = useState<TokenItem[]>([]);
  const [tokenLabel, setTokenLabel] = useState("iPhone 15 Pro Shortcut");
  const [newlyCreatedToken, setNewlyCreatedToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [cycleType, setCycleType] = useState<"calendar" | "payday">("calendar");
  const [paydayDay, setPaydayDay] = useState(25);
  const [msg, setMsg] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    const [sessRes, tokRes] = await Promise.all([
      fetch("/api/auth/session").then((r) => r.json()),
      fetch("/api/tokens").then((r) => r.json()),
    ]);
    if (sessRes.profile) {
      setProfile(sessRes.profile);
      setDisplayName(sessRes.profile.display_name);
      setCycleType(sessRes.profile.monthly_cycle_type);
      setPaydayDay(sessRes.profile.payday_day);
    }
    setTokens(tokRes.tokens ?? []);
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/auth/session", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        display_name: displayName,
        monthly_cycle_type: cycleType,
        payday_day: Number(paydayDay),
      }),
    });
    if (res.ok) {
      setMsg("Profil & siklus anggaran tersimpan.");
      await loadSettings();
    }
  };

  const generateToken = async (rotateId?: string) => {
    const res = await fetch("/api/tokens", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        label: tokenLabel || "iPhone Shortcut",
        rotate_token_id: rotateId,
      }),
    });
    const json = await res.json();
    if (res.ok && json.raw_token) {
      setNewlyCreatedToken(json.raw_token);
      setCopied(false);
      await loadSettings();
    }
  };

  const revokeToken = async (id: string) => {
    const res = await fetch(`/api/tokens/${id}`, { method: "DELETE" });
    if (res.ok) await loadSettings();
  };

  return (
    <div className="space-y-5 max-w-3xl">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Pengaturan &amp; Apple Shortcut</h1>
        <p className="text-xs text-mutedForeground">
          Preferensi siklus bulanan (WIB / IDR) dan token personal revocable untuk iPhone Shortcut.
        </p>
      </div>

      {msg && (
        <div className="p-3 rounded-xl border border-emerald-300 bg-emerald-50 text-xs text-emerald-700">
          {msg}
        </div>
      )}

      {/* Profile Preferences */}
      <form onSubmit={saveProfile} className="rounded-xl border border-cardBorder bg-card p-4 space-y-3">
        <h2 className="text-sm font-semibold">Preferensi Profil</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block text-mutedForeground mb-1">Nama Tampilan</label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-cardBorder bg-background text-sm touch-target"
            />
          </div>
          <div>
            <label className="block text-mutedForeground mb-1">Siklus Bulanan</label>
            <select
              value={cycleType}
              onChange={(e) => setCycleType(e.target.value as "calendar" | "payday")}
              className="w-full px-3 py-2 rounded-lg border border-cardBorder bg-background text-sm touch-target"
            >
              <option value="calendar">Awal Bulan (Kalender)</option>
              <option value="payday">Tanggal Gajian (Payday)</option>
            </select>
          </div>
          <div>
            <label className="block text-mutedForeground mb-1">Tanggal Gajian</label>
            <input
              type="number"
              min={1}
              max={31}
              value={paydayDay}
              onChange={(e) => setPaydayDay(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg border border-cardBorder bg-background text-sm touch-target"
            />
          </div>
        </div>
        <div className="text-xs text-mutedForeground">
          Default mata uang: <strong>{profile?.default_currency ?? "IDR"}</strong> • Zona waktu:{" "}
          <strong>{profile?.timezone ?? "Asia/Jakarta"}</strong>
        </div>
        <button
          type="submit"
          className="px-4 py-2 rounded-xl bg-primary text-primaryForeground text-xs font-semibold touch-target"
        >
          Simpan Preferensi
        </button>
      </form>

      {/* Personal API Tokens for Apple Shortcut */}
      <section className="rounded-xl border border-cardBorder bg-card p-4 space-y-4">
        <div>
          <h2 className="text-sm font-semibold">Token Personal Apple Shortcut</h2>
          <p className="text-xs text-mutedForeground mt-0.5">
            Hanya hash SHA-256 yang disimpan di database. Jangan pernah menaruh Supabase Service Role Key di Apple Shortcut.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={tokenLabel}
            onChange={(e) => setTokenLabel(e.target.value)}
            placeholder="Label perangkat (mis. iPhone Shortcut)"
            className="flex-1 min-w-[200px] px-3 py-2 rounded-lg border border-cardBorder bg-background text-sm touch-target"
          />
          <button
            type="button"
            onClick={() => generateToken()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-primaryForeground text-xs font-semibold touch-target"
          >
            <KeyRound className="w-4 h-4" />
            <span>Buat Token Baru</span>
          </button>
        </div>

        {newlyCreatedToken && (
          <div className="p-3 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 space-y-2 text-xs">
            <div className="font-semibold flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-amber-600" />
              <span>Salin token ini sekarang — tidak akan ditampilkan lagi:</span>
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 p-2 rounded bg-background border border-cardBorder font-mono break-all">
                {newlyCreatedToken}
              </code>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(newlyCreatedToken).catch(() => {});
                  setCopied(true);
                }}
                className="px-3 py-2 rounded-lg border border-cardBorder bg-card font-semibold touch-target inline-flex items-center gap-1"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{copied ? "Tersalin" : "Salin"}</span>
              </button>
            </div>
          </div>
        )}

        <div className="divide-y divide-cardBorder">
          {tokens.length === 0 ? (
            <p className="text-xs text-mutedForeground py-2">Belum ada token aktif.</p>
          ) : (
            tokens.map((t) => (
              <div key={t.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-medium">
                    {t.label}{" "}
                    <code className="text-mutedForeground">({t.token_prefix}...)</code>
                  </div>
                  <div className="text-mutedForeground">
                    {t.revoked_at
                      ? `Dicabut pada ${t.revoked_at.slice(0, 10)}`
                      : t.last_used_at
                        ? `Terakhir dipakai ${t.last_used_at.slice(0, 16).replace("T", " ")}`
                        : "Belum pernah dipakai"}
                  </div>
                </div>
                {!t.revoked_at && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => generateToken(t.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-cardBorder hover:bg-muted touch-target"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Rotate</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => revokeToken(t.id)}
                      className="px-2.5 py-1.5 rounded-lg border border-red-300 text-red-600 hover:bg-red-50 touch-target"
                    >
                      Cabut
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        {/* Concise Apple Shortcut Contract Preview */}
        <div className="p-3 rounded-lg bg-muted text-xs space-y-1 font-mono">
          <div>POST /api/shortcut/ingest (atau Supabase Edge Function /functions/v1/shortcut-ingest)</div>
          <div>Headers: Authorization: Bearer &lt;token&gt;, Idempotency-Key: &lt;UUID&gt;</div>
          <div>JSON: {"{ \"mode\": \"shortcut_text\", \"text\": \"Kopi 25 ribu pakai BCA\" }"}</div>
        </div>
      </section>
    </div>
  );
}
