"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Camera,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Moon,
  RefreshCw,
  ShieldAlert,
  Sun,
  Trash2,
} from "lucide-react";
import type { AuditLog, Profile, ReceiptUpload, TransactionStatus } from "@/domain/types";
import { useBalanceVisibility, useTheme } from "@/components/Providers";
import { PageHeader } from "@/components/ui/PageHeader";
import { InlineFeedback } from "@/components/ui/InlineFeedback";
import { EmptyState } from "@/components/ui/EmptyState";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { StatusBadge } from "@/components/ui/StatusBadge";
import {
  formatAuditActionLabel,
  formatAuditEntityLabel,
} from "@/components/ui/formatters";

interface ReceiptListItem extends ReceiptUpload {
  linked_transaction_id: string | null;
  linked_transaction_status: TransactionStatus | null;
}

interface TokenItem {
  id: string;
  label: string;
  token_prefix: string;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

const RETENTION_LABELS: Record<ReceiptUpload["retention_policy"], string> = {
  keep: "Disimpan privat",
  delete_after_extraction: "Hapus setelah ekstraksi",
  delete_after_confirm: "Hapus setelah dicatat",
};

function sanitizeClientMetadata(meta: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!meta) return null;
  const copy: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    const low = k.toLowerCase();
    if (
      low.includes("token") ||
      low.includes("secret") ||
      low.includes("password") ||
      low.includes("storage_path")
    ) {
      continue;
    }
    copy[k] = v;
  }
  return Object.keys(copy).length > 0 ? copy : null;
}

