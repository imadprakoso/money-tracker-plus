import { verifyAuthoritativeSession } from "./connectivity";
import { awaitOfflineTx, openOfflineDb, wrapIdbRequest } from "./db";
import {
  classifyHttpSyncError,
  classifyNetworkSyncError,
  computeBackoffMs,
} from "./error-classification";
import {
  deleteOutboxRecordForOwner,
  getOutboxRecordForOwner,
  listOwnerOutbox,
  recoverInterruptedSyncingRecords,
  updateOutboxRecordForOwner,
} from "./outbox";
import {
  notifyOfflineStateChanged,
  refreshOfflineTrustIfEnabled,
} from "./trusted-device";
import {
  OFFLINE_DEVICE_STATE_STORE,
  OFFLINE_REQUEST_TIMEOUT_MS,
  OFFLINE_SYNC_LEASE_KEY,
  OFFLINE_SYNC_LEASE_MS,
  type OutboxTransactionRecord,
  type SyncLeaseRecord,
} from "./types";

export interface SyncRunSummary {
  locked: boolean;
  authRequired: boolean;
  ownerMismatch: boolean;
  unreachable: boolean;
  syncedCount: number;
  failedCount: number;
  conflictCount: number;
}

const EMPTY_SUMMARY: SyncRunSummary = {
  locked: false,
  authRequired: false,
  ownerMismatch: false,
  unreachable: false,
  syncedCount: 0,
  failedCount: 0,
  conflictCount: 0,
};

