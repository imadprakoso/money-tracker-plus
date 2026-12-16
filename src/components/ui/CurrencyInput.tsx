import React from "react";
import { formatMoney, parseIdrAmount } from "@/domain/money";

interface CurrencyInputProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  hint?: string;
  error?: string | null;
  disabled?: boolean;
  large?: boolean;
  allowZero?: boolean;
}

export function CurrencyInput({
  id,
  label,
  value,
  onChange,
  placeholder = "Contoh: 45000 atau 45 ribu",
  hint,
  error,
  disabled = false,
  large = false,
  allowZero = false,
}: CurrencyInputProps) {
  const trimmed = value.trim();
  const parsed =
    allowZero && (trimmed === "0" || trimmed === "")
      ? 0
      : trimmed
        ? parseIdrAmount(trimmed)
        : null;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="block text-xs font-medium text-mutedForeground">
          {label}
        </label>
        {parsed !== null && trimmed !== "" && (
          <span className="text-xs font-semibold text-foreground tabular-nums">
            = {formatMoney(parsed)}
          </span>
        )}
      </div>
      <div className="relative flex items-center">
        <span
          aria-hidden="true"
          className={`absolute left-4 font-semibold text-mutedForeground select-none ${
            large ? "text-lg" : "text-sm"
          }`}
        >
          Rp
        </span>
        <input
          id={id}
          type="text"
          inputMode="decimal"
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          aria-invalid={Boolean(error)}
          className={`w-full pr-4 rounded-2xl border bg-card tabular-nums touch-target ${
            error ? "border-red-500" : "border-cardBorder"
          } ${
            large
              ? "pl-12 py-3.5 text-xl sm:text-2xl font-bold"
              : "pl-11 py-2.5 text-sm font-semibold"
          }`}
        />
      </div>
      {error ? (
        <p role="alert" className="text-xs text-expense">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[11px] text-mutedForeground">{hint}</p>
      ) : null}
    </div>
  );
}
