import type { Account, Category } from "@/domain/types";
import { PWA_STATIC_CACHE_NAME } from "@/lib/pwa/cache-policy";
import {
  buildVerifiedTrustPatch,
  createDefaultDeviceState,
  evaluateDeviceTrust,
  readDeviceOfflineState,
  writeDeviceOfflineState,
} from "./device-preferences";
import {
  buildMinimalReferenceSnapshot,
  clearAllReferenceSnapshots,
  deleteReferenceSnapshot,
  saveReferenceSnapshot,
} from "./reference-snapshot";
import {
  OFFLINE_BROADCAST_CHANNEL,
  type DeviceOfflineState,
  type DeviceTrustEvaluation,
} from "./types";

export function notifyOfflineStateChanged(reason: string): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent("duitplus-offline-changed", { detail: { reason } }));
  } catch {
    // Ignore
  }
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const ch = new BroadcastChannel(OFFLINE_BROADCAST_CHANNEL);
      ch.postMessage({ type: "offline-changed", reason, ts: Date.now() });
      ch.close();
    }
  } catch {
    // Ignore
  }
}

/**
 * Asks the active Service Worker to precache the generic public /offline-capture
 * HTML shell and its referenced /_next/static/ assets.
 */
export async function prepareOfflineShellAssets(
  timeoutMs = 12_000
): Promise<{ ok: boolean; version: string | null }> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return { ok: false, version: null };
  }

  try {
    const reg =
      (await navigator.serviceWorker.getRegistration("/")) ??
      (await navigator.serviceWorker.register("/sw.js", {
        scope: "/",
        updateViaCache: "none",
      }));

    await navigator.serviceWorker.ready;
    const worker = reg.active ?? navigator.serviceWorker.controller;
    if (!worker) {
      return { ok: false, version: null };
    }

    const result = await new Promise<{ ok: boolean; version: string | null }>(
      (resolve) => {
        const channel = new MessageChannel();
        const timer = setTimeout(() => {
          resolve({ ok: false, version: null });
        }, timeoutMs);

        channel.port1.onmessage = (event) => {
          clearTimeout(timer);
          const data = event.data as { ok?: boolean; version?: string | null } | null;
          resolve({
            ok: data?.ok === true,
            version: typeof data?.version === "string" ? data.version : null,
          });
        };

        try {
          worker.postMessage({ type: "PREPARE_OFFLINE_SHELL" }, [channel.port2]);
        } catch {
          clearTimeout(timer);
          resolve({ ok: false, version: null });
        }
      }
    );

    return result;
  } catch {
    return { ok: false, version: null };
  }
}

export async function fetchAndSaveMinimalSnapshot(params: {
  ownerUserId: string;
  defaultCurrency: "IDR" | "USD";
  fetchImpl?: typeof fetch;
  idb?: IDBFactory | null;
}): Promise<boolean> {
  const fetchFn = params.fetchImpl ?? fetch;
  try {
    const [accRes, catRes] = await Promise.all([
      fetchFn("/api/accounts", { cache: "no-store", credentials: "same-origin" }),
      fetchFn("/api/categories", { cache: "no-store", credentials: "same-origin" }),
    ]);
    if (!accRes.ok || !catRes.ok) return false;
    const [accJson, catJson] = (await Promise.all([
      accRes.json(),
      catRes.json(),
    ])) as [{ accounts?: Account[] }, { categories?: Category[] }];
    const snapshot = buildMinimalReferenceSnapshot({
      ownerUserId: params.ownerUserId,
      defaultCurrency: params.defaultCurrency,
      accounts: accJson.accounts ?? [],
      categories: catJson.categories ?? [],
    });
    await saveReferenceSnapshot(snapshot, { idb: params.idb });
    return true;
  } catch {
    return false;
  }
}

/**
 * Enables Pencatatan Offline ONLY after authoritative online authentication,
 * minimal reference snapshot save, and Service Worker offline-shell preparation succeed.
 */
export async function enableOfflineCapture(params: {
  ownerUserId: string;
  defaultCurrency: "IDR" | "USD";
  idb?: IDBFactory | null;
  prepareShellFn?: () => Promise<{ ok: boolean; version: string | null }>;
  fetchImpl?: typeof fetch;
}): Promise<
  | { ok: true; state: DeviceOfflineState }
  | { ok: false; code: "storage_unavailable" | "shell_prepare_failed" | "snapshot_failed" }
