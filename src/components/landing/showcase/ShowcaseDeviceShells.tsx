import React from "react";
import { Lock } from "lucide-react";

/**
 * Subtle concentric wave motif echoing DuitPlus's authenticated WalletCard.
 */
export function WalletWaveMotif({
  tone,
  className = "w-[116px]",
}: {
  tone: "azure" | "pine" | "iris" | "ochre";
  className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 140 110"
      className={`pointer-events-none absolute bottom-0 right-0 ${className}`}
      fill="none"
      style={{ color: `var(--${tone})` }}
    >
      {Array.from({ length: 12 }, (_, i) => (
        <ellipse
          key={i}
          cx={156 - i * 1.4}
          cy={138 - i * 2.1}
          rx={38 + i * 7.2}
          ry={36 + i * 3.1}
          opacity="0.14"
          stroke="currentColor"
          strokeWidth="1.2"
          transform="rotate(-32 145 115)"
        />
      ))}
    </svg>
  );
}

/**
 * Original unbranded metallic desktop browser shell for DuitPlus previews.
 */
export function ShowcaseDesktopShell({
  url = "duitplus.my.id",
  badgeLabel,
  children,
  className = "",
}: {
  url?: string;
  badgeLabel?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`w-full min-w-0 rounded-[26px] p-[1.5px] ${className}`}
      style={{
        background:
          "linear-gradient(155deg, color-mix(in srgb, var(--foreground) 22%, var(--card-border)) 0%, var(--card-border) 38%, color-mix(in srgb, var(--foreground) 14%, var(--card-border)) 100%)",
        boxShadow:
          "0 36px 90px -28px rgba(0, 0, 0, 0.22), 0 12px 28px -12px rgba(0, 0, 0, 0.12), inset 0 1px 0 color-mix(in srgb, var(--background) 60%, transparent)",
      }}
    >
      <div className="overflow-hidden rounded-[24.5px] bg-background">
        <div
          className="flex h-10 items-center justify-between gap-2 border-b px-4"
          style={{
            background:
              "linear-gradient(180deg, color-mix(in srgb, var(--muted) 72%, var(--background)) 0%, var(--card) 100%)",
            borderColor: "color-mix(in srgb, var(--card-border) 62%, transparent)",
          }}
        >
          <div className="flex shrink-0 items-center gap-1.5" aria-hidden="true">
            <span
              className="size-2.5 rounded-full"
              style={{ backgroundColor: "color-mix(in srgb, var(--foreground) 20%, transparent)" }}
            />
            <span
              className="size-2.5 rounded-full"
              style={{ backgroundColor: "color-mix(in srgb, var(--foreground) 15%, transparent)" }}
            />
            <span
              className="size-2.5 rounded-full"
              style={{ backgroundColor: "color-mix(in srgb, var(--foreground) 11%, transparent)" }}
            />
          </div>

          <div
            className="flex min-w-0 items-center gap-1.5 rounded-full border bg-card px-3 py-0.5 text-[11px] font-medium text-secondary"
            style={{
              borderColor: "color-mix(in srgb, var(--card-border) 72%, transparent)",
            }}
          >
            <Lock size={10} className="shrink-0 opacity-70" aria-hidden="true" />
            <span className="truncate">{url}</span>
          </div>

          {badgeLabel ? (
            <span className="hidden shrink-0 rounded-full border landing-border-hairline bg-card px-2.5 py-0.5 text-[10px] font-medium text-secondary sm:inline-flex">
              {badgeLabel}
            </span>
          ) : (
            <span className="w-10 shrink-0" aria-hidden="true" />
          )}
        </div>
        <div className="min-w-0 bg-background">{children}</div>
      </div>
    </div>
  );
}

/**
 * Original unbranded metallic tablet shell with fixed geometry constraints.
 */
