"use client";

import React, { useState } from "react";
import { AlertCircle, CheckCircle2, Download, Upload } from "lucide-react";
import type { CsvColumnMapping, ParsedCsvRowPreview } from "@/domain/csv";
import { useApp } from "@/components/Providers";
import { PageHeader } from "@/components/ui/PageHeader";
import { InlineFeedback } from "@/components/ui/Feedback";
import { formatCurrencyMinor } from "@/components/ui/formatters";

interface ImportResponse {
  headers: string[];
  mapping: CsvColumnMapping;
  dry_run: boolean;
  total_rows: number;
  valid_count: number;
  duplicate_count: number;
  error_count: number;
  imported_count: number;
  preview: ParsedCsvRowPreview[];
  error_csv: string | null;
}

export default function ImportCsvPage() {
  const { currency, t } = useApp();
  const [filename, setFilename] = useState("notion-export.csv");
  const [csvText, setCsvText] = useState("");
  const [mapping, setMapping] = useState<CsvColumnMapping | null>(null);
  const [result, setResult] = useState<ImportResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFilename(file.name);
    setCsvText(await file.text());
    setResult(null);
    setMapping(null);
  };

  const runImport = async (dryRun: boolean) => {
    if (!csvText.trim()) {
      setError("Pilih file CSV atau tempel isi CSV terlebih dahulu.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/import/csv", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filename,
          csv_text: csvText,
          dry_run: dryRun,
          skip_duplicates: true,
          mapping: mapping ?? undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || "Gagal memproses CSV.");
        return;
      }
      setResult(json);
      setMapping(json.mapping);
    } finally {
      setBusy(false);
    }
  };

  const downloadErrorCsv = () => {
    if (!result?.error_csv) return;
    const blob = new Blob([result.error_csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "import-errors.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader
        title="Impor CSV"
        subtitle="Upload file export CSV tanpa mengubah data lama sebelum Anda konfirmasi. Jalankan Dry-Run terlebih dahulu."
      />

      {error && <InlineFeedback kind="error">{error}</InlineFeedback>}

      <section className="panel space-y-4 p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="quiet cursor-pointer">
            <Upload size={16} aria-hidden="true" />
            <span>{filename || "Pilih file CSV"}</span>
            <input
              type="file"
              accept=".csv,text/csv"
              aria-label="Upload file CSV"
              onChange={onFileSelect}
              className="sr-only"
            />
          </label>
          <button
            type="button"
            onClick={() => {
              setFilename("sample-notion.csv");
              setCsvText(
                [
                  "Expense Record,Date,Amount,Account,Expense Type,Note",
                  "Kopi Kenangan Mantan,2026-12-01,29000,BCA,Coffee & Drinks,Harian",
                  "Makan Siang Geprek,2026-12-02,35 ribu,GoPay,Food & Dining,Siang",
                ].join("\n")
              );
              setResult(null);
              setMapping(null);
            }}
            className="quiet text-xs"
          >
            Muat Contoh CSV Notion
          </button>
        </div>

        <label className="field">
          <span>Isi CSV</span>
          <textarea
            rows={6}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder="Atau tempel isi CSV di sini..."
            className="control h-auto py-3 font-mono text-xs"
          />
        </label>

        {result && mapping && (
          <div className="grid grid-cols-2 gap-3 border-t pt-4 sm:grid-cols-4">
            {(
              [
                ["title", "Judul / Deskripsi"],
                ["date", "Tanggal"],
                ["amount", "Nominal"],
                ["account", "Akun"],
                ["category", "Kategori"],
                ["type", "Jenis"],
                ["destination_account", "Akun Tujuan"],
                ["notes", "Catatan"],
              ] as const
            ).map(([field, label]) => (
              <label key={field} className="field text-xs">
                <span>{label}</span>
                <select
                  value={(mapping[field] as string) || ""}
                  onChange={(e) =>
                    setMapping({ ...mapping, [field]: e.target.value })
                  }
                  className="control h-10 text-xs"
                >
                  <option value="">-- Abaikan --</option>
                  {result.headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        )}

        <div className="flex flex-wrap gap-3 pt-1">
          <button
            type="button"
            disabled={busy || !csvText.trim()}
            onClick={() => runImport(true)}
            className="quiet"
          >
            <Upload size={16} aria-hidden="true" />
            <span>Preview &amp; Dry-Run</span>
          </button>
          <button
            type="button"
            disabled={busy || !csvText.trim() || !result || result.valid_count === 0}
            onClick={() => runImport(false)}
            className="cta"
          >
            <CheckCircle2 size={16} aria-hidden="true" />
            <span>Konfirmasi Import ({result?.valid_count ?? 0} baris)</span>
          </button>
        </div>
      </section>

      {result && (
        <section className="panel space-y-4 p-5 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <div className="flex flex-wrap gap-4 tabular-nums">
              <span>
                Total: <strong>{result.total_rows}</strong>
              </span>
              <span className="text-income">
                Valid: <strong>{result.valid_count}</strong>
              </span>
              <span className="text-[var(--warning)]">
                Duplikat: <strong>{result.duplicate_count}</strong>
              </span>
              <span className="text-expense">
                Error: <strong>{result.error_count}</strong>
              </span>
              {!result.dry_run && (
                <span className="font-semibold text-primary">
                  Berhasil diimport: {result.imported_count}
                </span>
              )}
            </div>
            {result.error_csv && (
              <button
                type="button"
                onClick={downloadErrorCsv}
                className="quiet text-xs"
              >
                <Download size={14} aria-hidden="true" />
                <span>Download Baris Error</span>
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b text-secondary">
                  <th className="py-2 pr-3">#</th>
                  <th className="py-2 pr-3">{t("Status")}</th>
                  <th className="py-2 pr-3">{t("Tanggal")}</th>
                  <th className="py-2 pr-3">{t("Jenis")}</th>
                  <th className="py-2 pr-3">{t("Akun")}</th>
                  <th className="py-2 pr-3">{t("Deskripsi")}</th>
                  <th className="py-2 text-right">{t("Nominal")}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {result.preview.map((row) => (
                  <tr key={row.rowNumber}>
                    <td className="py-2.5 pr-3 tabular-nums">{row.rowNumber}</td>
                    <td className="py-2.5 pr-3">
                      {!row.valid ? (
                        <span className="inline-flex items-center gap-1 text-expense">
                          <AlertCircle size={12} aria-hidden="true" /> {row.error}
                        </span>
                      ) : row.duplicate ? (
                        <span className="font-medium text-[var(--warning)]">
                          Duplikat (skip)
                        </span>
                      ) : (
                        <span className="font-medium text-income">Siap</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 tabular-nums">
                      {row.normalized?.local_date || "-"}
                    </td>
                    <td className="py-2.5 pr-3 capitalize">
                      {row.normalized?.type || "-"}
                    </td>
                    <td className="py-2.5 pr-3">
                      {row.normalized?.account_name || "-"}
                    </td>
                    <td className="py-2.5 pr-3">
                      {row.normalized?.description || "-"}
                    </td>
                    <td className="py-2.5 text-right font-medium tabular-nums">
                      {row.normalized
                        ? formatCurrencyMinor(
                            row.normalized.amount_minor,
                            currency
                          )
                        : "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
