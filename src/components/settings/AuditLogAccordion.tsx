"use client";

import React, { useId, useState } from "react";
import { ChevronDown, ClipboardList } from "lucide-react";
import type { AuditLog } from "@/domain/types";
import { useApp } from "@/components/Providers";
import { InlineFeedback } from "@/components/ui/Feedback";

export function AuditLogAccordion() {
  const { t } = useApp();
  const panelId = useId();

  // Always default collapsed on every fresh visit or page reload (never persisted).
  const [expanded, setExpanded] = useState(false);
  const [logs, setLogs] = useState<AuditLog[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadAuditLogs = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/audit-logs?limit=20", { cache: "no-store" });
      if (!res.ok) {
        throw new Error("audit_fetch_failed");
      }
      const json = (await res.json()) as { audit_logs?: AuditLog[] };
      setLogs(json.audit_logs ?? []);
    } catch {
      setErrorMsg(t("Gagal memuat jejak audit. Silakan coba lagi."));
    } finally {
      setLoading(false);
    }
  };

  const toggle = () => {
    const next = !expanded;
    setExpanded(next);
    if (next && logs === null && !loading) {
      void loadAuditLogs();
    }
  };

  return (
    <div className="py-5">
      <button
        type="button"
        data-testid="audit-log-toggle"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={toggle}
        className="flex min-h-11 w-full items-start justify-between gap-3 rounded-xl text-left focus-visible:outline-offset-4"
      >
        <div className="flex min-w-0 items-start gap-3">
          <ClipboardList
            size={20}
            className="mt-0.5 shrink-0 text-secondary"
            aria-hidden="true"
          />
          <div className="min-w-0">
            <h3 className="font-medium text-foreground">
              {t("Jejak Audit (Hanya Baca)")}
            </h3>
            <p className="mt-1 text-sm text-secondary">
              {t(
                "Catatan jejak audit immutable untuk pembuatan, edit, posting, void/reversal, arsip, dan pencabutan token."
              )}
            </p>
          </div>
        </div>
        <ChevronDown
          size={19}
          aria-hidden="true"
          className={`mt-1 shrink-0 text-secondary transition-transform duration-200 motion-reduce:transition-none ${
            expanded ? "rotate-180" : ""
          }`}
        />
      </button>

      {expanded && (
        <div
          id={panelId}
          data-testid="audit-log-panel"
          className="mt-4 border-t pt-3"
        >
          {errorMsg && (
            <div className="space-y-2 pb-2">
              <InlineFeedback kind="error">{errorMsg}</InlineFeedback>
              <button
                type="button"
                onClick={() => void loadAuditLogs()}
                className="quiet min-h-9 px-3 py-1 text-xs"
              >
                {t("Muat Ulang")}
              </button>
            </div>
          )}

          {loading ? (
            <p className="py-3 text-xs text-secondary">{t("Memuat data")}</p>
          ) : !errorMsg && (logs?.length ?? 0) === 0 ? (
            <p className="py-3 text-xs text-secondary">
              {t("Belum ada catatan audit.")}
            </p>
          ) : (
            <div className="divide-y text-xs">
              {(logs ?? []).map((l) => (
                <div
                  key={l.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="font-medium">
                      <span className="uppercase">{l.action}</span> ·{" "}
                      {l.entity_type}{" "}
                      <span className="text-secondary">
                        #{l.entity_id.slice(0, 8)}
                      </span>
                    </p>
                    {l.reason && (
                      <p className="break-words text-secondary">
                        {t("Alasan")}: {l.reason}
                      </p>
                    )}
                  </div>
                  <span className="tabular-nums text-secondary">
                    {l.created_at.slice(0, 19).replace("T", " ")}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
