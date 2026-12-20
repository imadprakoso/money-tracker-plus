import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import * as evalMod from "../../eval/receipt-eval";

interface FixtureEntry {
  id: string;
  filename: string;
  mime_type?: string;
  hint_text: string;
  receipt_lines?: string[];
  expected: evalMod.SyntheticReceiptExpected;
}

const fixturesPath = path.resolve(process.cwd(), "eval/fixtures/synthetic-receipts.json");
const fixtures = JSON.parse(fs.readFileSync(fixturesPath, "utf8")) as FixtureEntry[];

function todayJakarta(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

describe("vision evaluation harness truthfulness (Slice G)", () => {
  it("generates a structurally valid PDF with exact xref byte offsets, /Size, and startxref", () => {
    const pdfFx = fixtures.find((f) => f.id === "syn-pdf-05");
    expect(pdfFx).toBeDefined();

    const bytes = evalMod.generateSyntheticReceiptBytes(pdfFx!);
    const buf = Buffer.from(bytes);
    const text = buf.toString("ascii");

    expect(text.startsWith("%PDF-1.4\n")).toBe(true);
    expect(text).toContain("xref\n0 6\n");
    expect(text).toMatch(/trailer\s*\n?\s*<<\s*\/Size 6\s+\/Root 1 0 R\s*>>/);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);

    const startXrefMatch = text.match(/startxref\s+(\d+)\s+%%EOF/);
    expect(startXrefMatch).not.toBeNull();
    const xrefOffset = Number(startXrefMatch![1]);
    expect(buf.subarray(xrefOffset, xrefOffset + 4).toString("ascii")).toBe("xref");

    const xrefBlockMatch = text.match(/xref\n0 6\n([\s\S]*?)trailer/);
    expect(xrefBlockMatch).not.toBeNull();
    const entries = xrefBlockMatch![1]
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    expect(entries).toHaveLength(6);
    expect(entries[0]).toBe("0000000000 65535 f");

    for (let objNum = 1; objNum <= 5; objNum++) {
      const m = entries[objNum].match(/^(\d{10}) 00000 n$/);
      expect(m).not.toBeNull();
      const offset = Number(m![1]);
      expect(buf.subarray(offset, offset + `${objNum} 0 obj`.length).toString("ascii")).toBe(
        `${objNum} 0 obj`
      );
    }
  });

  it("aligns every non-blurry fixture's visible receipt lines and hint_text with expected truth", () => {
    const resolveLines = (evalMod as Record<string, unknown>).resolveFixtureReceiptLines;
    expect(typeof resolveLines).toBe("function");

    const expectedDate = todayJakarta();
    for (const fx of fixtures) {
      if (!fx.receipt_lines || fx.receipt_lines.length === 0) continue;

      const resolved = (resolveLines as (f: FixtureEntry) => string[])(fx);
      const joined = resolved.join("\n").toUpperCase();

      if (fx.expected.merchant) {
        expect(joined).toContain(fx.expected.merchant.toUpperCase());
      }
      if (fx.expected.occurred_date === "TODAY_JAKARTA") {
        expect(joined).toContain(expectedDate);
      }
      if (fx.expected.occurred_time) {
        expect(joined).toContain(fx.expected.occurred_time.toUpperCase());
      }
      if (fx.expected.total_minor !== null) {
        expect(joined).toContain(String(fx.expected.total_minor));
      }
      if (fx.expected.tax_minor !== null) {
        expect(joined).toContain(String(fx.expected.tax_minor));
      }
      if (fx.expected.service_charge_minor === 0) {
        expect(joined).toMatch(/SERVICE\s+0\b/);
      }
      if (fx.expected.discount_minor === 0) {
        expect(joined).toMatch(/DISCOUNT\s+0\b/);
      }
      if (fx.expected.payment_method_hint) {
        expect(joined).toContain(fx.expected.payment_method_hint.toUpperCase());
      }
      expect(joined).not.toMatch(/\b(NO\.?|INV|RECEIPT\s*#)\s*[A-Z0-9-]+/);
    }

    const pdfFx = fixtures.find((f) => f.id === "syn-pdf-05");
    expect(pdfFx?.hint_text).toContain("Toko Kopi Tuku");
    expect(pdfFx?.hint_text).not.toContain("Fore Coffee");
  });

  it("validates live provider candidate output strictly before scoring", () => {
    const validate = (evalMod as Record<string, unknown>).validateEvalCandidateOutput;
    expect(typeof validate).toBe("function");
    const fn = validate as (raw: unknown) => evalMod.ReceiptCandidateOutput;

    const valid: evalMod.ReceiptCandidateOutput = {
      merchant: "Toko Kopi Tuku",
      occurred_date: "2026-12-20",
      occurred_time: "12:30",
      total_minor: 75000,
      tax_minor: 7432,
      service_charge_minor: 0,
      discount_minor: 0,
      payment_method_hint: "BCA",
      receipt_number: null,
      suggested_category_name: "Coffee & Drinks",
      line_items: [{ name: "Es Kopi Susu", quantity: 1, amount_minor: 67568 }],
      unresolved_fields: ["receipt_number"],
    };
    expect(fn(valid)).toEqual(valid);

    expect(() => fn({})).toThrow();
    expect(() => fn({ ...valid, line_items: undefined })).toThrow();
    expect(() => fn({ ...valid, unresolved_fields: "receipt_number" })).toThrow();
    expect(() => fn({ ...valid, total_minor: 12.5 })).toThrow();
    expect(() => fn({ ...valid, tax_minor: -100 })).toThrow();
    expect(() => fn({ ...valid, merchant: 123 })).toThrow();
  });

  it("excludes skipped fixtures from denominator and fails cleanly when zero cases are evaluated", () => {
    const summarize = (evalMod as Record<string, unknown>).summarizeEvalRun;
    expect(typeof summarize).toBe("function");
    const fn = summarize as (
      totalCases: number,
      skippedCases: number,
      totalFabrications: number,
      scoreSum: number,
      maxScoreSum: number
    ) => { passed: boolean; zeroEvaluated: boolean; accuracyPct: (hits: number) => number };

    const partial = fn(4, 1, 0, 48, 48);
    expect(partial.passed).toBe(true);
    expect(partial.zeroEvaluated).toBe(false);
    expect(partial.accuracyPct(4)).toBe(100);

    const zero = fn(0, 5, 0, 0, 0);
    expect(zero.passed).toBe(false);
    expect(zero.zeroEvaluated).toBe(true);
    expect(Number.isNaN(zero.accuracyPct(0))).toBe(false);
    expect(zero.accuracyPct(0)).toBe(0);
  });

  it("fails closed with exit code 2 for unknown provider and non-vision DeepSeek model without leaking secrets", () => {
    const baseEnv = { ...process.env };
    delete baseEnv.DEEPSEEK_API_KEY;
    delete baseEnv.GEMINI_API_KEY;

    let unknownErr: { status?: number; stderr?: string } | null = null;
    try {
      execFileSync(process.execPath, ["eval/receipt-eval.ts", "--provider=unknown"], {
        env: baseEnv,
        encoding: "utf8",
        stdio: "pipe",
      });
    } catch (err) {
      unknownErr = err as { status?: number; stderr?: string };
    }
    expect(unknownErr?.status).toBe(2);
    expect(unknownErr?.stderr).toContain("REFUSED");

    const dummySecret = "dummy-secret-value-never-print";
    let nonVisionErr: { status?: number; stderr?: string; stdout?: string } | null = null;
    try {
      execFileSync(process.execPath, ["eval/receipt-eval.ts", "--provider=deepseek"], {
        env: {
          ...baseEnv,
          DEEPSEEK_API_KEY: dummySecret,
          DEEPSEEK_MODEL: "deepseek-chat",
        },
        encoding: "utf8",
        stdio: "pipe",
      });
    } catch (err) {
      nonVisionErr = err as { status?: number; stderr?: string; stdout?: string };
    }
    expect(nonVisionErr?.status).toBe(2);
    expect(nonVisionErr?.stderr).toContain("REFUSED");
    expect(nonVisionErr?.stderr ?? "").not.toContain(dummySecret);
    expect(nonVisionErr?.stdout ?? "").not.toContain(dummySecret);

    const body = evalMod.buildDeepSeekEvalRequestBody("deepseek-flash", "image/png", "AAAA");
    expect(body.thinking).toEqual({ type: "disabled" });
  });
});
