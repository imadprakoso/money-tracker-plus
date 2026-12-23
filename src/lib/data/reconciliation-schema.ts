import {
  ConflictError,
  ForbiddenError,
  InternalServerError,
  NotFoundError,
  ReconciliationSchemaNotReadyError,
  ValidationError,
} from "@/domain/errors";
import type { AccountReconciliationWithWarning } from "@/domain/types";
import type { LedgerRepository, ReconciliationReadContext } from "@/lib/data/types";

const RECONCILIATION_TABLE = "account_reconciliations";
const RECONCILIATION_RPCS = [
  "compute_account_cutoff_state",
  "create_reconciliation_draft_atomic",
  "post_reconciliation_atomic",
  "reverse_reconciliation_atomic",
] as const;

const MISSING_TABLE_CODES = new Set(["42P01", "PGRST205"]);
const MISSING_FUNCTION_CODES = new Set(["42883", "PGRST202"]);

const TABLE_REGEX = new RegExp(`\\b${RECONCILIATION_TABLE}\\b`, "i");
const RPC_REGEX = new RegExp(`\\b(?:${RECONCILIATION_RPCS.join("|")})\\b`, "i");
const CODELESS_MISSING_TABLE_REGEX =
  new RegExp(
    `(?:relation\\s+["']?(?:public\\.)?${RECONCILIATION_TABLE}["']?\\s+does not exist|could not find the table\\s+["']?(?:public\\.)?${RECONCILIATION_TABLE}["']?)`,
    "i"
  );
const CODELESS_MISSING_FUNCTION_REGEX =
  new RegExp(
    `(?:function\\s+(?:public\\.)?(?:${RECONCILIATION_RPCS.join("|")})\\b[^\\n]*does not exist|could not find the function\\s+["']?(?:public\\.)?(?:${RECONCILIATION_RPCS.join("|")})\\b)`,
    "i"
  );

type ErrorLike = {
  code?: unknown;
  message?: unknown;
  details?: unknown;
  hint?: unknown;
};

/**
 * Strictly classifies ONLY missing-schema errors belonging to the account
 * reconciliation table or its four exact RPC functions.
 *
 * Non-schema errors (RLS/42501, auth, missing-column/42703, network, timeout,
 * unrelated 42P01, or generic database failures) MUST return false so they are
 * never masked.
 */
export function isReconciliationSchemaMissingError(err: unknown): boolean {
  if (err instanceof ReconciliationSchemaNotReadyError) {
    return true;
  }
  if (!err || typeof err !== "object") {
    return false;
  }

  const candidate = err as ErrorLike;
  const rawCode = typeof candidate.code === "string" ? candidate.code.trim().toUpperCase() : "";
  const combined = [candidate.message, candidate.details, candidate.hint]
    .filter((part): part is string => typeof part === "string" && part.length > 0)
    .join(" ");

  if (!combined) {
    return false;
  }

  const mentionsTable = TABLE_REGEX.test(combined);
  const mentionsRpc = RPC_REGEX.test(combined);

  if (rawCode) {
    if (MISSING_TABLE_CODES.has(rawCode)) {
      return mentionsTable;
    }
    if (MISSING_FUNCTION_CODES.has(rawCode)) {
      return mentionsRpc;
    }
    return false;
  }

  return (
    CODELESS_MISSING_TABLE_REGEX.test(combined) ||
    CODELESS_MISSING_FUNCTION_REGEX.test(combined)
  );
}

/**
 * Centralized sanitized error mapper for reconciliation DB/RPC boundaries.
 * Never leaks relation names, constraint names, SQLSTATE codes, or raw error
 * messages to clients. Unexpected failures map to InternalServerError (500).
 */
