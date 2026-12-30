/**
 * Shared validation and temporary IndexedDB handoff helpers for Phase 5.5
 * Android Native Share Target.
 *
 * Security & privacy invariants:
 * - Single image only (JPEG, PNG, WebP); magic bytes validated against MIME.
 * - Opaque cryptographically random handoff ID bound to verified userId.
 * - Maximum 5-minute expiration enforced before retrieval.
 * - One-time atomic deletion inside a single readwrite IndexedDB transaction.
 * - Bounded pending record count and total bytes.
 * - Never stores image bytes or OCR output in Cache Storage, localStorage,
 *   sessionStorage, URL query parameters, analytics, or server logs.
 */

export const SHARE_TARGET_PATH = "/share-target";
export const SHARE_TARGET_DB_NAME = "duitplus-share-handoff";
export const SHARE_TARGET_DB_VERSION = 1;
export const SHARE_TARGET_STORE_NAME = "pending_receipts";
export const SHARE_HANDOFF_TTL_MS = 5 * 60 * 1000;
export const SHARE_HANDOFF_MAX_RECORDS = 3;
export const SHARE_HANDOFF_MAX_TOTAL_BYTES = 12 * 1024 * 1024;
export const SHARE_MAX_FILE_BYTES = 5 * 1024 * 1024;

export const SHARE_ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

export const SHARE_HANDOFF_ID_REGEX = /^[A-Za-z0-9_-]{24,64}$/;

export const SHARE_ERROR_CODES = [
  "unsupported_file",
  "multiple_files",
  "file_too_large",
  "expired",
  "login_required",
  "offline",
  "handoff_failed",
  "feature_locked",
  "sw_update_required",
] as const;

export type ShareErrorCode = (typeof SHARE_ERROR_CODES)[number];

export type ShareImageMime = "image/jpeg" | "image/png" | "image/webp";

export interface PendingShareHandoffRecord {
  id: string;
  userId: string;
  fileName: string;
  mimeType: ShareImageMime;
  sizeBytes: number;
  buffer: ArrayBuffer;
  createdAt: number;
  expiresAt: number;
}

export type ShareClaimResult =
  | { status: "ok"; file: File; mimeType: ShareImageMime }
  | { status: "invalid" }
  | { status: "missing" }
  | { status: "expired" }
  | { status: "unauthorized" }
  | { status: "error" };

export function parseShareHandoffId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return SHARE_HANDOFF_ID_REGEX.test(trimmed) ? trimmed : null;
}

export function parseShareErrorCode(raw: unknown): ShareErrorCode | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return (SHARE_ERROR_CODES as readonly string[]).includes(trimmed)
    ? (trimmed as ShareErrorCode)
    : null;
}

export function normalizeShareImageMime(raw: string | null | undefined): string {
  const base = (raw ?? "").split(";")[0].trim().toLowerCase();
  if (base === "image/jpg") return "image/jpeg";
  return base;
}

export function sniffShareImageMime(bytes: Uint8Array): ShareImageMime | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

export function validateShareFormEntries(
  files: unknown[]
): { valid: true; file: unknown } | { valid: false; code: "unsupported_file" | "multiple_files" } {
  if (files.length === 0) {
    return { valid: false, code: "unsupported_file" };
  }
  if (files.length > 1) {
    return { valid: false, code: "multiple_files" };
  }
  return { valid: true, file: files[0] };
}

export function sanitizeSharedFileName(
  rawName: string | null | undefined,
  mimeType: ShareImageMime
): string {
  const ext =
    mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
  const cleaned = (rawName ?? "")
    .replace(/[/\\]/g, "_")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 80);
  if (!cleaned) return `shared-receipt.${ext}`;
  return cleaned;
}

