/**
 * Phase 5.6 — Offline Quick Capture & Network Resilience shared types & constants.
 *
 * Security & architectural invariants:
 * - Server remains the single source of truth for balances and ledger records.
 * - Isolated IndexedDB database ("duitplus-offline"), separate from Phase 5.5
 *   temporary receipt handoff ("duitplus-share-handoff").
 * - Never stores account balances, transaction history, reports, receipt images,
 *   OCR output, passwords, API keys, personal tokens, or Supabase auth tokens.
 * - Local 24-hour trust period is a bounded convenience window, NOT cryptographic
 *   authentication or device-level PIN/biometric encryption.
 */

export const OFFLINE_DB_NAME = "duitplus-offline";
export const OFFLINE_DB_VERSION = 1;

export const OFFLINE_DEVICE_STATE_STORE = "device_state";
export const OFFLINE_REFERENCE_SNAPSHOT_STORE = "reference_snapshot";
export const OFFLINE_OUTBOX_STORE = "transaction_outbox";

export const OFFLINE_DEVICE_STATE_KEY = "device";
export const OFFLINE_SYNC_LEASE_KEY = "sync_lease";
export const OFFLINE_SHELL_ROUTE = "/offline-capture";
export const OFFLINE_BROADCAST_CHANNEL = "duitplus-offline-events";

export const OFFLINE_TRUST_DURATION_MS = 24 * 60 * 60 * 1000; // 24 hours
export const OFFLINE_MAX_PENDING_PER_OWNER = 100;
export const OFFLINE_MAX_TOTAL_BYTES = 2 * 1024 * 1024; // 2 MiB
export const OFFLINE_SYNC_LEASE_MS = 30_000; // 30s expiring lease
export const OFFLINE_MAX_BACKOFF_MS = 5 * 60 * 1000; // 5 min cap
export const OFFLINE_BASE_BACKOFF_MS = 2_000;
export const OFFLINE_REQUEST_TIMEOUT_MS = 15_000;

export const OFFLINE_SNAPSHOT_VERSION = 1;
export const OFFLINE_PAYLOAD_VERSION = 1;

export type OfflineTransactionType = "expense" | "income" | "transfer";

export type SyncStatus =
  | "pending"
  | "syncing"
  | "outcome_unknown"
  | "retryable_error"
  | "auth_required"
  | "needs_review"
  | "synced";

export type OfflineSafeErrorCode =
  | "network_error"
  | "timeout"
  | "rate_limited"
  | "server_unavailable"
  | "auth_required"
  | "owner_mismatch"
  | "forbidden"
  | "archived_account"
  | "invalid_account"
  | "invalid_destination"
  | "archived_category"
  | "invalid_category"
  | "category_kind_mismatch"
  | "currency_mismatch"
  | "cross_currency_transfer_unsupported"
  | "idempotency_conflict"
  | "invalid_payload"
  | "outcome_unknown";

export interface DeviceOfflineState {
  key: typeof OFFLINE_DEVICE_STATE_KEY;
  enabled: boolean;
  owner_user_id: string | null;
  prepared: boolean;
  prepared_at: number | null;
  last_verified_at: number | null;
  trust_expires_at: number | null;
  locked: boolean;
  shell_version: string | null;
  updated_at: number;
}

export interface SyncLeaseRecord {
  key: typeof OFFLINE_SYNC_LEASE_KEY;
  holder_id: string;
  acquired_at: number;
  expires_at: number;
}

export interface MinimalAccountRef {
  id: string;
  name: string;
  type: string;
  currency: string;
}

export interface MinimalCategoryRef {
  id: string;
  name: string;
  kind: "income" | "expense";
  icon?: string | null;
  color?: string | null;
}

export interface ReferenceSnapshot {
  owner_user_id: string;
  snapshot_version: number;
  default_currency: "IDR" | "USD";
  last_verified_at: number;
  accounts: MinimalAccountRef[];
  categories: MinimalCategoryRef[];
}

export interface OutboxTransactionRecord {
  client_transaction_id: string;
  idempotency_key: string;
  owner_user_id: string;
  currency_book_id: string;
  transaction_type: OfflineTransactionType;
  source_account_id: string;
  source_account_name: string;
  destination_account_id: string | null;
  destination_account_name: string | null;
  category_id: string | null;
  category_name: string | null;
  amount_minor: number;
  transaction_date: string; // YYYY-MM-DD
  occurred_at: string; // explicit ISO-8601
  note: string;
  created_at: number;
  payload_version: number;
  sync_status: SyncStatus;
  retry_count: number;
  last_attempt_at: number | null;
  next_retry_at: number | null;
  ever_submitted: boolean;
  safe_error_code: OfflineSafeErrorCode | null;
  server_transaction_id: string | null;
}

export type DeviceTrustEvaluation =
  | { status: "allowed"; state: DeviceOfflineState }
  | { status: "disabled"; state: DeviceOfflineState | null }
  | { status: "unprepared"; state: DeviceOfflineState }
  | { status: "locked"; state: DeviceOfflineState }
  | { status: "trust_expired"; state: DeviceOfflineState }
  | { status: "unavailable"; state: null };

export class OfflineStorageUnavailableError extends Error {
  constructor(message = "Penyimpanan lokal browser tidak tersedia.") {
    super(message);
    this.name = "OfflineStorageUnavailableError";
  }
}

export class OfflineStorageQuotaError extends Error {
  readonly code: "limit_exceeded" | "quota_exceeded";
  constructor(
    code: "limit_exceeded" | "quota_exceeded",
    message = "Batas antrean offline tercapai."
  ) {
    super(message);
    this.name = "OfflineStorageQuotaError";
    this.code = code;
  }
}
