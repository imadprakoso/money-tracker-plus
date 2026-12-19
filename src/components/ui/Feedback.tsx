"use client";

import React, { type ReactNode } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Inbox,
  LoaderCircle,
  WifiOff,
} from "lucide-react";
import { useApp } from "@/components/Providers";

export type FeedbackKind = "empty" | "error" | "success" | "offline" | "loading";

const ICONS = {
  empty: Inbox,
  error: AlertCircle,
  success: CheckCircle2,
  offline: WifiOff,
  loading: LoaderCircle,
};

export function FeedbackPanel({
  kind,
  title,
  description,
  action,
}: {
  kind: FeedbackKind;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  const { t } = useApp();
  const Icon = ICONS[kind];
  const semantic =
    kind === "error"
      ? "text-expense"
      : kind === "success"
        ? "text-income"
        : "text-secondary";

  return (
    <section
      className="panel flex min-w-0 flex-col items-center gap-3 px-5 py-12 text-center sm:px-7"
      aria-busy={kind === "loading"}
      role={kind === "error" ? "alert" : "status"}
    >
      <span
        className={`grid size-12 place-items-center rounded-full bg-muted ${semantic}`}
      >
        <Icon
          size={24}
          aria-hidden="true"
          className={kind === "loading" ? "motion-safe:animate-spin" : ""}
        />
      </span>
      <h2 className="text-lg font-medium">{t(title)}</h2>
      {description && (
        <p className="max-w-sm text-sm leading-6 text-secondary">
          {t(description)}
        </p>
      )}
      {action && (
        <div className="mt-2 flex flex-wrap justify-center gap-2">{action}</div>
      )}
    </section>
  );
}

export function InlineFeedback({
  kind,
  children,
}: {
  kind: "error" | "success";
  children: ReactNode;
}) {
  const Icon = kind === "error" ? AlertCircle : CheckCircle2;
  return (
    <p
      role={kind === "error" ? "alert" : "status"}
      className={`flex min-w-0 items-start gap-2 text-sm leading-5 ${
        kind === "error" ? "text-expense" : "text-income"
      }`}
    >
      <Icon className="mt-0.5 shrink-0" size={16} aria-hidden="true" />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}

export function LoadingLabel({ children }: { children?: ReactNode }) {
  const { t } = useApp();
  return (
    <span role="status" className="inline-flex items-center gap-2">
      <LoaderCircle
        size={18}
        className="motion-safe:animate-spin"
        aria-hidden="true"
      />
      <span>{children ?? t("Memuat…")}</span>
    </span>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <FeedbackPanel
      kind="empty"
      title={title}
      description={description}
      action={action}
    />
  );
}
