import type { Account, Category } from "@/domain/types";
import { awaitOfflineTx, openOfflineDb, wrapIdbRequest } from "./db";
import {
  OFFLINE_REFERENCE_SNAPSHOT_STORE,
  OFFLINE_SNAPSHOT_VERSION,
  type MinimalAccountRef,
  type MinimalCategoryRef,
  type ReferenceSnapshot,
} from "./types";

/**
 * Whitelists strictly minimal non-balance metadata required for offline
 * manual Quick Capture. Balances, transaction history, reports, receipt images,
 * API keys, tokens, and credentials are NEVER persisted here.
 */
export function buildMinimalReferenceSnapshot(params: {
  ownerUserId: string;
  defaultCurrency: "IDR" | "USD";
  accounts: Account[];
  categories: Category[];
  nowMs?: number;
}): ReferenceSnapshot {
  const accounts: MinimalAccountRef[] = params.accounts
    .filter((a) => !a.is_archived && a.id && a.name)
    .map((a) => ({
      id: a.id,
      name: a.name,
      type: a.type,
      currency: a.currency,
    }));

  const categories: MinimalCategoryRef[] = params.categories
    .filter(
      (c) =>
        !c.is_archived &&
        c.id &&
        c.name &&
        (c.kind === "income" || c.kind === "expense")
    )
    .map((c) => ({
      id: c.id,
      name: c.name,
      kind: c.kind,
      icon: c.icon ?? null,
      color: c.color ?? null,
    }));

  return {
    owner_user_id: params.ownerUserId,
    snapshot_version: OFFLINE_SNAPSHOT_VERSION,
    default_currency: params.defaultCurrency,
    last_verified_at: params.nowMs ?? Date.now(),
    accounts,
    categories,
  };
}

export async function saveReferenceSnapshot(
  snapshot: ReferenceSnapshot,
  opts?: { idb?: IDBFactory | null }
): Promise<void> {
  const db = await openOfflineDb(opts?.idb);
  try {
    const tx = db.transaction(OFFLINE_REFERENCE_SNAPSHOT_STORE, "readwrite");
    tx.objectStore(OFFLINE_REFERENCE_SNAPSHOT_STORE).put(snapshot);
    await awaitOfflineTx(tx);
  } finally {
    db.close();
  }
}

export async function getReferenceSnapshot(
  ownerUserId: string,
  opts?: { idb?: IDBFactory | null }
): Promise<ReferenceSnapshot | null> {
  if (!ownerUserId) return null;
  let db: IDBDatabase | null = null;
  try {
    db = await openOfflineDb(opts?.idb);
    const tx = db.transaction(OFFLINE_REFERENCE_SNAPSHOT_STORE, "readonly");
    const rec = await wrapIdbRequest<ReferenceSnapshot | undefined>(
      tx.objectStore(OFFLINE_REFERENCE_SNAPSHOT_STORE).get(ownerUserId)
    );
    await awaitOfflineTx(tx);
    if (!rec || rec.owner_user_id !== ownerUserId) return null;
    return rec;
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

export async function deleteReferenceSnapshot(
  ownerUserId: string,
  opts?: { idb?: IDBFactory | null }
): Promise<void> {
  let db: IDBDatabase | null = null;
  try {
    db = await openOfflineDb(opts?.idb);
    const tx = db.transaction(OFFLINE_REFERENCE_SNAPSHOT_STORE, "readwrite");
    tx.objectStore(OFFLINE_REFERENCE_SNAPSHOT_STORE).delete(ownerUserId);
    await awaitOfflineTx(tx);
  } catch {
    // Best-effort cleanup
  } finally {
    db?.close();
  }
}

export async function clearAllReferenceSnapshots(opts?: {
  idb?: IDBFactory | null;
}): Promise<void> {
  let db: IDBDatabase | null = null;
  try {
    db = await openOfflineDb(opts?.idb);
    const tx = db.transaction(OFFLINE_REFERENCE_SNAPSHOT_STORE, "readwrite");
    tx.objectStore(OFFLINE_REFERENCE_SNAPSHOT_STORE).clear();
    await awaitOfflineTx(tx);
  } catch {
    // Best-effort cleanup
  } finally {
    db?.close();
  }
}
