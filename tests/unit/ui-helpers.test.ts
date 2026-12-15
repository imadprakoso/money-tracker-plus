import { describe, it, expect } from "vitest";
import { formatMoney, parseIdrAmount } from "@/domain/money";
import {
  formatAuditActionLabel,
  formatAuditEntityLabel,
  formatMonthHeading,
  getAccountTypeLabel,
  getAllowedGoalTransitions,
  getInputSourceLabel,
  getTransactionActions,
  getTransactionStatusDisplay,
  isGoalSafelyDeletable,
} from "@/components/ui/formatters";

describe("UI Formatters & Status/Action State Helpers", () => {
  it("formats and parses IDR cleanly for UI currency display", () => {
    expect(formatMoney(45000)).toBe("Rp 45.000");
    expect(formatMoney(-125000, "IDR", { signed: true })).toBe("-Rp 125.000");
    expect(parseIdrAmount("150k")).toBe(150000);
    expect(parseIdrAmount("45 ribu")).toBe(45000);
  });

  it("maps transaction status and allowed actions strictly for draft, posted, voided, and reversal", () => {
    const draft = { status: "draft" as const, voided_at: null, reverses_transaction_id: null };
    expect(getTransactionStatusDisplay(draft)).toEqual({ key: "draft", label: "Draft" });
    expect(getTransactionActions(draft)).toEqual({
      canEdit: true,
      canPost: true,
      canDelete: true,
      canVoid: false,
    });

    const posted = { status: "posted" as const, voided_at: null, reverses_transaction_id: null };
    expect(getTransactionStatusDisplay(posted)).toEqual({ key: "posted", label: "Tercatat" });
    expect(getTransactionActions(posted)).toEqual({
      canEdit: false,
      canPost: false,
      canDelete: false,
      canVoid: true,
    });

    const voided = {
      status: "posted" as const,
      voided_at: "2026-12-15T10:00:00Z",
      reverses_transaction_id: null,
    };
    expect(getTransactionStatusDisplay(voided)).toEqual({ key: "voided", label: "Dibatalkan" });
    expect(getTransactionActions(voided)).toEqual({
      canEdit: false,
      canPost: false,
      canDelete: false,
      canVoid: false,
    });

    const reversal = {
      status: "posted" as const,
      voided_at: null,
      reverses_transaction_id: "00000000-0000-0000-0000-000000000001",
    };
    expect(getTransactionStatusDisplay(reversal)).toEqual({
      key: "reversal",
      label: "Transaksi Pembalik",
    });
    expect(getTransactionActions(reversal)).toEqual({
      canEdit: false,
      canPost: false,
      canDelete: false,
      canVoid: false,
    });
  });

  it("enforces savings goal transition options & deletability matching domain lifecycle", () => {
    expect(
      getAllowedGoalTransitions({
        status: "active",
        is_archived: false,
        completed_at: null,
        cancelled_at: null,
      })
    ).toEqual(["active", "completed", "cancelled", "archived"]);

    expect(
      getAllowedGoalTransitions({
        status: "completed",
        is_archived: false,
        completed_at: "2026-12-15T00:00:00Z",
        cancelled_at: null,
      })
    ).toEqual(["completed", "archived"]);

    expect(
      getAllowedGoalTransitions({
        status: "archived",
        is_archived: true,
        completed_at: "2026-12-15T00:00:00Z",
        cancelled_at: null,
      })
    ).toEqual(["archived"]);

    expect(
      getAllowedGoalTransitions({
        status: "archived",
        is_archived: true,
        completed_at: null,
        cancelled_at: null,
      })
    ).toEqual(["archived", "active"]);

    expect(
      isGoalSafelyDeletable({
        status: "active",
        is_archived: false,
        current_saved_minor: 0,
        linked_account_id: null,
        completed_at: null,
        cancelled_at: null,
      })
    ).toBe(true);

    expect(
      isGoalSafelyDeletable({
        status: "active",
        is_archived: false,
        current_saved_minor: 0,
        linked_account_id: "00000000-0000-0000-0000-000000000010",
        completed_at: null,
        cancelled_at: null,
      })
    ).toBe(false);

    expect(
      isGoalSafelyDeletable({
        status: "active",
        is_archived: false,
        current_saved_minor: 100000,
        linked_account_id: null,
        completed_at: null,
        cancelled_at: null,
      })
    ).toBe(false);

    expect(
      isGoalSafelyDeletable({
        status: "completed",
        is_archived: false,
        current_saved_minor: 0,
        linked_account_id: null,
        completed_at: "2026-12-15T00:00:00Z",
        cancelled_at: null,
      })
    ).toBe(false);
  });

  it("formats Indonesian account, source, month, and audit labels cleanly", () => {
    expect(getAccountTypeLabel("credit_card")).toBe("Kartu Kredit / Paylater");
    expect(getInputSourceLabel("manual")).toBe("Input Manual");
    expect(formatAuditActionLabel("void")).toBe("Dibatalkan (Void)");
    expect(formatAuditEntityLabel("transactions")).toBe("Transaksi");
    expect(formatMonthHeading("2026-12")).toContain("2026");
  });
});
