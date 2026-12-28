"use client";

import React, { useState } from "react";
import { AnimatePresence, m } from "motion/react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  FlaskConical,
  RotateCcw,
} from "lucide-react";
import { useApp } from "@/components/Providers";
import {
  DEMO_PRESETS,
  applyDemoTransaction,
  createInitialDemoState,
  formatDemoIdr,
  pickLang,
  validateDemoInput,
} from "@/lib/landing/demo-data";
import type {
  DemoState,
  DemoTransactionType,
  DemoValidationErrorCode,
} from "@/lib/landing/demo-types";
import { SectionContainer } from "@/components/landing/shared/SectionContainer";
import { SectionHeading } from "@/components/landing/shared/SectionHeading";
import { MotionReveal } from "@/components/landing/shared/MotionReveal";
import { AnimatedNumber } from "@/components/landing/shared/AnimatedNumber";

const ERROR_MESSAGES: Record<DemoValidationErrorCode, { id: string; en: string }> = {
  empty_description: {
    id: "Masukkan deskripsi transaksi terlebih dahulu.",
    en: "Please enter a transaction description first.",
  },
  invalid_amount: {
    id: "Nominal harus berupa angka yang valid.",
    en: "Amount must be a valid number.",
  },
  non_positive_amount: {
    id: "Nominal harus lebih besar dari Rp0.",
    en: "Amount must be greater than Rp0.",
  },
  amount_too_large: {
    id: "Nominal melebihi batas simulasi.",
    en: "Amount exceeds the simulation limit.",
  },
};

