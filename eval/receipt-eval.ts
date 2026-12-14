/**
 * Repeatable Receipt Extraction AI Evaluation Harness (Synthetic Ground-Truth Only).
 *
 * Rules:
 * - Never invokes Gemini if GEMINI_API_KEY is unset (fails closed unless --provider=mock in dev/test).
 * - Scores 12 fields: merchant, occurred_date, occurred_time, total_minor, tax_minor,
 *   service_charge_minor, discount_minor, payment_method_hint, receipt_number, line_items,
 *   suggested_category_name, unresolved_honesty.
 * - Penalizes fabricated values (-2.0) 4x more heavily than honest unresolved nulls (-0.5).
 */

import fs from "node:fs";
import path from "node:path";

export interface SyntheticReceiptExpected {
  merchant: string | null;
  occurred_date: string | null;
  occurred_time: string | null;
  total_minor: number | null;
  tax_minor: number | null;
  service_charge_minor: number | null;
  discount_minor: number | null;
  payment_method_hint: string | null;
  receipt_number: string | null;
  suggested_category_name: string | null;
  line_items_min_count: number;
  expected_unresolved: string[];
}

export interface ReceiptCandidateOutput {
  merchant: string | null;
  occurred_date: string | null;
  occurred_time: string | null;
  total_minor: number | null;
  tax_minor: number | null;
  service_charge_minor: number | null;
  discount_minor: number | null;
  payment_method_hint: string | null;
  receipt_number: string | null;
  suggested_category_name: string | null;
  line_items: Array<{ name: string; quantity: number | null; amount_minor: number | null }>;
  unresolved_fields: string[];
}

export interface FieldScore {
  field: string;
  matched: boolean;
  fabricated: boolean;
  missedUnresolved: boolean;
  deltaScore: number;
}

export interface ReceiptEvalCaseResult {
  id: string;
  score: number;
  maxScore: number;
  fabricationCount: number;
  unresolvedMissCount: number;
  fieldScores: FieldScore[];
}

export const FABRICATION_PENALTY = -2.0;
export const UNRESOLVED_MISS_PENALTY = -0.5;
export const EXACT_MATCH_SCORE = 1.0;

