import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  claimShareHandoff,
  clearAllShareHandoffs,
  normalizeShareImageMime,
  parseShareErrorCode,
  parseShareHandoffId,
  purgeExpiredShareHandoffs,
  purgeShareHandoffsForOtherUsers,
  sanitizeSharedFileName,
  SHARE_HANDOFF_MAX_RECORDS,
  SHARE_HANDOFF_MAX_TOTAL_BYTES,
  SHARE_HANDOFF_TTL_MS,
  SHARE_MAX_FILE_BYTES,
  SHARE_TARGET_DB_NAME,
  SHARE_TARGET_DB_VERSION,
  SHARE_TARGET_PATH,
  SHARE_TARGET_STORE_NAME,
  sniffShareImageMime,
  validateSharedReceiptFile,
  validateShareFormEntries,
  type PendingShareHandoffRecord,
} from "@/lib/pwa/share-target";

const ROOT = process.cwd();
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);
const PDF_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
const TEXT_BYTES = new TextEncoder().encode("hello world");

/** Minimal in-memory IDBFactory double covering open, readwrite tx, get, getAll, put, delete, clear. */
function createMemoryIdb(): {
  idb: IDBFactory;
  records: Map<string, PendingShareHandoffRecord>;
} {
  const records = new Map<string, PendingShareHandoffRecord>();

  function makeRequest<T>(executor: () => T) {
    const req: {
      result?: T;
      error?: Error | null;
      onsuccess: ((ev: Event) => void) | null;
      onerror: ((ev: Event) => void) | null;
    } = {
      onsuccess: null,
      onerror: null,
      error: null,
    };
    queueMicrotask(() => {
      try {
        req.result = executor();
        req.onsuccess?.(new Event("success"));
      } catch (err) {
        req.error = err as Error;
        req.onerror?.(new Event("error"));
      }
    });
    return req;
  }

  const fakeDb = {
    objectStoreNames: {
      contains: (name: string) => name === SHARE_TARGET_STORE_NAME,
    },
    createObjectStore: () => ({}),
    close: () => {},
    transaction: () => {
      let pending = 0;
      let done = false;
      const tx: {
        oncomplete: (() => void) | null;
        onerror: (() => void) | null;
        onabort: (() => void) | null;
        error: Error | null;
        objectStore: () => unknown;
      } = {
        oncomplete: null,
        onerror: null,
        onabort: null,
        error: null,
        objectStore: () => store,
      };
      const finishIfIdle = () => {
        if (!done && pending === 0) {
          done = true;
          queueMicrotask(() => tx.oncomplete?.());
        }
      };
      const track = <T>(fn: () => T) => {
        pending += 1;
        let userOnSuccess: ((ev: Event) => void) | null = null;
        let userOnError: ((ev: Event) => void) | null = null;
        const req = makeRequest(fn);
        req.onsuccess = (ev) => {
          userOnSuccess?.(ev);
          pending -= 1;
          finishIfIdle();
        };
        req.onerror = (ev) => {
          userOnError?.(ev);
          done = true;
          tx.error = req.error ?? null;
          tx.onerror?.();
        };
        const wrapped = {
          get result() {
            return req.result;
          },
          get error() {
            return req.error;
          },
          set onsuccess(cb: ((ev: Event) => void) | null) {
            userOnSuccess = cb;
          },
          set onerror(cb: ((ev: Event) => void) | null) {
            userOnError = cb;
          },
        };
        return wrapped;
      };
      const store = {
        get: (id: string) => track(() => records.get(id)),
        getAll: () => track(() => Array.from(records.values())),
        put: (rec: PendingShareHandoffRecord) => track(() => void records.set(rec.id, rec)),
        delete: (id: string) => track(() => void records.delete(id)),
        clear: () => track(() => void records.clear()),
      };
      queueMicrotask(finishIfIdle);
      return tx;
    },
  };

  const idb = {
    open: () => {
      const req: {
        result?: unknown;
        error?: Error | null;
        onupgradeneeded: (() => void) | null;
        onsuccess: (() => void) | null;
        onerror: (() => void) | null;
        onblocked: (() => void) | null;
      } = {
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
        error: null,
      };
      queueMicrotask(() => {
        req.result = fakeDb;
        req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    },
  } as unknown as IDBFactory;

  return { idb, records };
}

function makeRecord(overrides: Partial<PendingShareHandoffRecord> = {}): PendingShareHandoffRecord {
  const now = Date.now();
  const buf = PNG_BYTES.slice().buffer;
  return {
    id: "ABCDEFGHIJKLMNOPQRSTUVWXYZ012345",
    userId: "user-a",
    fileName: "receipt.png",
    mimeType: "image/png",
    sizeBytes: buf.byteLength,
    buffer: buf,
    createdAt: now,
    expiresAt: now + SHARE_HANDOFF_TTL_MS,
    ...overrides,
  };
}

describe("Phase 5.5 — Manifest Share Target & Service Worker alignment", () => {
  it("declares valid single-image multipart POST share_target without changing PWA identity", () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(ROOT, "public/manifest.webmanifest"), "utf8")
    ) as {
      id: string;
      start_url: string;
      scope: string;
      shortcuts: unknown[];
      share_target: {
        action: string;
        method: string;
        enctype: string;
        params: { files: Array<{ name: string; accept: string[] }> };
      };
    };

    expect(manifest.id).toBe("/");
    expect(manifest.start_url).toBe("/launch");
    expect(manifest.scope).toBe("/");
    expect(manifest.shortcuts).toHaveLength(3);
    expect(manifest.share_target).toEqual({
      action: SHARE_TARGET_PATH,
      method: "POST",
      enctype: "multipart/form-data",
      params: {
        files: [
          {
            name: "receipt",
            accept: [
              "image/jpeg",
              "image/png",
              "image/webp",
              ".jpg",
              ".jpeg",
              ".png",
              ".webp",
            ],
          },
        ],
      },
    });
    expect(JSON.stringify(manifest.share_target)).not.toMatch(
      /pdf|token|account_id|entitlement|secret/i
    );
  });

  it("keeps public/sw.js aligned with shared handoff constants and security rules", () => {
    const sw = fs.readFileSync(path.join(ROOT, "public/sw.js"), "utf8");
    expect(sw).toContain(`const SHARE_TARGET_PATH = "${SHARE_TARGET_PATH}";`);
    expect(sw).toContain(`const SHARE_DB_NAME = "${SHARE_TARGET_DB_NAME}";`);
    expect(sw).toContain(`const SHARE_DB_VERSION = ${SHARE_TARGET_DB_VERSION};`);
    expect(sw).toContain(`const SHARE_STORE_NAME = "${SHARE_TARGET_STORE_NAME}";`);
    expect(sw).toContain(`const SHARE_MAX_RECORDS = ${SHARE_HANDOFF_MAX_RECORDS};`);
    expect(SHARE_HANDOFF_MAX_TOTAL_BYTES).toBe(12 * 1024 * 1024);
    expect(sw).toContain("const SHARE_MAX_TOTAL_BYTES = 12 * 1024 * 1024;");
    expect(sw).toContain("const SHARE_MAX_FILE_BYTES = 5 * 1024 * 1024;");
    expect(sw).toContain("/api/auth/session");
    expect(sw).toContain("ai_receipt_scan");
    // Intercept MUST happen before classifyStrategy bypass
    expect(sw.indexOf("handleShareTargetPost(event.request)")).toBeLessThan(
      sw.indexOf("classifyStrategy(event.request, url)")
    );
    expect(sw).toContain('cache: "no-store"');
  });
});