export function validateSharedReceiptFile(params: {
  name?: string | null;
  mimeType?: string | null;
  sizeBytes: number;
  bytes: Uint8Array;
}):
  | { valid: true; mimeType: ShareImageMime; fileName: string }
  | { valid: false; code: "unsupported_file" | "file_too_large" } {
  if (!Number.isFinite(params.sizeBytes) || params.sizeBytes <= 0 || params.bytes.byteLength <= 0) {
    return { valid: false, code: "unsupported_file" };
  }
  if (
    params.sizeBytes > SHARE_MAX_FILE_BYTES ||
    params.bytes.byteLength > SHARE_MAX_FILE_BYTES
  ) {
    return { valid: false, code: "file_too_large" };
  }

  const sniffed = sniffShareImageMime(params.bytes);
  if (!sniffed) {
    return { valid: false, code: "unsupported_file" };
  }

  const claimed = normalizeShareImageMime(params.mimeType);
  if (claimed && claimed !== "application/octet-stream") {
    if (!SHARE_ALLOWED_IMAGE_MIMES.has(claimed) || claimed !== sniffed) {
      return { valid: false, code: "unsupported_file" };
    }
  }

  return {
    valid: true,
    mimeType: sniffed,
    fileName: sanitizeSharedFileName(params.name, sniffed),
  };
}

export function getShareErrorMessage(code: ShareErrorCode): string {
  switch (code) {
    case "unsupported_file":
      return "Hanya satu file gambar JPEG, PNG, atau WebP yang didukung.";
    case "multiple_files":
      return "Bagikan satu gambar struk saja dalam satu waktu.";
    case "file_too_large":
      return "Ukuran gambar maksimal 5 MB.";
    case "expired":
      return "Gambar yang dibagikan sudah kedaluwarsa. Silakan bagikan ulang.";
    case "login_required":
      return "Silakan masuk terlebih dahulu, lalu bagikan ulang foto struk Anda.";
    case "offline":
      return "Koneksi internet diperlukan untuk memverifikasi sesi. Coba bagikan ulang saat online.";
    case "handoff_failed":
      return "Gagal menerima gambar dari aplikasi lain. Silakan coba bagikan ulang.";
    case "feature_locked":
      return "Fitur ini belum tersedia untuk akun Anda.";
    case "sw_update_required":
      return "Buka ulang aplikasi DuitPlus terbaru, lalu bagikan ulang foto struk Anda.";
  }
}

function getIdbFactory(override?: IDBFactory | null): IDBFactory | null {
  if (override !== undefined) return override;
  if (typeof globalThis === "undefined") return null;
  try {
    return globalThis.indexedDB ?? null;
  } catch {
    return null;
  }
}

function openShareHandoffDb(idbFactory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let req: IDBOpenDBRequest;
    try {
      req = idbFactory.open(SHARE_TARGET_DB_NAME, SHARE_TARGET_DB_VERSION);
    } catch (err) {
      reject(err);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SHARE_TARGET_STORE_NAME)) {
        db.createObjectStore(SHARE_TARGET_STORE_NAME, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
    req.onblocked = () => reject(new Error("IndexedDB blocked"));
  });
}

function awaitTxComplete(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });
}

