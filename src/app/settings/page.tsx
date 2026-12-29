"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ChevronRight,
  ClipboardList,
  FileUp,
  Image as ImageIcon,
  Trash2,
} from "lucide-react";
import type {
  AuditLog,
  Profile,
  ReceiptUpload,
  TransactionStatus,
} from "@/domain/types";
import { useApp } from "@/components/Providers";
import { PageHeader } from "@/components/ui/PageHeader";
import { InlineFeedback } from "@/components/ui/Feedback";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { VisibilityButton } from "@/components/ui/VisibilityButton";
import { ThemeSwitch } from "@/components/Navigation";
import { RegionalPreferences } from "@/components/settings/RegionalPreferences";
import { AISettingsPanel } from "@/components/settings/AISettingsPanel";
import {
  AppleShortcutsPanel,
  type ShortcutTokenItem,
} from "@/components/settings/AppleShortcutsPanel";
import { PwaInstallPanel } from "@/components/settings/PwaInstallPanel";

interface ReceiptListItem extends ReceiptUpload {
  linked_transaction_id: string | null;
  linked_transaction_status: TransactionStatus | null;
}

export default function SettingsPage() {
  const { currency, hidden, refreshSession, t } = useApp();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [tokens, setTokens] = useState<ShortcutTokenItem[]>([]);
  const [displayName, setDisplayName] = useState("");
  const [cycleType, setCycleType] = useState<"calendar" | "payday">("calendar");
  const [paydayDay, setPaydayDay] = useState(25);
  const [receipts, setReceipts] = useState<ReceiptListItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [hasActiveBookData, setHasActiveBookData] = useState(true);
  const [confirmDeleteReceiptId, setConfirmDeleteReceiptId] = useState<
    string | null
  >(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    const [sessRes, tokRes, recRes, auditRes, accRes, txRes] = await Promise.all([
      fetch("/api/auth/session", { cache: "no-store" }).then((r) => r.json()),
      fetch("/api/tokens", { cache: "no-store" }).then((r) => r.json()),
      fetch("/api/receipts", { cache: "no-store" }).then((r) => r.json()),
      fetch("/api/audit-logs?limit=20", { cache: "no-store" }).then((r) =>
        r.json()
      ),
      fetch("/api/accounts?includeArchived=true", { cache: "no-store" }).then((r) =>
        r.json()
      ),
      fetch("/api/transactions", { cache: "no-store" }).then((r) => r.json()),
    ]);
    if (sessRes.profile) {
      setProfile(sessRes.profile);
      setDisplayName(sessRes.profile.display_name);
      setCycleType(sessRes.profile.monthly_cycle_type);
      setPaydayDay(sessRes.profile.payday_day);
    }
    setTokens(tokRes.tokens ?? []);
    setReceipts(recRes.receipts ?? []);
    setAuditLogs(auditRes.audit_logs ?? []);

    const accs = (accRes.accounts ?? []) as Array<{ currency: string }>;
    const txs = (txRes.transactions ?? []) as Array<{ currency: string }>;
    setHasActiveBookData(
      accs.some((a) => a.currency === currency) ||
        txs.some((x) => x.currency === currency)
    );
  }, [currency]);

  useEffect(() => {
    void loadSettings();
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
      setMsg("Profil & siklus anggaran tersimpan.");
      await refreshSession();
      await loadSettings();
    } else {
      setErr("Gagal menyimpan profil.");
    }
  };

  const deleteReceipt = async (id: string) => {
    setErr(null);
    setMsg(null);
    const res = await fetch(`/api/receipts/${id}`, { method: "DELETE" });
    const json = await res.json().catch(() => ({}));
    setConfirmDeleteReceiptId(null);
    if (!res.ok) {
      setErr(
        typeof json.error === "string"
          ? json.error
          : "Struk tidak dapat dihapus."
      );
      return;
    }
    setMsg("Struk dihapus dengan aman.");
    await loadSettings();
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Pengaturan"
        subtitle="Preferensi regional, tampilan, profil, Apple Shortcut, dan jejak audit"
      />

      {err && <InlineFeedback kind="error">{err}</InlineFeedback>}
      {msg && <InlineFeedback kind="success">{msg}</InlineFeedback>}

      <RegionalPreferences hasActiveBookData={hasActiveBookData} />

      <section aria-labelledby="appearance-heading" className="space-y-3">
        <h2 id="appearance-heading" className="px-1 text-lg font-medium">
          {t("Tema tampilan")}
        </h2>
        <div className="panel divide-y px-5 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3 py-4">
            <span>{t("Tema tampilan")}</span>
            <div className="w-full sm:w-60">
              <ThemeSwitch />
            </div>
          </div>
          <div className="flex items-center justify-between py-4">
            <span>
              {t(hidden ? "Nominal disembunyikan" : "Nominal ditampilkan")}
            </span>
            <VisibilityButton />
          </div>
          <Link
            href="/import"
            className="flex min-h-12 items-center gap-3 py-4 hover:text-primary"
          >
            <FileUp size={19} aria-hidden="true" />
            <span>{t("Impor CSV")}</span>
            <ChevronRight size={18} className="ml-auto text-secondary" aria-hidden="true" />
          </Link>
        </div>
      </section>

      <section aria-labelledby="profile-heading" className="space-y-3">
        <h2 id="profile-heading" className="px-1 text-lg font-medium">
          {t("Profil")}
        </h2>
        <form onSubmit={saveProfile} className="panel space-y-4 p-5 sm:p-6">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="field">
              <span>{t("Nama tampilan")}</span>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="control"
              />
            </label>
            <label className="field">
              <span>Siklus Bulanan</span>
              <select
                value={cycleType}
                onChange={(e) =>
                  setCycleType(e.target.value as "calendar" | "payday")
                }
                className="control"
              >
                <option value="calendar">Awal Bulan (Kalender)</option>
                <option value="payday">Tanggal Gajian (Payday)</option>
              </select>
            </label>
            <label className="field">
              <span>Tanggal Gajian</span>
              <input
                type="number"
                min={1}
                max={31}
                value={paydayDay}
                onChange={(e) => setPaydayDay(Number(e.target.value))}
                className="control tabular-nums"
              />
            </label>
          </div>
          <div className="text-xs text-secondary">
            Buku aktif: <strong>{profile?.default_currency ?? currency}</strong> ·{" "}
            Zona waktu: <strong>{profile?.timezone ?? "Asia/Jakarta"}</strong>
          </div>
          <button type="submit" className="cta">
            Simpan Preferensi
          </button>
        </form>
      </section>

      <section aria-labelledby="integrations-heading" className="space-y-3">
        <h2 id="integrations-heading" className="px-1 text-lg font-medium">
          {t("Integrasi & AI")}
        </h2>

        <div className="panel divide-y px-5 sm:px-6">
          <AISettingsPanel />

          <PwaInstallPanel />

          <AppleShortcutsPanel
            tokens={tokens}
            onTokensChanged={loadSettings}
            onError={setErr}
          />

          <div className="space-y-3 py-5">
            <div className="flex items-start gap-3">
              <ImageIcon
                size={20}
                className="mt-0.5 shrink-0 text-secondary"
                aria-hidden="true"
              />
              <div>
                <h3 className="font-medium">{t("Kelola struk")}</h3>
                <p className="mt-1 text-sm text-secondary">
                  Struk yang tertaut ke transaksi posted terlindungi; hanya struk tanpa link atau milik draf yang dapat dihapus.
                </p>
              </div>
            </div>
            <div className="divide-y text-xs">
              {receipts.length === 0 ? (
                <p className="py-2 text-secondary">Belum ada struk tersimpan.</p>
              ) : (
                receipts.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between gap-2 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium">{r.original_filename}</p>
                      <p className="text-secondary">
                        {r.status} ·{" "}
                        {r.linked_transaction_id
                          ? `Tertaut #${r.linked_transaction_id.slice(0, 8)} (${r.linked_transaction_status})`
                          : "Belum tertaut"}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteReceiptId(r.id)}
                      aria-label={`Hapus struk ${r.original_filename}`}
                      className="round border shrink-0"
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="space-y-3 py-5">
            <div className="flex items-start gap-3">
              <ClipboardList
                size={20}
                className="mt-0.5 shrink-0 text-secondary"
                aria-hidden="true"
              />
              <div>
                <h3 className="font-medium">Audit Log (Read-Only)</h3>
                <p className="mt-1 text-sm text-secondary">
                  Catatan jejak audit immutable untuk pembuatan, edit, posting, void/reversal, arsip, dan pencabutan token.
                </p>
              </div>
            </div>
            <div className="divide-y text-xs">
              {auditLogs.length === 0 ? (
                <p className="py-2 text-secondary">Belum ada catatan audit.</p>
              ) : (
                auditLogs.map((l) => (
                  <div
                    key={l.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="font-medium">
                        <span className="uppercase">{l.action}</span> ·{" "}
                        {l.entity_type}{" "}
                        <span className="text-secondary">
                          #{l.entity_id.slice(0, 8)}
                        </span>
                      </p>
                      {l.reason && (
                        <p className="text-secondary">Alasan: {l.reason}</p>
                      )}
                    </div>
                    <span className="text-secondary tabular-nums">
                      {l.created_at.slice(0, 19).replace("T", " ")}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </section>

      {confirmDeleteReceiptId && (
        <ConfirmDialog
          title="Hapus lampiran struk?"
          message="Struk yang tidak tertaut atau milik draf akan dihapus dari storage privat."
          confirmLabel="Hapus"
          destructive
          onConfirm={() => deleteReceipt(confirmDeleteReceiptId)}
          onCancel={() => setConfirmDeleteReceiptId(null)}
        />
      )}
    </div>
  );
}
