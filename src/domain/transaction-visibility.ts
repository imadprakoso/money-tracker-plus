import type { CurrencyCode, Transaction } from "./types";
import { compareTransactionsNewestFirst } from "./dates";
import { getAccountDeltaMinor } from "./ledger";

export type TransactionVisibilityView = "active" | "drafts" | "audit";

export type AuditEntryKind = "paired" | "unpaired_voided" | "unpaired_reversal";

export interface AuditAccountImpact {
  account_id: string;
  delta_minor: number;
}

export interface AuditNetImpact {
  calculable: boolean;
  currency: CurrencyCode;
  by_account: AuditAccountImpact[];
  is_zero: boolean;
}

export interface AuditEntryGroup {
  group_id: string;
  kind: AuditEntryKind;
  original: Transaction | null;
  reversal: Transaction | null;
  primary: Transaction;
  reason: string | null;
  net_impact: AuditNetImpact;
  record_count: number;
}

/**
 * Valid, confirmed financial transactions shown in default History and Summary Latest Transactions.
 * Classifies strictly by lifecycle/status/reversal columns, never by description, title, or sign.
 * Legitimate refunds (`is_refund: true`), income, expense, transfer, and adjustment remain visible.
 */
export function isActivePostedTransaction(
  tx: Pick<Transaction, "deleted_at" | "status" | "voided_at" | "reverses_transaction_id">
): boolean {
  return (
    !tx.deleted_at &&
    tx.status === "posted" &&
    !tx.voided_at &&
    !tx.reverses_transaction_id
  );
}

/**
 * Pending, unconfirmed drafts shown in the Drafts tab and Summary Review drafts card.
 * Never affects account balances, P&L totals, or posted CSV exports.
 */
export function isPendingDraftTransaction(
  tx: Pick<Transaction, "deleted_at" | "status" | "voided_at" | "reverses_transaction_id">
): boolean {
  return (
    !tx.deleted_at &&
    tx.status === "draft" &&
    !tx.voided_at &&
    !tx.reverses_transaction_id
  );
}

/**
 * Canceled (voided) transactions and system-generated reversal entries shown in Audit History.
 */
export function isAuditTrailTransaction(
  tx: Pick<Transaction, "deleted_at" | "voided_at" | "reverses_transaction_id">
): boolean {
  return !tx.deleted_at && (Boolean(tx.voided_at) || Boolean(tx.reverses_transaction_id));
}

function computePairNetImpact(original: Transaction, reversal: Transaction): AuditNetImpact {
  if (original.currency !== reversal.currency) {
    return {
      calculable: false,
      currency: original.currency,
      by_account: [],
      is_zero: false,
    };
  }

  const accountIds: string[] = [];
  const addAcc = (id: string | null | undefined) => {
    if (id && !accountIds.includes(id)) accountIds.push(id);
  };
  addAcc(original.account_id);
  addAcc(original.destination_account_id);
  addAcc(reversal.account_id);
  addAcc(reversal.destination_account_id);

  const byAccount: AuditAccountImpact[] = accountIds.map((account_id) => ({
    account_id,
    delta_minor:
      getAccountDeltaMinor(original, account_id) +
      getAccountDeltaMinor(reversal, account_id),
  }));

  return {
    calculable: true,
    currency: original.currency,
    by_account: byAccount,
    is_zero: byAccount.every((item) => item.delta_minor === 0),
  };
}

function extractVoidReason(original: Transaction | null, reversal: Transaction | null): string | null {
  const explicit = original?.void_reason?.trim();
  if (explicit) return explicit;
  const note = reversal?.notes?.trim() ?? "";
  const match = note.match(/^Void reason:\s*(.+)$/i);
  if (match && match[1].trim()) return match[1].trim();
  return null;
}

/**
 * Group audit-trail records strictly using explicit `reversal_transaction_id` /
 * `reverses_transaction_id` ID links. Never fabricates pairs by description, date, or amount.
 * Never assumes zero net impact without computing ledger deltas across both entries.
 */
export function groupAuditTransactions(rows: ReadonlyArray<Transaction>): AuditEntryGroup[] {
  const auditRows = rows.filter(isAuditTrailTransaction);
  const byId = new Map<string, Transaction>();
  for (const tx of auditRows) byId.set(tx.id, tx);

  const usedIds = new Set<string>();
  const groups: AuditEntryGroup[] = [];

  // Pass 1: explicitly linked pairs where both original and reversal are present
  for (const tx of auditRows) {
    if (usedIds.has(tx.id)) continue;

    let original: Transaction | null = null;
    let reversal: Transaction | null = null;

    if (tx.voided_at && tx.reversal_transaction_id) {
      const candidateRev = byId.get(tx.reversal_transaction_id);
      if (candidateRev && candidateRev.id !== tx.id && !usedIds.has(candidateRev.id)) {
        original = tx;
        reversal = candidateRev;
      }
    } else if (tx.reverses_transaction_id) {
      const candidateOrig = byId.get(tx.reverses_transaction_id);
      if (candidateOrig && candidateOrig.id !== tx.id && !usedIds.has(candidateOrig.id)) {
        original = candidateOrig;
        reversal = tx;
      }
    }

    if (original && reversal) {
      usedIds.add(original.id);
      usedIds.add(reversal.id);
      groups.push({
        group_id: `pair:${original.id}:${reversal.id}`,
        kind: "paired",
        original,
        reversal,
        primary: reversal,
        reason: extractVoidReason(original, reversal),
        net_impact: computePairNetImpact(original, reversal),
        record_count: 2,
      });
    }
  }

  // Pass 2: remaining unpaired or historical entries
  for (const tx of auditRows) {
    if (usedIds.has(tx.id)) continue;
    usedIds.add(tx.id);

    const isRev = Boolean(tx.reverses_transaction_id);
    const original = isRev ? null : tx;
    const reversal = isRev ? tx : null;

    groups.push({
      group_id: `${isRev ? "rev" : "void"}:${tx.id}`,
      kind: isRev ? "unpaired_reversal" : "unpaired_voided",
      original,
      reversal,
      primary: tx,
      reason: extractVoidReason(original, reversal),
      net_impact: {
        calculable: false,
        currency: tx.currency,
        by_account: [],
        is_zero: false,
      },
      record_count: 1,
    });
  }

  return groups.sort((a, b) => compareTransactionsNewestFirst(a.primary, b.primary));
}
