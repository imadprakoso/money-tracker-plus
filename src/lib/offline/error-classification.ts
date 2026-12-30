import {
  OFFLINE_BASE_BACKOFF_MS,
  OFFLINE_MAX_BACKOFF_MS,
  type OfflineSafeErrorCode,
  type SyncStatus,
} from "./types";

export interface ClassifiedSyncError {
  status: Exclude<SyncStatus, "pending" | "syncing" | "synced">;
  code: OfflineSafeErrorCode;
  retryAfterMs: number | null;
  shouldHaltBatch: boolean;
}

export function parseRetryAfterMs(headerVal: string | null | undefined): number | null {
  if (!headerVal) return null;
  const trimmed = headerVal.trim();
  if (/^\d+$/.test(trimmed)) {
    const secs = Number(trimmed);
    if (Number.isFinite(secs) && secs >= 0) {
      return Math.min(secs * 1000, OFFLINE_MAX_BACKOFF_MS);
    }
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    const delta = dateMs - Date.now();
    return delta > 0 ? Math.min(delta, OFFLINE_MAX_BACKOFF_MS) : 0;
  }
  return null;
}

export function computeBackoffMs(
  retryCount: number,
  retryAfterMs?: number | null,
  jitterFn: () => number = Math.random
): number {
  if (typeof retryAfterMs === "number" && retryAfterMs >= 0) {
    return Math.min(retryAfterMs, OFFLINE_MAX_BACKOFF_MS);
  }
  const exp = Math.min(
    OFFLINE_MAX_BACKOFF_MS,
    OFFLINE_BASE_BACKOFF_MS * Math.pow(2, Math.max(0, retryCount))
  );
  const jitter = Math.floor(exp * 0.2 * jitterFn());
  return Math.min(OFFLINE_MAX_BACKOFF_MS, exp + jitter);
}

export function classifyHttpSyncError(params: {
  httpStatus: number;
  serverCode?: string | null;
  retryAfterHeader?: string | null;
}): ClassifiedSyncError {
  const { httpStatus, serverCode, retryAfterHeader } = params;
  const code = (serverCode ?? "").trim();

  if (httpStatus === 401) {
    return {
      status: "auth_required",
      code: "auth_required",
      retryAfterMs: null,
      shouldHaltBatch: true,
    };
  }

  if (httpStatus === 403) {
    if (code === "account_suspended") {
      return {
        status: "auth_required",
        code: "auth_required",
        retryAfterMs: null,
        shouldHaltBatch: true,
      };
    }
    return {
      status: "needs_review",
      code: code === "owner_mismatch" ? "owner_mismatch" : "forbidden",
      retryAfterMs: null,
      shouldHaltBatch: true,
    };
  }

  if (httpStatus === 429) {
    return {
      status: "retryable_error",
      code: "rate_limited",
      retryAfterMs: parseRetryAfterMs(retryAfterHeader),
      shouldHaltBatch: true,
    };
  }

  if (httpStatus === 408) {
    return {
      status: "outcome_unknown",
      code: "timeout",
      retryAfterMs: null,
      shouldHaltBatch: true,
    };
  }

  if (httpStatus >= 500) {
    return {
      status: "outcome_unknown",
      code: "server_unavailable",
      retryAfterMs: parseRetryAfterMs(retryAfterHeader),
      shouldHaltBatch: false,
    };
  }

  if (httpStatus === 409 && code === "idempotency_conflict") {
    return {
      status: "needs_review",
      code: "idempotency_conflict",
      retryAfterMs: null,
      shouldHaltBatch: false,
    };
  }

  const mappedConflictCodes: Record<string, OfflineSafeErrorCode> = {
    archived_account: "archived_account",
    invalid_account: "invalid_account",
    invalid_destination: "invalid_destination",
    archived_category: "archived_category",
    invalid_category: "invalid_category",
    category_kind_mismatch: "category_kind_mismatch",
    currency_mismatch: "currency_mismatch",
    cross_currency_transfer_unsupported: "cross_currency_transfer_unsupported",
    idempotency_conflict: "idempotency_conflict",
  };

  if (code && Object.hasOwn(mappedConflictCodes, code)) {
    return {
      status: "needs_review",
      code: mappedConflictCodes[code],
      retryAfterMs: null,
      shouldHaltBatch: false,
    };
  }

  return {
    status: "needs_review",
    code: "invalid_payload",
    retryAfterMs: null,
    shouldHaltBatch: false,
  };
}

export function classifyNetworkSyncError(err: unknown): ClassifiedSyncError {
  const isAbort = err instanceof Error && err.name === "AbortError";
  return {
    status: "outcome_unknown",
    code: isAbort ? "timeout" : "network_error",
    retryAfterMs: null,
    shouldHaltBatch: true,
  };
}

export function getSyncErrorMessage(code: OfflineSafeErrorCode | null): string {
  switch (code) {
    case "network_error":
      return "Koneksi terputus sebelum konfirmasi diterima.";
    case "timeout":
      return "Waktu permintaan habis. Status server akan diperiksa ulang dengan aman.";
    case "rate_limited":
      return "Terlalu banyak permintaan. Sinkronisasi akan dicoba lagi sebentar lagi.";
    case "server_unavailable":
      return "Layanan sedang sibuk. Status server akan diperiksa ulang dengan aman.";
    case "auth_required":
      return "Sesi Anda berakhir. Silakan masuk kembali untuk melanjutkan sinkronisasi.";
    case "owner_mismatch":
      return "Sesi akun tidak cocok dengan pemilik catatan lokal ini.";
    case "forbidden":
      return "Permintaan ditolak oleh server.";
    case "archived_account":
      return "Akun sudah diarsipkan. Pilih akun aktif lain untuk memperbaiki catatan ini.";
    case "invalid_account":
      return "Akun tidak ditemukan atau tidak tersedia. Pilih akun aktif lain.";
    case "invalid_destination":
      return "Akun tujuan transfer tidak valid. Perbarui pilihan akun tujuan.";
    case "archived_category":
      return "Kategori sudah diarsipkan. Pilih kategori aktif lain.";
    case "invalid_category":
      return "Kategori tidak ditemukan. Pilih kategori aktif lain.";
    case "category_kind_mismatch":
      return "Kategori tidak sesuai dengan jenis transaksi.";
    case "currency_mismatch":
      return "Mata uang catatan tidak cocok dengan akun yang dipilih.";
    case "cross_currency_transfer_unsupported":
      return "Transfer lintas mata uang belum didukung.";
    case "idempotency_conflict":
      return "Kunci operasi sudah digunakan untuk data berbeda di server.";
    case "invalid_payload":
      return "Data catatan perlu diperiksa sebelum dikirim ulang.";
    case "outcome_unknown":
      return "Status pengiriman belum pasti. Periksa status server sebelum mengedit atau menghapus.";
    default:
      return "Menunggu sinkronisasi.";
  }
}

export function getSyncStatusLabel(status: SyncStatus): string {
  switch (status) {
    case "pending":
      return "Menunggu sinkronisasi";
    case "syncing":
      return "Menyinkronkan…";
    case "outcome_unknown":
      return "Status belum pasti";
    case "retryable_error":
      return "Akan dicoba lagi";
    case "auth_required":
      return "Perlu masuk kembali";
    case "needs_review":
      return "Perlu diperiksa";
    case "synced":
      return "Tersinkronisasi";
  }
}
