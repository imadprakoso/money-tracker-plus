/**
 * Repeatable Receipt Extraction AI Evaluation Harness (Synthetic Ground-Truth Only).
 *
 * Rules:
 * - Default mode is strictly deterministic `mock` (never makes live network calls implicitly).
 * - Optional live mode requires explicit `--provider=gemini` (GEMINI_API_KEY) or
 *   `--provider=deepseek` (DEEPSEEK_API_KEY), and fails closed with exit code 2 when missing.
 * - Live vision mode transmits genuine deterministic synthetic image/PDF bytes (never text-only hints).
 * - Unsupported fixture formats for a provider (e.g. PDF on DeepSeek) are marked SKIPPED and never counted as PASS.
 * - Never prints API keys, Authorization headers, base64 payloads, raw receipt contents, or raw provider responses.
 * - Scores 12 fields and penalizes fabricated values (-2.0) 4x more heavily than honest unresolved nulls (-0.5).
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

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

export interface SyntheticReceiptFixture {
  id: string;
  description?: string;
  filename: string;
  mime_type?: string;
  hint_text: string;
  receipt_lines?: string[];
  expected?: SyntheticReceiptExpected;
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

const MAX_LIVE_RESPONSE_BYTES = 256 * 1024;
const DEEPSEEK_EVAL_ENDPOINT = "https://api.deepseek.com/chat/completions";
const DEEPSEEK_VISION_MODELS = new Set(["deepseek-flash"]);

function todayJakarta(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/**
 * Pure deterministic CRC-32 helper for PNG chunk encoding (no external dependencies).
 */
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcInput = Buffer.concat([typeBuf, Buffer.from(data)]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBuf, Buffer.from(data), crcBuf]);
}

// Minimal 3x5 uppercase ASCII glyph rows for deterministic synthetic receipt rendering
const GLYPHS_3X5: Record<string, string[]> = {
  A: ["010", "101", "111", "101", "101"],
  B: ["110", "101", "110", "101", "110"],
  C: ["011", "100", "100", "100", "011"],
  D: ["110", "101", "101", "101", "110"],
  E: ["111", "100", "110", "100", "111"],
  F: ["111", "100", "110", "100", "100"],
  G: ["011", "100", "101", "101", "011"],
  H: ["101", "101", "111", "101", "101"],
  I: ["111", "010", "010", "010", "111"],
  J: ["001", "001", "001", "101", "010"],
  K: ["101", "101", "110", "101", "101"],
  L: ["100", "100", "100", "100", "111"],
  M: ["101", "111", "111", "101", "101"],
  N: ["101", "111", "111", "111", "101"],
  O: ["010", "101", "101", "101", "010"],
  P: ["110", "101", "110", "100", "100"],
  Q: ["010", "101", "101", "111", "011"],
  R: ["110", "101", "110", "101", "101"],
  S: ["011", "100", "010", "001", "110"],
  T: ["111", "010", "010", "010", "010"],
  U: ["101", "101", "101", "101", "111"],
  V: ["101", "101", "101", "101", "010"],
  W: ["101", "101", "111", "111", "101"],
  X: ["101", "101", "010", "101", "101"],
  Y: ["101", "101", "010", "010", "010"],
  Z: ["111", "001", "010", "100", "111"],
  "0": ["111", "101", "101", "101", "111"],
  "1": ["010", "110", "010", "010", "111"],
  "2": ["110", "001", "010", "100", "111"],
  "3": ["110", "001", "010", "001", "110"],
  "4": ["101", "101", "111", "001", "001"],
  "5": ["111", "100", "110", "001", "110"],
  "6": ["011", "100", "111", "101", "111"],
  "7": ["111", "001", "010", "010", "010"],
  "8": ["111", "101", "111", "101", "111"],
  "9": ["111", "101", "111", "001", "110"],
  ":": ["000", "010", "000", "010", "000"],
  ".": ["000", "000", "000", "000", "010"],
  "-": ["000", "000", "111", "000", "000"],
  " ": ["000", "000", "000", "000", "000"],
};

