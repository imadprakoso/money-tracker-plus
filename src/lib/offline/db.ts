import {
  OFFLINE_DB_NAME,
  OFFLINE_DB_VERSION,
  OFFLINE_DEVICE_STATE_STORE,
  OFFLINE_OUTBOX_STORE,
  OFFLINE_REFERENCE_SNAPSHOT_STORE,
  OfflineStorageQuotaError,
  OfflineStorageUnavailableError,
} from "./types";

export function resolveOfflineIdbFactory(
  override?: IDBFactory | null
): IDBFactory | null {
  if (override !== undefined) return override;
  if (typeof globalThis === "undefined") return null;
  try {
    return globalThis.indexedDB ?? null;
  } catch {
    return null;
  }
}

export function openOfflineDb(override?: IDBFactory | null): Promise<IDBDatabase> {
  const idb = resolveOfflineIdbFactory(override);
  if (!idb) {
    return Promise.reject(new OfflineStorageUnavailableError());
  }

  return new Promise((resolve, reject) => {
    let req: IDBOpenDBRequest;
    try {
      req = idb.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);
    } catch {
      reject(new OfflineStorageUnavailableError());
      return;
    }

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(OFFLINE_DEVICE_STATE_STORE)) {
        db.createObjectStore(OFFLINE_DEVICE_STATE_STORE, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(OFFLINE_REFERENCE_SNAPSHOT_STORE)) {
        db.createObjectStore(OFFLINE_REFERENCE_SNAPSHOT_STORE, {
          keyPath: "owner_user_id",
        });
      }
      if (!db.objectStoreNames.contains(OFFLINE_OUTBOX_STORE)) {
        const store = db.createObjectStore(OFFLINE_OUTBOX_STORE, {
          keyPath: "client_transaction_id",
        });
        store.createIndex("owner_user_id", "owner_user_id", { unique: false });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () =>
      reject(new OfflineStorageUnavailableError(req.error?.message));
    req.onblocked = () =>
      reject(new OfflineStorageUnavailableError("IndexedDB sedang terkunci."));
  });
}

export function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { name?: string; code?: number };
  return (
    e.name === "QuotaExceededError" ||
    e.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    e.code === 22 ||
    e.code === 1014
  );
}

export function awaitOfflineTx(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => {
      if (isQuotaExceededError(tx.error)) {
        reject(
          new OfflineStorageQuotaError(
            "quota_exceeded",
            "Ruang penyimpanan perangkat penuh."
          )
        );
        return;
      }
      reject(tx.error ?? new Error("IndexedDB transaction failed"));
    };
    tx.onabort = () => {
      if (isQuotaExceededError(tx.error)) {
        reject(
          new OfflineStorageQuotaError(
            "quota_exceeded",
            "Ruang penyimpanan perangkat penuh."
          )
        );
        return;
      }
      reject(tx.error ?? new Error("IndexedDB transaction aborted"));
    };
  });
}

export function wrapIdbRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      if (isQuotaExceededError(req.error)) {
        reject(
          new OfflineStorageQuotaError(
            "quota_exceeded",
            "Ruang penyimpanan perangkat penuh."
          )
        );
        return;
      }
      reject(req.error ?? new Error("IndexedDB request failed"));
    };
  });
}
