import { ReconciliationSchemaNotReadyError } from "@/domain/errors";
import type { AccountReconciliationWithWarning } from "@/domain/types";
import type { LedgerRepository } from "@/lib/data/types";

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
const MISSING_TABLE_MESSAGE_REGEX = /(?:does not exist|could not find the table)/i;
const MISSING_FUNCTION_MESSAGE_REGEX = /(?:does not exist|could not find the function)/i;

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
 * Non-schema errors (RLS/42501, auth, network, timeout, unrelated 42P01, or
 * generic database failures) MUST return false so they are never masked.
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
    (MISSING_TABLE_MESSAGE_REGEX.test(combined) && mentionsTable) ||
    (MISSING_FUNCTION_MESSAGE_REGEX.test(combined) && mentionsRpc)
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
  accountId?: string
): Promise<AccountReconciliationWithWarning[]> {
  try {
    return await repo.listReconciliations(ownerId, accountId);
  } catch (err) {
    if (isReconciliationSchemaMissingError(err)) {
      return [];
    }
    throw err;
  }
}
