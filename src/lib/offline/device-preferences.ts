import { awaitOfflineTx, openOfflineDb, wrapIdbRequest } from "./db";
import {
  OFFLINE_DEVICE_STATE_KEY,
  OFFLINE_DEVICE_STATE_STORE,
  OFFLINE_TRUST_DURATION_MS,
  type DeviceOfflineState,
  type DeviceTrustEvaluation,
} from "./types";

export function createDefaultDeviceState(): DeviceOfflineState {
  return {
    key: OFFLINE_DEVICE_STATE_KEY,
    enabled: false,
    owner_user_id: null,
    prepared: false,
    prepared_at: null,
    last_verified_at: null,
    trust_expires_at: null,
    locked: false,
    shell_version: null,
    updated_at: Date.now(),
  };
}

export async function readDeviceOfflineState(opts?: {
  idb?: IDBFactory | null;
}): Promise<DeviceOfflineState | null> {
  let db: IDBDatabase | null = null;
  try {
    db = await openOfflineDb(opts?.idb);
    const tx = db.transaction(OFFLINE_DEVICE_STATE_STORE, "readonly");
    const rec = await wrapIdbRequest<DeviceOfflineState | undefined>(
      tx.objectStore(OFFLINE_DEVICE_STATE_STORE).get(OFFLINE_DEVICE_STATE_KEY)
    );
    await awaitOfflineTx(tx);
    return rec ?? null;
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

export async function writeDeviceOfflineState(
  state: DeviceOfflineState,
  opts?: { idb?: IDBFactory | null }
): Promise<void> {
  const db = await openOfflineDb(opts?.idb);
  try {
    const tx = db.transaction(OFFLINE_DEVICE_STATE_STORE, "readwrite");
    tx.objectStore(OFFLINE_DEVICE_STATE_STORE).put({
      ...state,
      key: OFFLINE_DEVICE_STATE_KEY,
      updated_at: state.updated_at || Date.now(),
    });
    await awaitOfflineTx(tx);
  } finally {
    db.close();
  }
}

export function evaluateDeviceTrust(
  state: DeviceOfflineState | null,
  params?: { expectedOwnerId?: string | null; nowMs?: number }
): DeviceTrustEvaluation {
  if (!state) {
    return { status: "disabled", state: null };
  }
  if (!state.enabled) {
    return { status: "disabled", state };
  }
  if (state.locked || !state.owner_user_id) {
    return { status: "locked", state };
  }
  if (
    params?.expectedOwnerId &&
    state.owner_user_id !== params.expectedOwnerId
  ) {
    return { status: "locked", state };
  }
  if (!state.prepared) {
    return { status: "unprepared", state };
  }
  const now = params?.nowMs ?? Date.now();
  if (
    typeof state.trust_expires_at !== "number" ||
    state.trust_expires_at <= now
  ) {
    return { status: "trust_expired", state };
  }
  return { status: "allowed", state };
}

export function buildVerifiedTrustPatch(
  prev: DeviceOfflineState | null,
  ownerUserId: string,
  opts?: { nowMs?: number; shellVersion?: string | null; prepared?: boolean }
): DeviceOfflineState {
  const now = opts?.nowMs ?? Date.now();
  return {
    key: OFFLINE_DEVICE_STATE_KEY,
    enabled: prev?.enabled ?? false,
    owner_user_id: ownerUserId,
    prepared: opts?.prepared ?? prev?.prepared ?? false,
    prepared_at: opts?.prepared ? now : prev?.prepared_at ?? null,
    last_verified_at: now,
    trust_expires_at: now + OFFLINE_TRUST_DURATION_MS,
    locked: false,
    shell_version: opts?.shellVersion ?? prev?.shell_version ?? null,
    updated_at: now,
  };
}
