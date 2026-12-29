import { describe, expect, it } from "vitest";
import {
  buildQuickCaptureFingerprint,
  createQuickCaptureIdempotencyKey,
  parseQuickCaptureType,
  QuickCaptureRequestSchema,
} from "@/lib/quick-capture/validation";
import { sanitizeAuthNextPath } from "@/lib/auth-redirect";
import { resolveDocumentTitle } from "@/lib/brand-metadata";

const UUID_A = "11111111-1111-4111-8111-111111111111";
const UUID_B = "22222222-2222-4222-8222-222222222222";
const UUID_CAT = "33333333-3333-4333-8333-333333333333";

describe("Phase 5.2 — Quick Capture validation & routing helpers", () => {
  it("parses valid Quick Capture types and rejects unsupported values safely", () => {
    expect(parseQuickCaptureType("expense")).toBe("expense");
    expect(parseQuickCaptureType("INCOME")).toBe("income");
    expect(parseQuickCaptureType(" transfer ")).toBe("transfer");
    expect(parseQuickCaptureType("adjustment")).toBeNull();
    expect(parseQuickCaptureType("receipt")).toBeNull();
    expect(parseQuickCaptureType("")).toBeNull();
    expect(parseQuickCaptureType(null)).toBeNull();
  });

  it("validates expense, income, transfer schemas and rejects invalid amounts or same-account transfers", () => {
    const okExpense = QuickCaptureRequestSchema.safeParse({
      type: "expense",
      account_id: UUID_A,
      category_id: UUID_CAT,
      amount_minor: 45000,
      currency: "IDR",
      local_date: "2026-12-29",
      description: "Kopi",
      idempotency_key: "qc_12345678",
    });
    expect(okExpense.success).toBe(true);

    const zeroAmt = QuickCaptureRequestSchema.safeParse({
      type: "expense",
      account_id: UUID_A,
      amount_minor: 0,
      currency: "IDR",
      local_date: "2026-12-29",
      idempotency_key: "qc_12345678",
    });
    expect(zeroAmt.success).toBe(false);

    const negAmt = QuickCaptureRequestSchema.safeParse({
      type: "income",
      account_id: UUID_A,
      amount_minor: -100,
      currency: "IDR",
      local_date: "2026-12-29",
      idempotency_key: "qc_12345678",
    });
    expect(negAmt.success).toBe(false);

    const sameAccountTransfer = QuickCaptureRequestSchema.safeParse({
      type: "transfer",
      account_id: UUID_A,
      destination_account_id: UUID_A,
      amount_minor: 100000,
      currency: "IDR",
      local_date: "2026-12-29",
      idempotency_key: "qc_12345678",
    });
    expect(sameAccountTransfer.success).toBe(false);

    const okTransfer = QuickCaptureRequestSchema.safeParse({
      type: "transfer",
      account_id: UUID_A,
      destination_account_id: UUID_B,
      amount_minor: 100000,
      currency: "IDR",
      local_date: "2026-12-29",
      idempotency_key: "qc_12345678",
    });
    expect(okTransfer.success).toBe(true);
  });

  it("builds deterministic fingerprints for safe idempotent retries and unique keys", () => {
    const base = {
      type: "expense" as const,
      account_id: UUID_A,
      category_id: UUID_CAT,
      amount_minor: 25000,
      currency: "IDR",
      local_date: "2026-12-29",
      description: " Makan siang ",
    };
    expect(buildQuickCaptureFingerprint(base)).toBe(
      buildQuickCaptureFingerprint({ ...base, description: "Makan siang" })
    );
    expect(buildQuickCaptureFingerprint(base)).not.toBe(
      buildQuickCaptureFingerprint({ ...base, amount_minor: 26000 })
    );
    const k1 = createQuickCaptureIdempotencyKey();
    const k2 = createQuickCaptureIdempotencyKey();
    expect(k1.startsWith("qc_")).toBe(true);
    expect(k1).not.toBe(k2);
  });

  it("preserves safe relative login return paths and blocks open redirects", () => {
    expect(sanitizeAuthNextPath("/quick-capture?type=expense", "/")).toBe(
      "/quick-capture?type=expense"
    );
    expect(sanitizeAuthNextPath("/quick-capture", "/")).toBe("/quick-capture");
    expect(sanitizeAuthNextPath("//evil.example/phish", "/")).toBe("/");
    expect(sanitizeAuthNextPath("https://evil.example/phish", "/")).toBe("/");
    expect(sanitizeAuthNextPath("/\\evil.example", "/")).toBe("/");
  });

  it("resolves DuitPlus browser titles for /quick-capture in ID and EN", () => {
    expect(
      resolveDocumentTitle({ pathname: "/quick-capture", authenticated: true, language: "id" })
    ).toBe("Catat Cepat | DuitPlus");
    expect(
      resolveDocumentTitle({ pathname: "/quick-capture", authenticated: true, language: "en" })
    ).toBe("Quick Capture | DuitPlus");
  });
});