export async function claimShareHandoff(
  rawId: string,
  currentUserId: string,
  opts?: { nowMs?: number; idb?: IDBFactory | null }
): Promise<ShareClaimResult> {
  const id = parseShareHandoffId(rawId);
  if (!id || !currentUserId) return { status: "invalid" };

  const idb = getIdbFactory(opts?.idb);
  if (!idb) return { status: "error" };

  const now = opts?.nowMs ?? Date.now();
  let db: IDBDatabase | null = null;
  try {
    db = await openShareHandoffDb(idb);
    const tx = db.transaction(SHARE_TARGET_STORE_NAME, "readwrite");
    const store = tx.objectStore(SHARE_TARGET_STORE_NAME);
    let record: PendingShareHandoffRecord | undefined;

    await new Promise<void>((resolve, reject) => {
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        record = getReq.result as PendingShareHandoffRecord | undefined;
        if (!record) {
          resolve();
          return;
        }
        if (record.expiresAt <= now || record.userId === currentUserId) {
          const delReq = store.delete(id);
          delReq.onsuccess = () => resolve();
          delReq.onerror = () => reject(delReq.error ?? new Error("Delete failed"));
          return;
        }
        resolve();
      };
      getReq.onerror = () => reject(getReq.error ?? new Error("Get failed"));
    });

    await awaitTxComplete(tx);

    if (!record) return { status: "missing" };
    if (record.expiresAt <= now) return { status: "expired" };
    if (record.userId !== currentUserId) return { status: "unauthorized" };

    const bytes = new Uint8Array(record.buffer);
    const validation = validateSharedReceiptFile({
      name: record.fileName,
      mimeType: record.mimeType,
      sizeBytes: record.sizeBytes,
      bytes,
    });
    if (!validation.valid) return { status: "invalid" };

    const file = new File([record.buffer], validation.fileName, {
      type: validation.mimeType,
      lastModified: record.createdAt,
    });
    return { status: "ok", file, mimeType: validation.mimeType };
  } catch {
    return { status: "error" };
  } finally {
    db?.close();
  }
}

export async function purgeExpiredShareHandoffs(opts?: {
  nowMs?: number;
  idb?: IDBFactory | null;
}): Promise<void> {
  const idb = getIdbFactory(opts?.idb);
  if (!idb) return;
  const now = opts?.nowMs ?? Date.now();
  let db: IDBDatabase | null = null;
  try {
    db = await openShareHandoffDb(idb);
    const tx = db.transaction(SHARE_TARGET_STORE_NAME, "readwrite");
    const store = tx.objectStore(SHARE_TARGET_STORE_NAME);
    const getAllReq = store.getAll();
    getAllReq.onsuccess = () => {
      const records = (getAllReq.result ?? []) as PendingShareHandoffRecord[];
      for (const rec of records) {
        if (!rec || typeof rec.expiresAt !== "number" || rec.expiresAt <= now) {
          if (rec?.id) store.delete(rec.id);
        }
      }
    };
    await awaitTxComplete(tx);
  } catch {
    // Best-effort cleanup; never block app lifecycle
  } finally {
    db?.close();
  }
}

export async function purgeShareHandoffsForOtherUsers(
  activeUserId: string,
  opts?: { nowMs?: number; idb?: IDBFactory | null }
): Promise<void> {
  const idb = getIdbFactory(opts?.idb);
  if (!idb) return;
  const now = opts?.nowMs ?? Date.now();
  let db: IDBDatabase | null = null;
  try {
    db = await openShareHandoffDb(idb);
    const tx = db.transaction(SHARE_TARGET_STORE_NAME, "readwrite");
    const store = tx.objectStore(SHARE_TARGET_STORE_NAME);
    const getAllReq = store.getAll();
    getAllReq.onsuccess = () => {
      const records = (getAllReq.result ?? []) as PendingShareHandoffRecord[];
      for (const rec of records) {
        if (
          !rec ||
          rec.userId !== activeUserId ||
          typeof rec.expiresAt !== "number" ||
          rec.expiresAt <= now
        ) {
          if (rec?.id) store.delete(rec.id);
        }
      }
    };
    await awaitTxComplete(tx);
  } catch {
    // Best-effort cleanup
  } finally {
    db?.close();
  }
}

export async function clearAllShareHandoffs(opts?: {
  idb?: IDBFactory | null;
}): Promise<void> {
  const idb = getIdbFactory(opts?.idb);
  if (!idb) return;
  let db: IDBDatabase | null = null;
  try {
    db = await openShareHandoffDb(idb);
    const tx = db.transaction(SHARE_TARGET_STORE_NAME, "readwrite");
    tx.objectStore(SHARE_TARGET_STORE_NAME).clear();
    await awaitTxComplete(tx);
  } catch {
    // Best-effort cleanup
  } finally {
    db?.close();
  }
}
