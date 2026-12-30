"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { useApp } from "@/components/Providers";
import type {
  AdminOverviewResponse,
  AdminPeriod,
  AdminUserSummary,
} from "@/lib/admin/types";
import { UserDetailModal } from "@/components/admin/UserDetailModal";

const PERIOD_OPTIONS: Array<{ value: AdminPeriod; label: string }> = [
  { value: "30d", label: "30 Hari" },
  { value: "90d", label: "90 Hari" },
  { value: "all", label: "Semua" },
];

export function AdminOverviewClient() {
  const { session, t } = useApp();
  const [period, setPeriod] = useState<AdminPeriod>("30d");
  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedUser, setSelectedUser] = useState<AdminUserSummary | null>(
    null
  );

  const load = useCallback(async (nextPeriod: AdminPeriod) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/overview?period=${nextPeriod}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error || "Gagal memuat ringkasan admin.");
      }
      setData((await res.json()) as AdminOverviewResponse);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal memuat ringkasan admin."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(period);
  }, [load, period]);

  const series = data?.growth_series ?? [];
  const maxCum = Math.max(1, ...series.map((p) => p.cumulative));
  const maxReg = Math.max(1, ...series.map((p) => p.registrations));

  return (
    <div className="space-y-6">
      {error && (
        <p
          role="alert"
          className="rounded-2xl border border-[var(--expense)]/30 bg-[var(--expense)]/10 px-4 py-3 text-sm text-[var(--expense-text)]"
        >
          {t(error)}
        </p>
      )}

      {/* 4 Primary KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {[
          {
            label: "Total Pengguna Terdaftar",
            value: data?.total_registered_users ?? 0,
            hint: "Akun terdaftar",
            testId: "admin-kpi-total",
          },
          {
            label: "Pengguna Masuk (7 Hari)",
            value: data?.signed_in_last_7d ?? 0,
            hint: "Berdasarkan masuk terakhir",
            testId: "admin-kpi-7d",
          },
          {
            label: "Pengguna Masuk (30 Hari)",
            value: data?.signed_in_last_30d ?? 0,
            hint: "Berdasarkan masuk terakhir",
            testId: "admin-kpi-30d",
          },
          {
            label: "Pengguna Baru (30 Hari)",
            value: data?.new_users_last_30d ?? 0,
            hint: "Registrasi 30 hari terakhir",
            testId: "admin-kpi-new-30d",
          },
        ].map((card) => (
          <div
            key={card.testId}
            data-testid={card.testId}
            className="panel space-y-1 p-4 sm:p-5"
          >
            <p className="text-xs font-medium text-secondary">
              {t(card.label)}
            </p>
            <p className="amount text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              {loading ? "—" : card.value}
            </p>
            <p className="text-[11px] text-secondary">{t(card.hint)}</p>
          </div>
        ))}
      </div>

      {/* Secondary summary strip */}
      <div className="grid grid-cols-3 gap-3">
        <div className="panel px-4 py-3">
          <p className="text-[11px] text-secondary">{t("Akun Aktif")}</p>
          <p className="amount text-lg font-semibold text-foreground">
            {loading ? "—" : (data?.active_accounts ?? 0)}
          </p>
        </div>
        <div className="panel px-4 py-3">
          <p className="text-[11px] text-secondary">{t("Dinonaktifkan")}</p>
          <p className="amount text-lg font-semibold text-foreground">
            {loading ? "—" : (data?.suspended_accounts ?? 0)}
          </p>
        </div>
        <div className="panel px-4 py-3">
          <p className="text-[11px] text-secondary">{t("Akses AI")}</p>
          <p className="amount text-lg font-semibold text-foreground">
            {loading ? "—" : (data?.ai_receipt_enabled_users ?? 0)}
          </p>
        </div>
      </div>

      {/* Minimalist User Growth Chart */}
      <section className="panel space-y-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-medium text-foreground">
              {t("Pertumbuhan Pengguna")}
            </h2>
            <p className="text-xs text-secondary">
              {data?.growth_granularity === "monthly"
                ? t("Registrasi bulanan & total kumulatif")
                : t("Registrasi harian & total kumulatif")}
            </p>
          </div>
          <div
            className="segment w-full sm:w-64"
            role="group"
            aria-label={t("Periode")}
          >
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className="option"
                aria-pressed={period === opt.value}
                onClick={() => setPeriod(opt.value)}
              >
                {t(opt.label)}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="skeleton h-44 w-full rounded-2xl" />
        ) : series.length === 0 ? (
          <p className="py-10 text-center text-xs text-secondary">
            {t("Belum ada data pertumbuhan pengguna.")}
          </p>
        ) : (
          <div className="space-y-2">
            <div className="flex h-40 items-end gap-1 overflow-x-auto px-1 pt-4">
              {series.map((pt) => {
                const barH = Math.max(
                  pt.registrations > 0 ? 12 : 4,
                  Math.round((pt.registrations / maxReg) * 100)
                );
                const cumH = Math.round((pt.cumulative / maxCum) * 100);
                return (
                  <div
                    key={pt.bucket}
                    className="group relative flex h-full min-w-[6px] flex-1 flex-col items-center justify-end border-b border-line"
                    title={`${pt.bucket}: +${pt.registrations} (total ${pt.cumulative})`}
                  >
                    <span
                      className="w-full max-w-[20px] rounded-t-[4px] bg-primary transition-opacity group-hover:opacity-100"
                      style={{
                        height: `${barH}%`,
                        opacity: pt.registrations > 0 ? 0.88 : 0.16,
                      }}
                    />
                    <span
                      className="sr-only"
                    >{`${pt.label}: ${pt.registrations}, total ${pt.cumulative}`}</span>
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute left-1/2 size-1.5 -translate-x-1/2 rounded-full bg-foreground"
                      style={{ bottom: `calc(${cumH}% - 3px)` }}
                    />
                  </div>
                );
              })}
            </div>
            <div className="flex items-center justify-between text-[10px] text-secondary tabular-nums">
              <span>{series[0]?.label}</span>
              <span>
                {t("Total akhir")}: {series[series.length - 1]?.cumulative ?? 0}
              </span>
              <span>{series[series.length - 1]?.label}</span>
            </div>
          </div>
        )}
      </section>

      {/* Recent Users */}
      <section className="panel divide-y px-5 sm:px-6">
        <div className="flex items-center justify-between py-4">
          <h2 className="text-base font-medium text-foreground">
            {t("Pengguna Terbaru")}
          </h2>
          <Link
            href="/admin/users"
            className="text-xs font-medium text-secondary hover:text-foreground"
          >
            {t("Lihat semua")}
          </Link>
        </div>

        {(data?.recent_users ?? []).length === 0 && !loading ? (
          <p className="py-6 text-center text-xs text-secondary">
            {t("Belum ada pengguna terdaftar.")}
          </p>
        ) : (
          (data?.recent_users ?? []).map((u) => (
            <button
              key={u.id}
              type="button"
              onClick={() => setSelectedUser(u)}
              className="flex min-h-14 w-full items-center justify-between gap-3 py-3 text-left transition-colors hover:text-primary"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-foreground">
                  {u.display_name}
                </p>
                <p className="truncate text-xs text-secondary">{u.email}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="hidden text-[11px] tabular-nums text-secondary sm:inline">
                  {u.created_at.slice(0, 10)}
                </span>
                <ChevronRight
                  size={16}
                  className="text-secondary"
                  aria-hidden="true"
                />
              </div>
            </button>
          ))
        )}
      </section>

      {selectedUser && session?.user?.id && (
        <UserDetailModal
          user={selectedUser}
          currentAdminId={session.user.id}
          onClose={() => setSelectedUser(null)}
          onUserUpdated={() => {
            void load(period);
          }}
        />
      )}
    </div>
  );
}
