"use client";

import React, { useState } from "react";
import { AlertCircle, CheckCircle2, Download, FileUp, Upload } from "lucide-react";
import type { CsvColumnMapping, ParsedCsvRowPreview } from "@/domain/csv";
import { formatMoney } from "@/domain/money";
import { PageHeader } from "@/components/ui/PageHeader";
import { InlineFeedback } from "@/components/ui/InlineFeedback";
import { getTransactionTypeLabel } from "@/components/ui/formatters";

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
    setError(null);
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
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Gagal memproses file CSV.");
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
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5 max-w-4xl mx-auto">
      <PageHeader
        title="Import CSV Notion"
        description="Unggah file CSV dari Notion tanpa mengubah file asli. Lakukan pratinjau terlebih dahulu sebelum menyimpan transaksi."
      />

      {error && (
        <InlineFeedback variant="error" message={error} onDismiss={() => setError(null)} />
      )}

      <div className="panel p-5 sm:p-7 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-semibold text-mutedForeground uppercase tracking-wider">
            Langkah 1 • Pilih atau tempel CSV
          </div>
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
              setError(null);
            }}
            className="quiet text-xs touch-target"
          >
            Muat Contoh CSV Notion
          </button>
        </div>

        <label
          htmlFor="csv-file-input"
          className="flex cursor-pointer flex-col items-center gap-2.5 rounded-badge border border-dashed border-cardBorder bg-background p-5 text-center hover:bg-muted/50 transition-colors focus-within:ring-2"
        >
          <span className="grid size-10 place-items-center rounded-full bg-muted text-foreground">
            <FileUp className="w-5 h-5" aria-hidden="true" />
          </span>
          <span className="text-sm font-medium text-foreground">Pilih file CSV dari perangkat</span>
          <span className="text-xs text-mutedForeground">{filename}</span>
          <input
            id="csv-file-input"
            type="file"
            accept=".csv,text/csv"
            aria-label="Upload file CSV"
            onChange={onFileSelect}
            className="sr-only"
          />
        </label>

        <div className="space-y-1.5">
          <label htmlFor="csv-raw-textarea" className="block text-xs font-medium text-mutedForeground">
            Isi CSV
          </label>
          <textarea
            id="csv-raw-textarea"
            rows={5}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder="Atau tempel isi CSV di sini..."
            className="control min-h-[120px] py-3 font-mono text-xs"
          />
        </div>

        {result && mapping && (
          <div className="space-y-3 pt-4 border-t border-cardBorder/60">
            <div className="text-xs font-semibold text-mutedForeground uppercase tracking-wider">
              Langkah 2 • Cocokkan Kolom
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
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
                <div key={field} className="space-y-1">
                  <label htmlFor={`map-${field}`} className="block text-mutedForeground font-medium">
                    {label}
                  </label>
                  <select
                    id={`map-${field}`}
                    value={(mapping[field] as string) || ""}
                    onChange={(e) => setMapping({ ...mapping, [field]: e.target.value })}
                    className="control h-10 text-xs touch-target"
                  >
                    <option value="">-- Abaikan --</option>
                    {result.headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-2.5 pt-1">
          <button
            type="button"
            disabled={busy || !csvText.trim()}
            onClick={() => runImport(true)}
            className="quiet touch-target disabled:opacity-50"
          >
            <Upload className="w-4 h-4" aria-hidden="true" />
            <span>Preview &amp; Dry-Run</span>
          </button>
          <button
            type="button"
            disabled={busy || !csvText.trim() || !result || result.valid_count === 0}
            onClick={() => runImport(false)}
            className="cta touch-target disabled:opacity-50"
          >
            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
            <span>Konfirmasi Import ({result?.valid_count ?? 0} baris)</span>
          </button>
        </div>
      </div>

      {result && (
        <div className="panel p-5 sm:p-7 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap gap-3 tabular-nums">
              <span>
                Total: <strong>{result.total_rows}</strong>
              </span>
              <span className="text-income">
                Valid: <strong>{result.valid_count}</strong>
              </span>
              <span className="text-amber-600 dark:text-amber-400">
                Duplikat: <strong>{result.duplicate_count}</strong>
              </span>
              <span className="text-expense">
                Error: <strong>{result.error_count}</strong>
              </span>
              {!result.dry_run && (
                <span className="font-bold text-foreground">
                  Berhasil diimport: {result.imported_count}
                </span>
              )}
            </div>
            {result.error_csv && (
              <button
                type="button"
                onClick={downloadErrorCsv}
                className="quiet text-xs px-3.5 py-2 touch-target"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Download Baris Error</span>
              </button>
            )}
          </div>

          {/* Mobile cards view */}
          <div className="sm:hidden divide-y divide-cardBorder/60">
            {result.preview.map((row) => (
              <div key={row.rowNumber} className="py-3 space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">
                    #{row.rowNumber} • {row.normalized?.description || "-"}
                  </span>
                  <span className="font-bold tabular-nums">
                    {row.normalized ? formatMoney(row.normalized.amount_minor) : "-"}
                  </span>
                </div>
                <div className="text-mutedForeground flex flex-wrap gap-2">
                  <span>{row.normalized?.local_date || "-"}</span>
                  <span>•</span>
                  <span>{row.normalized?.account_name || "-"}</span>
                  <span>•</span>
                  {!row.valid ? (
                    <span className="text-expense">{row.error}</span>
                  ) : row.duplicate ? (
                    <span className="text-amber-600 dark:text-amber-400">Duplikat (dilewati)</span>
                  ) : (
                    <span className="text-income">Siap diimport</span>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Desktop table view */}
          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-cardBorder text-mutedForeground">
                  <th className="py-2.5 pr-2">#</th>
                  <th className="py-2.5 pr-2">Status</th>
                  <th className="py-2.5 pr-2">Tanggal</th>
                  <th className="py-2.5 pr-2">Jenis</th>
                  <th className="py-2.5 pr-2">Akun</th>
                  <th className="py-2.5 pr-2">Deskripsi</th>
                  <th className="py-2.5 text-right">Nominal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cardBorder/60">
                {result.preview.map((row) => (
                  <tr key={row.rowNumber}>
                    <td className="py-2.5 pr-2 tabular-nums">{row.rowNumber}</td>
                    <td className="py-2.5 pr-2">
                      {!row.valid ? (
                        <span className="inline-flex items-center gap-1 text-expense">
                          <AlertCircle className="w-3 h-3" aria-hidden="true" /> {row.error}
                        </span>
                      ) : row.duplicate ? (
                        <span className="text-amber-600 dark:text-amber-400 font-medium">
                          Duplikat (dilewati)
                        </span>
                      ) : (
                        <span className="text-income font-medium">Siap</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-2 tabular-nums">{row.normalized?.local_date || "-"}</td>
                    <td className="py-2.5 pr-2">
                      {row.normalized ? getTransactionTypeLabel(row.normalized.type) : "-"}
                    </td>
                    <td className="py-2.5 pr-2">{row.normalized?.account_name || "-"}</td>
                    <td className="py-2.5 pr-2">{row.normalized?.description || "-"}</td>
                    <td className="py-2.5 text-right tabular-nums font-medium">
                      {row.normalized ? formatMoney(row.normalized.amount_minor) : "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
