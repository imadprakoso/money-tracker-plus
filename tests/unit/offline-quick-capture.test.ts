import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { Account, Category } from "@/domain/types";
import {
  buildMinimalReferenceSnapshot,
  getReferenceSnapshot,
  saveReferenceSnapshot,
} from "@/lib/offline/reference-snapshot";
import {
  buildVerifiedTrustPatch,
  createDefaultDeviceState,
  evaluateDeviceTrust,
  readDeviceOfflineState,
  writeDeviceOfflineState,
} from "@/lib/offline/device-preferences";
import {
  classifyHttpSyncError,
  classifyNetworkSyncError,
  computeBackoffMs,
  parseRetryAfterMs,
} from "@/lib/offline/error-classification";
import {
  createOutboxRecord,
  enqueueOutboxTransaction,
  listOwnerOutbox,
  recoverInterruptedSyncingRecords,
  rekeyAndEditOutboxRecord,
} from "@/lib/offline/outbox";
import { runForegroundSync } from "@/lib/offline/sync-engine";
import {
  disableOfflineCapture,
  enableOfflineCapture,
  lockOfflineStateOnLogout,
  refreshOfflineTrustIfEnabled,
} from "@/lib/offline/trusted-device";
import {
  OFFLINE_DB_NAME,
  OFFLINE_DEVICE_STATE_STORE,
  OFFLINE_MAX_PENDING_PER_OWNER,
  OFFLINE_OUTBOX_STORE,
  OFFLINE_REFERENCE_SNAPSHOT_STORE,
  OFFLINE_SHELL_ROUTE,
  OFFLINE_TRUST_DURATION_MS,
  OfflineStorageQuotaError,
} from "@/lib/offline/types";
import { classifyPwaCacheStrategy, PWA_STATIC_CACHE_NAME } from "@/lib/pwa/cache-policy";

/** Minimal multi-store in-memory IndexedDB test double for Phase 5.6 unit tests. */
function createOfflineMemoryIdb() {
  const stores = new Map<string, Map<string, Record<string, unknown>>>([
    [OFFLINE_DEVICE_STATE_STORE, new Map()],
    [OFFLINE_REFERENCE_SNAPSHOT_STORE, new Map()],
    [OFFLINE_OUTBOX_STORE, new Map()],
  ]);
  const keyPaths = new Map<string, string>([
    [OFFLINE_DEVICE_STATE_STORE, "key"],
    [OFFLINE_REFERENCE_SNAPSHOT_STORE, "owner_user_id"],
    [OFFLINE_OUTBOX_STORE, "client_transaction_id"],
  ]);

  const idb = {
    open: () => {
      const req: Record<string, unknown> = {};
      queueMicrotask(() => {
        const db = {
          objectStoreNames: { contains: (n: string) => stores.has(n) },
          createObjectStore: (n: string) => {
            if (!stores.has(n)) stores.set(n, new Map());
            return { createIndex: () => {} };
          },
          close: () => {},
          transaction: (storeName: string) => {
            const map = stores.get(storeName)!;
            const kp = keyPaths.get(storeName)!;
            let pending = 0;
            let aborted = false;
            const tx: Record<string, unknown> = {
              error: null,
              abort: () => {
                aborted = true;
                queueMicrotask(() => (tx.onabort as (() => void) | undefined)?.());
              },
            };
            const done = () => {
              if (!aborted && pending === 0) {
                queueMicrotask(() => (tx.oncomplete as (() => void) | undefined)?.());
              }
            };
            const wrap = <T>(fn: () => T) => {
              pending += 1;
              const r: Record<string, unknown> = {};
              queueMicrotask(() => {
                if (aborted) return;
                try {
                  r.result = fn();
                  (r.onsuccess as (() => void) | undefined)?.();
                } catch (err) {
                  r.error = err;
                  (r.onerror as (() => void) | undefined)?.();
                } finally {
                  pending -= 1;
                  done();
                }
              });
              return r;
            };
            tx.objectStore = () => ({
              get: (k: string) => wrap(() => map.get(k)),
              getAll: () => wrap(() => Array.from(map.values())),
              put: (val: Record<string, unknown>) =>
                wrap(() => {
                  map.set(String(val[kp]), structuredClone(val));
                  return val[kp];
                }),
              delete: (k: string) => wrap(() => void map.delete(k)),
              clear: () => wrap(() => void map.clear()),
            });
            queueMicrotask(done);
            return tx;
          },
        };
        req.result = db;
        (req.onupgradeneeded as (() => void) | undefined)?.();
        (req.onsuccess as (() => void) | undefined)?.();
      });
      return req;
    },
  } as unknown as IDBFactory;

  return { idb, stores };
}

