import { NextRequest } from "next/server";
import { z } from "zod";
import { assertValidUuid } from "@/domain/errors";
import { DEFAULT_BUSINESS_TIMEZONE } from "@/domain/reconciliation";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { applyNoStoreHeaders, noStoreJson, toErrorResponse, verifySameOrigin } from "@/lib/http";

const CreateDraftSchema = z.object({
  account_id: z.string().min(1),
  cutoff_at: z.string().trim().min(1).max(64),
  business_timezone: z.string().trim().default(DEFAULT_BUSINESS_TIMEZONE),
  real_balance_minor: z.number().int().refine(Number.isSafeInteger, "Must be safe integer"),
  reason_code: z.enum([
    "opening_gap",
    "missing_transactions",
    "bank_fee_or_interest",
    "statement_sync",
    "liability_statement_sync",
    "other",
  ]),
  note: z.string().trim().max(500).optional(),
});

export async function GET(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return applyNoStoreHeaders(auth.response);

  try {
    const rawAccountId = req.nextUrl.searchParams.get("accountId");
    const accountId = rawAccountId ? assertValidUuid(rawAccountId, "account_id") : undefined;
    const repo = await getRepository();
    const reconciliations = await repo.listReconciliations(auth.user.id, accountId);
    return noStoreJson({ reconciliations });
  } catch (err) {
    return applyNoStoreHeaders(toErrorResponse(err, 500));
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return applyNoStoreHeaders(auth.response);

  if (!verifySameOrigin(req)) {
    return noStoreJson(
      { code: "forbidden_origin", error: "Asal permintaan tidak diizinkan." },
      { status: 403 }
    );
  }

  try {
    const parsed = CreateDraftSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return noStoreJson({ error: parsed.error.flatten() }, { status: 400 });
    }

    const accountId = assertValidUuid(parsed.data.account_id, "account_id");
    const repo = await getRepository();
    const reconciliation = await repo.createReconciliationDraft(
      auth.user.id,
      {
        account_id: accountId,
        cutoff_at: parsed.data.cutoff_at,
        business_timezone: parsed.data.business_timezone,
        real_balance_minor: parsed.data.real_balance_minor,
        reason_code: parsed.data.reason_code,
        note: parsed.data.note,
      },
      auth.user.id
    );
    return noStoreJson({ reconciliation }, { status: 201 });
  } catch (err) {
    return applyNoStoreHeaders(toErrorResponse(err, 500));
  }
}