describe("Phase 5.5 — Image magic bytes, MIME, and form validation", () => {
  it("parses only valid opaque handoff IDs and known error codes", () => {
    expect(parseShareHandoffId("ABCDEFGHIJKLMNOPQRSTUVWXYZ012345")).toBe(
      "ABCDEFGHIJKLMNOPQRSTUVWXYZ012345"
    );
    expect(parseShareHandoffId("short")).toBeNull();
    expect(parseShareHandoffId("bad/chars?in=id&foo=bar123456789")).toBeNull();
    expect(parseShareErrorCode("multiple_files")).toBe("multiple_files");
    expect(parseShareErrorCode("unknown_error")).toBeNull();
  });

  it("accepts genuine JPEG, PNG, and WebP and rejects PDF, text, empty, oversized, and spoofed files", () => {
    expect(normalizeShareImageMime("image/jpg; charset=binary")).toBe("image/jpeg");
    expect(sniffShareImageMime(JPEG_BYTES)).toBe("image/jpeg");
    expect(sniffShareImageMime(PNG_BYTES)).toBe("image/png");
    expect(sniffShareImageMime(WEBP_BYTES)).toBe("image/webp");
    expect(sniffShareImageMime(PDF_BYTES)).toBeNull();
    expect(sniffShareImageMime(TEXT_BYTES)).toBeNull();

    expect(
      validateSharedReceiptFile({
        name: "a.jpg",
        mimeType: "image/jpeg",
        sizeBytes: JPEG_BYTES.byteLength,
        bytes: JPEG_BYTES,
      })
    ).toMatchObject({ valid: true, mimeType: "image/jpeg", fileName: "a.jpg" });

    expect(
      validateSharedReceiptFile({
        name: "b.png",
        mimeType: "application/octet-stream",
        sizeBytes: PNG_BYTES.byteLength,
        bytes: PNG_BYTES,
      })
    ).toMatchObject({ valid: true, mimeType: "image/png" });

    expect(
      validateSharedReceiptFile({
        name: "c.webp",
        mimeType: "image/webp",
        sizeBytes: WEBP_BYTES.byteLength,
        bytes: WEBP_BYTES,
      })
    ).toMatchObject({ valid: true, mimeType: "image/webp" });

    // MIME spoofing rejected (JPEG bytes claiming PNG)
    expect(
      validateSharedReceiptFile({
        name: "fake.png",
        mimeType: "image/png",
        sizeBytes: JPEG_BYTES.byteLength,
        bytes: JPEG_BYTES,
      })
    ).toEqual({ valid: false, code: "unsupported_file" });

    // PDF rejected
    expect(
      validateSharedReceiptFile({
        name: "doc.pdf",
        mimeType: "application/pdf",
        sizeBytes: PDF_BYTES.byteLength,
        bytes: PDF_BYTES,
      })
    ).toEqual({ valid: false, code: "unsupported_file" });

    // Empty rejected
    expect(
      validateSharedReceiptFile({
        name: "empty.png",
        mimeType: "image/png",
        sizeBytes: 0,
        bytes: new Uint8Array(),
      })
    ).toEqual({ valid: false, code: "unsupported_file" });

    // Oversized rejected
    expect(
      validateSharedReceiptFile({
        name: "huge.png",
        mimeType: "image/png",
        sizeBytes: SHARE_MAX_FILE_BYTES + 1,
        bytes: PNG_BYTES,
      })
    ).toEqual({ valid: false, code: "file_too_large" });

    // Multi-file rejection (never silently discards extra images)
    expect(validateShareFormEntries([])).toEqual({
      valid: false,
      code: "unsupported_file",
    });
    expect(validateShareFormEntries(["f1", "f2"])).toEqual({
      valid: false,
      code: "multiple_files",
    });
    expect(validateShareFormEntries(["only"])).toEqual({
      valid: true,
      file: "only",
    });

    expect(sanitizeSharedFileName("../../evil\nname.png", "image/png")).toBe(
      ".._.._evilname.png"
    );
  });
});

