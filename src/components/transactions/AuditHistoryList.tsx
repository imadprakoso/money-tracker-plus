"use client";

import React, { useState } from "react";
import { Ban, ChevronDown, ChevronRight, RotateCcw } from "lucide-react";
import type { Category, Transaction } from "@/domain/types";
import type { AuditEntryGroup } from "@/domain/transaction-visibility";
import { useApp } from "@/components/Providers";
import { Tile } from "@/components/ui/Tile";
import { StatusChip } from "@/components/ui/StatusChip";
import { PrivateMoney } from "@/components/ui/VisibilityButton";
import { formatDateShort, formatTimeJakarta } from "@/components/ui/formatters";
import { getTransactionDisplayTitle } from "@/components/transactions/transaction-display";

interface AuditHistoryListProps {
  groups: AuditEntryGroup[];
  accMap: Map<string, string>;
  catMap: Map<string, Category>;
  onSelectTransaction: (id: string) => void;
}

function getSignedMinor(tx: Transaction): number {
  const isReversal = Boolean(tx.reverses_transaction_id);
  const baseSigned =
    tx.type === "income"
      ? tx.amount_minor
      : tx.type === "expense"
        ? tx.is_refund
          ? tx.amount_minor
          : -tx.amount_minor
        : tx.type === "adjustment"
          ? tx.adjustment_direction === "debit"
            ? -tx.amount_minor
            : tx.amount_minor
          : tx.amount_minor;
  return isReversal ? -baseSigned : baseSigned;
}

function formatAccountLine(tx: Transaction, accMap: Map<string, string>): string {
  const fromAcc = accMap.get(tx.account_id) || "Akun";
  const toAcc = tx.destination_account_id
    ? accMap.get(tx.destination_account_id) || "Tujuan"
    : null;
  return tx.type === "transfer" && toAcc ? `${fromAcc} → ${toAcc}` : fromAcc;
}