function renderSyntheticPng(lines: string[], blurry: boolean): Uint8Array {
  const scale = 3;
  const charW = 4 * scale;
  const lineH = 8 * scale;
  const pad = 16;
  const maxCols = Math.max(18, ...lines.map((l) => l.length));
  const width = Math.max(240, pad * 2 + maxCols * charW);
  const height = Math.max(120, pad * 2 + Math.max(lines.length, 3) * lineH);

  // RGB raw scanlines (filter byte 0 per row)
  const stride = 1 + width * 3;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0;
    for (let x = 0; x < width; x++) {
      const shade = blurry ? (210 + ((x * 3 + y * 5) % 24)) : 250;
      raw[rowStart + 1 + x * 3] = shade;
      raw[rowStart + 1 + x * 3 + 1] = shade;
      raw[rowStart + 1 + x * 3 + 2] = shade;
    }
  }

  if (!blurry) {
    lines.forEach((rawLine, lineIdx) => {
      const upper = rawLine.toUpperCase();
      const baseY = pad + lineIdx * lineH;
      for (let ci = 0; ci < upper.length; ci++) {
        const glyph = GLYPHS_3X5[upper[ci]] ?? GLYPHS_3X5[" "];
        const baseX = pad + ci * charW;
        for (let gy = 0; gy < 5; gy++) {
          for (let gx = 0; gx < 3; gx++) {
            if (glyph[gy][gx] !== "1") continue;
            for (let sy = 0; sy < scale; sy++) {
              for (let sx = 0; sx < scale; sx++) {
                const px = baseX + gx * scale + sx;
                const py = baseY + gy * scale + sy;
                if (px >= 0 && px < width && py >= 0 && py < height) {
                  const idx = py * stride + 1 + px * 3;
                  raw[idx] = 20;
                  raw[idx + 1] = 20;
                  raw[idx + 2] = 20;
                }
              }
            }
          }
        }
      }
    });
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const idat = zlib.deflateSync(raw);
  return new Uint8Array(
    Buffer.concat([
      signature,
      pngChunk("IHDR", ihdr),
      pngChunk("IDAT", idat),
      pngChunk("IEND", Buffer.alloc(0)),
    ])
  );
}

function escapePdfText(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function renderSyntheticPdf(lines: string[]): Uint8Array {
  const safeLines = lines.length > 0 ? lines : ["SYNTHETIC RECEIPT"];
  const textOps = safeLines
    .map((line, i) => `1 0 0 1 36 ${720 - i * 18} Tm (${escapePdfText(line)}) Tj`)
    .join("\n");
  const streamContent = `BT\n/F1 12 Tf\n${textOps}\nET\n`;
  const pdf = [
    "%PDF-1.4",
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 400 780] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj",
    `4 0 obj << /Length ${Buffer.byteLength(streamContent, "ascii")} >> stream\n${streamContent}endstream endobj`,
    "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Courier >> endobj",
    "trailer << /Root 1 0 R >>",
    "%%EOF",
  ].join("\n");
  return new Uint8Array(Buffer.from(pdf, "ascii"));
}

/**
 * Generates deterministic synthetic receipt bytes (PNG bitmap or PDF) with zero network/external deps.
 */
