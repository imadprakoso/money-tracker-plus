"use client";

import React, { useState } from "react";
import type { Category, CurrencyCode } from "@/domain/types";
import { useApp } from "@/components/Providers";
import { resolveCategoryVisual } from "@/components/categories/category-icons";
import { Tile } from "@/components/ui/Tile";
import { formatDateShort, formatDecimal } from "@/components/ui/formatters";
import {
  countMonthsSpan,
  parseUtcDayMs,
  type ReportBucketPoint,
  type ReportCategoryItem,
  type ReportGrain,
  type ReportInterval,
} from "@/components/reports/report-engine";

export function ReportValue({
  minor,
  currency,
  signed = false,
}: {
  minor: number;
  currency: CurrencyCode;
  signed?: boolean;
}) {
  const { hidden, formatMoney } = useApp();
  if (hidden) return <span className="amount">••••••</span>;
  return (
    <span className="amount">
      {formatMoney(minor, { signed: signed && minor !== 0, currency })}
    </span>
  );
}

export function ReportChange({
  delta,
  currency,
  expense = false,
  rate = false,
}: {
  delta: number | null;
  currency: CurrencyCode;
  expense?: boolean;
  rate?: boolean;
}) {
  const { hidden, formatMoney, language } = useApp();
  if (hidden || delta === null) {
    return <span className="block text-xs text-secondary">—</span>;
  }
  const dir = delta > 0 ? "↑ " : delta < 0 ? "↓ " : "= ";
  const bad = delta !== 0 && (expense ? delta > 0 : delta < 0);
  const cls =
    delta === 0 ? "text-secondary" : bad ? "text-expense" : "text-income";
  const text = rate
    ? `${formatDecimal(Math.abs(delta), language)} pp`
    : formatMoney(Math.abs(delta), { currency });
  return <span className={`block text-xs tabular-nums ${cls}`}>{dir}{text}</span>;
}

