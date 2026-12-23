import type { AccountType } from "@/domain/types";

export const SCHEMA_NOT_READY_CODE = "RECONCILIATION_SCHEMA_NOT_READY";

const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  bank: "Bank",
  ewallet: "Dompet Digital",
  savings: "Tabungan",
  cash: "Tunai",
  credit_card: "Kartu Kredit",
  other: "Lainnya",
};

export function formatAccountTypeLabel(type: AccountType): string {
  return ACCOUNT_TYPE_LABELS[type] ?? "Lainnya";
}

/**
 * Strictly matches ONLY HTTP 503 with exact code RECONCILIATION_SCHEMA_NOT_READY.
 * Transient 503/500/network errors must remain retryable and never lock the panel.
 */
export function isSchemaNotReadyError(
  status: number,
  payload: unknown
): boolean {
  if (status !== 503) return false;
  if (!payload || typeof payload !== "object") return false;
  return (payload as Record<string, unknown>).code === SCHEMA_NOT_READY_CODE;
}

export interface RequestGuard {
  begin: () => { id: number; signal: AbortSignal };
  isCurrent: (id: number) => boolean;
  invalidate: () => void;
}

/**
 * Monotonic request-generation + AbortController guard preventing overlapping
 * fetches from overwriting newer data, error messages, or loading flags.
 */
export function createRequestGuard(): RequestGuard {
  let seq = 0;
  let controller: AbortController | null = null;

  return {
    begin() {
      if (controller) {
        controller.abort();
      }
      controller = new AbortController();
      seq += 1;
      return { id: seq, signal: controller.signal };
    },
    isCurrent(id: number) {
      return id === seq && controller !== null && !controller.signal.aborted;
    },
    invalidate() {
      seq += 1;
      if (controller) {
        controller.abort();
        controller = null;
      }
    },
  };
}

export function resolveNextSelectedAccountId(params: {
  activeAccounts: Array<{ id: string; is_archived?: boolean }>;
  currentAccountId: string;
  initialAccountId: string | undefined;
  previousInitialAccountId: string | undefined;
}): string {
  const { activeAccounts, currentAccountId, initialAccountId, previousInitialAccountId } = params;
  const isValidActive = (id: string | undefined): id is string =>
    Boolean(id && activeAccounts.some((a) => a.id === id && !a.is_archived));

  const initialChanged = initialAccountId !== previousInitialAccountId;
  if (initialChanged && isValidActive(initialAccountId)) {
    return initialAccountId;
  }
  if (isValidActive(currentAccountId)) {
    return currentAccountId;
  }
  if (isValidActive(initialAccountId)) {
    return initialAccountId;
  }
  return activeAccounts.find((a) => !a.is_archived)?.id ?? "";
}
