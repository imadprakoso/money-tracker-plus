"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useApp } from "@/components/Providers";
import type { AdminOverviewResponse, AdminPeriod } from "@/lib/admin/types";

const PERIOD_OPTIONS: Array<{ value: AdminPeriod; label: string }> = [
  { value: "30d", label: "30 Hari" },
  { value: "90d", label: "90 Hari" },
  { value: "all", label: "Semua" },
];

export function AdminOverviewClient() {
  const { t } = useApp();
  const [period, setPeriod] = useState<AdminPeriod>("30d");
  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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
  const totalUsers = data?.total_registered_users ?? 0;
  const aiEnabledUsers = data?.ai_receipt_enabled_users ?? 0;

  return (
    <div className="space-y-4 sm:space-y-5">
      {error && (
        <p
          role="alert"
          className="rounded-2xl border border-[var(--expense)]/30 bg-[var(--expense)]/10 px-4 py-3 text-sm text-[var(--expense-text)]"
        >
          {t(error)}
        </p>
      )}

      {/* Exactly 2 primary KPI cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <div
          data-testid="admin-kpi-total"
          className="panel space-y-1 p-4 sm:p-5"
        >
          <p className="text-xs font-medium text-secondary">
            {t("Pengguna Terdaftar")}
          </p>
          <p className="amount text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            {loading ? "—" : totalUsers}
          </p>
        </div>

        <div
          data-testid="admin-kpi-ai"
          className="panel space-y-1 p-4 sm:p-5"
        >
          <p className="text-xs font-medium text-secondary">
            {t("Akses AI Struk")}
          </p>
          <p className="amount text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            {loading ? "—" : `${aiEnabledUsers} / ${totalUsers}`}
          </p>
        </div>
      </div>

      {/* Minimalist User Growth Chart */}
      <section
        data-testid="admin-user-growth"
        className="panel space-y-4 p-4 sm:p-6"
      >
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
                className="option min-h-11"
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
                    <span className="sr-only">
                      {`${pt.label}: ${pt.registrations}, total ${pt.cumulative}`}
                    </span>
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
    </div>
  );
}