describe("Phase 5.6 — Reference snapshot privacy & SW/cache alignment", () => {
  it("whitelists strictly non-balance, non-archived account and category metadata", () => {
    const accounts: Account[] = [
      {
        id: "acc-1",
        owner_id: "u1",
        name: "BRI",
        type: "bank",
        currency: "IDR",
        institution: null,
        icon: "landmark",
        color: "#525252",
        opening_balance_minor: 5_000_000,
        is_archived: false,
        created_at: "",
        updated_at: "",
      },
      {
        id: "acc-arch",
        owner_id: "u1",
        name: "Old Bank",
        type: "bank",
        currency: "IDR",
        institution: null,
        icon: "landmark",
        color: "#525252",
        opening_balance_minor: 9_000_000,
        is_archived: true,
        created_at: "",
        updated_at: "",
      },
    ];
    const categories: Category[] = [
      {
        id: "cat-1",
        owner_id: "u1",
        parent_id: null,
        name: "Makan",
        kind: "expense",
        icon: "utensils",
        color: "#525252",
        is_archived: false,
        created_at: "",
        updated_at: "",
      },
    ];
    const snap = buildMinimalReferenceSnapshot({
      ownerUserId: "u1",
      defaultCurrency: "IDR",
      accounts,
      categories,
      nowMs: 1000,
    });
    expect(snap.accounts).toEqual([
      { id: "acc-1", name: "BRI", type: "bank", currency: "IDR" },
    ]);
    expect(JSON.stringify(snap)).not.toMatch(/opening_balance|balance_minor|5000000|token|password/i);
  });

  it("keeps sw.js aligned with mtp-static-v8, Share Target handler, and /offline-capture policy", () => {
    const sw = fs.readFileSync(path.join(process.cwd(), "public/sw.js"), "utf8");
    expect(sw).toContain(`const CACHE_NAME = "${PWA_STATIC_CACHE_NAME}";`);
    expect(sw).toContain('const OFFLINE_SHELL_PATH = "/offline-capture";');
    expect(sw).toContain("PREPARE_OFFLINE_SHELL");
    expect(sw).toContain('credentials: "omit"');
    expect(sw).toContain("handleShareTargetPost(event.request)");
    expect(
      classifyPwaCacheStrategy({
        origin: "https://www.duitplus.my.id",
        method: "GET",
        url: `https://www.duitplus.my.id${OFFLINE_SHELL_ROUTE}`,
      })
    ).toBe("network-first");
    expect(OFFLINE_DB_NAME).toBe("duitplus-offline");
    expect(OFFLINE_DB_NAME).not.toBe("duitplus-share-handoff");
  });
});

