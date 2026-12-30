"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useApp } from "@/components/Providers";
import {
  ADMIN_AUDIT_ACTIONS,
  type AdminActivityListResponse,
  type AdminAuditAction,
} from "@/lib/admin/types";

export function AdminActivityClient() {
  const { t } = useApp();
  const [action, setAction] = useState<AdminAuditAction | "all">("all");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AdminActivityListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({
      action,
      page: String(page),
      page_size: "25",
    });
    try {
      const res = await fetch(`/api/admin/activity?${params.toString()}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error || "Gagal memuat log aktivitas admin.");
      }
      setData((await res.json()) as AdminActivityListResponse);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal memuat log aktivitas admin."
      );
    } finally {
      setLoading(false);
    }
  }, [action, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const items = data?.items ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-secondary">
          {t("Log aktivitas administratif (hanya baca, tanpa data keuangan pribadi).")}
        </p>
        <select
          aria-label={t("Filter tindakan")}
          value={action}
          onChange={(e) => {
            setAction(e.target.value as AdminAuditAction | "all");
            setPage(1);
          }}
          className="control w-full sm:w-64"
        >
          <option value="all">{t("Semua tindakan")}</option>
          {ADMIN_AUDIT_ACTIONS.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-2xl border border-[var(--expense)]/30 bg-[var(--expense)]/10 px-4 py-3 text-sm text-[var(--expense-text)]"
        >
          {t(error)}
        </p>
      )}

      <div className="panel divide-y px-5 sm:px-6" data-testid="admin-activity-list">
        {items.length === 0 ? (
          <p className="py-8 text-center text-xs text-secondary">
            {loading
              ? t("Memuat data")
              : t("Belum ada aktivitas administratif.")}
          </p>
        ) : (
          items.map((item) => (
            <div
              key={item.id}
              data-testid="admin-activity-row"
              className="flex flex-col gap-1.5 py-3.5 text-xs sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-line bg-muted px-2 py-0.5 font-mono text-[11px] font-medium text-foreground">
                    {item.action}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      item.outcome === "failure"
                        ? "bg-[var(--expense)]/15 text-[var(--expense-text)]"
                        : "bg-[var(--income)]/15 text-[var(--income-text)]"
                    }`}
                  >
                    {item.outcome}
                  </span>
                </div>
                <p className="text-secondary">
                  {t("Admin")}: <strong className="text-foreground">{item.admin_label}</strong>
                  {item.target_label && (
                    <>
                      {" "}· {t("Target")}:{" "}
                      <strong className="text-foreground">{item.target_label}</strong>
                    </>
                  )}
                </p>
                {item.after_state && (
                  <p className="break-all font-mono text-[11px] text-secondary">
                    {JSON.stringify(item.after_state)}
                  </p>
                )}
              </div>
              <span className="shrink-0 tabular-nums text-secondary">
                {item.created_at.slice(0, 19).replace("T", " ")}
              </span>
            </div>
          ))
        )}
      </div>

      {(data?.total_pages ?? 1) > 1 && (
        <div className="flex items-center justify-between text-xs text-secondary">
          <button
            type="button"
            disabled={page <= 1 || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="quiet min-h-10 px-3 text-xs"
          >
            {t("Sebelumnya")}
          </button>
          <span className="tabular-nums">
            {page} / {data?.total_pages ?? 1}
          </span>
          <button
            type="button"
            disabled={page >= (data?.total_pages ?? 1) || loading}
            onClick={() => setPage((p) => p + 1)}
            className="quiet min-h-10 px-3 text-xs"
          >
            {t("Berikutnya")}
          </button>
        </div>
      )}
    </div>
  );
}
