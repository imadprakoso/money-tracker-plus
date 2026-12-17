"use client";

import React, { useState } from "react";
import { useApp } from "@/components/Providers";
import type { CurrencyBook } from "@/components/i18n/translations";
import { Modal } from "@/components/ui/Modal";
import { InlineFeedback } from "@/components/ui/Feedback";

export function RegionalPreferences({
  hasActiveBookData,
}: {
  hasActiveBookData: boolean;
}) {
  const { currency, setCurrencyBook, language, setLanguage, t } = useApp();
  const [pendingCurrency, setPendingCurrency] = useState<CurrencyBook | null>(
    null
  );
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function applyCurrency(next: CurrencyBook) {
    setSwitching(true);
    setError(null);
    setNotice(null);
    const ok = await setCurrencyBook(next);
    setSwitching(false);
    setPendingCurrency(null);
    if (!ok) {
      setError("Gagal mengubah buku mata uang.");
      return;
    }
    setNotice(`Buku aktif beralih ke ${next}.`);
  }

  function handleCurrencyClick(next: CurrencyBook) {
    if (next === currency) return;
    if (!hasActiveBookData) {
      void applyCurrency(next);
      return;
    }
    setPendingCurrency(next);
  }

  return (
    <section aria-labelledby="regional-heading" className="space-y-3">
      <h2 id="regional-heading" className="px-1 text-lg font-medium">
        {t("Preferensi Regional")}
      </h2>

      <div className="panel divide-y px-5 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3 py-4">
          <span>{t("Mata Uang")}</span>
          <div className="segment w-full sm:w-60" role="group" aria-label={t("Mata Uang")}>
            {(["IDR", "USD"] as const).map((c) => (
              <button
                key={c}
                type="button"
                className="option"
                aria-pressed={currency === c}
                disabled={switching}
                onClick={() => handleCurrencyClick(c)}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 py-4">
          <span>{t("Bahasa")}</span>
          <div className="segment w-full sm:w-60" role="group" aria-label={t("Bahasa")}>
            {(["id", "en"] as const).map((langCode) => (
              <button
                key={langCode}
                type="button"
                lang={langCode}
                className="option"
                aria-pressed={language === langCode}
                onClick={() => setLanguage(langCode)}
              >
                {langCode === "id" ? "Indonesia" : "English"}
              </button>
            ))}
          </div>
        </div>
      </div>

      <p className="px-1 text-xs text-secondary" role="status">
        {currency} · Asia/Jakarta (WIB) · {t("Tanpa konversi kurs")}
      </p>

      {error && <InlineFeedback kind="error">{error}</InlineFeedback>}
      {notice && <InlineFeedback kind="success">{notice}</InlineFeedback>}

      {pendingCurrency && (
        <Modal
          title={t("Buka buku lain?")}
          close={() => !switching && setPendingCurrency(null)}
        >
          <div className="space-y-4">
            <p className="font-medium">
              {currency} → {pendingCurrency}
            </p>
            <p className="text-sm leading-6 text-secondary">
              {t(
                "Buku ini sudah berisi data. Riwayat dan nominal lama tetap utuh. Anda akan beralih ke buku mata uang terpisah tanpa konversi kurs. Anda bisa kembali kapan saja."
              )}
            </p>
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                type="button"
                className="quiet"
                disabled={switching}
                onClick={() => setPendingCurrency(null)}
              >
                {t("Batal")}
              </button>
              <button
                type="button"
                className="cta"
                disabled={switching}
                onClick={() => applyCurrency(pendingCurrency)}
              >
                {t("Buka buku")} {pendingCurrency}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}
