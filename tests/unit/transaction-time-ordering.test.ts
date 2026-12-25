import { describe, expect, it } from "vitest";
import {
  DEFAULT_TIMEZONE,
  compareTransactionsNewestFirst,
  isValidExplicitIsoTimestamp,
  isValidIsoDate,
  isValidIsoTime,
  localDateAndTimeToJakartaIso,
  resolveIngestedOccurredAt,
  toJakartaTimeInput,
  toLocalDate,
} from "@/domain/dates";
import { filterTransactions } from "@/domain/ledger";
import type { Transaction } from "@/domain/types";
import { formatTimeJakarta } from "@/components/ui/formatters";

function makeTx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: overrides.id ?? "00000000-0000-4000-8000-000000000001",
    owner_id: overrides.owner_id ?? "11111111-1111-4111-8111-111111111111",
    occurred_at: overrides.occurred_at ?? "2026-12-24T05:00:00.000Z",
    local_date: overrides.local_date ?? "2026-12-24",
    type: overrides.type ?? "expense",
    status: overrides.status ?? "posted",
    is_expected: false,
    is_refund: false,
    adjustment_direction: null,
    account_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
    destination_account_id: null,
    transfer_group_id: null,
    amount_minor: 25_000,
    currency: "IDR",
    category_id: null,
    category_name_snapshot: null,
    merchant: null,
    description: "Test",
    notes: "",
    input_source: "manual",
    ai_confidence: null,
    ai_field_confidence: null,
    receipt_id: null,
    external_id: null,
    idempotency_key: null,
    source_system: null,
    source_external_id: null,
    migration_batch_id: null,
    source_checksum: null,
    reverses_transaction_id: null,
    reversal_transaction_id: null,
    voided_at: null,
    void_reason: null,
    deleted_at: null,
    created_at: overrides.created_at ?? "2026-12-24T05:00:00.000Z",
    updated_at: overrides.updated_at ?? "2026-12-24T05:00:00.000Z",
    tags: [],
    splits: [],
    ...overrides,
  };
}

describe("Jakarta date/time helpers", () => {
  it("formats UTC instants as 24-hour HH.mm WIB (id) and HH:mm WIB (en)", () => {
    expect(formatTimeJakarta("2026-12-24T12:08:00.000Z", "id")).toBe("19.08 WIB");
    expect(formatTimeJakarta("2026-12-24T12:08:00.000Z", "en")).toBe("19:08 WIB");
  });

  it("handles UTC midnight boundary crossing into Jakarta next day cleanly", () => {
    const instant = "2026-12-23T17:05:00.000Z";
    expect(toLocalDate(instant, DEFAULT_TIMEZONE)).toBe("2026-12-24");
    expect(formatTimeJakarta(instant, "id")).toBe("00.05 WIB");
    expect(toJakartaTimeInput(instant)).toBe("00:05");
  });

  it("never formats midnight as 24:00", () => {
    const instant = "2026-12-23T17:00:00.000Z";
    expect(toJakartaTimeInput(instant)).toBe("00:00");
    expect(formatTimeJakarta(instant, "id")).toBe("00.00 WIB");
  });

  it("returns safe fallback for malformed or empty timestamps", () => {
    expect(formatTimeJakarta("", "id")).toBe("—");
    expect(formatTimeJakarta(null, "id")).toBe("—");
    expect(formatTimeJakarta(undefined, "id")).toBe("—");
    expect(formatTimeJakarta("not-a-timestamp", "id")).toBe("—");
    expect(formatTimeJakarta("2026-13-45T99:99:99Z", "id")).toBe("—");
  });

  it("round-trips YYYY-MM-DD and HH:mm in Asia/Jakarta unambiguously", () => {
    const iso = localDateAndTimeToJakartaIso("2026-12-24", "19:08");
    expect(iso).toBe("2026-12-24T12:08:00.000Z");
    expect(toLocalDate(iso, DEFAULT_TIMEZONE)).toBe("2026-12-24");
    expect(toJakartaTimeInput(iso)).toBe("19:08");
  });

  it("validates calendar dates, HH:mm times, and explicit-offset ISO timestamps", () => {
    expect(isValidIsoDate("2026-12-24")).toBe(true);
    expect(isValidIsoDate("2024-02-29")).toBe(true);
    expect(isValidIsoDate("2026-02-29")).toBe(false);
    expect(isValidIsoDate("2026-02-30")).toBe(false);
    expect(isValidIsoDate("2026-13-01")).toBe(false);

    expect(isValidIsoTime("00:00")).toBe(true);
    expect(isValidIsoTime("23:59")).toBe(true);
    expect(isValidIsoTime("24:00")).toBe(false);
    expect(isValidIsoTime("19:60")).toBe(false);
    expect(isValidIsoTime("9:05")).toBe(false);

    expect(isValidExplicitIsoTimestamp("2026-12-24T12:08:00.000Z")).toBe(true);
    expect(isValidExplicitIsoTimestamp("2026-12-24T19:08:00+07:00")).toBe(true);
    expect(isValidExplicitIsoTimestamp("2026-12-24T12:08:00.123456Z")).toBe(true);
    expect(isValidExplicitIsoTimestamp("2026-12-24T19:08:00")).toBe(false);
    expect(isValidExplicitIsoTimestamp("2026-12-24")).toBe(false);
    expect(isValidExplicitIsoTimestamp("2026-02-30T10:00:00Z")).toBe(false);
    expect(isValidExplicitIsoTimestamp("2026-12-24T10:00:00+25:00")).toBe(false);
    expect(isValidExplicitIsoTimestamp("not-an-iso")).toBe(false);
  });

  it("rejects malformed date/time in localDateAndTimeToJakartaIso instead of shifting dates", () => {
    expect(() => localDateAndTimeToJakartaIso("2026-02-30", "10:00")).toThrow();
    expect(() => localDateAndTimeToJakartaIso("2026-12-24", "24:00")).toThrow();
    expect(() => localDateAndTimeToJakartaIso("2026-12-24", "19:60")).toThrow();
    expect(() => localDateAndTimeToJakartaIso("invalid", "19:08")).toThrow();
  });
});

