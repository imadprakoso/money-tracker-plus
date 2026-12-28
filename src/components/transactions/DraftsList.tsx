"use client";

import React from "react";
import {
  ArrowLeftRight,
  Check,
  FileClock,
  Pencil,
  Trash2,
} from "lucide-react";
import type { Category, Transaction } from "@/domain/types";
import { useApp } from "@/components/Providers";
import { StatusChip } from "@/components/ui/StatusChip";
import { Tile } from "@/components/ui/Tile";
import { PrivateMoney } from "@/components/ui/VisibilityButton";
import { resolveCategoryVisual } from "@/components/categories/category-icons";
import {
  formatDateShort,
  formatInputSourceLabel,
} from "@/components/ui/formatters";
import { getTransactionDisplayTitle } from "@/components/transactions/transaction-display";

interface DraftsListProps {
  drafts: Transaction[];
  totalCount: number;
  accMap: Map<string, string>;
  catMap: Map<string, Category>;
  selectedIds: Set<string>;
  busyId: string | null;
  bulkBusy: boolean;
  onToggleOne: (id: string) => void;
  onToggleAllVisible: () => void;
  onClearSelection: () => void;
  onRequestBulkPost: () => void;
  onRequestBulkDelete: () => void;
  onOpenDetail: (id: string) => void;
  onEditDraft: (id: string) => void;
  onRequestPostOne: (id: string) => void;
  onRequestDeleteOne: (id: string) => void;
}

