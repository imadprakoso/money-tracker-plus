import { describe, expect, it } from "vitest";
import {
  createRequestGuard,
  formatAccountTypeLabel,
  isSchemaNotReadyError,
  resolveNextSelectedAccountId,
} from "@/components/accounts/reconciliation-ui-helpers";

describe("Reconciliation UI state helpers (MB-11)", () => {
  it("treats ONLY HTTP 503 with exact code RECONCILIATION_SCHEMA_NOT_READY as schema-not-ready", () => {
    expect(
      isSchemaNotReadyError(503, {
        code: "RECONCILIATION_SCHEMA_NOT_READY",
        error: "Fitur rekonsiliasi belum siap pada database ini.",
      })
    ).toBe(true);
    expect(isSchemaNotReadyError(503, { error: "Service unavailable" })).toBe(false);
    expect(isSchemaNotReadyError(503, { code: "transient_outage" })).toBe(false);
    expect(isSchemaNotReadyError(500, { code: "RECONCILIATION_SCHEMA_NOT_READY" })).toBe(false);
    expect(isSchemaNotReadyError(200, { code: "RECONCILIATION_SCHEMA_NOT_READY" })).toBe(false);
    expect(isSchemaNotReadyError(503, null)).toBe(false);
  });

  it("prevents stale async requests from overwriting newer state or loading flags", () => {
    const guard = createRequestGuard();
    const r1 = guard.begin();
    const r2 = guard.begin();

    // r1 was aborted and superseded by r2
    expect(r1.signal.aborted).toBe(true);
    expect(guard.isCurrent(r1.id)).toBe(false);
    expect(guard.isCurrent(r2.id)).toBe(true);

    // Invalidating on account change/reset/unmount aborts r2 too
    guard.invalidate();
    expect(r2.signal.aborted).toBe(true);
    expect(guard.isCurrent(r2.id)).toBe(false);
  });

  it("preserves user-selected account across activeAccounts reloads and only applies true initialAccountId changes", () => {
    const active = [
      { id: "acc-1", is_archived: false },
      { id: "acc-2", is_archived: false },
    ];
    // Initial mount honors initialAccountId
    expect(
      resolveNextSelectedAccountId({
        activeAccounts: active,
        currentAccountId: "",
        initialAccountId: "acc-2",
        previousInitialAccountId: undefined,
      })
    ).toBe("acc-2");

    // User switches to acc-1, then onChanged() reloads activeAccounts with same initialAccountId="acc-2"
    expect(
      resolveNextSelectedAccountId({
        activeAccounts: [...active],
        currentAccountId: "acc-1",
        initialAccountId: "acc-2",
        previousInitialAccountId: "acc-2",
      })
    ).toBe("acc-1");

    // Query/menu explicitly switches initialAccountId to acc-2 -> honor it
    expect(
      resolveNextSelectedAccountId({
        activeAccounts: active,
        currentAccountId: "acc-1",
        initialAccountId: "acc-2",
        previousInitialAccountId: "acc-1",
      })
    ).toBe("acc-2");

    // Archived or missing initialAccountId falls back safely to first active account
    expect(
      resolveNextSelectedAccountId({
        activeAccounts: active,
        currentAccountId: "",
        initialAccountId: "archived-id",
        previousInitialAccountId: undefined,
      })
    ).toBe("acc-1");
  });

  it("formats account types in clean Indonesian labels without raw enums", () => {
    expect(formatAccountTypeLabel("bank")).toBe("Bank");
    expect(formatAccountTypeLabel("credit_card")).toBe("Kartu Kredit");
    expect(formatAccountTypeLabel("ewallet")).toBe("Dompet Digital");
    expect(formatAccountTypeLabel("savings")).toBe("Tabungan");
    expect(formatAccountTypeLabel("cash")).toBe("Tunai");
    expect(formatAccountTypeLabel("other")).toBe("Lainnya");
  });
});