describe("deterministic newest-first ordering", () => {
  it("orders same-day transactions by full instant (mixed offsets & microseconds), never created_at", () => {
    const txs = [
      makeTx({
        id: "00000000-0000-4000-8000-000000000001",
        local_date: "2026-12-24",
        occurred_at: "2026-12-24T10:00:00.123456Z",
        created_at: "2026-12-24T23:59:59.000Z", // newer created_at must NOT win
      }),
      makeTx({
        id: "00000000-0000-4000-8000-000000000002",
        local_date: "2026-12-24",
        occurred_at: "2026-12-24T10:00:00.123457Z",
        created_at: "2026-12-24T01:00:00.000Z",
      }),
      makeTx({
        id: "00000000-0000-4000-8000-000000000003",
        local_date: "2026-12-24",
        // 08:00 WIB == 01:00Z (MUST sort AFTER 07:00+07:00 == 00:00Z, even though "01" < "07" lexicographically!)
        occurred_at: "2026-12-24T01:00:00Z",
        created_at: "2026-12-24T00:00:00.000Z",
      }),
      makeTx({
        id: "00000000-0000-4000-8000-000000000005",
        local_date: "2026-12-24",
        // 07:00+07:00 == 00:00Z (older than 01:00Z)
        occurred_at: "2026-12-24T07:00:00+07:00",
        created_at: "2026-12-24T23:00:00.000Z",
      }),
      makeTx({
        id: "00000000-0000-4000-8000-000000000004",
        local_date: "2026-12-25",
        occurred_at: "2026-12-25T01:00:00+07:00",
      }),
    ];

    const sorted = filterTransactions(txs, {});
    expect(sorted.map((t) => t.id)).toEqual([
      "00000000-0000-4000-8000-000000000004",
      "00000000-0000-4000-8000-000000000002",
      "00000000-0000-4000-8000-000000000001",
      "00000000-0000-4000-8000-000000000003",
      "00000000-0000-4000-8000-000000000005",
    ]);
  });

  it("uses id DESC as deterministic final tie-breaker when local_date and occurred_at match", () => {
    const txs = [
      makeTx({
        id: "00000000-0000-4000-8000-00000000000a",
        local_date: "2026-12-24",
        occurred_at: "2026-12-24T12:08:00.000Z",
      }),
      makeTx({
        id: "00000000-0000-4000-8000-00000000000c",
        local_date: "2026-12-24",
        occurred_at: "2026-12-24T19:08:00+07:00",
      }),
      makeTx({
        id: "00000000-0000-4000-8000-00000000000b",
        local_date: "2026-12-24",
        occurred_at: "2026-12-24T12:08:00Z",
      }),
    ];

    const sorted = filterTransactions(txs, {});
    expect(sorted.map((t) => t.id)).toEqual([
      "00000000-0000-4000-8000-00000000000c",
      "00000000-0000-4000-8000-00000000000b",
      "00000000-0000-4000-8000-00000000000a",
    ]);

    expect(compareTransactionsNewestFirst(sorted[0], sorted[1])).toBeLessThan(0);
    expect(compareTransactionsNewestFirst(sorted[1], sorted[0])).toBeGreaterThan(0);
    expect(compareTransactionsNewestFirst(sorted[0], sorted[0])).toBe(0);
  });
});

describe("resolveIngestedOccurredAt", () => {
  const fixedNow = new Date("2026-12-25T00:34:18.000Z"); // 2026-12-25 07:34:18 WIB

  it("returns normalized UTC ISO when explicit occurred_at matches localDate in Jakarta", () => {
    expect(
      resolveIngestedOccurredAt({
        localDate: "2026-12-25",
        explicitOccurredAt: "2026-12-25T08:15:00+07:00",
        extractedTime: "09:00",
        now: fixedNow,
      })
    ).toBe("2026-12-25T01:15:00.000Z");
  });

  it("combines extracted receipt HH:mm or HH:mm:ss with localDate in Asia/Jakarta", () => {
    expect(
      resolveIngestedOccurredAt({
        localDate: "2026-12-20",
        extractedTime: "09:15",
        now: fixedNow,
      })
    ).toBe("2026-12-20T02:15:00.000Z");
    expect(
      resolveIngestedOccurredAt({
        localDate: "2026-12-20",
        extractedTime: "09:15:42",
        now: fixedNow,
      })
    ).toBe("2026-12-20T02:15:00.000Z");
  });

  it("uses real current instant (not 12:00 WIB) when localDate is today in Jakarta and no time is given", () => {
    expect(
      resolveIngestedOccurredAt({
        localDate: "2026-12-25",
        extractedTime: null,
        now: fixedNow,
      })
    ).toBe("2026-12-25T00:34:18.000Z");
  });

  it("keeps safe Jakarta noon anchor for historical dates without explicit or extracted time", () => {
    expect(
      resolveIngestedOccurredAt({
        localDate: "2026-12-10",
        extractedTime: null,
        now: fixedNow,
      })
    ).toBe("2026-12-10T05:00:00.000Z");
  });
});