export function DraftsList({
  drafts,
  totalCount,
  accMap,
  catMap,
  selectedIds,
  busyId,
  bulkBusy,
  onToggleOne,
  onToggleAllVisible,
  onClearSelection,
  onRequestBulkPost,
  onRequestBulkDelete,
  onOpenDetail,
  onEditDraft,
  onRequestPostOne,
  onRequestDeleteOne,
}: DraftsListProps) {
  const { language, t } = useApp();

  const visibleIds = drafts.map((d) => d.id);
  const selectedOnPageCount = visibleIds.filter((id) => selectedIds.has(id)).length;
  const allVisibleSelected =
    visibleIds.length > 0 && selectedOnPageCount === visibleIds.length;
  const someVisibleSelected =
    selectedOnPageCount > 0 && selectedOnPageCount < visibleIds.length;

  return (
    <div className="space-y-2.5 sm:space-y-3" data-testid="drafts-list">
      {/* Compact informational notice */}
      <p className="flex items-center gap-1.5 text-xs text-secondary">
        <FileClock
          size={14}
          className="shrink-0 text-[var(--warning)]"
          aria-hidden="true"
        />
        <span>{t("Draf menunggu tinjauan, belum memengaruhi saldo.")}</span>
      </p>

      {/* Compact draft count, select-all & contextual bulk toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3 text-sm text-secondary">
        <label className="inline-flex min-h-9 cursor-pointer items-center gap-2.5 text-xs font-medium text-foreground sm:text-sm">
          <input
            type="checkbox"
            checked={allVisibleSelected}
            ref={(el) => {
              if (el) el.indeterminate = someVisibleSelected;
            }}
            onChange={onToggleAllVisible}
            disabled={bulkBusy || drafts.length === 0}
            aria-label={t("Pilih semua draf di halaman ini")}
            className="size-4 accent-primary"
          />
          <span>
            {selectedOnPageCount > 0
              ? `${selectedOnPageCount} ${t("dipilih")}`
              : t("Pilih semua")}
          </span>
        </label>

        {selectedOnPageCount > 0 ? (
          <div
            data-testid="bulk-draft-toolbar"
            className="flex flex-wrap items-center gap-1.5 sm:gap-2"
          >
            <button
              type="button"
              disabled={bulkBusy}
              onClick={onRequestBulkPost}
              className="cta min-h-9 px-3 py-1.5 text-xs"
            >
              <Check size={14} aria-hidden="true" />
              <span>{t("Posting Terpilih")}</span>
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={onRequestBulkDelete}
              className="quiet min-h-9 px-3 py-1.5 text-xs text-expense"
            >
              <Trash2 size={14} aria-hidden="true" />
              <span>{t("Hapus Terpilih")}</span>
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={onClearSelection}
              className="quiet min-h-9 px-2.5 py-1.5 text-xs"
            >
              {t("Batal pilih")}
            </button>
          </div>
        ) : (
          <p
            data-testid="transaction-count"
            className="text-xs text-secondary sm:text-sm"
          >
            {totalCount} {t("draf")}
          </p>
        )}
      </div>

      {/* Draft rows */}
      <ul className="divide-y">
        {drafts.map((tx, idx) => {
          const cat = tx.category_id ? catMap.get(tx.category_id) : undefined;
          const visual = resolveCategoryVisual(
            cat?.icon,
            cat?.color,
            cat?.name ?? tx.category_name_snapshot
          );
          const fromAcc = accMap.get(tx.account_id) || "—";
          const toAcc = tx.destination_account_id
            ? accMap.get(tx.destination_account_id) || "—"
            : null;
          const isTransfer = tx.type === "transfer";
          const signedMinor =
            tx.type === "income"
              ? tx.amount_minor
              : tx.type === "expense"
                ? -tx.amount_minor
                : tx.amount_minor;
          const accountLine =
            isTransfer && toAcc ? `${fromAcc} → ${toAcc}` : fromAcc;
          const title = getTransactionDisplayTitle(tx, {
            categoryName: cat?.name,
            fallback: "Draft Transaksi",
          });
          const isChecked = selectedIds.has(tx.id);
          const isRowBusy = bulkBusy || busyId === tx.id;

          return (
            <li
              key={tx.id}
              data-testid="draft-row"
              className="transaction-enter py-3.5 sm:py-4"
              style={{ "--item-index": Math.min(idx, 4) } as React.CSSProperties}
            >
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
                  <label className="grid size-8 shrink-0 cursor-pointer place-items-center sm:size-9">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      disabled={bulkBusy}
                      onChange={() => onToggleOne(tx.id)}
                      aria-label={`${t("Pilih draf")} ${title}`}
                      className="size-4 accent-primary"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() => onOpenDetail(tx.id)}
                    className="group flex min-w-0 flex-1 items-center gap-2.5 overflow-hidden text-left sm:gap-4"
                  >
                    <Tile
                      circle
                      icon={isTransfer ? ArrowLeftRight : visual.icon}
                      color={isTransfer ? "muted-foreground" : visual.color}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium group-hover:text-primary">
                        {title}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-secondary sm:text-sm">
                        {formatDateShort(tx.local_date, language)} ·{" "}
                        {t(formatInputSourceLabel(tx.input_source))}
                      </p>
                      <p className="truncate text-xs text-secondary md:hidden">
                        {accountLine}
                      </p>
                    </div>
                    <span className="hidden w-[22%] min-w-0 items-center text-sm text-secondary md:flex">
                      <span className="truncate" title={accountLine}>
                        {accountLine}
                      </span>
                    </span>
                    <div className="min-w-0 max-w-[40%] shrink-0 space-y-1 text-right text-sm sm:min-w-[116px] sm:text-base">
                      <PrivateMoney
                        minor={isTransfer ? tx.amount_minor : signedMinor}
                        currency={tx.currency}
                        signed={!isTransfer}
                        className={
                          isTransfer
                            ? "text-foreground"
                            : tx.type === "income"
                              ? "text-income"
                              : "text-expense"
                        }
                      />
                      <div className="flex justify-end">
                        <StatusChip status="draft" />
                      </div>
                    </div>
                  </button>
                </div>

                {/* Per-row quick actions */}
                <div className="flex shrink-0 items-center justify-end gap-1.5 pl-10 sm:pl-0">
                  <button
                    type="button"
                    disabled={isRowBusy}
                    onClick={() => onEditDraft(tx.id)}
                    aria-label={`${t("Edit Draf")} ${title}`}
                    className="quiet min-h-9 px-3 py-1.5 text-xs"
                  >
                    <Pencil size={14} aria-hidden="true" />
                    <span>{t("Edit")}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isRowBusy}
                    onClick={() => onRequestPostOne(tx.id)}
                    aria-label={`${t("Posting")} ${title}`}
                    className="cta min-h-9 px-3 py-1.5 text-xs"
                  >
                    <Check size={14} aria-hidden="true" />
                    <span>{t("Posting")}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isRowBusy}
                    onClick={() => onRequestDeleteOne(tx.id)}
                    aria-label={`${t("Hapus Draf")} ${title}`}
                    className="round size-9 border text-expense"
                  >
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
