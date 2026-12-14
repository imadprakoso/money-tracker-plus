"use client";

import React, { useState } from "react";
import { AlertCircle, CheckCircle2, Download, Upload } from "lucide-react";
import type { CsvColumnMapping, ParsedCsvRowPreview } from "@/domain/csv";
import { formatMoney } from "@/domain/money";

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
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4 max-w-4xl">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Import CSV Notion</h1>
        <p className="text-xs text-mutedForeground">
          Upload file export CSV dari Notion template tanpa mengubah file asli. Jalankan Dry-Run dulu sebelum konfirmasi.
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-xl border border-red-300 bg-red-50 dark:bg-red-950/30 text-xs text-red-700">
          {error}
        </div>
      )}

      <div className="rounded-xl border border-cardBorder bg-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <input
            type="file"
            accept=".csv,text/csv"
            aria-label="Upload file CSV"
            onChange={onFileSelect}
            className="text-xs file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-muted file:font-semibold"
          />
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
            className="text-xs px-3 py-1.5 rounded-lg border border-cardBorder hover:bg-muted touch-target"
          >
            Muat Contoh CSV Notion
          </button>
        </div>

        <textarea
          rows={5}
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
          placeholder="Atau tempel isi CSV di sini..."
          className="w-full p-3 rounded-lg border border-cardBorder bg-background font-mono text-xs"
        />

        {result && mapping && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-cardBorder text-xs">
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
              <div key={field}>
                <label className="block text-mutedForeground mb-1">{label}</label>
                <select
                  value={(mapping[field] as string) || ""}
                  onChange={(e) => setMapping({ ...mapping, [field]: e.target.value })}
                  className="w-full px-2 py-1.5 rounded border border-cardBorder bg-background text-xs"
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
        )}

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            disabled={busy || !csvText.trim()}
            onClick={() => runImport(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-cardBorder text-sm font-semibold hover:bg-muted touch-target"
          >
            <Upload className="w-4 h-4" />
            <span>Preview &amp; Dry-Run</span>
          </button>
          <button
            type="button"
            disabled={busy || !csvText.trim() || !result || result.valid_count === 0}
            onClick={() => runImport(false)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-primaryForeground text-sm font-semibold touch-target disabled:opacity-50"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>Konfirmasi Import ({result?.valid_count ?? 0} baris)</span>
          </button>
        </div>
      </div>

      {result && (
        <div className="rounded-xl border border-cardBorder bg-card p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap gap-3 tabular-nums">
              <span>Total: <strong>{result.total_rows}</strong></span>
              <span className="text-emerald-600">Valid: <strong>{result.valid_count}</strong></span>
              <span className="text-amber-600">Duplikat: <strong>{result.duplicate_count}</strong></span>
              <span className="text-red-600">Error: <strong>{result.error_count}</strong></span>
              {!result.dry_run && (
                <span className="font-bold text-primary">
                  Berhasil diimport: {result.imported_count}
                </span>
              )}
            </div>
            {result.error_csv && (
              <button
                type="button"
                onClick={downloadErrorCsv}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-cardBorder hover:bg-muted"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Baris Error</span>
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-cardBorder text-mutedForeground">
                  <th className="py-2 pr-2">#</th>
                  <th className="py-2 pr-2">Status</th>
                  <th className="py-2 pr-2">Tanggal</th>
                  <th className="py-2 pr-2">Jenis</th>
                  <th className="py-2 pr-2">Akun</th>
                  <th className="py-2 pr-2">Deskripsi</th>
                  <th className="py-2 text-right">Nominal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cardBorder">
                {result.preview.map((row) => (
                  <tr key={row.rowNumber}>
                    <td className="py-2 pr-2 tabular-nums">{row.rowNumber}</td>
                    <td className="py-2 pr-2">
                      {!row.valid ? (
                        <span className="inline-flex items-center gap-1 text-red-600">
                          <AlertCircle className="w-3 h-3" /> {row.error}
                        </span>
                      ) : row.duplicate ? (
                        <span className="text-amber-600 font-medium">Duplikat (skip)</span>
                      ) : (
                        <span className="text-emerald-600 font-medium">Siap</span>
                      )}
                    </td>
                    <td className="py-2 pr-2 tabular-nums">{row.normalized?.local_date || "-"}</td>
                    <td className="py-2 pr-2 capitalize">{row.normalized?.type || "-"}</td>
                    <td className="py-2 pr-2">{row.normalized?.account_name || "-"}</td>
                    <td className="py-2 pr-2">{row.normalized?.description || "-"}</td>
                    <td className="py-2 text-right tabular-nums font-medium">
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