describe("Phase 5.5 — Atomic, expiring, user-isolated temporary IDB handoff", () => {
  it("consumes a valid record atomically once and blocks concurrent/repeated claims", async () => {
    const { idb, records } = createMemoryIdb();
    const rec = makeRecord();
    records.set(rec.id, rec);

    const first = await claimShareHandoff(rec.id, "user-a", {
      idb,
      nowMs: rec.createdAt + 1000,
    });
    expect(first.status).toBe("ok");
    if (first.status === "ok") {
      expect(first.mimeType).toBe("image/png");
      expect(first.file.size).toBe(PNG_BYTES.byteLength);
    }
    expect(records.size).toBe(0);

    const second = await claimShareHandoff(rec.id, "user-a", {
      idb,
      nowMs: rec.createdAt + 1500,
    });
    expect(second).toEqual({ status: "missing" });
  });

  it("enforces expiration before retrieval and deletes expired records", async () => {
    const { idb, records } = createMemoryIdb();
    const rec = makeRecord();
    records.set(rec.id, rec);

    const res = await claimShareHandoff(rec.id, "user-a", {
      idb,
      nowMs: rec.expiresAt + 1,
    });
    expect(res).toEqual({ status: "expired" });
    expect(records.size).toBe(0);
  });

  it("denies cross-user handoff claim without returning bytes", async () => {
    const { idb, records } = createMemoryIdb();
    const rec = makeRecord({ userId: "user-a" });
    records.set(rec.id, rec);

    const res = await claimShareHandoff(rec.id, "user-b", {
      idb,
      nowMs: rec.createdAt + 1000,
    });
    expect(res).toEqual({ status: "unauthorized" });
  });

  it("purges expired, other-user, and logout records cleanly", async () => {
    const { idb, records } = createMemoryIdb();
    const now = Date.now();
    const recA = makeRecord({ id: "AAAAAAAAAAAAAAAAAAAAAAAAAAAA0001", userId: "user-a", createdAt: now, expiresAt: now + 60_000 });
    const recB = makeRecord({ id: "BBBBBBBBBBBBBBBBBBBBBBBBBBBB0002", userId: "user-b", createdAt: now, expiresAt: now + 60_000 });
    const recExp = makeRecord({ id: "CCCCCCCCCCCCCCCCCCCCCCCCCCCC0003", userId: "user-a", createdAt: now - 10_000, expiresAt: now - 1 });
    records.set(recA.id, recA);
    records.set(recB.id, recB);
    records.set(recExp.id, recExp);

    await purgeExpiredShareHandoffs({ idb, nowMs: now });
    expect(Array.from(records.keys()).sort()).toEqual([recA.id, recB.id]);

    await purgeShareHandoffsForOtherUsers("user-b", { idb, nowMs: now });
    expect(Array.from(records.keys())).toEqual([recB.id]);

    await clearAllShareHandoffs({ idb });
    expect(records.size).toBe(0);
  });

  it("degrades safely when IndexedDB is unavailable or throws", async () => {
    expect(
      await claimShareHandoff("ABCDEFGHIJKLMNOPQRSTUVWXYZ012345", "user-a", {
        idb: null,
      })
    ).toEqual({ status: "error" });

    const throwingIdb = {
      open: () => {
        throw new Error("SecurityError: IndexedDB blocked");
      },
    } as unknown as IDBFactory;

    expect(
      await claimShareHandoff("ABCDEFGHIJKLMNOPQRSTUVWXYZ012345", "user-a", {
        idb: throwingIdb,
      })
    ).toEqual({ status: "error" });
    await expect(clearAllShareHandoffs({ idb: throwingIdb })).resolves.toBeUndefined();
  });
});
