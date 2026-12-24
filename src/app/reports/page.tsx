"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeftRight,
  Download,
  RotateCcw,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type {
  Account,
  Category,
  CurrencyCode,
  Transaction,
} from "@/domain/types";
import { toLocalDate } from "@/domain/dates";
import { useApp } from "@/components/Providers";
import { PageHeader } from "@/components/ui/PageHeader";
import { Modal } from "@/components/ui/Modal";
import { StatusChip } from "@/components/ui/StatusChip";
import { Tile } from "@/components/ui/Tile";
import { resolveCategoryVisual, resolveTargetVisual } from "@/components/categories/category-icons";
import {
  getBudgetProgressPresentation,
  resolveBudgetVisual,
} from "@/components/budgets/budget-visuals";
import { PrivateMoney, VisibilityButton } from "@/components/ui/VisibilityButton";
import { FeedbackPanel } from "@/components/ui/Feedback";
import { formatDateShort, formatDecimal } from "@/components/ui/formatters";
import { TransactionDetailModal } from "@/components/transactions/TransactionDetailModal";
import { getTransactionDisplayTitle } from "@/components/transactions/transaction-display";
import { ReportKpiCard } from "@/components/reports/ReportKpiCard";
import {
  CashFlowTrendChart,
  CategorySpendingChart,
  ReportChange,
  ReportValue,
} from "@/components/reports/ReportCharts";
import {
  buildReportDetailCsv,
  buildReportSummaryCsv,
  computeBucketPoints,
  getAutoGrain,
  getPresetRange,
  getPreviousInterval,
  shiftIsoDay,
  shiftMonthStart,
  touchesAccount,
  type ComputedReport,
  type ReportBucketPoint,
  type ReportFilter,
  type ReportGrain,
  type ReportInterval,
  type ReportRangePreset,
  type ReportSummary,
} from "@/components/reports/report-engine";

interface ReportsApiResponse {
  response_version: number;
  filter: ReportFilter;
  currency: CurrencyCode;
  previous_interval: ReportInterval;
  report: ComputedReport;
  previous_report: ReportSummary;
  previous_bucket_points: Record<ReportGrain, ReportBucketPoint[]>;
  linked_transactions: Transaction[];
  accounts: Account[];
  categories: Category[];
}

const EMPTY_BUCKET_POINTS: Record<ReportGrain, ReportBucketPoint[]> = {
  day: [],
  week: [],
  month: [],
};

const RANGE_OPTIONS: Record<ReportRangePreset, string> = {
  this: "Bulan ini",
  last: "Bulan lalu",
  three: "3 bulan terakhir",
  six: "6 bulan terakhir",
  year: "Tahun berjalan",
  lastYear: "Tahun lalu",
  custom: "Rentang khusus",
};

const GROUP_OPTIONS: Record<"auto" | ReportGrain, string> = {
  auto: "Otomatis",
  day: "Harian",
  week: "Mingguan",
  month: "Bulanan",
};

const TYPE_OPTIONS: Record<
  "income" | "expense" | "transfer" | "adjustment",
  string
> = {
  income: "Pemasukan",
  expense: "Pengeluaran",
  transfer: "Transfer",
  adjustment: "Penyesuaian",
};

const MOVEMENT_ROWS = [
  ["openingMinor", "Saldo awal"],
  ["incomeMinor", "Uang masuk"],
  ["expensesMinor", "Uang keluar"],
  ["transferInMinor", "Transfer masuk"],
  ["transferOutMinor", "Transfer keluar"],
  ["adjustmentMinor", "Koreksi saldo"],
  ["closingMinor", "Saldo akhir"],
] as const;

