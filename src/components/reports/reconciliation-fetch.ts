import type { AccountReconciliation } from "@/domain/types";

export type ReconciliationsFetchResult =
  | { ok: true; reconciliations: AccountReconciliation[] }
  | { ok: false };

/**
 * Strict response handler for /api/reconciliations on Reports.
 * Falls back to [] ONLY when HTTP status is exactly 503 AND body code is
 * exactly RECONCILIATION_SCHEMA_NOT_READY. Every other error (401/403/404/500,
 * malformed payload, transient 503, network failure) surfaces as a load error
 * so Reports never renders corrupted unreconciled balances.
 */
export async function resolveReconciliationsFetchResult(
  res: Response | null
): Promise<ReconciliationsFetchResult> {
  if (!res) {
    return { ok: false };
  }
  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!json || typeof json !== "object") {
    return { ok: false };
  }
  if (
    res.status === 503 &&
    json.code === "RECONCILIATION_SCHEMA_NOT_READY"
  ) {
    return { ok: true, reconciliations: [] };
  }
  if (!res.ok) {
    return { ok: false };
  }
  if (!Array.isArray(json.reconciliations)) {
    return { ok: false };
  }
  return { ok: true, reconciliations: json.reconciliations as AccountReconciliation[] };
}