function makeHolderId(): string {
  return `sync_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

async function acquireIdbLease(
  holderId: string,
  opts?: { idb?: IDBFactory | null; nowMs?: number }
): Promise<boolean> {
  const now = opts?.nowMs ?? Date.now();
  let db: IDBDatabase | null = null;
  try {
    db = await openOfflineDb(opts?.idb);
    const tx = db.transaction(OFFLINE_DEVICE_STATE_STORE, "readwrite");
    const store = tx.objectStore(OFFLINE_DEVICE_STATE_STORE);
    const existing = await wrapIdbRequest<SyncLeaseRecord | undefined>(
      store.get(OFFLINE_SYNC_LEASE_KEY)
    );
    if (existing && existing.expires_at > now && existing.holder_id !== holderId) {
      await awaitOfflineTx(tx);
      return false;
    }
    const nextLease: SyncLeaseRecord = {
      key: OFFLINE_SYNC_LEASE_KEY,
      holder_id: holderId,
      acquired_at: now,
      expires_at: now + OFFLINE_SYNC_LEASE_MS,
    };
    store.put(nextLease);
    await awaitOfflineTx(tx);
    return true;
  } catch {
    return false;
  } finally {
    db?.close();
  }
}

async function releaseIdbLease(
  holderId: string,
  opts?: { idb?: IDBFactory | null }
): Promise<void> {
  let db: IDBDatabase | null = null;
  try {
    db = await openOfflineDb(opts?.idb);
    const tx = db.transaction(OFFLINE_DEVICE_STATE_STORE, "readwrite");
    const store = tx.objectStore(OFFLINE_DEVICE_STATE_STORE);
    const existing = await wrapIdbRequest<SyncLeaseRecord | undefined>(
      store.get(OFFLINE_SYNC_LEASE_KEY)
    );
    if (existing && existing.holder_id === holderId) {
      store.delete(OFFLINE_SYNC_LEASE_KEY);
    }
    await awaitOfflineTx(tx);
  } catch {
    // Best-effort
  } finally {
    db?.close();
  }
}

async function withSyncLock<T>(
  ownerUserId: string,
  fn: () => Promise<T>,
  opts?: { idb?: IDBFactory | null }
): Promise<{ acquired: true; value: T } | { acquired: false }> {
  const holderId = makeHolderId();

  // Prefer Web Locks API when available (plus IDB lease defense in depth)
  const navLocks =
    typeof navigator !== "undefined" &&
    "locks" in navigator &&
    typeof navigator.locks?.request === "function"
      ? navigator.locks
      : null;

  if (navLocks && !opts?.idb) {
    let acquired = false;
    let value: T | undefined;
    await navLocks.request(
      `duitplus-sync-${ownerUserId}`,
      { ifAvailable: true },
      async (lock) => {
        if (!lock) return;
        const ok = await acquireIdbLease(holderId, opts);
        if (!ok) return;
        acquired = true;
        try {
          value = await fn();
        } finally {
          await releaseIdbLease(holderId, opts);
        }
      }
    );
    return acquired ? { acquired: true, value: value as T } : { acquired: false };
  }

  const ok = await acquireIdbLease(holderId, opts);
  if (!ok) return { acquired: false };
  try {
    const value = await fn();
    return { acquired: true, value };
  } finally {
    await releaseIdbLease(holderId, opts);
  }
}

/**
 * Authoritatively reconciles an outcome_unknown record via
 * GET /api/quick-capture?idempotency_key=...&expected_owner_id=...
 */
export async function reconcileOutcomeUnknown(
  clientTransactionId: string,
  ownerUserId: string,
  opts?: { fetchImpl?: typeof fetch; idb?: IDBFactory | null }
): Promise<
  | { status: "found_and_synced"; serverTransactionId: string }
  | { status: "absent_confirmed" }
  | { status: "auth_required" }
  | { status: "owner_mismatch" }
  | { status: "unreachable" }
> {
  const rec = await getOutboxRecordForOwner(clientTransactionId, ownerUserId, {
    idb: opts?.idb,
  });
  if (!rec) return { status: "absent_confirmed" };

  const fetchFn = opts?.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OFFLINE_REQUEST_TIMEOUT_MS);

  try {
    const qs = new URLSearchParams({
      idempotency_key: rec.idempotency_key,
      expected_owner_id: ownerUserId,
    });
    const res = await fetchFn(`/api/quick-capture?${qs.toString()}`, {
      method: "GET",
      cache: "no-store",
      credentials: "same-origin",
      signal: controller.signal,
    });

    if (res.status === 401) return { status: "auth_required" };
    if (res.status === 403) return { status: "owner_mismatch" };
    if (!res.ok) return { status: "unreachable" };

    const json = (await res.json().catch(() => null)) as {
      found?: boolean;
      transaction?: { id?: string } | null;
    } | null;

    if (!json) return { status: "unreachable" };

    if (json.found && json.transaction?.id) {
      await deleteOutboxRecordForOwner(rec.client_transaction_id, ownerUserId, {
        idb: opts?.idb,
      });
      notifyOfflineStateChanged("reconciled_synced");
      return {
        status: "found_and_synced",
        serverTransactionId: String(json.transaction.id),
      };
    }

    await updateOutboxRecordForOwner(
      rec.client_transaction_id,
      ownerUserId,
      (cur) => ({
        ...cur,
        ever_submitted: false,
        sync_status: "pending",
        safe_error_code: null,
        next_retry_at: null,
      }),
      { idb: opts?.idb }
    );
    notifyOfflineStateChanged("reconciled_absent");
    return { status: "absent_confirmed" };
  } catch {
    return { status: "unreachable" };
  } finally {
    clearTimeout(timer);
  }
}

export async function submitSingleOutboxRecord(
  record: OutboxTransactionRecord,
  ownerUserId: string,
  opts?: { fetchImpl?: typeof fetch; idb?: IDBFactory | null; nowMs?: number }
): Promise<{
  outcome: "synced" | "auth_required" | "owner_mismatch" | "retryable" | "outcome_unknown" | "needs_review";
  shouldHaltBatch: boolean;
}> {
  if (record.owner_user_id !== ownerUserId) {
    return { outcome: "owner_mismatch", shouldHaltBatch: true };
  }

  const now = opts?.nowMs ?? Date.now();
  const fetchFn = opts?.fetchImpl ?? fetch;

  await updateOutboxRecordForOwner(
    record.client_transaction_id,
    ownerUserId,
    (cur) => ({
      ...cur,
      sync_status: "syncing",
      ever_submitted: true,
      last_attempt_at: now,
    }),
    { idb: opts?.idb }
  );
  notifyOfflineStateChanged("syncing");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OFFLINE_REQUEST_TIMEOUT_MS);

  try {
    const res = await fetchFn("/api/quick-capture", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        type: record.transaction_type,
        account_id: record.source_account_id,
        destination_account_id:
          record.transaction_type === "transfer"
            ? record.destination_account_id
            : null,
        category_id:
          record.transaction_type === "transfer" ? null : record.category_id,
        amount_minor: record.amount_minor,
        currency: record.currency_book_id,
        local_date: record.transaction_date,
        occurred_at: record.occurred_at,
        description: record.note,
        idempotency_key: record.idempotency_key,
        expected_owner_id: ownerUserId,
      }),
      signal: controller.signal,
    });

    if (res.ok) {
      const json = (await res.json().catch(() => ({}))) as {
        transaction?: { id?: string };
      };
      if (json.transaction?.id) {
        await deleteOutboxRecordForOwner(
          record.client_transaction_id,
          ownerUserId,
          { idb: opts?.idb }
        );
        notifyOfflineStateChanged("synced");
        return { outcome: "synced", shouldHaltBatch: false };
      }
      // 2xx with malformed JSON -> outcome_unknown
      await updateOutboxRecordForOwner(
        record.client_transaction_id,
        ownerUserId,
        (cur) => ({
          ...cur,
          sync_status: "outcome_unknown",
          safe_error_code: "outcome_unknown",
          retry_count: cur.retry_count + 1,
          next_retry_at: now + computeBackoffMs(cur.retry_count),
        }),
        { idb: opts?.idb }
      );
      return { outcome: "outcome_unknown", shouldHaltBatch: false };
    }

    const errJson = (await res.json().catch(() => ({}))) as { code?: string };
    const classified = classifyHttpSyncError({
      httpStatus: res.status,
      serverCode: errJson.code,
      retryAfterHeader: res.headers.get("retry-after"),
    });

    await updateOutboxRecordForOwner(
      record.client_transaction_id,
      ownerUserId,
      (cur) => ({
        ...cur,
        sync_status: classified.status,
        safe_error_code: classified.code,
        retry_count: cur.retry_count + 1,
        next_retry_at:
          classified.status === "retryable_error" ||
          classified.status === "outcome_unknown"
            ? now + computeBackoffMs(cur.retry_count, classified.retryAfterMs)
            : null,
      }),
      { idb: opts?.idb }
    );

    if (classified.status === "auth_required") {
      return { outcome: "auth_required", shouldHaltBatch: true };
    }
    if (classified.code === "owner_mismatch") {
      return { outcome: "owner_mismatch", shouldHaltBatch: true };
    }
    if (classified.status === "needs_review") {
      return { outcome: "needs_review", shouldHaltBatch: classified.shouldHaltBatch };
    }
    if (classified.status === "outcome_unknown") {
      return {
        outcome: "outcome_unknown",
        shouldHaltBatch: classified.shouldHaltBatch,
      };
    }
    return { outcome: "retryable", shouldHaltBatch: classified.shouldHaltBatch };
  } catch (err) {
    const classified = classifyNetworkSyncError(err);
    await updateOutboxRecordForOwner(
      record.client_transaction_id,
      ownerUserId,
      (cur) => ({
        ...cur,
        sync_status: classified.status,
        safe_error_code: classified.code,
        retry_count: cur.retry_count + 1,
        next_retry_at: now + computeBackoffMs(cur.retry_count),
      }),
      { idb: opts?.idb }
    );
    return { outcome: "outcome_unknown", shouldHaltBatch: true };
  } finally {
    clearTimeout(timer);
    notifyOfflineStateChanged("sync_step_done");
  }
}

/**
 * Foreground sequential sync engine for the verified owner account.
 * Client-side locks prevent redundant multi-tab requests; durable server-side
 * idempotency guarantees zero duplicate drafts regardless of race conditions.
 */
export async function runForegroundSync(params: {
  ownerUserId: string;
  force?: boolean;
  fetchImpl?: typeof fetch;
  idb?: IDBFactory | null;
  nowMs?: number;
}): Promise<SyncRunSummary> {
  const { ownerUserId, force = false, fetchImpl = fetch, idb } = params;
  if (!ownerUserId) return { ...EMPTY_SUMMARY, authRequired: true };

  const lockResult = await withSyncLock(
    ownerUserId,
    async (): Promise<SyncRunSummary> => {
      const summary: SyncRunSummary = { ...EMPTY_SUMMARY };
      const now = params.nowMs ?? Date.now();

      // 1. Recover any record stranded in "syncing"
      await recoverInterruptedSyncingRecords(ownerUserId, { idb });

      // 2. Verify authoritative session FIRST (never trust offline state or client IDs)
      const sess = await verifyAuthoritativeSession(ownerUserId, fetchImpl);
      if (!sess.reachable) {
        return { ...summary, unreachable: true };
      }
      if (!sess.authenticated) {
        const current = await listOwnerOutbox(ownerUserId, { idb });
        for (const rec of current) {
          if (rec.sync_status !== "needs_review") {
            await updateOutboxRecordForOwner(
              rec.client_transaction_id,
              ownerUserId,
              (cur) => ({
                ...cur,
                sync_status: "auth_required",
                safe_error_code: "auth_required",
              }),
              { idb }
            );
          }
        }
        notifyOfflineStateChanged("auth_required");
        return { ...summary, authRequired: true };
      }
      if (sess.ownerMismatch) {
        notifyOfflineStateChanged("owner_mismatch");
        return { ...summary, ownerMismatch: true };
      }

      // 3. Refresh trust window & minimal reference snapshot opportunistically
      await refreshOfflineTrustIfEnabled({
        ownerUserId,
        defaultCurrency: sess.defaultCurrency,
        fetchImpl,
        idb,
      });

      // 4. Sequentially process eligible records
      const queue = await listOwnerOutbox(ownerUserId, { idb });
      for (const rec of queue) {
        if (rec.owner_user_id !== ownerUserId) continue;
        if (rec.sync_status === "needs_review") continue;
        if (
          !force &&
          rec.next_retry_at &&
          rec.next_retry_at > now &&
          (rec.sync_status === "retryable_error" ||
            rec.sync_status === "outcome_unknown")
        ) {
          continue;
        }

        const res = await submitSingleOutboxRecord(rec, ownerUserId, {
          fetchImpl,
          idb,
          nowMs: Date.now(),
        });

        if (res.outcome === "synced") {
          summary.syncedCount += 1;
        } else if (res.outcome === "needs_review") {
          summary.conflictCount += 1;
        } else if (res.outcome === "auth_required") {
          summary.authRequired = true;
          break;
        } else if (res.outcome === "owner_mismatch") {
          summary.ownerMismatch = true;
          break;
        } else {
          summary.failedCount += 1;
        }

        if (res.shouldHaltBatch) break;
      }

      notifyOfflineStateChanged("sync_complete");
      return summary;
    },
    { idb }
  );

  if (!lockResult.acquired) {
    return { ...EMPTY_SUMMARY, locked: true };
  }
  return lockResult.value;
}
