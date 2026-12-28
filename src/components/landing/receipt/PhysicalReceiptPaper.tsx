"use client";

import React from "react";
import { m } from "motion/react";
import { Check } from "lucide-react";
import { useApp } from "@/components/Providers";
import { formatDemoIdr, pickLang } from "@/lib/landing/demo-data";
import {
  RECEIPT_SCAN_CONTENT,
  type ReceiptScanStage,
} from "@/components/landing/receipt/receipt-storyboard";

interface PhysicalReceiptPaperProps {
  stage: ReceiptScanStage;
  extractStep: number;
  stageElapsedMs: number;
  prefersReduced: boolean;
}

function SerratedEdge({ flip = false }: { flip?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 280 10"
      preserveAspectRatio="none"
      className={`block h-[9px] w-full ${flip ? "rotate-180" : ""}`}
      style={{ color: "#f9f8f3" }}
    >
      <path
        fill="currentColor"
        d="M0,10 L0,6 L7,0 L14,6 L21,0 L28,6 L35,0 L42,6 L49,0 L56,6 L63,0 L70,6 L77,0 L84,6 L91,0 L98,6 L105,0 L112,6 L119,0 L126,6 L133,0 L140,6 L147,0 L154,6 L161,0 L168,6 L175,0 L182,6 L189,0 L196,6 L203,0 L210,6 L217,0 L224,6 L231,0 L238,6 L245,0 L252,6 L259,0 L266,6 L273,0 L280,6 L280,10 Z"
      />
    </svg>
  );
}

function ScannerCorners({ visible }: { visible: boolean }) {
  if (!visible) return null;
  const cornerStyle: React.CSSProperties = {
    borderColor: "var(--primary)",
  };
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute -inset-2 z-20"
    >
      <span
        className="absolute left-0 top-0 size-5 rounded-tl-lg border-l-2 border-t-2"
        style={cornerStyle}
      />
      <span
        className="absolute right-0 top-0 size-5 rounded-tr-lg border-r-2 border-t-2"
        style={cornerStyle}
      />
      <span
        className="absolute bottom-0 left-0 size-5 rounded-bl-lg border-b-2 border-l-2"
        style={cornerStyle}
      />
      <span
        className="absolute bottom-0 right-0 size-5 rounded-br-lg border-b-2 border-r-2"
        style={cornerStyle}
      />
    </div>
  );
}

function FieldHighlightTag({
  label,
  active,
  detected,
}: {
  label: string;
  active: boolean;
  detected: boolean;
}) {
  if (!active && !detected) return null;
  return (
    <span
      className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-sans text-[9px] font-semibold tracking-wide"
      style={{
        backgroundColor: active ? "#18181b" : "rgba(24, 24, 27, 0.08)",
        color: active ? "#fafaf6" : "#3f3f46",
      }}
    >
      {detected && !active && <Check size={8} aria-hidden="true" />}
      <span>{label}</span>
    </span>
  );
}

