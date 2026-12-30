import { createQuickCaptureIdempotencyKey } from "@/lib/quick-capture/validation";
import { awaitOfflineTx, openOfflineDb, wrapIdbRequest } from "./db";
import {
  OFFLINE_MAX_PENDING_PER_OWNER,
  OFFLINE_MAX_TOTAL_BYTES,
  OFFLINE_OUTBOX_STORE,
  OFFLINE_PAYLOAD_VERSION,
  OfflineStorageQuotaError,
  type OfflineTransactionType,
  type OutboxTransactionRecord,
} from "./types";

function generateClientTransactionId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `ctx_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

export function estimateRecordBytes(record: OutboxTransactionRecord): number {
  return new TextEncoder().encode(JSON.stringify(record)).byteLength;
}

export function createOutboxRecord(params: {
  ownerUserId: string;
  currencyBookId: string;
  type: OfflineTransactionType;
  sourceAccountId: string;
  sourceAccountName: string;
  destinationAccountId?: string | null;
  destinationAccountName?: string | null;
  categoryId?: string | null;
  categoryName?: string | null;
  amountMinor: number;
  transactionDate: string;
  occurredAt: string;
  note: string;
  idempotencyKey?: string;
  nowMs?: number;
}): OutboxTransactionRecord {
  if (!Number.isInteger(params.amountMinor) || params.amountMinor <= 0) {
    throw new Error("Nominal transaksi harus bilangan bulat positif.");
  }
  const now = params.nowMs ?? Date.now();
  return {
    client_transaction_id: generateClientTransactionId(),
    idempotency_key: params.idempotencyKey ?? createQuickCaptureIdempotencyKey(),
    owner_user_id: params.ownerUserId,
    currency_book_id: params.currencyBookId,
    transaction_type: params.type,
    source_account_id: params.sourceAccountId,
    source_account_name: params.sourceAccountName,
    destination_account_id:
      params.type === "transfer" ? params.destinationAccountId ?? null : null,
    destination_account_name:
      params.type === "transfer" ? params.destinationAccountName ?? null : null,
    category_id: params.type === "transfer" ? null : params.categoryId ?? null,
    category_name:
      params.type === "transfer" ? null : params.categoryName ?? null,
    amount_minor: params.amountMinor,
    transaction_date: params.transactionDate,
    occurred_at: params.occurredAt,
    note: params.note.trim().slice(0, 240),
    created_at: now,
    payload_version: OFFLINE_PAYLOAD_VERSION,
    sync_status: "pending",
    retry_count: 0,
    last_attempt_at: null,
    next_retry_at: null,
    ever_submitted: false,
    safe_error_code: null,
    server_transaction_id: null,
  };
}

/**
 * Atomically persists an outbox record after checking per-owner count and
 * total byte bounds. Never silently evicts unsynchronized transactions.
 */
export async function enqueueOutboxTransaction(
  record: OutboxTransactionRecord,
  opts?: { idb?: IDBFactory | null }
): Promise<OutboxTransactionRecord> {
  const db = await openOfflineDb(opts?.idb);
  try {
    const tx = db.transaction(OFFLINE_OUTBOX_STORE, "readwrite");
    const store = tx.objectStore(OFFLINE_OUTBOX_STORE);
    const all = await wrapIdbRequest<OutboxTransactionRecord[]>(store.getAll());

    const ownerPending = all.filter(
      (r) => r.owner_user_id === record.owner_user_id && r.sync_status !== "synced"
    );
    if (ownerPending.length >= OFFLINE_MAX_PENDING_PER_OWNER) {
      tx.abort();
      throw new OfflineStorageQuotaError(
        "limit_exceeded",
        `Batas maksimal ${OFFLINE_MAX_PENDING_PER_OWNER} catatan menunggu sinkronisasi telah tercapai.`
      );
    }

    const totalBytes =
      all.reduce((sum, r) => sum + estimateRecordBytes(r), 0) +
      estimateRecordBytes(record);
    if (totalBytes > OFFLINE_MAX_TOTAL_BYTES) {
      tx.abort();
      throw new OfflineStorageQuotaError(
        "limit_exceeded",
        "Kapasitas antrean offline pada perangkat ini sudah penuh."
      );
    }

    store.put(record);
    await awaitOfflineTx(tx);
    return record;
  } finally {
    db.close();
  }
}

export async function listOwnerOutbox(
  ownerUserId: string,
  opts?: { idb?: IDBFactory | null }
): Promise<OutboxTransactionRecord[]> {
  if (!ownerUserId) return [];
  let db: IDBDatabase | null = null;
  try {
    db = await openOfflineDb(opts?.idb);
    const tx = db.transaction(OFFLINE_OUTBOX_STORE, "readonly");
    const all = await wrapIdbRequest<OutboxTransactionRecord[]>(
      tx.objectStore(OFFLINE_OUTBOX_STORE).getAll()
    );
    await awaitOfflineTx(tx);
    return all
      .filter((r) => r.owner_user_id === ownerUserId && r.sync_status !== "synced")
      .sort((a, b) => a.created_at - b.created_at);
  } catch {
    return [];
  } finally {
    db?.close();
  }
}

export async function getOutboxRecordForOwner(
  clientTransactionId: string,
  ownerUserId: string,
  opts?: { idb?: IDBFactory | null }
): Promise<OutboxTransactionRecord | null> {
  if (!clientTransactionId || !ownerUserId) return null;
  let db: IDBDatabase | null = null;
  try {
    db = await openOfflineDb(opts?.idb);
    const tx = db.transaction(OFFLINE_OUTBOX_STORE, "readonly");
    const rec = await wrapIdbRequest<OutboxTransactionRecord | undefined>(
      tx.objectStore(OFFLINE_OUTBOX_STORE).get(clientTransactionId)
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

export async function updateOutboxRecordForOwner(
  clientTransactionId: string,
  ownerUserId: string,
  updater: (current: OutboxTransactionRecord) => OutboxTransactionRecord,
  opts?: { idb?: IDBFactory | null }
): Promise<OutboxTransactionRecord | null> {
  const db = await openOfflineDb(opts?.idb);
  try {
    const tx = db.transaction(OFFLINE_OUTBOX_STORE, "readwrite");
    const store = tx.objectStore(OFFLINE_OUTBOX_STORE);
    const current = await wrapIdbRequest<OutboxTransactionRecord | undefined>(
      store.get(clientTransactionId)
    );
    if (!current || current.owner_user_id !== ownerUserId) {
      await awaitOfflineTx(tx);
      return null;
    }
    const next = { ...updater(current), owner_user_id: ownerUserId };
    store.put(next);
    await awaitOfflineTx(tx);
    return next;
  } finally {
    db.close();
  }
}

export async function deleteOutboxRecordForOwner(
  clientTransactionId: string,
  ownerUserId: string,
  opts?: { idb?: IDBFactory | null }
): Promise<boolean> {
  const db = await openOfflineDb(opts?.idb);
  try {
    const tx = db.transaction(OFFLINE_OUTBOX_STORE, "readwrite");
    const store = tx.objectStore(OFFLINE_OUTBOX_STORE);
    const current = await wrapIdbRequest<OutboxTransactionRecord | undefined>(
      store.get(clientTransactionId)
    );
    if (!current || current.owner_user_id !== ownerUserId) {
      await awaitOfflineTx(tx);
      return false;
    }
    store.delete(clientTransactionId);
    await awaitOfflineTx(tx);
    return true;
  } finally {
    db.close();
  }
}

export async function clearOwnerOutbox(
  ownerUserId: string,
  opts?: { idb?: IDBFactory | null }
): Promise<number> {
  if (!ownerUserId) return 0;
  const db = await openOfflineDb(opts?.idb);
  let removed = 0;
  try {
    const tx = db.transaction(OFFLINE_OUTBOX_STORE, "readwrite");
    const store = tx.objectStore(OFFLINE_OUTBOX_STORE);
    const all = await wrapIdbRequest<OutboxTransactionRecord[]>(store.getAll());
    for (const rec of all) {
      if (rec.owner_user_id === ownerUserId) {
        store.delete(rec.client_transaction_id);
        removed += 1;
      }
    }
    await awaitOfflineTx(tx);
    return removed;
  } finally {
    db.close();
  }
}

/**
 * Recovers any record stranded in "syncing" (e.g. tab crash/close mid-request)
 * safely into "outcome_unknown" so the sync engine checks server idempotency
 * rather than creating a duplicate transaction.
 */
export async function recoverInterruptedSyncingRecords(
  ownerUserId: string,
  opts?: { idb?: IDBFactory | null }
): Promise<number> {
  if (!ownerUserId) return 0;
  let recovered = 0;
  let db: IDBDatabase | null = null;
  try {
    db = await openOfflineDb(opts?.idb);
    const tx = db.transaction(OFFLINE_OUTBOX_STORE, "readwrite");
    const store = tx.objectStore(OFFLINE_OUTBOX_STORE);
    const all = await wrapIdbRequest<OutboxTransactionRecord[]>(store.getAll());
    for (const rec of all) {
      if (rec.owner_user_id === ownerUserId && rec.sync_status === "syncing") {
        store.put({
          ...rec,
          sync_status: "outcome_unknown",
          ever_submitted: true,
          safe_error_code: "outcome_unknown",
        });
        recovered += 1;
      }
    }
    await awaitOfflineTx(tx);
    return recovered;
  } catch {
    return 0;
  } finally {
    db?.close();
  }
}

/**
 * Replaces editable fields on a conflict/pending record with a fresh
 * idempotency_key. Caller MUST ensure either !ever_submitted OR authoritative
 * server absence confirmation before calling this helper.
 */
export async function rekeyAndEditOutboxRecord(params: {
  clientTransactionId: string;
  ownerUserId: string;
  authoritativeAbsenceConfirmed?: boolean;
  patch: {
    source_account_id: string;
    source_account_name: string;
    destination_account_id?: string | null;
    destination_account_name?: string | null;
    category_id?: string | null;
    category_name?: string | null;
    amount_minor: number;
    transaction_date: string;
    note: string;
  };
  idb?: IDBFactory | null;
}): Promise<OutboxTransactionRecord | null> {
  return updateOutboxRecordForOwner(
    params.clientTransactionId,
    params.ownerUserId,
    (current) => {
      if (
        current.sync_status === "outcome_unknown" &&
        !params.authoritativeAbsenceConfirmed
      ) {
        throw new Error(
          "Periksa status server terlebih dahulu sebelum mengubah catatan yang belum pasti."
        );
      }
      const needsNewKey =
        current.ever_submitted || current.safe_error_code === "idempotency_conflict";
      return {
        ...current,
        source_account_id: params.patch.source_account_id,
        source_account_name: params.patch.source_account_name,
        destination_account_id:
          current.transaction_type === "transfer"
            ? params.patch.destination_account_id ?? null
            : null,
        destination_account_name:
          current.transaction_type === "transfer"
            ? params.patch.destination_account_name ?? null
            : null,
        category_id:
          current.transaction_type === "transfer"
            ? null
            : params.patch.category_id ?? null,
        category_name:
          current.transaction_type === "transfer"
            ? null
            : params.patch.category_name ?? null,
        amount_minor: params.patch.amount_minor,
        transaction_date: params.patch.transaction_date,
        note: params.patch.note.trim().slice(0, 240),
        idempotency_key: needsNewKey
          ? createQuickCaptureIdempotencyKey()
          : current.idempotency_key,
        ever_submitted: false,
        sync_status: "pending",
        retry_count: 0,
        next_retry_at: null,
        safe_error_code: null,
      };
    },
    { idb: params.idb }
  );
}