export function ShowcaseTabletShell({
  widthClass = "w-[348px] max-w-full shrink-0",
  children,
  className = "",
}: {
  widthClass?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`relative min-w-0 rounded-[28px] p-[6px] ${widthClass} ${className}`}
      style={{
        background:
          "linear-gradient(155deg, color-mix(in srgb, var(--foreground) 24%, var(--card-border)) 0%, color-mix(in srgb, var(--foreground) 10%, var(--card-border)) 48%, color-mix(in srgb, var(--foreground) 20%, var(--card-border)) 100%)",
        boxShadow:
          "0 30px 70px -24px rgba(0, 0, 0, 0.28), 0 8px 22px -8px rgba(0, 0, 0, 0.14)",
      }}
    >
      <div className="overflow-hidden rounded-[22px] bg-background">
        <div
          className="flex h-4 items-center justify-center border-b bg-card"
          style={{
            borderColor: "color-mix(in srgb, var(--card-border) 40%, transparent)",
          }}
          aria-hidden="true"
        >
          <span
            className="size-1.5 rounded-full"
            style={{ backgroundColor: "color-mix(in srgb, var(--foreground) 24%, transparent)" }}
          />
        </div>
        <div className="min-w-0 bg-background">{children}</div>
      </div>
    </div>
  );
}

/**
 * Original unbranded brushed-metal smartphone shell with locked responsive geometry.
 * Always use explicit widthClass so internal copy can never expand the device.
 */
export function ShowcasePhoneShell({
  widthClass = "w-[288px] max-w-full shrink-0",
  compact = false,
  children,
  className = "",
}: {
  widthClass?: string;
  compact?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`relative min-w-0 shrink-0 ${widthClass} ${className}`}>
      {/* Subtle decorative hardware side buttons */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -left-[2px] top-[76px] h-7 w-[2px] rounded-l-sm"
        style={{ backgroundColor: "color-mix(in srgb, var(--foreground) 24%, var(--card-border))" }}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -left-[2px] top-[112px] h-10 w-[2px] rounded-l-sm"
        style={{ backgroundColor: "color-mix(in srgb, var(--foreground) 24%, var(--card-border))" }}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -right-[2px] top-[96px] h-12 w-[2px] rounded-r-sm"
        style={{ backgroundColor: "color-mix(in srgb, var(--foreground) 24%, var(--card-border))" }}
      />

      <div
        className={`w-full overflow-hidden p-[5px] ${
          compact ? "rounded-[34px]" : "rounded-[40px]"
        }`}
        style={{
          background:
            "linear-gradient(155deg, color-mix(in srgb, var(--foreground) 26%, var(--card-border)) 0%, color-mix(in srgb, var(--foreground) 12%, var(--card-border)) 46%, color-mix(in srgb, var(--foreground) 24%, var(--card-border)) 100%)",
          boxShadow:
            "0 34px 74px -24px rgba(0, 0, 0, 0.34), 0 10px 24px -10px rgba(0, 0, 0, 0.16)",
        }}
      >
        <div
          className={`flex w-full flex-col overflow-hidden bg-background ${
            compact ? "rounded-[29px]" : "rounded-[35px]"
          }`}
        >
          {/* Status bar & top notch */}
          <div
            className={`flex items-center justify-between bg-background px-4 ${
              compact ? "h-6 pt-1" : "h-8 pt-1.5"
            }`}
            aria-hidden="true"
          >
            <span className={`${compact ? "text-[8px]" : "text-[10px]"} font-semibold tabular-nums text-foreground`}>
              09.41
            </span>
            <span
              className={`rounded-full border border-white/10 bg-[#111113] ${
                compact ? "h-3 w-12" : "h-4 w-[68px]"
              }`}
            />
            <span className="flex items-center gap-1">
              <span className={`${compact ? "h-1.5 w-2.5" : "h-2 w-3.5"} rounded-[3px] border border-foreground opacity-65`} />
            </span>
          </div>

          <div className="min-w-0 flex-1 overflow-hidden bg-background">{children}</div>

          {/* Home indicator */}
          <div
            className={`flex items-center justify-center bg-background ${
              compact ? "h-3.5" : "h-5 py-1.5"
            }`}
            aria-hidden="true"
          >
            <span
              className={`h-[3.5px] rounded-full bg-foreground opacity-75 ${
                compact ? "w-16" : "w-24"
              }`}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