export default function SettingsPage() {
  const { theme, setTheme } = useTheme();
  const { hideBalance, toggleHideBalance } = useBalanceVisibility();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [userEmail, setUserEmail] = useState<string>("");
  const [aiAvailable, setAiAvailable] = useState<boolean | null>(null);
  const [tokens, setTokens] = useState<TokenItem[]>([]);
  const [tokenLabel, setTokenLabel] = useState("iPhone 15 Pro Shortcut");
  const [newlyCreatedToken, setNewlyCreatedToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [displayName, setDisplayName] = useState("");
  const [cycleType, setCycleType] = useState<"calendar" | "payday">("calendar");
  const [paydayDay, setPaydayDay] = useState(25);
  const [receipts, setReceipts] = useState<ReceiptListItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  const [confirmAction, setConfirmAction] = useState<
    | { type: "revoke_token"; token: TokenItem }
    | { type: "delete_receipt"; receipt: ReceiptListItem }
    | null
  >(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    const [sessRes, tokRes, recRes, auditRes] = await Promise.all([
      fetch("/api/auth/session").then((r) => r.json()),
      fetch("/api/tokens").then((r) => r.json()),
      fetch("/api/receipts").then((r) => r.json()),
      fetch("/api/audit-logs?limit=20").then((r) => r.json()),
    ]);
    setAiAvailable(Boolean(sessRes?.ai_available));
    if (sessRes?.user?.email) setUserEmail(sessRes.user.email);
    if (sessRes.profile) {
      setProfile(sessRes.profile);
      setDisplayName(sessRes.profile.display_name);
      setCycleType(sessRes.profile.monthly_cycle_type);
      setPaydayDay(sessRes.profile.payday_day);
    }
    setTokens(tokRes.tokens ?? []);
    setReceipts(recRes.receipts ?? []);
    setAuditLogs(auditRes.audit_logs ?? []);
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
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
      setMsg("Profil dan preferensi keuangan tersimpan.");
      await loadSettings();
    } else {
      setErr("Gagal menyimpan pengaturan profil.");
    }
  };

  const generateToken = async (rotateId?: string) => {
    setErr(null);
    setMsg(null);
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
    } else {
      setErr("Gagal membuat token baru.");
    }
  };

  const executeConfirm = async () => {
    if (!confirmAction) return;
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      if (confirmAction.type === "revoke_token") {
        const res = await fetch(`/api/tokens/${confirmAction.token.id}`, { method: "DELETE" });
        if (!res.ok) {
          setErr("Gagal mencabut token.");
          return;
        }
        setMsg(`Token "${confirmAction.token.label}" dicabut dan tidak bisa dipakai lagi.`);
      } else if (confirmAction.type === "delete_receipt") {
        const res = await fetch(`/api/receipts/${confirmAction.receipt.id}`, { method: "DELETE" });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          setErr(typeof json.error === "string" ? json.error : "Struk tidak dapat dihapus.");
          return;
        }
        setMsg("Struk dan file gambarnya dihapus dengan aman.");
      }
      setConfirmAction(null);
      await loadSettings();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5 max-w-3xl mx-auto">
      <PageHeader
        title="Pengaturan"
        description="Kelola profil, preferensi anggaran, tampilan, Apple Shortcut, file struk, dan aktivitas akun."
      />

      {err && <InlineFeedback variant="error" message={err} onDismiss={() => setErr(null)} />}
      {msg && <InlineFeedback variant="success" message={msg} onDismiss={() => setMsg(null)} />}

      {/* 1. Profil & 2. Preferensi Keuangan */}
      <form onSubmit={saveProfile} className="panel p-5 sm:p-7 space-y-5">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Profil</h2>
            {userEmail && <span className="text-xs text-mutedForeground">{userEmail}</span>}
          </div>
          <div className="space-y-1.5 max-w-sm">
            <label htmlFor="settings-display-name" className="block text-xs font-medium text-mutedForeground">
              Nama Tampilan
            </label>
            <input
              id="settings-display-name"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="control touch-target"
            />
          </div>
        </div>

        <div className="pt-4 border-t border-cardBorder/60 space-y-3">
          <h2 className="text-base font-semibold">Preferensi Keuangan</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="space-y-1.5">
              <label htmlFor="settings-cycle-type" className="block font-medium text-mutedForeground">
                Siklus Bulanan
              </label>
              <select
                id="settings-cycle-type"
                value={cycleType}
                onChange={(e) => setCycleType(e.target.value as "calendar" | "payday")}
                className="control touch-target"
              >
                <option value="calendar">Awal Bulan (Kalender)</option>
                <option value="payday">Tanggal Gajian</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="settings-payday-day" className="block font-medium text-mutedForeground">
                Tanggal Gajian
              </label>
              <input
                id="settings-payday-day"
                type="number"
                min={1}
                max={31}
                value={paydayDay}
                onChange={(e) => setPaydayDay(Number(e.target.value))}
                className="control touch-target"
              />
            </div>
          </div>
          <div className="text-xs text-mutedForeground">
            Mata uang utama: <strong>{profile?.default_currency ?? "IDR"}</strong> • Zona waktu:{" "}
            <strong>WIB ({profile?.timezone ?? "Asia/Jakarta"})</strong>
          </div>
        </div>

        <button type="submit" className="cta px-5 py-2.5 text-xs sm:text-sm touch-target">
          Simpan Profil &amp; Preferensi
        </button>
      </form>

      {/* 3. Tampilan */}
      <section className="panel p-5 sm:p-7 divide-y divide-cardBorder/60 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Tampilan</h2>
            <p className="text-xs text-mutedForeground mt-0.5">
              Pilih tema terang atau gelap yang paling nyaman untuk mata.
            </p>
          </div>
          <div className="segment w-full sm:w-64" role="group" aria-label="Tema tampilan">
            <button
              type="button"
              aria-pressed={theme === "light"}
              onClick={() => setTheme("light")}
              className="option touch-target"
            >
              <Sun className="w-4 h-4" aria-hidden="true" />
              <span>Tema Terang</span>
            </button>
            <button
              type="button"
              aria-pressed={theme === "dark"}
              onClick={() => setTheme("dark")}
              className="option touch-target"
            >
              <Moon className="w-4 h-4" aria-hidden="true" />
              <span>Tema Gelap</span>
            </button>
          </div>
        </div>

        <div className="pt-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-medium text-foreground">
              {hideBalance ? "Nominal disembunyikan" : "Nominal ditampilkan"}
            </div>
            <p className="text-xs text-mutedForeground">
              Preferensi tampilan saldo pada perangkat ini.
            </p>
          </div>
          <button
            type="button"
            onClick={toggleHideBalance}
            aria-label={hideBalance ? "Tampilkan saldo" : "Sembunyikan saldo"}
            className="quiet text-xs px-4 py-2 touch-target"
          >
            {hideBalance ? (
              <>
                <Eye className="w-4 h-4" aria-hidden="true" />
                <span>Tampilkan</span>
              </>
            ) : (
              <>
                <EyeOff className="w-4 h-4" aria-hidden="true" />
                <span>Sembunyikan</span>
              </>
            )}
          </button>
        </div>
      </section>

      {/* 4. Apple Shortcut / Personal API Tokens */}
      <section className="panel p-5 sm:p-7 space-y-4">
        <div>
          <h2 className="text-base font-semibold">Apple Shortcut &amp; Token API</h2>
          <p className="text-xs text-mutedForeground mt-0.5">
            Gunakan token personal ini agar iPhone Shortcut dapat mengirim draft transaksi secara aman. Kamu dapat mencabut aksesnya kapan saja.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2.5">
          <div className="flex-1 min-w-[200px] space-y-1.5">
            <label htmlFor="settings-token-label" className="block text-xs font-medium text-mutedForeground">
              Nama Perangkat
            </label>
            <input
              id="settings-token-label"
              type="text"
              value={tokenLabel}
              onChange={(e) => setTokenLabel(e.target.value)}
              placeholder="Mis. iPhone 15 Pro Shortcut"
              className="control touch-target"
            />
          </div>
          <button
            type="button"
            onClick={() => generateToken()}
            className="cta px-4 py-2.5 text-xs touch-target"
          >
            <KeyRound className="w-4 h-4" aria-hidden="true" />
            <span>Buat Token Baru</span>
          </button>
        </div>

        {newlyCreatedToken && (
          <div className="p-4 rounded-2xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="font-semibold flex items-center gap-1.5 text-amber-900 dark:text-amber-200">
                <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
                <span>Salin token ini sekarang — hanya tampil satu kali!</span>
              </div>
              <button
                type="button"
                onClick={() => setNewlyCreatedToken(null)}
                className="text-xs underline font-semibold touch-target px-2"
              >
                Tutup
              </button>
            </div>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <code className="flex-1 p-3 rounded-xl bg-background border border-cardBorder font-mono break-all text-xs">
                {newlyCreatedToken}
              </code>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(newlyCreatedToken).catch(() => {});
                  setCopied(true);
                }}
                className="quiet text-xs px-4 py-2.5 touch-target shrink-0"
              >
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{copied ? "Tersalin!" : "Salin Token"}</span>
              </button>
            </div>
          </div>
        )}

        <div className="divide-y divide-cardBorder/60">
          {tokens.length === 0 ? (
            <EmptyState
              icon={<KeyRound className="w-5 h-5" aria-hidden="true" />}
              title="Belum ada token Shortcut"
              description="Buat token untuk menghubungkan catatan cepat atau dikte suara dari iPhone."
            />
          ) : (
            tokens.map((t) => (
              <div
                key={t.id}
                className="py-3.5 flex flex-wrap items-center justify-between gap-2.5 text-xs"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="font-semibold flex items-center gap-2 flex-wrap">
                    <span>{t.label}</span>
                    <code className="text-mutedForeground font-mono">({t.token_prefix}...)</code>
                    {t.revoked_at ? (
                      <StatusBadge tone="voided" label="Dicabut" />
                    ) : (
                      <StatusBadge tone="active" label="Aktif" />
                    )}
                  </div>
                  <div className="text-mutedForeground tabular-nums">
                    Dibuat {t.created_at.slice(0, 10)} •{" "}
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
                      className="quiet text-xs px-3.5 py-2 touch-target"
                    >
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Ganti Token</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmAction({ type: "revoke_token", token: t })}
                      className="quiet text-xs px-3.5 py-2 text-expense border-red-300/80 dark:border-red-900/70 hover:bg-red-50 dark:hover:bg-red-950/30 touch-target"
                    >
                      Cabut
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        <details className="rounded-2xl border border-cardBorder bg-muted/40 p-3.5 text-xs">
          <summary className="cursor-pointer font-semibold text-foreground select-none">
            Panduan Teknis Setup Apple Shortcut
          </summary>
          <div className="mt-2.5 space-y-1.5 font-mono text-[11px] text-mutedForeground overflow-x-auto">
            <div>Endpoint: POST /api/shortcut/ingest (atau /functions/v1/shortcut-ingest)</div>
            <div>Headers: Authorization: Bearer &lt;token&gt;, Idempotency-Key: &lt;UUID&gt;</div>
            <div>Body JSON: {"{ \"mode\": \"shortcut_text\", \"text\": \"Kopi 25 ribu pakai BCA\" }"}</div>
          </div>
        </details>
      </section>

      {/* 5. Daftar Struk */}
      <section className="panel p-5 sm:p-7 space-y-3.5">
        <div>
          <h2 className="text-base font-semibold">Daftar Struk</h2>
          <p className="text-xs text-mutedForeground mt-0.5">
            Struk yang tertaut ke transaksi tercatat dilindungi agar bukti pembukuan tidak hilang.
          </p>
        </div>

        {aiAvailable === false && (
          <InlineFeedback
            variant="info"
            message="AI belum diaktifkan — pembacaan isi struk otomatis belum aktif. File struk yang sudah ada tetap dapat dikelola di sini."
          />
        )}

        <div className="divide-y divide-cardBorder/60 text-xs">
          {receipts.length === 0 ? (
            <EmptyState
              icon={<Camera className="w-5 h-5" aria-hidden="true" />}
              title="Belum ada file struk tersimpan"
              description="File struk yang tersimpan di penyimpanan privatmu akan tampil di daftar ini."
            />
          ) : (
            receipts.map((r) => {
              const isProtected = r.linked_transaction_status === "posted";
              return (
                <div key={r.id} className="py-3.5 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-semibold text-sm truncate text-foreground">
                      {r.original_filename}
                    </div>
                    <div className="text-mutedForeground flex flex-wrap items-center gap-x-1.5 gap-y-0.5 tabular-nums">
                      <span>Diunggah {r.created_at.slice(0, 10)}</span>
                      <span>•</span>
                      <span>{RETENTION_LABELS[r.retention_policy] ?? r.retention_policy}</span>
                      <span>•</span>
                      <span>
                        {r.linked_transaction_id
                          ? `Tertaut #${r.linked_transaction_id.slice(0, 8)} (${
                              r.linked_transaction_status === "posted" ? "Tercatat" : "Draft"
                            })`
                          : "Belum tertaut transaksi"}
                      </span>
                    </div>
                  </div>
                  {isProtected ? (
                    <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-muted text-mutedForeground text-[11px] font-medium">
                      <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>Terlindungi</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmAction({ type: "delete_receipt", receipt: r })}
                      aria-label={`Hapus struk ${r.original_filename}`}
                      className="round border border-cardBorder hover:text-expense touch-target shrink-0"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* 6. Audit Aktivitas (Read-Only) */}
      <section className="panel p-5 sm:p-7 space-y-3.5">
        <div>
          <h2 className="text-base font-semibold">Audit Aktivitas (Read-Only)</h2>
          <p className="text-xs text-mutedForeground mt-0.5">
            Catatan riwayat perubahan sensitif untuk membantu memastikan integritas pencatatan keuanganmu.
          </p>
        </div>
        <div className="divide-y divide-cardBorder/60 text-xs">
          {auditLogs.length === 0 ? (
            <p className="text-mutedForeground py-3">Belum ada catatan aktivitas.</p>
          ) : (
            auditLogs.map((l) => {
              const safeMeta = sanitizeClientMetadata(l.metadata);
              return (
                <div key={l.id} className="py-3 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 font-medium text-foreground">
                      <span>{formatAuditActionLabel(l.action)}</span> •{" "}
                      <span>{formatAuditEntityLabel(l.entity_type)}</span>{" "}
                      <span className="text-mutedForeground tabular-nums">
                        #{l.entity_id.slice(0, 8)}
                      </span>
                    </div>
                    <div className="text-mutedForeground tabular-nums shrink-0">
                      {l.created_at.slice(0, 19).replace("T", " ")} WIB
                    </div>
                  </div>
                  {l.reason && <div className="text-mutedForeground">Alasan: {l.reason}</div>}
                  {safeMeta && (
                    <details className="text-[11px] text-mutedForeground">
                      <summary className="cursor-pointer hover:text-foreground">Detail teknis</summary>
                      <pre className="mt-1 p-2.5 rounded-xl bg-muted overflow-x-auto font-mono">
                        {JSON.stringify(safeMeta, null, 2)}
                      </pre>
                    </details>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={
          confirmAction?.type === "revoke_token"
            ? "Cabut token Apple Shortcut?"
            : "Hapus file struk?"
        }
        description={
          confirmAction?.type === "revoke_token"
            ? `Token "${confirmAction.token.label}" akan segera dinonaktifkan dan perangkat yang memakainya tidak lagi bisa mengirim transaksi.`
            : `File "${confirmAction?.receipt.original_filename || "struk"}" akan dihapus permanen dari penyimpanan privat.`
        }
        confirmLabel={confirmAction?.type === "revoke_token" ? "Cabut Token" : "Hapus Struk"}
        variant="danger"
        busy={busy}
        onCancel={() => setConfirmAction(null)}
        onConfirm={executeConfirm}
      />
    </div>
  );
}
