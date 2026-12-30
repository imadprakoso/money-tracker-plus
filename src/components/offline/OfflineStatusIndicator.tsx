"use client";

import React from "react";
import { AlertCircle, CloudOff, Loader2, RefreshCw } from "lucide-react";
import { useApp } from "@/components/Providers";
import { useOfflineSync } from "./OfflineSyncProvider";
import { PendingSyncPanel } from "./PendingSyncPanel";

export function OfflineStatusIndicator() {
  const { session, t } = useApp();
  const {
    deviceState,
    pendingItems,
    pendingCount,
    conflictCount,
    authRequiredCount,
    syncing,
    onlineHint,
    pendingPanelOpen,
    openPendingPanel,
    closePendingPanel,
    refreshOfflineState,
    triggerSyncNow,
  } = useOfflineSync();

  const shouldShow =
    !onlineHint ||
    pendingCount > 0 ||
    syncing ||
    Boolean(deviceState?.enabled && !deviceState.locked);

  if (!shouldShow) return null;

  const hasWarning = conflictCount > 0 || authRequiredCount > 0;
  const label = syncing
    ? t("Menyinkronkan…")
    : pendingCount > 0
      ? `${pendingCount} ${t("menunggu sinkronisasi")}`
      : !onlineHint
        ? t("Mode offline")
        : t("Offline siap");

  const activeUserId = session?.authenticated ? session.user?.id ?? null : null;

  return (
    <>
      <button
        type="button"
        data-testid="offline-status-indicator"
        onClick={openPendingPanel}
        className={`inline-flex min-h-9 max-w-[190px] items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors ${
          hasWarning
            ? "border-[var(--expense)]/30 bg-[var(--expense)]/10 text-[var(--expense-text)]"
            : !onlineHint || pendingCount > 0
              ? "border-amber-500/30 bg-amber-500/12 text-amber-800 dark:text-amber-200"
              : "bg-muted/60 text-secondary hover:text-foreground"
        }`}
        aria-label={label}
      >
        {syncing ? (
          <Loader2 size={13} className="shrink-0 animate-spin" aria-hidden="true" />
        ) : hasWarning ? (
          <AlertCircle size={13} className="shrink-0" aria-hidden="true" />
        ) : !onlineHint ? (
          <CloudOff size={13} className="shrink-0" aria-hidden="true" />
        ) : (
          <RefreshCw size={13} className="shrink-0" aria-hidden="true" />
        )}
        <span className="truncate">{label}</span>
      </button>

      {pendingPanelOpen && activeUserId && (
        <PendingSyncPanel
          ownerUserId={activeUserId}
          items={pendingItems}
          syncing={syncing}
          onSyncNow={async () => {
            await triggerSyncNow(true);
          }}
          onRefresh={refreshOfflineState}
          onClose={closePendingPanel}
        />
      )}
    </>
  );
}
