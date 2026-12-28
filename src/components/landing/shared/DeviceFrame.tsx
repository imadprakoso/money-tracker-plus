import React from "react";

export function DesktopFrame({
  url = "duitplus.my.id",
  children,
  className = "",
}: {
  url?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`overflow-hidden rounded-[26px] border bg-card ${className}`}
      style={{
        borderColor: "color-mix(in srgb, var(--card-border) 72%, transparent)",
        boxShadow:
          "0 28px 80px -24px rgba(0, 0, 0, 0.16), 0 4px 20px -6px rgba(0, 0, 0, 0.08)",
      }}
    >
      <div
        className="flex h-10 items-center justify-between border-b landing-surface-soft px-4"
        style={{
          borderColor: "color-mix(in srgb, var(--card-border) 55%, transparent)",
        }}
      >
        <div className="flex items-center gap-1.5" aria-hidden="true">
          <span className="size-2.5 rounded-full bg-[var(--card-border)]" />
          <span className="size-2.5 rounded-full bg-[var(--card-border)]" />
          <span className="size-2.5 rounded-full bg-[var(--card-border)]" />
        </div>
        <div className="rounded-full border landing-border-hairline bg-card px-3 py-0.5 text-[11px] font-medium text-secondary">
          {url}
        </div>
        <span className="w-10" aria-hidden="true" />
      </div>
      <div className="bg-background">{children}</div>
    </div>
  );
}

export function TabletFrame({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`overflow-hidden rounded-[28px] border-[5px] bg-card ${className}`}
      style={{
        borderColor: "color-mix(in srgb, var(--foreground) 14%, var(--card-border))",
        boxShadow: "0 20px 52px -20px rgba(0, 0, 0, 0.16)",
      }}
    >
      <div className="flex h-4 items-center justify-center landing-surface-soft">
        <span className="size-1 rounded-full bg-secondary" aria-hidden="true" />
      </div>
      <div className="bg-background">{children}</div>
    </div>
  );
}

export function PhoneFrame({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`mx-auto w-full max-w-[304px] overflow-hidden rounded-[42px] border-[6px] bg-card ${className}`}
      style={{
        borderColor: "color-mix(in srgb, var(--foreground) 16%, var(--card-border))",
        boxShadow:
          "0 30px 70px -22px rgba(0, 0, 0, 0.22), 0 6px 18px -6px rgba(0, 0, 0, 0.1)",
      }}
    >
      <div className="flex h-7 items-center justify-center bg-background pt-1.5">
        <span
          className="h-4 w-20 rounded-full bg-foreground"
          aria-hidden="true"
        />
      </div>
      <div className="bg-background">{children}</div>
      <div className="flex h-5 items-center justify-center bg-background">
        <span
          className="h-1 w-24 rounded-full bg-foreground"
          aria-hidden="true"
        />
      </div>
    </div>
  );
}