export function CashFlowTrendChart({
  points,
  period,
  grain,
  compare,
  previousPeriod,
  priorPoints,
  currency,
  onSelectBucket,
}: {
  points: ReportBucketPoint[];
  period: ReportInterval;
  grain: ReportGrain;
  compare: boolean;
  previousPeriod: ReportInterval;
  priorPoints: ReportBucketPoint[];
  currency: CurrencyCode;
  onSelectBucket: (point: ReportBucketPoint) => void;
}) {
  const { hidden, formatMoney, language, t } = useApp();
  const [show, setShow] = useState({ income: true, expenses: true });
  const [hoverIdx, setHoverIdx] = useState(-1);

  const bucketLabel = (p: ReportBucketPoint) => {
    const d = new Date(`${p.start}T12:00:00Z`);
    return d.toLocaleDateString(language === "en" ? "en-US" : "id-ID", {
      ...(grain === "month"
        ? { month: "short", year: "2-digit" }
        : { day: "numeric", month: "short" }),
      timeZone: "UTC",
    });
  };

  const tip = points[hoverIdx] ?? points.at(-1);

  const bucketIndex = (start: string, range: ReportInterval) =>
    grain === "month"
      ? countMonthsSpan({ start: range.start, end: start })
      : Math.round((parseUtcDayMs(start) - parseUtcDayMs(range.start)) / 86_400_000);

  const before =
    tip &&
    priorPoints.find(
      (b) => bucketIndex(b.start, previousPeriod) === bucketIndex(tip.start, period)
    );

  const keys = ["incomeMinor", "expensesMinor"] as const;
  const maxVal = Math.max(
    1,
    ...points.flatMap((p) => [
      show.income ? p.incomeMinor : 0,
      show.expenses ? p.expensesMinor : 0,
    ])
  );

  const xPos = (i: number) => ((i + 0.5) * 100) / Math.max(1, points.length);
  const yPos = (v: number) => 91 - (80 * v) / maxVal;

  const toggleSeries = (series: "income" | "expenses") => {
    const other = series === "income" ? "expenses" : "income";
    setShow((prev) => ({
      income:
        series === "income"
          ? !prev.income
          : !prev.income && !prev.expenses
            ? true
            : prev.income
              ? true
              : !prev[other],
      expenses:
        series === "expenses"
          ? !prev.expenses
          : !prev.income && !prev.expenses
            ? true
            : prev.expenses
              ? true
              : !prev[other],
    }));
  };

  return (
    <section className="panel report-block">
      <h2>{t("Tren Arus Kas")}</h2>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="quiet"
          aria-pressed={show.income}
          onClick={() => toggleSeries("income")}
        >
          <span
            className="size-2.5 rounded-full"
            style={{ backgroundColor: "var(--income)" }}
            aria-hidden="true"
          />
          <span>{t("Pemasukan")}</span>
          {!show.income && <span aria-hidden="true">×</span>}
        </button>

        <button
          type="button"
          className="quiet"
          aria-pressed={show.expenses}
          onClick={() => toggleSeries("expenses")}
        >
          <span
            className="size-2.5"
            style={{ backgroundColor: "var(--expense)" }}
            aria-hidden="true"
          />
          <span>{t("Pengeluaran")}</span>
          {!show.expenses && <span aria-hidden="true">×</span>}
        </button>
      </div>

      {hidden ? (
        <p className="text-sm text-secondary">{t("Nominal disembunyikan")}</p>
      ) : !tip ? (
        <p className="text-sm text-secondary">{t("Tidak ada arus kas.")}</p>
      ) : (
        <>
          <div
            className="overflow-x-auto"
            role="group"
            aria-label={t("Tren Arus Kas")}
          >
            <div
              className="relative h-52"
              style={{ minWidth: Math.max(240, points.length * 70) }}
            >
              <svg
                aria-hidden="true"
                className="absolute inset-0 h-44 w-full"
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
              >
                {[11, 31, 51, 71, 91].map((v) => (
                  <line
                    key={v}
                    x1="0"
                    x2="100"
                    y1={v}
                    y2={v}
                    stroke="var(--card-border)"
                    strokeWidth="0.45"
                  />
                ))}
                {keys.map((k) => {
                  const isInc = k === "incomeMinor";
                  if (isInc && !show.income) return null;
                  if (!isInc && !show.expenses) return null;
                  return (
                    <polyline
                      key={k}
                      vectorEffect="non-scaling-stroke"
                      points={points
                        .map((p, i) => `${xPos(i)},${yPos(p[k])}`)
                        .join(" ")}
                      stroke={isInc ? "var(--income)" : "var(--expense)"}
                      strokeWidth="2.25"
                      strokeDasharray={isInc ? undefined : "6 4"}
                      fill="none"
                    />
                  );
                })}
              </svg>

              {points.map((p, i) => {
                const startStr = formatDateShort(p.start, language);
                const endStr = formatDateShort(p.end, language);
                return (
                  <button
                    key={p.start}
                    type="button"
                    className="absolute inset-y-0 rounded-xl hover:bg-muted/40 focus-visible:outline-offset-[-3px]"
                    style={{
                      left: `${(i * 100) / points.length}%`,
                      width: `${100 / points.length}%`,
                    }}
                    onFocus={() => setHoverIdx(i)}
                    onPointerEnter={() => setHoverIdx(i)}
                    onClick={() => {
                      setHoverIdx(i);
                      onSelectBucket(p);
                    }}
                    aria-label={`${startStr} – ${endStr}, ${t("Pemasukan")} ${formatMoney(
                      p.incomeMinor,
                      { currency }
                    )}, ${t("Pengeluaran")} ${formatMoney(p.expensesMinor, {
                      currency,
                    })}, ${t("Arus Kas Bersih")} ${formatMoney(p.netMinor, {
                      signed: true,
                      currency,
                    })}`}
                  >
                    {show.income && (
                      <span
                        className="absolute left-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card"
                        style={{
                          top: yPos(p.incomeMinor) * 1.76,
                          backgroundColor: "var(--income)",
                        }}
                      />
                    )}
                    {show.expenses && (
                      <span
                        className="absolute left-1/2 size-3 -translate-x-1/2 -translate-y-1/2 border-2 border-card"
                        style={{
                          top: yPos(p.expensesMinor) * 1.76,
                          backgroundColor: "var(--expense)",
                        }}
                      />
                    )}
                    <span className="absolute inset-x-0 bottom-1 text-xs text-secondary">
                      {bucketLabel(p)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div role="status" className="space-y-1 rounded-2xl bg-muted p-3 text-sm">
            <p className="font-medium">
              {formatDateShort(tip.start, language)}
              {tip.start !== tip.end
                ? ` – ${formatDateShort(tip.end, language)}`
                : ""}
            </p>
            <div className="flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
              <span>
                {t("Pemasukan")}{" "}
                {formatMoney(tip.incomeMinor, { signed: true, currency })}
              </span>
              <span>
                {t("Pengeluaran")}{" "}
                {formatMoney(-tip.expensesMinor, { currency })}
              </span>
              <span>
                {t("Arus Kas Bersih")}{" "}
                {formatMoney(tip.netMinor, { signed: true, currency })}
              </span>
            </div>
            {compare && (
              <p className="text-xs text-secondary">
                {t("Arus kas bersih sebelumnya")} ·{" "}
                {before
                  ? `${formatDateShort(before.start, language)} – ${formatDateShort(
                      before.end,
                      language
                    )} · ${formatMoney(before.netMinor, {
                      signed: true,
                      currency,
                    })}`
                  : "—"}
              </p>
            )}
          </div>

          <p className="text-xs text-secondary">
            {t("Hanya periode bertransaksi. Pilih titik untuk menyaring rincian.")}
          </p>
        </>
      )}
    </section>
  );
}

export function CategorySpendingChart({
  categories,
  items,
  priorItems,
  totalExpensesMinor,
  currency,
  onSelectCategories,
}: {
  categories: Category[];
  items: ReportCategoryItem[];
  priorItems?: ReportCategoryItem[] | null;
  totalExpensesMinor: number;
  currency: CurrencyCode;
  onSelectCategories: (ids: string[], label: string) => void;
}) {
  const { hidden, language, t } = useApp();
  const [showAll, setShowAll] = useState(false);
  const catById = new Map(categories.map((c) => [c.id, c]));

  const rows: {
    ids: string[];
    label: string;
    amountMinor: number;
    singleId: string;
  }[] = items.map((item) => ({
    ids: [item.categoryId],
    label: t(item.categoryName),
    amountMinor: item.amountMinor,
    singleId: item.categoryId,
  }));

  if (!showAll && rows.length > 6) {
    const rest = rows.splice(6);
    rows.push({
      ids: rest.flatMap((r) => r.ids),
      label: `${t("Lainnya")} (${rest.length})`,
      amountMinor: rest.reduce((sum, r) => sum + r.amountMinor, 0),
      singleId: "Lainnya",
    });
  }

  return (
    <section className="panel report-block">
      <h2>{t("Pengeluaran per Kategori")}</h2>

      {!items.length && (
        <p className="text-sm text-secondary">{t("Belum ada pengeluaran.")}</p>
      )}

      <div className="space-y-3">
        {rows.map((row) => {
          const cat = row.ids.length === 1 ? catById.get(row.singleId) : undefined;
          const visual = resolveCategoryVisual(cat?.icon, cat?.color, row.label);
          const pct =
            totalExpensesMinor > 0
              ? (row.amountMinor / totalExpensesMinor) * 100
              : 0;
          const prevSum = priorItems
            ? priorItems
                .filter((p) => row.ids.includes(p.categoryId))
                .reduce((s, p) => s + p.amountMinor, 0)
            : null;
          const delta = priorItems !== undefined && prevSum !== null ? row.amountMinor - prevSum : null;

          return (
            <button
              key={row.ids.join(",")}
              type="button"
              onClick={() => onSelectCategories(row.ids, row.label)}
              className="flex w-full items-center gap-3 text-left"
            >
              <Tile circle icon={visual.icon} color={visual.color} />
              <span className="min-w-0 flex-1 space-y-1.5">
                <span className="flex flex-wrap items-center justify-between gap-1 text-sm">
                  <span className="break-words font-medium">{row.label}</span>
                  <span className="text-right tabular-nums">
                    <ReportValue minor={row.amountMinor} currency={currency} /> ·{" "}
                    {hidden ? "—" : `${formatDecimal(pct, language)}%`}
                    {priorItems !== undefined && (
                      <ReportChange
                        expense
                        delta={delta}
                        currency={currency}
                      />
                    )}
                  </span>
                </span>
                <span className="block h-2 overflow-hidden rounded-full bg-muted">
                  <span
                    className="block h-full rounded-full bg-primary"
                    style={{
                      width: `${
                        hidden || !items[0]
                          ? 0
                          : Math.min(100, (row.amountMinor / items[0].amountMinor) * 100)
                      }%`,
                    }}
                  />
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {items.length > 6 && (
        <button
          type="button"
          className="quiet"
          onClick={() => setShowAll((v) => !v)}
        >
          {t(showAll ? "Ringkas kategori" : "Semua kategori pengeluaran")}
        </button>
      )}
    </section>
  );
}
