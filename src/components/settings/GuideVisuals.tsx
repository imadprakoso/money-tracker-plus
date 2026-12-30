"use client";

import React from "react";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CloudOff,
  Image as ImageIcon,
  Plus,
  Share2,
  Smartphone,
  WalletCards,
  Zap,
} from "lucide-react";
import { useApp } from "@/components/Providers";
import type { OfflineReadinessInfo } from "@/lib/onboarding/guide-config";

export function InstallVisual() {
  const { t } = useApp();
  return (
    <div
      aria-hidden="true"
      className="flex items-center justify-center rounded-2xl border border-line bg-muted/45 py-5"
    >
      <div className="relative flex w-44 flex-col items-center gap-3 rounded-[24px] border border-line bg-card px-4 py-4 shadow-sm">
        <div className="h-1 w-10 rounded-full bg-muted-foreground/25" />
        <div className="relative grid size-14 place-items-center rounded-[18px] brand-mark shadow-sm">
          <WalletCards size={24} />
          <span className="absolute -bottom-1 -right-1 grid size-5 place-items-center rounded-full border border-card bg-foreground text-background">
            <Plus size={12} strokeWidth={2.5} />
          </span>
        </div>
        <span className="text-xs font-semibold tracking-tight text-foreground">
          DuitPlus
        </span>
        <div className="flex w-full items-center justify-center gap-2 border-t border-line pt-2.5 text-[10px] text-secondary">
          <span>{t("Layar utama")}</span>
        </div>
      </div>
    </div>
  );
}

export function QuickCaptureVisual() {
  const { t } = useApp();
  const items = [
    { icon: ArrowUpRight, label: t("Pengeluaran"), color: "text-[var(--expense-text)]" },
    { icon: ArrowDownLeft, label: t("Pemasukan"), color: "text-[var(--income-text)]" },
    { icon: ArrowLeftRight, label: t("Transfer"), color: "text-foreground" },
  ];
  return (
    <div
      aria-hidden="true"
      className="flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-line bg-muted/45 px-4 py-4"
    >
      <div className="w-full max-w-[240px] overflow-hidden rounded-2xl border border-line bg-card shadow-sm">
        <div className="divide-y divide-line">
          {items.map(({ icon: Icon, label, color }) => (
            <div
              key={label}
              className="flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-foreground"
            >
              <span className={`grid size-6 shrink-0 place-items-center rounded-lg bg-muted ${color}`}>
                <Icon size={13} />
              </span>
              <span>{label}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-2">
        <span className="grid size-8 place-items-center rounded-[10px] brand-mark">
          <WalletCards size={15} />
        </span>
        <span className="text-[11px] font-medium text-secondary">
          {t("Tekan lama ikon")}
        </span>
      </div>
    </div>
  );
}

export function SamsungSideKeyVisual() {
  const { t } = useApp();
  return (
    <div
      aria-hidden="true"
      className="flex items-center justify-center gap-4 rounded-2xl border border-line bg-muted/45 px-4 py-5"
    >
      <div className="relative flex h-24 w-16 flex-col items-center justify-center rounded-[16px] border border-line bg-card shadow-sm">
        <span className="absolute -right-[4px] top-6 h-7 w-[4px] rounded-r-full bg-foreground" />
        <span className="absolute -right-7 top-6 text-[10px] font-semibold text-foreground">
          ×2
        </span>
        <span className="grid size-8 place-items-center rounded-[10px] brand-mark">
          <WalletCards size={15} />
        </span>
      </div>
      <div className="ml-4 space-y-1">
        <span className="inline-flex items-center gap-1 rounded-full border border-line bg-card px-2.5 py-1 text-[11px] font-medium text-foreground">
          <Zap size={12} className="text-secondary" />
          <span>DuitPlus</span>
        </span>
        <p className="pl-1 text-[11px] text-secondary">{t("Catat Cepat")}</p>
      </div>
    </div>
  );
}

export function ShareTargetVisual() {
  const { t } = useApp();
  const nodes = [
    { icon: ImageIcon, label: t("Foto Struk"), mark: false },
    { icon: Share2, label: t("Bagikan"), mark: false },
    { icon: WalletCards, label: "DuitPlus", mark: true },
  ];
  return (
    <div
      aria-hidden="true"
      className="flex items-center justify-center gap-2 rounded-2xl border border-line bg-muted/45 px-4 py-5 sm:gap-3"
    >
      {nodes.map(({ icon: Icon, label, mark }, idx) => (
        <React.Fragment key={label}>
          {idx > 0 && (
            <span className="h-px w-4 bg-card-border sm:w-6" />
          )}
          <div className="flex flex-col items-center gap-1.5">
            <span
              className={`grid size-11 place-items-center rounded-2xl ${
                mark
                  ? "brand-mark shadow-sm"
                  : "border border-line bg-card text-foreground shadow-sm"
              }`}
            >
              <Icon size={18} />
            </span>
            <span className="text-[11px] font-medium text-secondary">
              {label}
            </span>
          </div>
        </React.Fragment>
      ))}
    </div>
  );
}

export function OfflineVisual({
  readiness,
  pendingCount,
}: {
  readiness: OfflineReadinessInfo;
  pendingCount: number;
}) {
  const { t } = useApp();
  const pillClass =
    readiness.tone === "ready"
      ? "bg-[var(--income)]/15 text-[var(--income-text)]"
      : readiness.tone === "warning"
        ? "bg-amber-500/15 text-amber-800 dark:text-amber-200"
        : "bg-muted text-secondary";

  return (
    <div
      aria-hidden="true"
      className="flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-line bg-muted/45 px-4 py-5"
    >
      <div className="flex w-full max-w-[260px] items-center justify-between gap-3 rounded-2xl border border-line bg-card px-4 py-3 shadow-sm">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-secondary">
            <CloudOff size={17} />
          </span>
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-foreground">
              {t("Pencatatan Offline")}
            </p>
            <span
              className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium ${pillClass}`}
            >
              {t(readiness.label)}
            </span>
          </div>
        </div>
        {pendingCount > 0 && (
          <span className="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-amber-800 dark:text-amber-200">
            {pendingCount}
          </span>
        )}
      </div>
    </div>
  );
}

export function AppleShortcutsVisual() {
  const { t } = useApp();
  return (
    <div
      aria-hidden="true"
      className="flex items-center justify-center rounded-2xl border border-line bg-muted/45 px-4 py-5"
    >
      <div className="flex w-full max-w-[250px] items-center gap-3 rounded-2xl border border-line bg-card px-4 py-3 shadow-sm">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-foreground">
          <Smartphone size={18} />
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <p className="truncate text-xs font-semibold text-foreground">
              DuitPlus Shortcut
            </p>
            <span className="rounded-full border border-line bg-muted px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-secondary">
              v1.1
            </span>
          </div>
          <p className="truncate text-[11px] text-secondary">
            {t("Akun & kategori otomatis")}
          </p>
        </div>
      </div>
    </div>
  );
}
