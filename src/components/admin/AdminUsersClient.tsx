"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Plus, Search } from "lucide-react";
import { useApp } from "@/components/Providers";
import type {
  AdminUserSummary,
  AdminUsersListResponse,
} from "@/lib/admin/types";
import { CreateUserModal } from "@/components/admin/CreateUserModal";
import { UserDetailModal } from "@/components/admin/UserDetailModal";

export function AdminUsersClient() {
  const { session, t } = useApp();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [status, setStatus] = useState<"all" | "active" | "suspended">("all");
  const [ai, setAi] = useState<"all" | "enabled" | "disabled">("all");
  const [sort, setSort] = useState<"newest" | "oldest">("newest");
  const [page, setPage] = useState(1);

  const [data, setData] = useState<AdminUsersListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState<AdminUserSummary | null>(
    null
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 200);
    return () => clearTimeout(timer);
  }, [search]);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({
      search: debouncedSearch,
      status,
      ai,
      sort,
      page: String(page),
      page_size: "20",
    });
    try {
      const res = await fetch(`/api/admin/users?${params.toString()}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error || "Gagal memuat daftar pengguna.");
      }
      setData((await res.json()) as AdminUsersListResponse);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal memuat daftar pengguna."
      );
    } finally {
      setLoading(false);
    }
  }, [ai, debouncedSearch, page, sort, status]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const users = data?.users ?? [];

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs font-medium text-secondary">
          {loading
            ? t("Memuat data")
            : `${data?.total ?? 0} ${t("pengguna ditemukan")}`}
        </p>
        <button
          type="button"
          data-testid="admin-add-user-btn"
          onClick={() => setCreateOpen(true)}
          className="cta min-h-11 gap-2 px-4 text-sm"
        >
          <Plus size={16} aria-hidden="true" />
          <span>{t("Tambah Pengguna")}</span>
        </button>
      </div>

      {/* Filters */}
      <div className="panel grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="relative flex items-center">
          <Search
            size={15}
            aria-hidden="true"
            className="pointer-events-none absolute left-3 text-secondary"
          />
          <input
            type="search"
            data-testid="admin-users-search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("Cari nama atau email")}
            className="control pl-9"
          />
        </label>

        <select
          aria-label={t("Status")}
          data-testid="admin-users-status-filter"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as "all" | "active" | "suspended");
            setPage(1);
          }}
          className="control"
        >
          <option value="all">{t("Semua status")}</option>
          <option value="active">{t("Aktif")}</option>
          <option value="suspended">{t("Dinonaktifkan")}</option>
        </select>

        <select
          aria-label={t("Akses AI")}
          data-testid="admin-users-ai-filter"
          value={ai}
          onChange={(e) => {
            setAi(e.target.value as "all" | "enabled" | "disabled");
            setPage(1);
          }}
          className="control"
        >
          <option value="all">{t("Semua akses AI")}</option>
          <option value="enabled">{t("AI Aktif")}</option>
          <option value="disabled">{t("AI Nonaktif")}</option>
        </select>

        <select
          aria-label={t("Urutkan")}
          data-testid="admin-users-sort"
          value={sort}
          onChange={(e) => {
            setSort(e.target.value as "newest" | "oldest");
            setPage(1);
          }}
          className="control"
        >
          <option value="newest">{t("Terbaru")}</option>
          <option value="oldest">{t("Terlama")}</option>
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

      {/* Desktop table */}
      <div className="panel hidden overflow-x-auto md:block">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-line text-[11px] font-medium text-secondary">
            <tr>
              <th className="px-4 py-3">{t("Pengguna")}</th>
              <th className="px-4 py-3">{t("Peran")}</th>
              <th className="px-4 py-3">{t("Status")}</th>
              <th className="px-4 py-3">{t("Verifikasi")}</th>
              <th className="px-4 py-3">{t("AI Struk")}</th>
              <th className="px-4 py-3">{t("Terdaftar")}</th>
              <th className="px-4 py-3">{t("Masuk terakhir")}</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {users.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-secondary">
                  {loading
                    ? t("Memuat data")
                    : t("Tidak ada pengguna yang cocok.")}
                </td>
              </tr>
            ) : (
              users.map((u) => (
                <tr
                  key={u.id}
                  data-testid="admin-user-row"
                  onClick={() => setSelectedUser(u)}
                  className="cursor-pointer transition-colors hover:bg-muted/50"
                >
                  <td className="px-4 py-3">
                    <p className="font-medium text-foreground">
                      {u.display_name}
                    </p>
                    <p className="text-secondary">{u.email}</p>
                  </td>
                  <td className="px-4 py-3 capitalize text-foreground">
                    {u.role}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 font-medium ${
                        u.status === "suspended"
                          ? "bg-[var(--expense)]/15 text-[var(--expense-text)]"
                          : "bg-[var(--income)]/15 text-[var(--income-text)]"
                      }`}
                    >
                      {u.status === "suspended"
                        ? t("Dinonaktifkan")
                        : t("Aktif")}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-secondary">
                    {u.email_verified ? t("Terverifikasi") : t("Belum")}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full border border-line px-2 py-0.5 font-medium ${
                        u.ai_receipt_scan
                          ? "bg-muted text-foreground"
                          : "bg-transparent text-secondary"
                      }`}
                    >
                      {u.ai_receipt_scan ? t("Aktif") : t("Nonaktif")}
                    </span>
                  </td>
                  <td className="px-4 py-3 tabular-nums text-secondary">
                    {u.created_at.slice(0, 10)}
                  </td>
                  <td className="px-4 py-3 tabular-nums text-secondary">
                    {u.last_sign_in_at ? u.last_sign_in_at.slice(0, 10) : "—"}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile compact cards */}
      <div className="space-y-2.5 md:hidden">
        {users.length === 0 ? (
          <div className="panel p-6 text-center text-xs text-secondary">
            {loading ? t("Memuat data") : t("Tidak ada pengguna yang cocok.")}
          </div>
        ) : (
          users.map((u) => (
            <button
              key={u.id}
              type="button"
              data-testid="admin-user-card"
              onClick={() => setSelectedUser(u)}
              className="panel flex w-full flex-col gap-2 p-4 text-left"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">
                    {u.display_name}
                  </p>
                  <p className="truncate text-xs text-secondary">{u.email}</p>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    u.status === "suspended"
                      ? "bg-[var(--expense)]/15 text-[var(--expense-text)]"
                      : "bg-[var(--income)]/15 text-[var(--income-text)]"
                  }`}
                >
                  {u.status === "suspended" ? t("Dinonaktifkan") : t("Aktif")}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-secondary">
                <span className="capitalize">{u.role}</span>
                <span>·</span>
                <span>
                  {t("AI Struk")}:{" "}
                  {u.ai_receipt_scan ? t("Aktif") : t("Nonaktif")}
                </span>
                <span>·</span>
                <span className="tabular-nums">{u.created_at.slice(0, 10)}</span>
              </div>
            </button>
          ))
        )}
      </div>

      {/* Pagination */}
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

      {createOpen && (
        <CreateUserModal
          onClose={() => setCreateOpen(false)}
          onCreated={() => {
            void loadUsers();
          }}
        />
      )}

      {selectedUser && session?.user?.id && (
        <UserDetailModal
          user={selectedUser}
          currentAdminId={session.user.id}
          onClose={() => setSelectedUser(null)}
          onUserUpdated={() => {
            void loadUsers();
          }}
        />
      )}
    </div>
  );
}