export default function ReportsPage() {
  const searchParams = useSearchParams();
  const { currency, hidden, language, t } = useApp();

  const todayLocal = useMemo(() => toLocalDate(new Date()), []);
  const initialFilter = useMemo<ReportFilter>(
    () => ({
      start: shiftMonthStart(todayLocal, -2),
      end: shiftIsoDay(shiftMonthStart(todayLocal, 1), -1),
      accountId: "",
      categoryId: "",
      type: "",
    }),
    [todayLocal]
  );

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [reportData, setReportData] = useState<ReportsApiResponse | null>(null);
  const [detailCache, setDetailCache] = useState<Record<string, Transaction>>({});
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [filter, setFilter] = useState<ReportFilter>(initialFilter);
  const [preset, setPreset] = useState<ReportRangePreset>("three");
  const [groupChoice, setGroupChoice] = useState<"auto" | ReportGrain>("auto");
  const [compare, setCompare] = useState(
    () => searchParams.get("compare") === "1"
  );
  const [sheet, setSheet] = useState<"" | "filters" | "export">("");
  const [focusDrill, setFocusDrill] = useState<{
    label: string;
    match: (tx: Transaction) => boolean;
  } | null>(null);
  const [inspectId, setInspectId] = useState<string | null>(null);
  const [rateInfoOpen, setRateInfoOpen] = useState(false);

  const requestGenRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const inflightDetailIdsRef = useRef<Set<string>>(new Set());
  const failedDetailIdsRef = useRef<Set<string>>(new Set());
  const loadedCurrencyRef = useRef<string | null>(null);
  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const invalidRange =
    !filter.start ||
    !filter.end ||
    filter.start > filter.end ||
    filter.start < "1900-01-01" ||
    filter.end > "9998-12-31";
  const safeFilter = invalidRange ? initialFilter : filter;

  const loadReport = useCallback(async () => {
    if (invalidRange) {
      requestGenRef.current += 1;
      abortControllerRef.current?.abort();
      setLoading(false);
      setErrorMsg(null);
      return;
    }

    const reqId = ++requestGenRef.current;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLoading((prev) => prev || loadedCurrencyRef.current !== currency);
    setErrorMsg(null);
    try {
      const qs = new URLSearchParams({
        start: safeFilter.start,
        end: safeFilter.end,
        currency,
      });
      if (safeFilter.accountId) qs.set("accountId", safeFilter.accountId);
      if (safeFilter.categoryId) qs.set("categoryId", safeFilter.categoryId);
      if (safeFilter.type) qs.set("type", safeFilter.type);

      const res = await fetch(`/api/reports?${qs.toString()}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) throw new Error("report_fetch_failed");
      const json = (await res.json()) as ReportsApiResponse;
      if (reqId !== requestGenRef.current || controller.signal.aborted || !isMountedRef.current) {
        return;
      }
      loadedCurrencyRef.current = json.currency;
      setReportData(json);
      setAccounts(json.accounts ?? []);
      setCategories(json.categories ?? []);
      setErrorMsg(null);
    } catch (error) {
      if (
        (error instanceof DOMException && error.name === "AbortError") ||
        controller.signal.aborted ||
        reqId !== requestGenRef.current ||
        !isMountedRef.current
      ) {
        return;
      }
      setErrorMsg("Laporan gagal dimuat");
    } finally {
      if (reqId === requestGenRef.current && isMountedRef.current) {
        setLoading(false);
      }
    }
  }, [currency, invalidRange, safeFilter.accountId, safeFilter.categoryId, safeFilter.end, safeFilter.start, safeFilter.type]);

  useEffect(() => {
    void loadReport();
    return () => {
      requestGenRef.current += 1;
      abortControllerRef.current?.abort();
    };
  }, [loadReport]);

  const fetchDetailTransaction = useCallback(async (txId: string) => {
    if (!txId || inflightDetailIdsRef.current.has(txId) || failedDetailIdsRef.current.has(txId)) {
      return;
    }
    inflightDetailIdsRef.current.add(txId);
    try {
      const res = await fetch(`/api/transactions/${encodeURIComponent(txId)}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        failedDetailIdsRef.current.add(txId);
        return;
      }
      const json = await res.json();
      if (!isMountedRef.current || !json?.transaction) {
        if (!json?.transaction) failedDetailIdsRef.current.add(txId);
        return;
      }
      failedDetailIdsRef.current.delete(json.transaction.id);
      setDetailCache((prev) => {
        const next: Record<string, Transaction> = {
          ...prev,
          [json.transaction.id]: json.transaction,
        };
        const keys = Object.keys(next);
        if (keys.length > 50) {
          const evictKey = keys.find((k) => k !== txId) ?? keys[0];
          delete next[evictKey];
        }
        return next;
      });
    } catch {
      if (isMountedRef.current) {
        failedDetailIdsRef.current.add(txId);
      }
    } finally {
      inflightDetailIdsRef.current.delete(txId);
    }
  }, []);

  const updateFilter = (next: Partial<ReportFilter>) => {
    setFilter((prev) => ({ ...prev, ...next }));
    setFocusDrill(null);
  };

  const resetAll = () => {
    setFilter(initialFilter);
    setPreset("three");
    setGroupChoice("auto");
    setCompare(false);
    setFocusDrill(null);
  };

  const bookAccounts = useMemo(
    () => accounts.filter((a) => a.currency === currency),
    [accounts, currency]
  );

  const activeReportData =
    reportData && reportData.currency === currency ? reportData : null;
  const activeFilter = activeReportData?.filter ?? safeFilter;
  const displayCurrency = activeReportData?.currency ?? (currency as CurrencyCode);

  const report = useMemo<ComputedReport>(
    () =>
      activeReportData?.report ?? {
        currency: currency as CurrencyCode,
        incomeMinor: 0,
        expensesMinor: 0,
        netMinor: 0,
        endingMinor: 0,
        rate: null,
        refundsMinor: 0,
        adjustmentsNetMinor: 0,
        transferVolumeMinor: 0,
        categories: [],
        accounts: [],
        budgets: [],
        goals: [],
        rows: [],
        postedCount: 0,
      },
    [activeReportData, currency]
  );

  const prevInterval = useMemo(
    () => activeReportData?.previous_interval ?? getPreviousInterval(activeFilter),
    [activeReportData, activeFilter]
  );

  const previousReport = useMemo<ReportSummary>(
    () =>
      activeReportData?.previous_report ?? {
        currency: currency as CurrencyCode,
        incomeMinor: 0,
        expensesMinor: 0,
        netMinor: 0,
        endingMinor: 0,
        rate: null,
        refundsMinor: 0,
        adjustmentsNetMinor: 0,
        transferVolumeMinor: 0,
        categories: [],
        accounts: [],
        budgets: [],
        goals: [],
        postedCount: 0,
      },
    [activeReportData, currency]
  );

  const hasPreviousData = previousReport.postedCount > 0;
  const effectiveGrain: ReportGrain =
    groupChoice === "auto" ? getAutoGrain(activeFilter) : groupChoice;

  const bucketPoints = useMemo(
    () =>
      computeBucketPoints(
        report.rows,
        activeFilter,
        effectiveGrain,
        activeFilter.categoryId
      ),
    [report.rows, activeFilter, effectiveGrain]
  );
  const previousBucketPointsByGrain =
    activeReportData?.previous_bucket_points ?? EMPTY_BUCKET_POINTS;
  const previousBucketPoints = hasPreviousData
    ? previousBucketPointsByGrain[effectiveGrain]
    : [];

  const linkedTransactions = useMemo(
    () => activeReportData?.linked_transactions ?? [],
    [activeReportData]
  );

  const modalTransactions = useMemo(() => {
    const map = new Map<string, Transaction>();
    for (const tx of report.rows) map.set(tx.id, tx);
    for (const tx of linkedTransactions) map.set(tx.id, tx);
    for (const tx of Object.values(detailCache)) map.set(tx.id, tx);
    return Array.from(map.values());
  }, [detailCache, linkedTransactions, report.rows]);

  const sourceList = useMemo(
    () => (focusDrill ? report.rows.filter(focusDrill.match) : report.rows),
    [focusDrill, report.rows]
  );

  const accMap = useMemo(
    () => new Map(accounts.map((a) => [a.id, a.name])),
    [accounts]
  );
  const catMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c.name])),
    [categories]
  );
  const catObjMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const drillByCategories = (ids: string[], label: string) => {
    setFocusDrill({
      label,
      match: (tx) =>
        tx.status === "posted" &&
        tx.type === "expense" &&
        !tx.is_refund &&
        (ids.includes(tx.category_id ?? "Lainnya") ||
          tx.splits.some((s) => ids.includes(s.category_id ?? "Lainnya"))),
    });
  };

  const downloadCsv = (summary: boolean) => {
    if (hidden || invalidRange) return;
    const content = summary
      ? buildReportSummaryCsv({
          filter: safeFilter,
          report,
          previousReport: compare && hasPreviousData ? previousReport : undefined,
          t,
        })
      : buildReportDetailCsv({
          rows: sourceList,
          accounts,
          categories,
          language,
          t,
        });
    const url = URL.createObjectURL(
      new Blob([content], { type: "text/csv;charset=utf-8" })
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `${summary ? "summary" : "transactions"}-${safeFilter.start}-${currency}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setSheet("");
  };

  const secondaryFilterControls = (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      <div className="field">
        <label htmlFor="report-filter-account">{t("Akun")}</label>
        <select
          id="report-filter-account"
          className="control"
          value={filter.accountId}
          onChange={(e) => updateFilter({ accountId: e.target.value })}
        >
          <option value="">{t("Semua akun")}</option>
          {bookAccounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </div>

      <div className="field">
        <label htmlFor="report-filter-category">{t("Kategori")}</label>
        <select
          id="report-filter-category"
          className="control"
          value={filter.categoryId}
          onChange={(e) => updateFilter({ categoryId: e.target.value })}
        >
          <option value="">{t("Semua kategori")}</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {t(c.name)}
            </option>
          ))}
        </select>
      </div>

      <div className="field">
        <label htmlFor="report-filter-type">{t("Jenis")}</label>
        <select
          id="report-filter-type"
          className="control"
          value={filter.type}
          onChange={(e) =>
            updateFilter({
              type: e.target.value as ReportFilter["type"],
            })
          }
        >
          <option value="">{t("Semua jenis")}</option>
          {Object.entries(TYPE_OPTIONS).map(([k, label]) => (
            <option key={k} value={k}>
              {t(label)}
            </option>
          ))}
        </select>
      </div>

      <div className="field">
        <label htmlFor="report-filter-group">{t("Kelompokkan")}</label>
        <select
          id="report-filter-group"
          className="control"
          value={groupChoice}
          onChange={(e) => {
            setGroupChoice(e.target.value as "auto" | ReportGrain);
            setFocusDrill(null);
          }}
        >
          {Object.entries(GROUP_OPTIONS).map(([k, label]) => (
            <option key={k} value={k}>
              {t(label)}
              {k === "auto"
                ? ` · ${t(GROUP_OPTIONS[getAutoGrain(safeFilter)])}`
                : ""}
            </option>
          ))}
        </select>
      </div>
    </div>
  );

  const comparisonCheckbox = (
    <label className="flex min-h-11 items-center gap-2 text-sm">
      <input
        type="checkbox"
        className="size-5 accent-[var(--primary)]"
        checked={compare}
        onChange={() => setCompare((v) => !v)}
      />
      <span>{t("Bandingkan dengan periode sebelumnya")}</span>
    </label>
  );

  const inspectedTx = useMemo(
    () =>
      inspectId
        ? modalTransactions.find((tx) => tx.id === inspectId) ?? null
        : null,
    [inspectId, modalTransactions]
  );

  useEffect(() => {
    if (!inspectId) return;
    if (!modalTransactions.some((tx) => tx.id === inspectId)) {
      void fetchDetailTransaction(inspectId);
    }
  }, [fetchDetailTransaction, inspectId, modalTransactions]);

  const kpiCards = [
    {
      key: "income" as const,
      label: t("Pemasukan"),
      tone: "text-income",
      value: (
        <ReportValue
          minor={report.incomeMinor}
          currency={displayCurrency}
          signed
        />
      ),
      delta: hasPreviousData
        ? report.incomeMinor - previousReport.incomeMinor
        : null,
      expense: false,
      rate: false,
    },
    {
      key: "expenses" as const,
      label: t("Pengeluaran"),
      tone: "text-expense",
      value: (
        <ReportValue
          minor={-report.expensesMinor}
          currency={displayCurrency}
        />
      ),
      delta: hasPreviousData
        ? report.expensesMinor - previousReport.expensesMinor
        : null,
      expense: true,
      rate: false,
    },
    {
      key: "net" as const,
      label: t("Arus Kas Bersih"),
      tone: "",
      value: (
        <ReportValue
          minor={report.netMinor}
          currency={displayCurrency}
          signed
        />
      ),
      delta: hasPreviousData ? report.netMinor - previousReport.netMinor : null,
      expense: false,
      rate: false,
    },
    {
      key: "ending" as const,
      label: t("Saldo akhir"),
      tone: "",
      value: (
        <ReportValue
          minor={report.endingMinor}
          currency={displayCurrency}
        />
      ),
      delta: hasPreviousData
        ? report.endingMinor - previousReport.endingMinor
        : null,
      expense: false,
      rate: false,
    },
    {
      key: "rate" as const,
      label: t("Rasio tabungan"),
      tone: "",
      value: hidden
        ? "••••"
        : report.rate === null
          ? "—"
          : `${formatDecimal(report.rate, language)}%`,
      delta:
        hasPreviousData &&
        report.rate !== null &&
        previousReport.rate !== null
          ? report.rate - previousReport.rate
          : null,
      expense: false,
      rate: true,
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Laporan"
        actions={
          <>
            <VisibilityButton />
            <button
              type="button"
              className="quiet"
              disabled={hidden || invalidRange || loading}
              onClick={() => setSheet("export")}
            >
              <Download size={16} aria-hidden="true" />
              <span>{t("Ekspor")}</span>
            </button>
          </>
        }
      />

      {hidden && (
        <p className="text-sm text-secondary">
          {t("Tampilkan nominal untuk mengekspor CSV.")}
        </p>
      )}

      <section className="panel report-block">
        <div className="flex flex-wrap items-end gap-3">
          <label className="field w-full sm:w-auto sm:flex-1">
            <span>{t("Periode")}</span>
            <select
              className="control"
              value={preset}
              onChange={(e) => {
                const next = e.target.value as ReportRangePreset;
                setPreset(next);
                if (next !== "custom") {
                  updateFilter(getPresetRange(next, todayLocal));
                }
              }}
            >
              {Object.entries(RANGE_OPTIONS).map(([k, label]) => (
                <option key={k} value={k}>
                  {t(label)}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            className="quiet md:hidden"
            onClick={() => setSheet("filters")}
          >
            <SlidersHorizontal size={16} aria-hidden="true" />
            <span>Filter</span>
          </button>

          {preset === "custom" && (
            <div className="filter-grid grid w-full grid-cols-2 gap-2 md:w-auto md:flex-1">
              <label className="field">
                <span>{t("Dari tanggal")}</span>
                <input
                  type="date"
                  className="control"
                  value={filter.start}
                  min="1900-01-01"
                  max="9998-12-31"
                  onChange={(e) => updateFilter({ start: e.target.value })}
                />
              </label>
              <label className="field">
                <span>{t("Sampai tanggal")}</span>
                <input
                  type="date"
                  className="control"
                  value={filter.end}
                  min="1900-01-01"
                  max="9998-12-31"
                  onChange={(e) => updateFilter({ end: e.target.value })}
                />
              </label>
            </div>
          )}

          <button type="button" className="quiet" onClick={resetAll}>
            <RotateCcw size={15} aria-hidden="true" />
            <span>{t("Reset filter")}</span>
          </button>
        </div>

        <div className="hidden space-y-3 md:block">
          {secondaryFilterControls}
          {comparisonCheckbox}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-secondary">
          {!invalidRange && (
            <span>
              {formatDateShort(filter.start, language)} –{" "}
              {formatDateShort(filter.end, language)} · WIB · {currency} ·{" "}
              {t(GROUP_OPTIONS[effectiveGrain])}
            </span>
          )}
          {filter.accountId && (
            <button
              type="button"
              className="quiet"
              onClick={() => updateFilter({ accountId: "" })}
            >
              <span>{accMap.get(filter.accountId) ?? "Akun"}</span>
              <X size={14} aria-hidden="true" />
            </button>
          )}
          {filter.categoryId && (
            <button
              type="button"
              className="quiet"
              onClick={() => updateFilter({ categoryId: "" })}
            >
              <span>{t(catMap.get(filter.categoryId) ?? "Kategori")}</span>
              <X size={14} aria-hidden="true" />
            </button>
          )}
          {filter.type && (
            <button
              type="button"
              className="quiet"
              onClick={() => updateFilter({ type: "" })}
            >
              <span>{t(TYPE_OPTIONS[filter.type])}</span>
              <X size={14} aria-hidden="true" />
            </button>
          )}
          {compare && (
            <button
              type="button"
              className="quiet"
              onClick={() => setCompare(false)}
            >
              <span>
                {formatDateShort(prevInterval.start, language)} –{" "}
                {formatDateShort(prevInterval.end, language)}
              </span>
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>

        {compare && !hasPreviousData && (
          <p className="text-sm text-secondary">
            {t("Data pembanding tidak tersedia. Selisih ditandai —.")}
          </p>
        )}
      </section>

      {sheet === "filters" && (
        <Modal
          drawer
          title="Filter laporan"
          close={() => setSheet("")}
        >
          <div className="space-y-4">
            {secondaryFilterControls}
            {comparisonCheckbox}
            <button
              type="button"
              className="cta w-full"
              onClick={() => setSheet("")}
            >
              {t("Lihat hasil")}
            </button>
          </div>
        </Modal>
      )}

      {sheet === "export" && (
        <Modal title="Ekspor CSV" close={() => setSheet("")}>
          <div className="space-y-3">
            <button
              type="button"
              className="quiet w-full"
              onClick={() => downloadCsv(true)}
            >
              {t("Ringkasan laporan")}
            </button>
            {focusDrill && (
              <p className="break-words text-sm text-secondary">
                {t(
                  "Ringkasan mengikuti filter halaman. Rincian hanya mencakup pilihan berikut."
                )}{" "}
                {focusDrill.label}
              </p>
            )}
            <button
              type="button"
              className="quiet w-full"
              disabled={sourceList.length === 0}
              onClick={() => downloadCsv(false)}
            >
              {t("Rincian transaksi")} ({sourceList.length})
            </button>
          </div>
        </Modal>
      )}

      {loading || (!invalidRange && !errorMsg && !activeReportData) ? (
        <FeedbackPanel kind="loading" title="Memuat laporan" />
      ) : errorMsg ? (
        <FeedbackPanel
          kind="error"
          title={errorMsg}
          action={
            <button type="button" className="quiet" onClick={loadReport}>
              {t("Coba lagi")}
            </button>
          }
        />
      ) : invalidRange ? (
        <FeedbackPanel kind="error" title="Periksa rentang tanggal" />
      ) : (
        <>
          {report.rows.length === 0 && (
            <FeedbackPanel
              kind="empty"
              title={
                filter.accountId || filter.type || filter.categoryId
                  ? "Tidak ada transaksi yang sesuai."
                  : "Belum ada transaksi pada periode ini."
              }
              action={
                <button type="button" className="quiet" onClick={resetAll}>
                  {t("Reset filter")}
                </button>
              }
            />
          )}

          <div
            data-testid="reports-kpi-grid"
            className="kpis grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5"
          >
            {kpiCards.map((item) => (
              <ReportKpiCard
                key={item.key}
                label={item.label}
                tone={item.tone}
                value={item.value}
                comparison={
                  compare ? (
                    <ReportChange
                      delta={item.delta}
                      currency={displayCurrency}
                      expense={item.expense}
                      rate={item.rate}
                    />
                  ) : undefined
                }
                info={
                  item.key === "rate"
                    ? {
                        id: "rate-info",
                        ariaLabel: t("Rumus rasio tabungan"),
                        text: t(
                          "Arus kas bersih ÷ pemasukan × 100%. Tanpa pemasukan, rasio tidak tersedia."
                        ),
                        expanded: rateInfoOpen,
                        onToggle: () => setRateInfoOpen((v) => !v),
                        onClose: () => setRateInfoOpen(false),
                      }
                    : undefined
                }
              />
            ))}
          </div>

          {(filter.categoryId || filter.type) && (
            <p className="text-sm text-secondary">
              {t("Saldo mencakup saldo awal dan arus yang sesuai filter saja.")}
            </p>
          )}

          <div className="grid items-start gap-5 xl:grid-cols-[1.25fr_1fr]">
            <CashFlowTrendChart
              key={JSON.stringify([activeFilter, groupChoice, displayCurrency])}
              points={bucketPoints}
              period={activeFilter}
              grain={effectiveGrain}
              compare={compare}
              previousPeriod={prevInterval}
              priorPoints={previousBucketPoints}
              currency={displayCurrency}
              onSelectBucket={(p) =>
                setFocusDrill({
                  label: `${formatDateShort(p.start, language)} – ${formatDateShort(
                    p.end,
                    language
                  )}`,
                  match: (tx) =>
                    tx.status === "posted" &&
                    !tx.is_expected &&
                    !tx.is_refund &&
                    tx.type !== "transfer" &&
                    tx.type !== "adjustment" &&
                    tx.local_date >= p.start &&
                    tx.local_date <= p.end,
                })
              }
            />

            <CategorySpendingChart
              categories={categories}
              items={report.categories}
              priorItems={
                compare
                  ? hasPreviousData
                    ? previousReport.categories
                    : null
                  : undefined
              }
              totalExpensesMinor={report.expensesMinor}
              currency={displayCurrency}
              onSelectCategories={drillByCategories}
            />
          </div>

          <section className="panel report-block">
            <h2>{t("Mutasi akun")}</h2>
            {report.accounts.length === 0 ? (
              <p className="text-sm text-secondary">
                {t("Belum ada akun")} ({currency}).
              </p>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {report.accounts.map((acc) => (
                  <article
                    key={acc.id}
                    className="min-w-0 rounded-badge border p-4"
                  >
                    <button
                      type="button"
                      className="flex min-h-11 w-full items-center justify-between gap-2 text-left font-medium"
                      onClick={() =>
                        setFocusDrill({
                          label: acc.name,
                          match: (tx) => touchesAccount(tx, acc.id),
                        })
                      }
                    >
                      <span className="break-words">{acc.name}</span>
                      <span aria-hidden="true">→</span>
                    </button>
                    <dl>
                      {MOVEMENT_ROWS.map(([field, label]) => (
                        <div
                          key={field}
                          className="flex flex-wrap justify-between gap-1 py-1.5 text-sm"
                        >
                          <dt className="text-secondary">{t(label)}</dt>
                          <dd>
                            <ReportValue
                              minor={acc[field]}
                              currency={displayCurrency}
                            />
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </article>
                ))}
              </div>
            )}
          </section>

          <div className="grid items-start gap-5 lg:grid-cols-2">
            <section className="panel report-block">
              <h2>{t("Anggaran dan realisasi")}</h2>
              <p className="text-xs text-secondary">
                {t("Batas bulanan penuh untuk setiap bulan dalam rentang.")}
              </p>
              {report.budgets.length === 0 ? (
                <p className="text-sm text-secondary">{t("Belum ada anggaran.")}</p>
              ) : (
                <div className="space-y-4">
                  {report.budgets.map((b) => {
                    const cat = catObjMap.get(b.categoryId);
                    const visual = resolveBudgetVisual(cat, b.categoryName);
                    const progress = getBudgetProgressPresentation({
                      spentMinor: b.spentMinor,
                      limitMinor: b.limitMinor,
                      hidden,
                    });
                    const BudgetIcon = visual.icon;
                    const over = progress.isOverBudget;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        data-budget-id={b.id}
                        data-budget-category-id={b.categoryId}
                        data-budget-status={progress.status}
                        className="w-full space-y-2 text-left text-sm"
                        onClick={() =>
                          drillByCategories([b.categoryId], t(b.categoryName))
                        }
                      >
                        <div className="flex flex-wrap justify-between gap-1">
                          <span className="inline-flex min-w-0 items-center gap-1.5 font-medium">
                            <span
                              data-color={visual.color}
                              data-icon={visual.iconKey}
                              style={{ color: `var(--${visual.color})` }}
                              className="inline-flex shrink-0 items-center"
                              aria-hidden="true"
                            >
                              <BudgetIcon size={16} />
                            </span>
                            <span className="min-w-0 break-words">
                              {t(b.categoryName)}
                            </span>
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 tabular-nums ${
                              over ? "text-expense" : "text-secondary"
                            }`}
                          >
                            {over && <AlertCircle size={15} aria-hidden="true" />}
                            {t(
                              over
                                ? "Melebihi anggaran"
                                : progress.isNearLimit
                                  ? "Mendekati batas"
                                  : "Aman"
                            )}{" "}
                            · {progress.displayPercentText}
                          </span>
                        </div>
                        <div
                          className="h-2 overflow-hidden rounded-full bg-muted"
                          aria-hidden="true"
                        >
                          <div
                            className={`h-full rounded-full ${
                              over ? "bg-expense" : ""
                            }`}
                            style={
                              over
                                ? { width: `${progress.barPercent}%` }
                                : {
                                    width: `${progress.barPercent}%`,
                                    backgroundColor: `var(--${visual.color})`,
                                  }
                            }
                          />
                        </div>
                        <div className="flex flex-wrap justify-between gap-1 text-xs text-secondary">
                          <span>
                            <ReportValue
                              minor={b.spentMinor}
                              currency={displayCurrency}
                            />{" "}
                            /{" "}
                            <ReportValue
                              minor={b.limitMinor}
                              currency={displayCurrency}
                            />
                          </span>
                          <span>
                            {t(b.spentMinor > b.limitMinor ? "Lebih" : "Sisa")}{" "}
                            <ReportValue
                              minor={Math.abs(b.limitMinor - b.spentMinor)}
                              currency={displayCurrency}
                            />
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="panel report-block">
              <h2>{t("Target Tabungan")}</h2>
              <p className="text-xs text-secondary">
                {t(
                  "Progres manual terkini, di luar filter transaksi. Tidak memindahkan saldo."
                )}
              </p>
              {report.goals.length === 0 ? (
                <p className="text-sm text-secondary">
                  {t("Belum ada target tabungan.")}
                </p>
              ) : (
                <div className="space-y-4">
                  {report.goals.map((g) => {
                    const pct = Math.min(
                      100,
                      Math.round((g.current_saved_minor / g.target_amount_minor) * 100)
                    );
                    const visual = resolveTargetVisual(g.icon, g.color);
                    const GoalIcon = visual.icon;
                    return (
                      <div key={g.id} data-goal-id={g.id} className="space-y-2 text-sm">
                        <div className="flex flex-wrap justify-between gap-1">
                          <span className="inline-flex min-w-0 items-center gap-1.5 font-medium">
                            <span
                              data-color={visual.color}
                              style={{ color: `var(--${visual.color})` }}
                              className="inline-flex shrink-0 items-center"
                              aria-hidden="true"
                            >
                              <GoalIcon size={16} />
                            </span>
                            <span className="min-w-0 break-words">{g.name}</span>
                          </span>
                          <span className="tabular-nums">
                            {hidden ? "—" : `${pct}%`}
                          </span>
                        </div>
                        <div
                          className="h-2 overflow-hidden rounded-full bg-muted"
                          aria-hidden="true"
                        >
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{ width: `${hidden ? 0 : pct}%` }}
                          />
                        </div>
                        <div className="flex flex-wrap justify-between gap-1 text-xs text-secondary">
                          <span>
                            <ReportValue
                              minor={g.current_saved_minor}
                              currency={g.currency}
                            />{" "}
                            /{" "}
                            <ReportValue
                              minor={g.target_amount_minor}
                              currency={g.currency}
                            />
                          </span>
                          <span>
                            {t("Sisa")}{" "}
                            <ReportValue
                              minor={Math.max(
                                0,
                                g.target_amount_minor - g.current_saved_minor
                              )}
                              currency={g.currency}
                            />
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {focusDrill && (
            <div className="pointer-events-none sticky bottom-24 z-10 flex justify-center lg:bottom-5">
              <button
                type="button"
                className="cta pointer-events-auto max-w-full"
                onClick={() => {
                  const el = document.getElementById("sources");
                  el?.focus();
                  el?.scrollIntoView({ block: "start" });
                }}
              >
                {t("Lihat rincian")} ({sourceList.length})
              </button>
            </div>
          )}

          <section
            id="sources"
            tabIndex={-1}
            className="panel report-block scroll-mt-20"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2>
                {t("Rincian transaksi")} ({sourceList.length})
              </h2>
              {focusDrill && (
                <button
                  type="button"
                  onClick={() => setFocusDrill(null)}
                  className="quiet"
                >
                  <span>{focusDrill.label}</span>
                  <X size={16} aria-hidden="true" />
                </button>
              )}
            </div>

            {sourceList.length === 0 ? (
              <p className="text-sm text-secondary">
                {t("Tidak ada transaksi yang sesuai.")}
              </p>
            ) : (
              <ul className="divide-y">
                {sourceList.map((tx) => {
                  const isVoided = Boolean(tx.voided_at);
                  const isReversal = Boolean(tx.reverses_transaction_id);
                  const isTransfer = tx.type === "transfer";
                  const fromName = accMap.get(tx.account_id) ?? "—";
                  const toName = tx.destination_account_id
                    ? accMap.get(tx.destination_account_id) ?? "—"
                    : null;
                  const catObj = tx.category_id ? catObjMap.get(tx.category_id) : undefined;
                  const catName =
                    catObj?.name ||
                    tx.category_name_snapshot ||
                    "Lainnya";
                  const visual = resolveCategoryVisual(
                    catObj?.icon,
                    catObj?.color,
                    catName
                  );
                  const baseSigned =
                    tx.type === "income"
                      ? tx.amount_minor
                      : tx.type === "expense"
                        ? -tx.amount_minor
                        : tx.amount_minor;
                  const signedMinor = isReversal ? -baseSigned : baseSigned;

                  return (
                    <li key={tx.id}>
                      <button
                        type="button"
                        className="flex w-full items-center gap-3 py-4 text-left"
                        onClick={() => setInspectId(tx.id)}
                      >
                        <Tile
                          circle
                          icon={
                            isTransfer
                              ? ArrowLeftRight
                              : isReversal
                                ? RotateCcw
                                : visual.icon
                          }
                          color={
                            isTransfer || isReversal
                              ? "muted-foreground"
                              : visual.color
                          }
                        />
                        <span className="min-w-0 flex-1 basis-32">
                          <span
                            className={`block break-words font-medium ${
                              isVoided ? "line-through text-secondary" : ""
                            }`}
                          >
                            {getTransactionDisplayTitle(tx, {
                              categoryName: t(catName),
                              fallback: tx.type,
                            })}
                          </span>
                          <span className="block break-words text-xs leading-5 text-secondary">
                            {formatDateShort(tx.local_date, language)} ·{" "}
                            {t(TYPE_OPTIONS[tx.type])} ·{" "}
                            {isTransfer && toName
                              ? `${fromName} → ${toName}`
                              : `${t(catName)} · ${fromName}`}
                          </span>
                        </span>
                        <span className="flex items-center gap-2">
                          {isVoided && <StatusChip status="voided" />}
                          {isReversal && <StatusChip status="reversal" />}
                          {isTransfer && !isVoided && !isReversal && (
                            <StatusChip status="transfer" />
                          )}
                          <PrivateMoney
                            minor={isTransfer ? tx.amount_minor : signedMinor}
                            currency={tx.currency}
                            signed={!isTransfer && !isVoided}
                            className={
                              isVoided || isReversal || isTransfer
                                ? "text-secondary"
                                : tx.type === "income"
                                  ? "text-income"
                                  : ""
                            }
                          />
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {inspectedTx && (
            <TransactionDetailModal
              key={inspectedTx.id}
              tx={inspectedTx}
              allTransactions={modalTransactions}
              accounts={accounts}
              categories={categories}
              readOnly
              onSelectTransaction={(id) => {
                failedDetailIdsRef.current.delete(id);
                setInspectId(id);
                if (!modalTransactions.some((tx) => tx.id === id)) {
                  void fetchDetailTransaction(id);
                }
              }}
              onMutated={async () => {
                setInspectId(null);
                failedDetailIdsRef.current.clear();
                setDetailCache({});
                await loadReport();
              }}
              onClose={() => setInspectId(null)}
            />
          )}
        </>
      )}
    </div>
  );
}