> {
  const prepareFn = params.prepareShellFn ?? prepareOfflineShellAssets;
  const prepared = await prepareFn();
  if (!prepared.ok) {
    return { ok: false, code: "shell_prepare_failed" };
  }

  const snapOk = await fetchAndSaveMinimalSnapshot({
    ownerUserId: params.ownerUserId,
    defaultCurrency: params.defaultCurrency,
    fetchImpl: params.fetchImpl,
    idb: params.idb,
  });
  if (!snapOk) {
    return { ok: false, code: "snapshot_failed" };
  }

  try {
    const prev = await readDeviceOfflineState({ idb: params.idb });
    const next = buildVerifiedTrustPatch(prev, params.ownerUserId, {
      prepared: true,
      shellVersion: prepared.version ?? PWA_STATIC_CACHE_NAME,
    });
    next.enabled = true;
    await writeDeviceOfflineState(next, { idb: params.idb });
    notifyOfflineStateChanged("enabled");
    return { ok: true, state: next };
  } catch {
    return { ok: false, code: "storage_unavailable" };
  }
}

/**
 * Refreshes the 24-hour device trust window and minimal snapshot whenever the
 * authoritative online session verifies the SAME user. Never silently enables
 * offline capture if disabled.
 */
export async function refreshOfflineTrustIfEnabled(params: {
  ownerUserId: string;
  defaultCurrency: "IDR" | "USD";
  idb?: IDBFactory | null;
  fetchImpl?: typeof fetch;
}): Promise<DeviceTrustEvaluation> {
  const prev = await readDeviceOfflineState({ idb: params.idb });
  if (!prev || !prev.enabled) {
    return { status: "disabled", state: prev };
  }

  // Account switch detected -> clear stale snapshots & lock previous owner's trust
  if (prev.owner_user_id && prev.owner_user_id !== params.ownerUserId) {
    await clearAllReferenceSnapshots({ idb: params.idb });
    const lockedState: DeviceOfflineState = {
      ...prev,
      enabled: false,
      owner_user_id: null,
      prepared: false,
      trust_expires_at: null,
      locked: true,
      updated_at: Date.now(),
    };
    try {
      await writeDeviceOfflineState(lockedState, { idb: params.idb });
    } catch {
      // Ignore
    }
    notifyOfflineStateChanged("account_switched");
    return { status: "locked", state: lockedState };
  }

  const snapOk = await fetchAndSaveMinimalSnapshot({
    ownerUserId: params.ownerUserId,
    defaultCurrency: params.defaultCurrency,
    fetchImpl: params.fetchImpl,
    idb: params.idb,
  });

  const next = buildVerifiedTrustPatch(prev, params.ownerUserId, {
    prepared: prev.prepared && (snapOk || prev.prepared),
    shellVersion: prev.shell_version ?? PWA_STATIC_CACHE_NAME,
  });
  next.enabled = true;
  try {
    await writeDeviceOfflineState(next, { idb: params.idb });
    notifyOfflineStateChanged("trust_refreshed");
  } catch {
    return { status: "unavailable", state: null };
  }
  return evaluateDeviceTrust(next, { expectedOwnerId: params.ownerUserId });
}

/**
 * On logout: disables device trust, clears reference snapshot, locks any
 * explicitly retained pending queue for the original verified owner.
 */
export async function lockOfflineStateOnLogout(opts?: {
  ownerUserId?: string | null;
  idb?: IDBFactory | null;
}): Promise<void> {
  if (opts?.ownerUserId) {
    await deleteReferenceSnapshot(opts.ownerUserId, { idb: opts?.idb });
  } else {
    await clearAllReferenceSnapshots({ idb: opts?.idb });
  }
  try {
    const prev = await readDeviceOfflineState({ idb: opts?.idb });
    if (prev) {
      await writeDeviceOfflineState(
        {
          ...prev,
          enabled: prev.enabled,
          locked: true,
          trust_expires_at: null,
          updated_at: Date.now(),
        },
        { idb: opts?.idb }
      );
    }
  } catch {
    // Best-effort
  }
  notifyOfflineStateChanged("logout");
}

/**
 * Disables Pencatatan Offline cleanly: stops new offline writes, clears
 * reference snapshot and trust. Does NOT silently delete pending outbox records.
 */
export async function disableOfflineCapture(opts?: {
  ownerUserId?: string | null;
  idb?: IDBFactory | null;
}): Promise<void> {
  if (opts?.ownerUserId) {
    await deleteReferenceSnapshot(opts.ownerUserId, { idb: opts?.idb });
  } else {
    await clearAllReferenceSnapshots({ idb: opts?.idb });
  }
  try {
    const prev = (await readDeviceOfflineState({ idb: opts?.idb })) ?? createDefaultDeviceState();
    await writeDeviceOfflineState(
      {
        ...prev,
        enabled: false,
        prepared: false,
        prepared_at: null,
        trust_expires_at: null,
        locked: true,
        updated_at: Date.now(),
      },
      { idb: opts?.idb }
    );
  } catch {
    // Best-effort
  }
  notifyOfflineStateChanged("disabled");
}