export function AuditHistoryList({
  groups,
  accMap,
  catMap,
  onSelectTransaction,
}: AuditHistoryListProps) {
  const { language, t } = useApp();
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());

  const toggleGroup = (groupId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  return (
    <ul className="divide-y" data-testid="audit-history-list">
      {groups.map((group, idx) => {
        const expanded = expandedIds.has(group.group_id);
        const headingTx = group.original ?? group.reversal ?? group.primary;
        const cat = headingTx.category_id ? catMap.get(headingTx.category_id) : undefined;
        const title = getTransactionDisplayTitle(headingTx, {
          categoryName: cat?.name,
          fallback: headingTx.type,
        });
        const accountLine = formatAccountLine(headingTx, accMap);
        const displayDate = group.original?.local_date ?? group.reversal?.local_date ?? headingTx.local_date;
        const isUnpaired = group.kind !== "paired";
        const isTransfer = headingTx.type === "transfer";
        const collapsedAmountMinor = group.original
          ? isTransfer
            ? group.original.amount_minor
            : getSignedMinor(group.original)
          : isTransfer
            ? headingTx.amount_minor
            : getSignedMinor(headingTx);
        const detailPanelId = `audit-detail-${group.group_id.replace(/[^a-zA-Z0-9_-]/g, "-")}`;

        return (
          <li
            key={group.group_id}
            data-testid="audit-group-item"
            className="transaction-enter"
            style={{ "--item-index": Math.min(idx, 4) } as React.CSSProperties}
          >
            <div className="py-2">
              <button
                type="button"
                aria-expanded={expanded}
                aria-controls={detailPanelId}
                onClick={() => toggleGroup(group.group_id)}
                className="group flex min-h-14 w-full min-w-0 items-center gap-2.5 overflow-hidden rounded-2xl px-1 py-2 text-left transition-colors hover:bg-muted/60 sm:gap-4 sm:px-2"
              >
                <Tile
                  circle
                  icon={group.original ? Ban : RotateCcw}
                  color="muted-foreground"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-foreground/90 group-hover:text-primary">
                    {title}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-secondary sm:text-sm">
                    {formatDateShort(displayDate, language)}
                    {group.original && group.reversal && (
                      <span className="hidden sm:inline">
                        {" "}
                        · {t("Pembalik")} {formatDateShort(group.reversal.local_date, language)}
                      </span>
                    )}
                  </p>
                  <p className="truncate text-xs text-secondary md:hidden">
                    {accountLine}
                  </p>
                </div>
                <span className="hidden w-[24%] min-w-0 text-sm text-secondary md:block">
                  <span className="block truncate" title={accountLine}>
                    {accountLine}
                  </span>
                </span>
                <div className="min-w-0 max-w-[42%] shrink-0 space-y-1 text-right text-sm sm:min-w-[132px] sm:text-base">
                  <PrivateMoney
                    minor={collapsedAmountMinor}
                    currency={headingTx.currency}
                    signed={!isTransfer}
                    className="text-foreground/85"
                  />
                  <div className="flex flex-wrap justify-end gap-1">
                    {group.original && <StatusChip status="voided" />}
                    {group.reversal && !group.original && <StatusChip status="reversal" />}
                    {isUnpaired && (
                      <span className="inline-flex max-w-full items-center rounded-full border border-line bg-muted px-2 py-0.5 text-[11px] font-medium text-secondary">
                        <span className="truncate">{t("Entri terpisah")}</span>
                      </span>
                    )}
                  </div>
                </div>
                <ChevronDown
                  size={17}
                  aria-hidden="true"
                  className={`shrink-0 text-secondary transition-transform ${
                    expanded ? "rotate-180" : ""
                  }`}
                />
              </button>

              {expanded && (
                <div
                  id={detailPanelId}
                  className="mt-2 space-y-3 rounded-2xl border border-line bg-muted/40 p-3.5 text-sm sm:ml-[60px] sm:p-4"
                >
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {group.original && (
                      <div className="min-w-0 space-y-1.5 rounded-xl border border-line bg-card p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-medium text-secondary">
                            {t("Transaksi asli")}
                          </span>
                          <StatusChip status="voided" />
                        </div>
                        <p className="break-words font-medium text-foreground">
                          {getTransactionDisplayTitle(group.original, {
                            categoryName: group.original.category_id
                              ? catMap.get(group.original.category_id)?.name
                              : undefined,
                            fallback: group.original.type,
                          })}
                        </p>
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs text-secondary">
                          <span>
                            {formatDateShort(group.original.local_date, language)} ·{" "}
                            {formatTimeJakarta(group.original.occurred_at, language)}
                          </span>
                          <PrivateMoney
                            minor={
                              group.original.type === "transfer"
                                ? group.original.amount_minor
                                : getSignedMinor(group.original)
                            }
                            currency={group.original.currency}
                            signed={group.original.type !== "transfer"}
                            className="font-medium text-foreground"
                          />
                        </div>
                        <p className="truncate text-xs text-secondary">
                          {t("Akun terdampak")}: {formatAccountLine(group.original, accMap)}
                        </p>
                        <button
                          type="button"
                          onClick={() => onSelectTransaction(group.original!.id)}
                          className="quiet mt-1 min-h-10 w-full justify-between px-3 text-xs sm:w-auto sm:justify-center"
                        >
                          <span>{t("Lihat detail asli")}</span>
                          <ChevronRight size={14} aria-hidden="true" />
                        </button>
                      </div>
                    )}

                    {group.reversal && (
                      <div className="min-w-0 space-y-1.5 rounded-xl border border-line bg-card p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-medium text-secondary">
                            {t("Transaksi pembalik")}
                          </span>
                          <StatusChip status="reversal" />
                        </div>
                        <p className="break-words font-medium text-foreground">
                          {getTransactionDisplayTitle(group.reversal, {
                            categoryName: group.reversal.category_id
                              ? catMap.get(group.reversal.category_id)?.name
                              : undefined,
                            fallback: group.reversal.type,
                          })}
                        </p>
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs text-secondary">
                          <span>
                            {formatDateShort(group.reversal.local_date, language)} ·{" "}
                            {formatTimeJakarta(group.reversal.occurred_at, language)}
                          </span>
                          <PrivateMoney
                            minor={
                              group.reversal.type === "transfer"
                                ? group.reversal.amount_minor
                                : getSignedMinor(group.reversal)
                            }
                            currency={group.reversal.currency}
                            signed={group.reversal.type !== "transfer"}
                            className="font-medium text-foreground"
                          />
                        </div>
                        <p className="truncate text-xs text-secondary">
                          {t("Akun terdampak")}: {formatAccountLine(group.reversal, accMap)}
                        </p>
                        <button
                          type="button"
                          onClick={() => onSelectTransaction(group.reversal!.id)}
                          className="quiet mt-1 min-h-10 w-full justify-between px-3 text-xs sm:w-auto sm:justify-center"
                        >
                          <span>{t("Lihat detail pembalik")}</span>
                          <ChevronRight size={14} aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col gap-2 border-t border-line pt-2.5 text-xs text-secondary sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-0.5">
                      {group.reason && (
                        <p className="break-words">
                          <span className="font-medium text-foreground">{t("Alasan void")}:</span>{" "}
                          {group.reason}
                        </p>
                      )}
                      {isUnpaired && (
                        <p>{t("Belum ada pasangan lengkap")}</p>
                      )}
                    </div>
                    <div className="shrink-0 sm:text-right">
                      <p className="font-medium text-foreground">{t("Dampak bersih ledger")}</p>
                      {!group.net_impact.calculable ? (
                        <p className="text-secondary">
                          {t("Tidak dapat dihitung (pasangan tidak ada pada tampilan ini)")}
                        </p>
                      ) : group.net_impact.is_zero ? (
                        <p className="tabular-nums text-secondary">
                          <PrivateMoney minor={0} currency={group.net_impact.currency} /> · {t("Netral")}
                        </p>
                      ) : (
                        <div className="space-y-0.5">
                          {group.net_impact.by_account.map((impact) => (
                            <p key={impact.account_id} className="tabular-nums text-foreground">
                              {accMap.get(impact.account_id) ?? impact.account_id}:{" "}
                              <PrivateMoney
                                minor={impact.delta_minor}
                                currency={group.net_impact.currency}
                                signed
                              />
                            </p>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