export function generateSyntheticReceiptBytes(fx: SyntheticReceiptFixture): Uint8Array {
  const lines = fx.receipt_lines ?? [fx.hint_text || "SYNTHETIC RECEIPT"];
  if (fx.mime_type === "application/pdf") {
    return renderSyntheticPdf(lines);
  }
  const blurry = lines.length === 0 || /\b(blur|unreadable|buram|kosong)\b/i.test(fx.filename);
  return renderSyntheticPng(lines, blurry);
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

async function readBoundedResponseText(res: Response): Promise<string> {
  const lenHeader = Number(res.headers.get("content-length") ?? 0);
  if (Number.isFinite(lenHeader) && lenHeader > MAX_LIVE_RESPONSE_BYTES) {
    throw new Error("Provider eval response exceeded maximum allowed size.");
  }
  const text = await res.text();
  if (Buffer.byteLength(text, "utf8") > MAX_LIVE_RESPONSE_BYTES) {
    throw new Error("Provider eval response exceeded maximum allowed size.");
  }
  return text;
}

const EVAL_PROMPT = [
  "Extract structured receipt fields from this synthetic receipt image/document.",
  "Rules:",
  "- Amounts in integer IDR minor units (e.g. Rp 45.000 = 45000).",
  "- NEVER fabricate any unreadable or missing value. Return null and include field name in unresolved_fields.",
  "- Return valid JSON only with keys: merchant, occurred_date (YYYY-MM-DD or null), occurred_time (HH:MM or null), total_minor, tax_minor, service_charge_minor, discount_minor, payment_method_hint, receipt_number, suggested_category_name, line_items ([{name, quantity, amount_minor}]), unresolved_fields (string[]).",
  'Allowed category suggestions: ["Coffee & Drinks", "Shopping", "Food & Dining"]',
].join("\n");

async function runCli() {
  const providerArg = process.argv.find((a) => a.startsWith("--provider="))?.split("=")[1];
  const provider = (providerArg || "mock").trim().toLowerCase();

  if (provider !== "mock" && provider !== "gemini" && provider !== "deepseek") {
    console.error("REFUSED: Unknown --provider value. Allowed: mock, gemini, deepseek.");
    process.exit(2);
  }

  if (provider === "gemini" && !process.env.GEMINI_API_KEY?.trim()) {
    console.error("REFUSED: --provider=gemini requested without GEMINI_API_KEY.");
    process.exit(2);
  }

  if (provider === "deepseek" && !process.env.DEEPSEEK_API_KEY?.trim()) {
    console.error("REFUSED: --provider=deepseek requested without DEEPSEEK_API_KEY.");
    process.exit(2);
  }

  const deepseekModel = process.env.DEEPSEEK_MODEL?.trim() || "deepseek-flash";
  if (provider === "deepseek" && !DEEPSEEK_VISION_MODELS.has(deepseekModel)) {
    console.error("REFUSED: Selected DEEPSEEK_MODEL does not support receipt vision.");
    process.exit(2);
  }

  const fixturePath = path.resolve(process.cwd(), "eval/fixtures/synthetic-receipts.json");
  const fixtures = JSON.parse(fs.readFileSync(fixturePath, "utf8")) as Array<
    SyntheticReceiptFixture & { expected: SyntheticReceiptExpected }
  >;

  const fieldHits = new Map<string, number>();
  let totalCases = 0;
  let skippedCases = 0;
  let totalFabrications = 0;
  let scoreSum = 0;
  let maxScoreSum = 0;

  for (const fx of fixtures) {
    const mimeType = fx.mime_type || "image/png";
    if (provider === "deepseek" && mimeType === "application/pdf") {
      skippedCases += 1;
      console.log(`[SKIP] ${fx.id}: reason=pdf_not_supported_by_provider`);
      continue;
    }

    let output: ReceiptCandidateOutput;
    if (provider === "gemini") {
      const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
      const bytes = generateSyntheticReceiptBytes(fx);
      const base64 = Buffer.from(bytes).toString("base64");
      const resGemini = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": process.env.GEMINI_API_KEY!.trim(),
          },
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [
                  { text: EVAL_PROMPT },
                  { inlineData: { mimeType, data: base64 } },
                ],
              },
            ],
            generationConfig: { temperature: 0.1, responseMimeType: "application/json" },
          }),
          signal: AbortSignal.timeout(20_000),
        }
      );
      if (!resGemini.ok) {
        throw new Error(`Gemini eval HTTP ${resGemini.status}`);
      }
      const rawBody = await readBoundedResponseText(resGemini);
      const payload = JSON.parse(rawBody) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      output = JSON.parse(
        payload.candidates?.[0]?.content?.parts?.[0]?.text || "{}"
      ) as ReceiptCandidateOutput;
    } else if (provider === "deepseek") {
      const bytes = generateSyntheticReceiptBytes(fx);
      const base64 = Buffer.from(bytes).toString("base64");
      const resDeepSeek = await fetch(DEEPSEEK_EVAL_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY!.trim()}`,
        },
        body: JSON.stringify({
          model: deepseekModel,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: EVAL_PROMPT },
                { type: "image_url", image_url: { url: `data:${mimeType};base64,${base64}` } },
              ],
            },
          ],
          response_format: { type: "json_object" },
          temperature: 0.1,
          max_tokens: 1200,
        }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!resDeepSeek.ok) {
        throw new Error(`DeepSeek eval HTTP ${resDeepSeek.status}`);
      }
      const rawBody = await readBoundedResponseText(resDeepSeek);
      const payload = JSON.parse(rawBody) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      output = JSON.parse(
        payload.choices?.[0]?.message?.content || "{}"
      ) as ReceiptCandidateOutput;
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
    `OVERALL SCORE: ${scoreSum.toFixed(1)} / ${maxScoreSum} | EVALUATED: ${totalCases} | SKIPPED: ${skippedCases} | FABRICATIONS: ${totalFabrications} | PROVIDER: ${provider}`
  );

  if (totalFabrications > 0) {
    process.exit(1);
  }
}

const isMain = process.argv[1]?.endsWith("receipt-eval.ts");
if (isMain) {
  runCli().catch((err) => {
    const safeMsg = err instanceof Error ? err.message : "Eval failed";
    console.error(`EVAL_FAILED: ${safeMsg}`);
    process.exit(1);
  });
}