export function mapReconciliationError(
  error:
    | { code?: string; message?: string; details?: string | null; hint?: string | null }
    | string
    | null
    | undefined,
  context = "reconciliation_operation"
): Error {
  if (isReconciliationSchemaMissingError(error)) {
    return new ReconciliationSchemaNotReadyError();
  }

  const message =
    typeof error === "string"
      ? error
      : typeof error?.message === "string"
        ? error.message
        : "";
  const pgCode =
    error && typeof error === "object" && typeof error.code === "string"
      ? error.code.trim().toUpperCase()
      : "";

  if (message.includes("RECONCILIATION_UNAUTHENTICATED")) {
    return new ForbiddenError("Sesi Anda tidak valid atau telah berakhir.", "reconciliation_unauthenticated");
  }
  if (message.includes("RECONCILIATION_FORBIDDEN")) {
    return new ForbiddenError("Akses ke akun rekonsiliasi ditolak.", "reconciliation_forbidden");
  }
  if (
    message.includes("RECONCILIATION_NOT_FOUND") ||
    message.includes("RECONCILIATION_ACCOUNT_NOT_FOUND")
  ) {
    return new NotFoundError("Rekonsiliasi atau akun tidak ditemukan.", "reconciliation_not_found");
  }
  if (message.includes("RECONCILIATION_REASON_REQUIRED")) {
    return new ValidationError("Alasan pembalikan rekonsiliasi wajib diisi.", "reconciliation_reason_required");
  }
  if (message.includes("RECONCILIATION_INVALID_REASON")) {
    return new ValidationError("Alasan rekonsiliasi tidak valid.", "reconciliation_invalid_reason");
  }
  if (message.includes("RECONCILIATION_INVALID_CUTOFF")) {
    return new ValidationError("Waktu cutoff rekonsiliasi tidak valid.", "reconciliation_invalid_cutoff");
  }
  if (message.includes("RECONCILIATION_UNSUPPORTED_TIMEZONE")) {
    return new ValidationError("Zona waktu bisnis tidak didukung.", "reconciliation_unsupported_timezone");
  }
  if (message.includes("RECONCILIATION_STALE_PREVIEW")) {
    return new ConflictError(
      "Saldo buku berubah sejak preview. Muat ulang preview sebelum memposting.",
      "reconciliation_stale_preview"
    );
  }
  if (message.includes("RECONCILIATION_DUPLICATE_CUTOFF")) {
    return new ConflictError(
      "Sudah ada rekonsiliasi aktif untuk akun dan waktu cutoff ini.",
      "reconciliation_duplicate_cutoff"
    );
  }
  if (message.includes("RECONCILIATION_ALREADY_REVERSED")) {
    return new ConflictError(
      "Rekonsiliasi ini sudah dibalik sebelumnya.",
      "reconciliation_already_reversed"
    );
  }
  if (message.includes("RECONCILIATION_NOT_DRAFT")) {
    return new ConflictError(
      "Hanya draf rekonsiliasi yang dapat diposting.",
      "reconciliation_not_draft"
    );
  }
  if (message.includes("RECONCILIATION_NOT_POSTED")) {
    return new ConflictError(
      "Hanya rekonsiliasi berstatus tercatat yang dapat dibalik.",
      "reconciliation_not_posted"
    );
  }
  if (message.includes("RECONCILIATION_CANNOT_REVERSE_REVERSAL")) {
    return new ConflictError(
      "Entri pembalik tidak dapat dibalik ulang.",
      "reconciliation_cannot_reverse_reversal"
    );
  }
  if (
    message.includes("RECONCILIATION_DIRECT_MUTATION_FORBIDDEN") ||
    message.includes("RECONCILIATION_IMMUTABLE") ||
    message.includes("RECONCILIATION_DELETE_FORBIDDEN")
  ) {
    return new ConflictError(
      "Perubahan langsung pada rekonsiliasi tidak diizinkan.",
      "reconciliation_immutable"
    );
  }

  console.error(`[reconciliation] unexpected failure (${context}) code=${pgCode || "unknown"}`);
  return new InternalServerError(
    "Gagal memproses permintaan rekonsiliasi. Silakan coba lagi.",
    "reconciliation_internal_error"
  );
}

/**
 * Shared-read compatibility wrapper for routes like /api/dashboard and
 * /api/accounts that must remain available before the reconciliation migration
 * is applied. Returns [] ONLY for an exact reconciliation missing-schema error
 * and re-throws every other error.
 */
export async function listReconciliationsForSharedRead(
  repo: Pick<LedgerRepository, "listReconciliations">,
  ownerId: string,
  accountId?: string,
  context?: ReconciliationReadContext
): Promise<AccountReconciliationWithWarning[]> {
  try {
    return await repo.listReconciliations(ownerId, accountId, context);
  } catch (err) {
    if (isReconciliationSchemaMissingError(err)) {
      return [];
    }
    throw err;
  }
}