export function InteractiveTransactionDemo() {
  const { language } = useApp();
  const [demoState, setDemoState] = useState<DemoState>(() => createInitialDemoState());
  const [txType, setTxType] = useState<DemoTransactionType>("expense");
  const [description, setDescription] = useState(() =>
    pickLang("id", DEMO_PRESETS.expense.description)
  );
  const [amountInput, setAmountInput] = useState(() =>
    String(DEMO_PRESETS.expense.amountMinor)
  );
  const [errorCode, setErrorCode] = useState<DemoValidationErrorCode | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [seq, setSeq] = useState(1);

  const selectType = (next: DemoTransactionType) => {
    setTxType(next);
    setDescription(pickLang(language, DEMO_PRESETS[next].description));
    setAmountInput(String(DEMO_PRESETS[next].amountMinor));
    setErrorCode(null);
    setSuccessMsg(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSuccessMsg(null);

    const validated = validateDemoInput(amountInput, description);
    if (!validated.ok) {
      setErrorCode(validated.code);
      return;
    }

    setErrorCode(null);
    const createdLabel = pickLang(language, { id: "Baru saja", en: "Just now" });
    setDemoState((prev) =>
      applyDemoTransaction(prev, {
        id: `demo-tx-${seq}`,
        type: txType,
        description: validated.description,
        amountMinor: validated.amountMinor,
        createdAtLabel: createdLabel,
      })
    );
    setSeq((n) => n + 1);
    setSuccessMsg(
      pickLang(language, {
        id: `${txType === "income" ? "Pemasukan" : "Pengeluaran"} ${formatDemoIdr(validated.amountMinor)} ditambahkan ke simulasi.`,
        en: `${txType === "income" ? "Income" : "Expense"} of ${formatDemoIdr(validated.amountMinor)} added to the simulation.`,
      })
    );
  };

  const handleReset = () => {
    setDemoState(createInitialDemoState());
    setTxType("expense");
    setDescription(pickLang(language, DEMO_PRESETS.expense.description));
    setAmountInput(String(DEMO_PRESETS.expense.amountMinor));
    setErrorCode(null);
    setSuccessMsg(null);
  };

  return (
    <SectionContainer id="demo" labelledBy="demo-heading">
      <MotionReveal>
        <SectionHeading
          id="demo-heading"
          eyebrow={pickLang(language, { id: "Coba Langsung", en: "Try It Live" })}
          title={pickLang(language, {
            id: "Rasakan kemudahannya.",
            en: "Experience how effortless it feels.",
          })}
          description={pickLang(language, {
            id: "Coba catat transaksi dan lihat bagaimana DuitPlus membantu mengelola keuanganmu.",
            en: "Try recording a transaction and see how DuitPlus keeps your finances clear.",
          })}
        />
      </MotionReveal>

      <MotionReveal delay={0.08} className="mt-10 sm:mt-12">
        <div className="mb-4 flex flex-wrap items-center justify-center gap-2 text-xs text-secondary">
          <span className="inline-flex items-center gap-1.5 rounded-full border landing-border-hairline landing-surface-soft px-3 py-1 font-medium text-foreground">
            <FlaskConical size={13} aria-hidden="true" />
            <span>
              {pickLang(language, {
                id: "Simulasi — tidak tersimpan ke akun atau database.",
                en: "Simulation — not saved to any account or database.",
              })}
            </span>
          </span>
          <span className="rounded-full border landing-border-hairline bg-card px-2.5 py-1 font-medium">
            IDR · {demoState.accountName}
          </span>
        </div>

        <div className="grid gap-5 lg:grid-cols-[1.05fr_0.95fr]">
          {/* Live balance & simulated history */}
          <div className="panel flex min-w-0 flex-col justify-between gap-5 p-5 sm:p-7">
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-secondary">
                    {pickLang(language, {
                      id: "Total Saldo Simulasi",
                      en: "Simulated Total Balance",
                    })}
                  </p>
                  <p
                    data-testid="demo-balance"
                    className="amount mt-1 text-3xl font-bold tracking-tight text-foreground sm:text-4xl"
                  >
                    <AnimatedNumber value={demoState.balanceMinor} />
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleReset}
                  className="quiet min-h-9 shrink-0 gap-1.5 px-3 py-1.5 text-xs font-medium"
                >
                  <RotateCcw size={13} aria-hidden="true" />
                  <span>{pickLang(language, { id: "Reset Demo", en: "Reset Demo" })}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl border landing-border-hairline landing-surface-soft p-3.5">
                  <p className="flex items-center gap-1.5 text-xs text-secondary">
                    <ArrowDownLeft size={14} className="text-income" aria-hidden="true" />
                    <span>{pickLang(language, { id: "Pemasukan", en: "Income" })}</span>
                  </p>
                  <p
                    data-testid="demo-income"
                    className="amount mt-1 text-base font-semibold text-income sm:text-lg"
                  >
                    <AnimatedNumber value={demoState.incomeMinor} />
                  </p>
                </div>
                <div className="rounded-2xl border landing-border-hairline landing-surface-soft p-3.5">
                  <p className="flex items-center gap-1.5 text-xs text-secondary">
                    <ArrowUpRight size={14} className="text-expense" aria-hidden="true" />
                    <span>{pickLang(language, { id: "Pengeluaran", en: "Expense" })}</span>
                  </p>
                  <p
                    data-testid="demo-expense"
                    className="amount mt-1 text-base font-semibold text-expense sm:text-lg"
                  >
                    <AnimatedNumber value={demoState.expenseMinor} />
                  </p>
                </div>
              </div>
            </div>

            <div className="border-t landing-border-hairline pt-4">
              <div className="mb-3 flex items-center justify-between text-xs text-secondary">
                <span className="font-semibold text-foreground">
                  {pickLang(language, {
                    id: "Riwayat Simulasi",
                    en: "Simulated History",
                  })}
                </span>
                <span>
                  {demoState.transactions.length}{" "}
                  {pickLang(language, { id: "transaksi", en: "transactions" })}
                </span>
              </div>

              {demoState.transactions.length === 0 ? (
                <p
                  data-testid="demo-empty"
                  className="rounded-2xl border border-dashed landing-border-hairline py-7 text-center text-sm text-secondary"
                >
                  {pickLang(language, {
                    id: "Belum ada transaksi simulasi. Coba tambahkan di samping.",
                    en: "No simulated transactions yet. Try adding one.",
                  })}
                </p>
              ) : (
                <ul
                  data-testid="demo-history"
                  className="max-h-[240px] divide-y overflow-y-auto pr-1"
                >
                  <AnimatePresence initial={false}>
                    {demoState.transactions.map((tx) => (
                      <m.li
                        key={tx.id}
                        initial={{ opacity: 0, y: -10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                        className="flex items-center justify-between gap-3 py-3 first:pt-1"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className={`grid size-9 shrink-0 place-items-center rounded-full bg-muted ${
                              tx.type === "income" ? "text-income" : "text-expense"
                            }`}
                          >
                            {tx.type === "income" ? (
                              <ArrowDownLeft size={16} aria-hidden="true" />
                            ) : (
                              <ArrowUpRight size={16} aria-hidden="true" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-foreground">
                              {tx.description}
                            </p>
                            <p className="truncate text-xs text-secondary">
                              {tx.accountName} · {tx.createdAtLabel}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`amount shrink-0 text-sm font-semibold ${
                            tx.type === "income" ? "text-income" : "text-expense"
                          }`}
                        >
                          {tx.type === "income"
                            ? formatDemoIdr(tx.amountMinor, { signed: true })
                            : formatDemoIdr(-tx.amountMinor, { signed: true })}
                        </span>
                      </m.li>
                    ))}
                  </AnimatePresence>
                </ul>
              )}
            </div>
          </div>

          {/* Interactive form */}
          <form
            onSubmit={handleSubmit}
            noValidate
            className="panel flex min-w-0 flex-col justify-between gap-5 p-5 sm:p-7"
          >
            <div className="space-y-4">
              <div
                role="group"
                aria-label={pickLang(language, {
                  id: "Jenis transaksi simulasi",
                  en: "Simulated transaction type",
                })}
                className="relative grid grid-cols-2 rounded-full bg-muted p-1"
              >
                {(["expense", "income"] as const).map((optionType) => {
                  const active = txType === optionType;
                  return (
                    <button
                      key={optionType}
                      type="button"
                      aria-pressed={active}
                      onClick={() => selectType(optionType)}
                      className={`relative z-10 min-h-10 rounded-full text-sm font-medium transition-colors ${
                        active ? "text-foreground" : "text-secondary hover:text-foreground"
                      }`}
                    >
                      {active && (
                        <m.span
                          layoutId="demo-type-pill"
                          transition={{ type: "spring", stiffness: 420, damping: 32 }}
                          className="absolute inset-0 -z-10 rounded-full bg-card shadow-sm"
                        />
                      )}
                      {pickLang(language, {
                        id: optionType === "expense" ? "Pengeluaran" : "Pemasukan",
                        en: optionType === "expense" ? "Expense" : "Income",
                      })}
                    </button>
                  );
                })}
              </div>

              <label className="field" htmlFor="demo-description">
                <span>
                  {pickLang(language, { id: "Deskripsi", en: "Description" })}
                </span>
                <input
                  id="demo-description"
                  type="text"
                  value={description}
                  onChange={(e) => {
                    setDescription(e.target.value);
                    setErrorCode(null);
                  }}
                  placeholder={pickLang(language, DEMO_PRESETS[txType].description)}
                  className="control"
                />
              </label>

              <label className="field" htmlFor="demo-amount">
                <span>
                  {pickLang(language, {
                    id: "Nominal (IDR)",
                    en: "Amount (IDR)",
                  })}
                </span>
                <input
                  id="demo-amount"
                  type="text"
                  inputMode="numeric"
                  value={amountInput}
                  onChange={(e) => {
                    setAmountInput(e.target.value);
                    setErrorCode(null);
                  }}
                  aria-invalid={
                    errorCode === "invalid_amount" ||
                    errorCode === "non_positive_amount" ||
                    errorCode === "amount_too_large"
                      ? true
                      : undefined
                  }
                  placeholder={String(DEMO_PRESETS[txType].amountMinor)}
                  className="control tabular-nums"
                />
              </label>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => selectType("expense")}
                  className="rounded-full border landing-border-hairline landing-surface-soft px-3 py-1.5 text-xs font-medium text-secondary hover:bg-muted hover:text-foreground"
                >
                  {pickLang(language, DEMO_PRESETS.expense.description)} · Rp28.000
                </button>
                <button
                  type="button"
                  onClick={() => selectType("income")}
                  className="rounded-full border landing-border-hairline landing-surface-soft px-3 py-1.5 text-xs font-medium text-secondary hover:bg-muted hover:text-foreground"
                >
                  {pickLang(language, DEMO_PRESETS.income.description)} · Rp5.000.000
                </button>
              </div>

              {errorCode && (
                <p
                  role="alert"
                  className="landing-alert-error rounded-2xl px-3.5 py-2.5 text-xs font-medium text-expense"
                >
                  {pickLang(language, ERROR_MESSAGES[errorCode])}
                </p>
              )}

              {successMsg && !errorCode && (
                <p
                  role="status"
                  className="flex items-center gap-2 rounded-2xl border landing-border-hairline landing-surface-soft px-3.5 py-2.5 text-xs font-medium text-foreground"
                >
                  <CheckCircle2 size={14} className="shrink-0 text-income" aria-hidden="true" />
                  <span>{successMsg}</span>
                </p>
              )}
            </div>

            <button type="submit" className="cta min-h-12 w-full text-sm font-medium sm:text-base">
              {pickLang(language, {
                id: txType === "expense" ? "Catat Pengeluaran" : "Catat Pemasukan",
                en: txType === "expense" ? "Add Expense" : "Add Income",
              })}
            </button>
          </form>
        </div>
      </MotionReveal>
    </SectionContainer>
  );
}