describe("Phase 5.6 — Trusted-device lifecycle & 24h expiry", () => {
  it("defaults to disabled, enforces 24h trust expiry, isolates owners, and never deletes pending queue on disable/logout", async () => {
    const { idb } = createOfflineMemoryIdb();
    expect(evaluateDeviceTrust(null).status).toBe("disabled");
    expect(evaluateDeviceTrust(createDefaultDeviceState()).status).toBe("disabled");

    const now = 1_700_000_000_000;
    const state = buildVerifiedTrustPatch(null, "owner-a", {
      prepared: true,
      nowMs: now,
    });
    state.enabled = true;
    await writeDeviceOfflineState(state, { idb });

    expect(
      evaluateDeviceTrust(state, { expectedOwnerId: "owner-a", nowMs: now + 1000 })
        .status
    ).toBe("allowed");
    expect(
      evaluateDeviceTrust(state, { expectedOwnerId: "owner-b", nowMs: now + 1000 })
        .status
    ).toBe("locked");
    expect(
      evaluateDeviceTrust(state, {
        expectedOwnerId: "owner-a",
        nowMs: now + OFFLINE_TRUST_DURATION_MS + 1,
      }).status
    ).toBe("trust_expired");

    // Enqueue pending record, then logout & disable -> pending record preserved!
    const rec = createOutboxRecord({
      ownerUserId: "owner-a",
      currencyBookId: "IDR",
      type: "expense",
      sourceAccountId: "a1",
      sourceAccountName: "BRI",
      amountMinor: 25_000,
      transactionDate: "2026-12-30",
      occurredAt: "2026-12-30T10:00:00+07:00",
      note: "Kopi",
    });
    await enqueueOutboxTransaction(rec, { idb });
    await saveReferenceSnapshot(
      {
        owner_user_id: "owner-a",
        snapshot_version: 1,
        default_currency: "IDR",
        last_verified_at: now,
        accounts: [],
        categories: [],
      },
      { idb }
    );

    await lockOfflineStateOnLogout({ ownerUserId: "owner-a", idb });
    expect(await getReferenceSnapshot("owner-a", { idb })).toBeNull();
    expect(evaluateDeviceTrust(await readDeviceOfflineState({ idb })).status).toBe(
      "locked"
    );
    expect(await listOwnerOutbox("owner-a", { idb })).toHaveLength(1);

    await disableOfflineCapture({ ownerUserId: "owner-a", idb });
    expect((await readDeviceOfflineState({ idb }))?.enabled).toBe(false);
    expect(await listOwnerOutbox("owner-a", { idb })).toHaveLength(1);
  });

  it("handles account switch by clearing stale snapshots and locking previous owner trust", async () => {
    const { idb } = createOfflineMemoryIdb();
    const enabled = await enableOfflineCapture({
      ownerUserId: "owner-a",
      defaultCurrency: "IDR",
      idb,
      prepareShellFn: async () => ({ ok: true, version: "mtp-static-v8" }),
      fetchImpl: vi.fn().mockImplementation(async (url: string) =>
        new Response(
          JSON.stringify(url.includes("accounts") ? { accounts: [] } : { categories: [] }),
          { status: 200 }
        )
      ) as unknown as typeof fetch,
    });
    expect(enabled.ok).toBe(true);

    const switched = await refreshOfflineTrustIfEnabled({
      ownerUserId: "owner-b",
      defaultCurrency: "IDR",
      idb,
    });
    expect(switched.status).toBe("locked");
    expect(await getReferenceSnapshot("owner-a", { idb })).toBeNull();
  });
});

