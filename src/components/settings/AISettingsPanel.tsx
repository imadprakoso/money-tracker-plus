"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Blocks, ChevronRight, Lock } from "lucide-react";
import { useApp } from "@/components/Providers";
import { Modal } from "@/components/ui/Modal";

export function AISettingsPanel() {
  const { session, t } = useApp();
  const [open, setOpen] = useState(false);

  const aiAvailable = Boolean(session?.ai_available);
  const provider = session?.ai_provider ?? "disabled";
  const statusLabel = aiAvailable
    ? `Aktif (${provider})`
    : t("AI belum diaktifkan");

  return (
    <div className="space-y-3 py-5">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex min-h-12 w-full items-center gap-3 text-left"
      >
        <Blocks size={20} className="shrink-0 text-secondary" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block font-medium">DeepSeek / AI Assist</span>
          <span className="block text-sm text-secondary">{statusLabel}</span>
        </span>
        <ChevronRight size={18} className="shrink-0 text-secondary" aria-hidden="true" />
      </button>

      <p className="text-sm leading-5 text-secondary">
        {aiAvailable
          ? "Penyedia AI dikonfigurasi di server. Setiap hasil parsing selalu menjadi draft yang wajib ditinjau sebelum diposting."
          : t("AI belum diaktifkan") +
            ". Input manual, laporan, dan buku kas tetap berjalan normal."}
      </p>

      {open && (
        <Modal title="DeepSeek / AI Assist" close={() => setOpen(false)}>
          <div className="space-y-4">
            <div className="space-y-1.5 rounded-2xl bg-muted p-4">
              <p className="text-sm font-medium">{statusLabel}</p>
              <p className="flex items-center gap-1.5 text-xs text-secondary">
                <Lock size={14} aria-hidden="true" />
                <span>
                  Kunci API dikelola secara eksklusif di server (secret environment), tidak pernah disimpan di browser.
                </span>
              </p>
            </div>

            <div className="space-y-2 text-sm leading-6 text-secondary">
              <p>
                {t(
                  "OCR atau vision mengekstrak teks dari gambar struk. AI menyusun teks menjadi transaksi. Anda tetap harus meninjau hasilnya sebelum menyimpan."
                )}
              </p>
              {!aiAvailable && (
                <p>
                  Status saat ini: <strong>{t("Belum dikonfigurasi")}</strong>. Untuk mengaktifkan, atur penyedia AI dan secret key di konfigurasi server deployment.
                </p>
              )}
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              {aiAvailable && (
                <Link
                  href="/add?tab=nlp"
                  onClick={() => setOpen(false)}
                  className="quiet"
                >
                  {t("Tinjau hasil AI")}
                </Link>
              )}
              <button
                type="button"
                className="cta"
                onClick={() => setOpen(false)}
              >
                {t("Tutup")}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