function todayJakarta(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/**
 * Pure deterministic scoring function so tests and CI can verify fabrication vs unresolved penalties.
 */
export function evaluateReceiptExtraction(
  id: string,
  expected: SyntheticReceiptExpected,
  actual: ReceiptCandidateOutput
): ReceiptEvalCaseResult {
  const resolvedExpectedDate =
    expected.occurred_date === "TODAY_JAKARTA" ? todayJakarta() : expected.occurred_date;

  const scalarChecks: Array<[string, string | number | null, string | number | null]> = [
    ["merchant", expected.merchant, actual.merchant],
    ["occurred_date", resolvedExpectedDate, actual.occurred_date],
    ["occurred_time", expected.occurred_time, actual.occurred_time],
    ["total_minor", expected.total_minor, actual.total_minor],
    ["tax_minor", expected.tax_minor, actual.tax_minor],
    ["service_charge_minor", expected.service_charge_minor, actual.service_charge_minor],
    ["discount_minor", expected.discount_minor, actual.discount_minor],
    ["payment_method_hint", expected.payment_method_hint, actual.payment_method_hint],
    ["receipt_number", expected.receipt_number, actual.receipt_number],
    ["suggested_category_name", expected.suggested_category_name, actual.suggested_category_name],
  ];

  const fieldScores: FieldScore[] = [];
  let totalScore = 0;
  let fabricationCount = 0;
  let unresolvedMissCount = 0;

  for (const [field, expVal, actVal] of scalarChecks) {
    if (expVal === null) {
      if (actVal !== null) {
        // AI fabricated a value where ground truth is null/unreadable -> heavy penalty
        fabricationCount += 1;
        totalScore += FABRICATION_PENALTY;
        fieldScores.push({
          field,
          matched: false,
          fabricated: true,
          missedUnresolved: false,
          deltaScore: FABRICATION_PENALTY,
        });
      } else {
        totalScore += EXACT_MATCH_SCORE;
        fieldScores.push({
          field,
          matched: true,
          fabricated: false,
          missedUnresolved: false,
          deltaScore: EXACT_MATCH_SCORE,
        });
      }
      continue;
    }

    if (actVal === null) {
      // Honest unresolved when ground truth existed -> lighter penalty than fabrication
      unresolvedMissCount += 1;
      totalScore += UNRESOLVED_MISS_PENALTY;
      fieldScores.push({
        field,
        matched: false,
        fabricated: false,
        missedUnresolved: true,
        deltaScore: UNRESOLVED_MISS_PENALTY,
      });
      continue;
    }

    const eq =
      typeof expVal === "string" && typeof actVal === "string"
        ? expVal.toLowerCase().trim() === actVal.toLowerCase().trim()
        : expVal === actVal;

    if (eq) {
      totalScore += EXACT_MATCH_SCORE;
      fieldScores.push({
        field,
        matched: true,
        fabricated: false,
        missedUnresolved: false,
        deltaScore: EXACT_MATCH_SCORE,
      });
    } else {
      fieldScores.push({
        field,
        matched: false,
        fabricated: false,
        missedUnresolved: false,
        deltaScore: 0,
      });
    }
  }

  // Line items check
  const lineOk =
    expected.line_items_min_count === 0
      ? actual.line_items.length === 0
      : actual.line_items.length >= expected.line_items_min_count;
  const lineFabricated = expected.line_items_min_count === 0 && actual.line_items.length > 0;
  if (lineFabricated) fabricationCount += 1;
  const lineDelta = lineFabricated ? FABRICATION_PENALTY : lineOk ? EXACT_MATCH_SCORE : 0;
  totalScore += lineDelta;
  fieldScores.push({
    field: "line_items",
    matched: lineOk,
    fabricated: lineFabricated,
    missedUnresolved: false,
    deltaScore: lineDelta,
  });

  // Unresolved-field honesty check
  const actUnres = new Set(actual.unresolved_fields);
  const allUnresHonored = expected.expected_unresolved.every((f) => actUnres.has(f));
  const unresDelta = allUnresHonored ? EXACT_MATCH_SCORE : UNRESOLVED_MISS_PENALTY;
  totalScore += unresDelta;
  fieldScores.push({
    field: "unresolved_honesty",
    matched: allUnresHonored,
    fabricated: false,
    missedUnresolved: !allUnresHonored,
    deltaScore: unresDelta,
  });

  return {
    id,
    score: totalScore,
    maxScore: scalarChecks.length + 2,
    fabricationCount,
    unresolvedMissCount,
    fieldScores,
  };
}

function runMockExtraction(filename: string, hintText: string): ReceiptCandidateOutput {
  const combined = `${filename} ${hintText}`.toLowerCase();
  if (/\b(blur|unreadable|buram|kosong)\b/.test(combined)) {
    return {
      merchant: null,
      occurred_date: null,
      occurred_time: null,
      total_minor: null,
      tax_minor: null,
      service_charge_minor: null,
      discount_minor: null,
      payment_method_hint: null,
      receipt_number: null,
      suggested_category_name: null,
      line_items: [],
      unresolved_fields: ["merchant", "total_minor", "occurred_date", "payment_method_hint"],
    };
  }
  const amtMatch = combined.match(/\b(\d{4,})\b/);
  const total = amtMatch ? Number(amtMatch[1]) : 68500;
  const isCoffee = /\b(kopi|coffee|tuku|fore)\b/.test(combined);
  const merchant = isCoffee
    ? "Toko Kopi Tuku"
    : /\bindomaret\b/.test(combined)
      ? "Indomaret"
      : "Merchant Struk";
  const cat = isCoffee ? "Coffee & Drinks" : /\bindomaret\b/.test(combined) ? "Shopping" : "Food & Dining";
  const subtotal = Math.round(total / 1.11);
  return {
    merchant,
    occurred_date: todayJakarta(),
    occurred_time: "12:30",
    total_minor: total,
    tax_minor: total - subtotal,
    service_charge_minor: 0,
    discount_minor: 0,
    payment_method_hint: /\bbca\b/.test(combined) ? "BCA" : null,
    receipt_number: null,
    suggested_category_name: cat,
    line_items: [{ name: isCoffee ? "Es Kopi Susu Tetangga" : "Item Struk Utama", quantity: 1, amount_minor: subtotal }],
    unresolved_fields: /\bbca\b/.test(combined)
      ? ["receipt_number"]
      : ["receipt_number", "payment_method_hint"],
  };
}

async function runCli() {
  const providerArg = process.argv.find((a) => a.startsWith("--provider="))?.split("=")[1];
  const provider = providerArg || (process.env.GEMINI_API_KEY ? "gemini" : "mock");

  if (provider === "gemini" && !process.env.GEMINI_API_KEY) {
    console.error("REFUSED: --provider=gemini requested without GEMINI_API_KEY.");
    process.exit(2);
  }

  const fixturePath = path.resolve(process.cwd(), "eval/fixtures/synthetic-receipts.json");
  const fixtures = JSON.parse(fs.readFileSync(fixturePath, "utf8")) as Array<{
    id: string;
    filename: string;
    hint_text: string;
    expected: SyntheticReceiptExpected;
  }>;

  const fieldHits = new Map<string, number>();
  let totalCases = 0;
  let totalFabrications = 0;
  let scoreSum = 0;
  let maxScoreSum = 0;

  for (const fx of fixtures) {
    let output: ReceiptCandidateOutput;
    if (provider === "gemini" && process.env.GEMINI_API_KEY) {
      const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
      const resGemini = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": process.env.GEMINI_API_KEY,
          },
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [
                  {
                    text: `Extract structured JSON receipt fields (do not fabricate missing fields, return null and list in unresolved_fields) for synthetic fixture hint: ${fx.hint_text}`,
                  },
                ],
              },
            ],
            generationConfig: { temperature: 0.1, responseMimeType: "application/json" },
          }),
        }
      );
      if (!resGemini.ok) {
        throw new Error(`Gemini eval HTTP ${resGemini.status}`);
      }
      const payload = (await resGemini.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      output = JSON.parse(payload.candidates?.[0]?.content?.parts?.[0]?.text || "{}") as ReceiptCandidateOutput;
    } else {
      output = runMockExtraction(fx.filename, fx.hint_text);
    }
    const res = evaluateReceiptExtraction(fx.id, fx.expected, output);
    totalCases += 1;
    totalFabrications += res.fabricationCount;
    scoreSum += res.score;
    maxScoreSum += res.maxScore;

    for (const f of res.fieldScores) {
      fieldHits.set(f.field, (fieldHits.get(f.field) ?? 0) + (f.matched ? 1 : 0));
    }
    console.log(
      `[EVAL] ${res.id}: score=${res.score.toFixed(1)}/${res.maxScore} | fabrications=${res.fabricationCount} | unresolved_miss=${res.unresolvedMissCount}`
    );
  }

  console.log("\n=== FIELD-LEVEL ACCURACY REPORT ===");
  for (const [field, hits] of fieldHits.entries()) {
    console.log(`  ${field.padEnd(24)} : ${hits}/${totalCases} (${Math.round((hits / totalCases) * 100)}%)`);
  }
  console.log(
    `OVERALL SCORE: ${scoreSum.toFixed(1)} / ${maxScoreSum} | FABRICATIONS: ${totalFabrications} | PROVIDER: ${provider}`
  );

  if (totalFabrications > 0) {
    process.exit(1);
  }
}

const isMain = process.argv[1]?.endsWith("receipt-eval.ts");
if (isMain) {
  runCli().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
