"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChartNoAxesCombined,
  ChevronRight,
  FileUp,
  LogOut,
  Settings,
} from "lucide-react";
import { useApp } from "@/components/Providers";
import { LogoutPendingDialog } from "@/components/offline/LogoutPendingDialog";
import { Modal } from "@/components/ui/Modal";
import { VisibilityButton } from "@/components/ui/VisibilityButton";
import { ThemeSwitch } from "@/components/Navigation";

export function MoreMenuButton({ className = "" }: { className?: string }) {
  const router = useRouter();
  const { clearSession, hidden, t } = useApp();
  const [open, setOpen] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);

  async function performLogout() {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      clearSession();
      setLogoutOpen(false);
      setOpen(false);
      router.replace("/login");
    }
  }

  return (
    <>
      <button
        type="button"
        aria-label={t("Menu lainnya")}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`round border bg-card lg:hidden ${className}`}
        onClick={() => setOpen(true)}
      >
        <Settings size={20} aria-hidden="true" />
      </button>

      {open && (
        <Modal
          drawer
          title={t("Menu tambahan")}
          close={() => setOpen(false)}
        >
          <div className="space-y-5">
            <nav aria-label={t("Menu lainnya")} className="divide-y">
              {[
                { href: "/reports", text: "Laporan", icon: ChartNoAxesCombined },
                { href: "/settings", text: "Pengaturan", icon: Settings },
                { href: "/import", text: "Impor CSV", icon: FileUp },
              ].map(({ href, text, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setOpen(false)}
                  className="flex min-h-12 items-center gap-3 py-3 hover:text-primary"
                >
                  <Icon size={19} aria-hidden="true" />
                  <span>{t(text)}</span>
                  <ChevronRight
                    size={18}
                    className="ml-auto text-secondary"
                    aria-hidden="true"
                  />
                </Link>
              ))}
            </nav>

            <div className="space-y-3 border-t pt-4">
              <ThemeSwitch />
              <div className="flex items-center justify-between py-1 text-sm">
                <span>
                  {t(hidden ? "Nominal disembunyikan" : "Nominal ditampilkan")}
                </span>
                <VisibilityButton />
              </div>
            </div>

            <button
              type="button"
              className="flex min-h-12 w-full items-center gap-3 border-t pt-4 text-left text-expense"
              onClick={() => {
                setOpen(false);
                setLogoutOpen(true);
              }}
            >
              <LogOut size={19} aria-hidden="true" />
              <span>{t("Keluar")}</span>
            </button>
          </div>
        </Modal>
      )}

      {logoutOpen && (
        <LogoutPendingDialog
          onPerformLogout={performLogout}
          onCancel={() => setLogoutOpen(false)}
        />
      )}
    </>
  );
}