describe("Phase 5.6 — Outbox bounds, error classification, recovery & foreground sync", () => {
  it("enforces max 100 pending items per owner without evicting existing records", async () => {
    const { idb } = createOfflineMemoryIdb();
    for (let i = 0; i < OFFLINE_MAX_PENDING_PER_OWNER; i += 1) {
      await enqueueOutboxTransaction(
        createOutboxRecord({
          ownerUserId: "u1",
          currencyBookId: "IDR",
          type: "expense",
          sourceAccountId: "a1",
          sourceAccountName: "BRI",
          amountMinor: 1000 + i,
          transactionDate: "2026-12-30",
          occurredAt: "2026-12-30T10:00:00+07:00",
          note: `Item ${i}`,
        }),
        { idb }
      );
    }

    await expect(
      enqueueOutboxTransaction(
        createOutboxRecord({
          ownerUserId: "u1",
          currencyBookId: "IDR",
          type: "expense",
          sourceAccountId: "a1",
          sourceAccountName: "BRI",
          amountMinor: 9999,
          transactionDate: "2026-12-30",
          occurredAt: "2026-12-30T10:00:00+07:00",
          note: "Overflow",
        }),
        { idb }
      )
    ).rejects.toThrow(OfflineStorageQuotaError);

    expect(await listOwnerOutbox("u1", { idb })).toHaveLength(
      OFFLINE_MAX_PENDING_PER_OWNER
    );
  });

  it("classifies HTTP, rate-limit Retry-After, network, and conflict errors accurately", () => {
    expect(classifyHttpSyncError({ httpStatus: 401 }).status).toBe("auth_required");
    expect(classifyHttpSyncError({ httpStatus: 403, serverCode: "owner_mismatch" })).toMatchObject({
      status: "needs_review",
      code: "owner_mismatch",
      shouldHaltBatch: true,
    });
    expect(classifyHttpSyncError({ httpStatus: 429, retryAfterHeader: "12" })).toMatchObject({
      status: "retryable_error",
      code: "rate_limited",
      retryAfterMs: 12_000,
    });
    expect(classifyHttpSyncError({ httpStatus: 400, serverCode: "archived_account" })).toMatchObject({
      status: "needs_review",
      code: "archived_account",
    });
    expect(classifyHttpSyncError({ httpStatus: 409, serverCode: "idempotency_conflict" })).toMatchObject({
      status: "needs_review",
      code: "idempotency_conflict",
    });
    expect(classifyHttpSyncError({ httpStatus: 503 }).status).toBe("outcome_unknown");
    expect(classifyNetworkSyncError(new Error("Offline")).status).toBe("outcome_unknown");
    expect(parseRetryAfterMs("5")).toBe(5000);
    expect(computeBackoffMs(2, null, () => 0)).toBe(8000);
  });

  it("recovers stranded syncing records, blocks editing outcome_unknown without confirmation, and syncs sequentially with exact owner check", async () => {
    const { idb } = createOfflineMemoryIdb();
    const rec = createOutboxRecord({
      ownerUserId: "u1",
      currencyBookId: "IDR",
      type: "transfer",
      sourceAccountId: "a1",
      sourceAccountName: "BRI",
      destinationAccountId: "a2",
      destinationAccountName: "BCA",
      amountMinor: 50_000,
      transactionDate: "2026-12-30",
      occurredAt: "2026-12-30T10:00:00+07:00",
      note: "Topup",
    });
    rec.sync_status = "syncing";
    rec.ever_submitted = true;
    await enqueueOutboxTransaction(rec, { idb });

    expect(await recoverInterruptedSyncingRecords("u1", { idb })).toBe(1);
    const [recovered] = await listOwnerOutbox("u1", { idb });
    expect(recovered.sync_status).toBe("outcome_unknown");

    await expect(
      rekeyAndEditOutboxRecord({
        clientTransactionId: rec.client_transaction_id,
        ownerUserId: "u1",
        authoritativeAbsenceConfirmed: false,
        patch: {
          source_account_id: "a1",
          source_account_name: "BRI",
          destination_account_id: "a2",
          destination_account_name: "BCA",
          amount_minor: 50_000,
          transaction_date: "2026-12-30",
          note: "Edited",
        },
        idb,
      })
    ).rejects.toThrow();

    // Foreground sync halts on owner mismatch (account switch race)
    const mismatchFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ authenticated: true, user: { id: "u2" } }),
        { status: 200 }
      )
    ) as unknown as typeof fetch;
    const mismatchRes = await runForegroundSync({
      ownerUserId: "u1",
      force: true,
      idb,
      fetchImpl: mismatchFetch,
    });
    expect(mismatchRes.ownerMismatch).toBe(true);
    expect(await listOwnerOutbox("u1", { idb })).toHaveLength(1);

    // Matching owner syncs & removes record from outbox
    const okFetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("/api/auth/session")) {
        return new Response(
          JSON.stringify({
            authenticated: true,
            user: { id: "u1" },
            profile: { default_currency: "IDR" },
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({ transaction: { id: "srv-tx-1" }, deduplicated: true }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const okRes = await runForegroundSync({
      ownerUserId: "u1",
      force: true,
      idb,
      fetchImpl: okFetch,
    });
    expect(okRes.syncedCount).toBe(1);
    expect(await listOwnerOutbox("u1", { idb })).toHaveLength(0);
  });
});
