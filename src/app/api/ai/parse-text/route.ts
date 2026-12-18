import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/auth";
import { AiUnavailableError, ConfigurationError } from "@/lib/config";
import { getRepository } from "@/lib/data";
import { getAiProviderForUser } from "@/lib/ai";
import { enforceServerRateLimit } from "@/lib/rate-limit/server";
import { detectPossibleDuplicate } from "@/domain/ledger";
import { toLocalDate } from "@/domain/dates";

const ParseTextSchema = z.object({
  text: z.string().min(2).max(500),
});

/**
 * Parses natural-language Indonesian/English transaction text into a reviewable draft preview.
 * Never posts directly. Fails closed in production if AI is unconfigured.
 */
export async function POST(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  const parsed = ParseTextSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Masukkan kalimat transaksi terlebih dahulu." },
      { status: 400 }
    );
  }

  const repo = await getRepository();
  let ai;
  try {
    ai = await getAiProviderForUser(auth.user.id);
  } catch (err) {
    if (err instanceof AiUnavailableError || err instanceof ConfigurationError) {
      return NextResponse.json(
        { code: err.code, error: err.message },
        { status: err.statusCode }
      );
    }
    throw err;
  }

  const rateLimitRes = await enforceServerRateLimit(
    `ai-text:${auth.user.id}`,
    40,
    60,
    "Terlalu banyak permintaan AI. Tunggu sebentar."
  );
  if (rateLimitRes) return rateLimitRes;

  const [accounts, categories, transactions] = await Promise.all([
    repo.listAccounts(auth.user.id, false),
    repo.listCategories(auth.user.id, false),
    repo.listTransactions(auth.user.id),
  ]);

  try {
    const extracted = await ai.parseNaturalLanguage({
      text: parsed.data.text,
      accounts,
      categories,
    });

    const duplicateCheck =
      extracted.amount_minor && extracted.local_date
        ? detectPossibleDuplicate(
            {
              local_date: extracted.local_date,
              amount_minor: extracted.amount_minor,
              type: extracted.type,
              account_id: extracted.account_id,
              merchant: extracted.merchant,
              description: extracted.description,
            },
            transactions
          )
        : { duplicate: false };

    await repo.logAiExtractionJob(auth.user.id, {
      provider: ai.providerName,
      model: ai.modelName,
      input_kind: "text",
      status: extracted.missing_fields.length === 0 ? "succeeded" : "partial",
      confidence: extracted.field_confidence.amount ?? null,
      output_json: null,
      error_code: null,
    });

    return NextResponse.json({
      draft: {
        ...extracted,
        local_date: extracted.local_date ?? toLocalDate(new Date()),
      },
      duplicate_check: duplicateCheck,
      provider: ai.providerName,
    });
  } catch {
    return NextResponse.json(
      { code: "extraction_failed", error: "Gagal mengekstrak teks transaksi." },
      { status: 422 }
    );
  }
}