export function PhysicalReceiptPaper({
  stage,
  extractStep,
  stageElapsedMs,
  prefersReduced,
}: PhysicalReceiptPaperProps) {
  const { language } = useApp();

  const isScanning = stage === "scanning";
  const showCorners = stage === "scanning" || stage === "extracting";
  const showHighlights = stage === "extracting" || stage === "account_confirm" || stage === "draft_ready";

  const scanProgress = isScanning
    ? Math.min(1, Math.max(0, stageElapsedMs / 1600))
    : 0;

  const fieldState = (stepNum: number) => ({
    active: stage === "extracting" && extractStep === stepNum,
    detected:
      (stage === "extracting" && extractStep > stepNum) ||
      stage === "account_confirm" ||
      stage === "draft_ready",
  });

  const merchantField = fieldState(1);
  const item1Field = fieldState(2);
  const item2Field = fieldState(3);
  const totalField = fieldState(4);
  const categoryField = fieldState(5);

  const rowHighlightStyle = (s: { active: boolean; detected: boolean }): React.CSSProperties =>
    s.active
      ? {
          backgroundColor: "rgba(24, 24, 27, 0.075)",
          boxShadow: "inset 0 0 0 1.5px rgba(24, 24, 27, 0.55)",
        }
      : s.detected && showHighlights
        ? {
            backgroundColor: "rgba(24, 24, 27, 0.03)",
          }
        : {};

  return (
    <div
      data-testid="physical-receipt"
      aria-label={pickLang(language, {
        id: "Struk belanja fiktif Coffee House",
        en: "Fictional Coffee House shopping receipt",
      })}
      className="relative mx-auto w-[272px] max-w-full shrink-0 select-none"
    >
      <ScannerCorners visible={showCorners} />

      {/* Natural ambient paper shadow grounded beneath physical receipt */}
      <div
        className="relative transition-transform duration-300"
        style={{
          filter: "drop-shadow(0 22px 34px rgba(0, 0, 0, 0.16)) drop-shadow(0 4px 10px rgba(0, 0, 0, 0.08))",
          transform: isScanning && !prefersReduced ? "scale(1.008)" : "scale(1)",
        }}
      >
        <SerratedEdge />

        {/* Always warm thermal paper — illuminated against graphite in dark mode */}
        <div
          className="relative overflow-hidden px-5 py-4 font-mono text-[11.5px]"
          style={{
            background:
              "linear-gradient(180deg, #faf9f4 0%, #f7f6f0 48%, #f3f1ea 100%)",
            color: "#18181b",
          }}
        >
          {/* Subtle paper fiber sheen */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "linear-gradient(112deg, rgba(255,255,255,0.42) 0%, transparent 38%, rgba(0,0,0,0.025) 100%)",
            }}
          />

          {/* Restrained thin silver-white scanning beam (NO neon green) */}
          {isScanning && !prefersReduced && (
            <m.div
              data-testid="receipt-scan-beam"
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 z-10"
              style={{
                top: `${Math.round(scanProgress * 92)}%`,
              }}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.18 }}
            >
              <div
                className="h-12 w-full"
                style={{
                  background:
                    "linear-gradient(180deg, rgba(255,255,255,0) 0%, rgba(212,212,216,0.34) 72%, rgba(255,255,255,0.9) 100%)",
                }}
              />
              <div
                className="h-[2px] w-full"
                style={{
                  background:
                    "linear-gradient(90deg, rgba(82,82,91,0.18) 0%, rgba(24,24,27,0.82) 50%, rgba(82,82,91,0.18) 100%)",
                  boxShadow: "0 1px 10px rgba(255,255,255,0.95)",
                }}
              />
            </m.div>
          )}

          {/* Merchant header (extract step 1) */}
          <div
            data-testid="receipt-field-merchant"
            data-detected={merchantField.active || merchantField.detected}
            className="relative rounded-lg px-2 py-2 text-center transition-all duration-200"
            style={rowHighlightStyle(merchantField)}
          >
            <div className="mb-1 flex min-h-[16px] justify-center">
              <FieldHighlightTag
                label="Merchant"
                active={merchantField.active}
                detected={merchantField.detected}
              />
            </div>
            <p className="text-[15px] font-bold tracking-[0.14em]" style={{ color: "#18181b" }}>
              {RECEIPT_SCAN_CONTENT.merchantUpper}
            </p>
            <p className="mt-1 text-[10px]" style={{ color: "#52525b" }}>
              {pickLang(language, RECEIPT_SCAN_CONTENT.date)}
            </p>
            <p className="mt-0.5 text-[9.5px]" style={{ color: "#71717a" }}>
              {RECEIPT_SCAN_CONTENT.receiptNo} · {pickLang(language, { id: "DEMO", en: "DEMO" })}
            </p>
          </div>

          {/* Dashed divider */}
          <div
            className="my-2.5 border-t border-dashed"
            style={{ borderColor: "#c8c5bc" }}
          />

          {/* Items (extract steps 2 & 3) */}
          <div className="space-y-1">
            {RECEIPT_SCAN_CONTENT.items.map((item, idx) => {
              const f = idx === 0 ? item1Field : item2Field;
              return (
                <div
                  key={item.name}
                  data-testid={`receipt-field-item-${idx + 1}`}
                  data-detected={f.active || f.detected}
                  className="rounded-lg px-2 py-1.5 transition-all duration-200"
                  style={rowHighlightStyle(f)}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium" style={{ color: "#27272a" }}>
                      1x {item.name}
                    </span>
                    <span className="shrink-0 tabular-nums font-medium" style={{ color: "#18181b" }}>
                      {formatDemoIdr(item.amountMinor)}
                    </span>
                  </div>
                  {(f.active || f.detected) && (
                    <div className="mt-1 flex justify-end">
                      <FieldHighlightTag
                        label={`Item ${idx + 1}`}
                        active={f.active}
                        detected={f.detected}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Dashed divider */}
          <div
            className="my-2.5 border-t border-dashed"
            style={{ borderColor: "#c8c5bc" }}
          />

          {/* Total (extract step 4) */}
          <div
            data-testid="receipt-field-total"
            data-detected={totalField.active || totalField.detected}
            className="rounded-lg px-2 py-2 transition-all duration-200"
            style={rowHighlightStyle(totalField)}
          >
            <div className="flex items-center justify-between gap-2 text-[13px] font-bold">
              <span style={{ color: "#18181b" }}>TOTAL</span>
              <span className="tabular-nums" style={{ color: "#18181b" }}>
                {RECEIPT_SCAN_CONTENT.totalFormatted}
              </span>
            </div>
            {(totalField.active || totalField.detected) && (
              <div className="mt-1 flex justify-end">
                <FieldHighlightTag
                  label="Total"
                  active={totalField.active}
                  detected={totalField.detected}
                />
              </div>
            )}
          </div>

          {/* Subtle receipt footer / category hint (extract step 5) */}
          <div
            data-testid="receipt-field-category"
            data-detected={categoryField.active || categoryField.detected}
            className="mt-2 rounded-lg px-2 py-2 text-center transition-all duration-200"
            style={rowHighlightStyle(categoryField)}
          >
            <p className="text-[9.5px] tracking-wider uppercase" style={{ color: "#71717a" }}>
              {pickLang(language, {
                id: "Terima kasih telah berkunjung",
                en: "Thank you for visiting",
              })}
            </p>
            {(categoryField.active || categoryField.detected) && (
              <div className="mt-1.5 flex justify-center">
                <FieldHighlightTag
                  label={pickLang(language, RECEIPT_SCAN_CONTENT.suggestedCategory)}
                  active={categoryField.active}
                  detected={categoryField.detected}
                />
              </div>
            )}
          </div>

          {/* Crisp thermal barcode graphic */}
          <div
            aria-hidden="true"
            className="mx-auto mt-3 flex h-7 w-36 items-stretch justify-between"
            style={{ opacity: 0.72 }}
          >
            {[2, 1, 3, 1, 2, 1, 1, 3, 2, 1, 2, 3, 1, 2, 1, 2, 1, 3, 1, 2, 1, 2].map(
              (w, i) => (
                <span
                  key={i}
                  className="h-full"
                  style={{
                    width: `${w}px`,
                    backgroundColor: i % 2 === 0 ? "#18181b" : "transparent",
                  }}
                />
              )
            )}
          </div>
        </div>

        <SerratedEdge flip />
      </div>
    </div>
  );
}
