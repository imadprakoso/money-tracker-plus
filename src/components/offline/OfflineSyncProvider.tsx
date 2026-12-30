"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { useApp } from "@/components/Providers";
import {
  evaluateDeviceTrust,
  readDeviceOfflineState,
} from "@/lib/offline/device-preferences";
import { listOwnerOutbox } from "@/lib/offline/outbox";
import { runForegroundSync, type SyncRunSummary } from "@/lib/offline/sync-engine";
import { refreshOfflineTrustIfEnabled } from "@/lib/offline/trusted-device";
import {
  OFFLINE_BROADCAST_CHANNEL,
  type DeviceOfflineState,
  type DeviceTrustEvaluation,
  type OutboxTransactionRecord,
} from "@/lib/offline/types";

interface OfflineSyncContextValue {
  deviceState: DeviceOfflineState | null;
  trustStatus: DeviceTrustEvaluation["status"];
  pendingItems: OutboxTransactionRecord[];
  pendingCount: number;
  conflictCount: number;
  authRequiredCount: number;
  outcomeUnknownCount: number;
  syncing: boolean;
  onlineHint: boolean;
  lastSyncSummary: SyncRunSummary | null;
  pendingPanelOpen: boolean;
  openPendingPanel: () => void;
  closePendingPanel: () => void;
  refreshOfflineState: () => Promise<void>;
  triggerSyncNow: (force?: boolean) => Promise<SyncRunSummary | null>;
}

const OfflineSyncContext = createContext<OfflineSyncContextValue>({
  deviceState: null,
  trustStatus: "disabled",
  pendingItems: [],
  pendingCount: 0,
  conflictCount: 0,
  authRequiredCount: 0,
  outcomeUnknownCount: 0,
  syncing: false,
  onlineHint: true,
  lastSyncSummary: null,
  pendingPanelOpen: false,
  openPendingPanel: () => {},
  closePendingPanel: () => {},
  refreshOfflineState: async () => {},
  triggerSyncNow: async () => null,
});

export function useOfflineSync() {
  return useContext(OfflineSyncContext);
}

export function OfflineSyncProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { session, sessionLoading, currency } = useApp();
  const [deviceState, setDeviceState] = useState<DeviceOfflineState | null>(null);
  const [trustStatus, setTrustStatus] =
    useState<DeviceTrustEvaluation["status"]>("disabled");
  const [pendingItems, setPendingItems] = useState<OutboxTransactionRecord[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [onlineHint, setOnlineHint] = useState(true);
  const [lastSyncSummary, setLastSyncSummary] = useState<SyncRunSummary | null>(
    null
  );
  const [pendingPanelOpen, setPendingPanelOpen] = useState(false);

  const syncingRef = useRef(false);
  const lastOwnerRefreshRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  const activeUserId = session?.authenticated ? session.user?.id ?? null : null;

  const refreshOfflineState = useCallback(async () => {
    const state = await readDeviceOfflineState();
    const evalRes = evaluateDeviceTrust(state, {
      expectedOwnerId: activeUserId,
    });
    if (!mountedRef.current) return;
    setDeviceState(state);
    setTrustStatus(evalRes.status);

    // Only load outbox records for the currently verified authenticated user
    if (activeUserId) {
      const items = await listOwnerOutbox(activeUserId);
      if (mountedRef.current) setPendingItems(items);
    } else {
      setPendingItems([]);
    }
  }, [activeUserId]);

  const triggerSyncNow = useCallback(
    async (force = true): Promise<SyncRunSummary | null> => {
      const targetOwnerId = activeUserId;
      if (!targetOwnerId || syncingRef.current) return null;
      syncingRef.current = true;
      setSyncing(true);
      try {
        const summary = await runForegroundSync({
          ownerUserId: targetOwnerId,
          force,
        });
        if (mountedRef.current) {
          setLastSyncSummary(summary);
          await refreshOfflineState();
        }
        return summary;
      } finally {
        syncingRef.current = false;
        if (mountedRef.current) {
          setSyncing(false);
        }
      }
    },
    [activeUserId, refreshOfflineState]
  );

  useEffect(() => {
    mountedRef.current = true;
    if (typeof navigator !== "undefined") {
      setOnlineHint(navigator.onLine !== false);
    }
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Load state when session changes & refresh trust + run foreground sync on verified online session
  useEffect(() => {
    void refreshOfflineState();
    if (sessionLoading || !activeUserId) {
      lastOwnerRefreshRef.current = null;
      return;
    }
    if (lastOwnerRefreshRef.current === activeUserId) return;
    lastOwnerRefreshRef.current = activeUserId;

    void (async () => {
      await refreshOfflineTrustIfEnabled({
        ownerUserId: activeUserId,
        defaultCurrency: currency,
      });
      await refreshOfflineState();
      const items = await listOwnerOutbox(activeUserId);
      if (items.length > 0 && mountedRef.current) {
        await triggerSyncNow(false);
      }
    })();
  }, [
    activeUserId,
    currency,
    refreshOfflineState,
    sessionLoading,
    triggerSyncNow,
  ]);

  // Listen for online/offline hints, foreground resume, and cross-tab events
  useEffect(() => {
    if (typeof window === "undefined") return;

    const onOnline = () => {
      setOnlineHint(true);
      if (activeUserId) void triggerSyncNow(false);
    };
    const onOffline = () => {
      setOnlineHint(false);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void refreshOfflineState();
        if (activeUserId && navigator.onLine !== false) {
          void triggerSyncNow(false);
        }
      }
    };
    const onLocalEvent = () => {
      void refreshOfflineState();
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("duitplus-offline-changed", onLocalEvent);

    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        channel = new BroadcastChannel(OFFLINE_BROADCAST_CHANNEL);
        channel.onmessage = () => {
          void refreshOfflineState();
        };
      }
    } catch {
      channel = null;
    }

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("duitplus-offline-changed", onLocalEvent);
      channel?.close();
    };
  }, [activeUserId, refreshOfflineState, triggerSyncNow]);

  const conflictCount = pendingItems.filter(
    (r) => r.sync_status === "needs_review"
  ).length;
  const authRequiredCount = pendingItems.filter(
    (r) => r.sync_status === "auth_required"
  ).length;
  const outcomeUnknownCount = pendingItems.filter(
    (r) => r.sync_status === "outcome_unknown"
  ).length;

  return (
    <OfflineSyncContext.Provider
      value={{
        deviceState,
        trustStatus,
        pendingItems,
        pendingCount: pendingItems.length,
        conflictCount,
        authRequiredCount,
        outcomeUnknownCount,
        syncing,
        onlineHint,
        lastSyncSummary,
        pendingPanelOpen,
        openPendingPanel: () => setPendingPanelOpen(true),
        closePendingPanel: () => setPendingPanelOpen(false),
        refreshOfflineState,
        triggerSyncNow,
      }}
    >
      {children}
    </OfflineSyncContext.Provider>
  );
}
