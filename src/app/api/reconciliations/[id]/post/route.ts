import { NextRequest } from "next/server";
import { z } from "zod";
import { assertValidUuid } from "@/domain/errors";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { applyNoStoreHeaders, noStoreJson, toErrorResponse, verifySameOrigin } from "@/lib/http";

const PostReconciliationSchema = z.object({
  expected_ledger_balance_minor: z.number().int().refine(Number.isSafeInteger, "Must be safe integer"),
  expected_real_balance_minor: z.number().int().refine(Number.isSafeInteger, "Must be safe integer"),
  expected_version: z.number().int().min(1),
  expected_fingerprint: z.string().trim().min(1).max(512),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSessionUser();
  if ("response" in auth) return applyNoStoreHeaders(auth.response);

  if (!verifySameOrigin(req)) {
    return noStoreJson(
      { code: "forbidden_origin", error: "Asal permintaan tidak diizinkan." },
      { status: 403 }
    );
  }

  try {
    const { id } = await context.params;
    const validId = assertValidUuid(id, "reconciliation_id");
    const parsed = PostReconciliationSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return noStoreJson({ error: parsed.error.flatten() }, { status: 400 });
    }

    const repo = await getRepository();
    const reconciliation = await repo.postReconciliation(
      auth.user.id,
      validId,
      parsed.data,
      auth.user.id
    );
    return noStoreJson({ reconciliation });
  } catch (err) {
    return applyNoStoreHeaders(toErrorResponse(err, 500));
  }
}
