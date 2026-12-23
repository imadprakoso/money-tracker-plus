import { NextRequest } from "next/server";
import { z } from "zod";
import { assertValidUuid } from "@/domain/errors";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { applyNoStoreHeaders, noStoreJson, toErrorResponse, verifySameOrigin } from "@/lib/http";

const ReverseReconciliationSchema = z.object({
  reason: z.string().trim().min(1, "Alasan pembalikan rekonsiliasi wajib diisi.").max(300),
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
    const parsed = ReverseReconciliationSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return noStoreJson({ error: parsed.error.flatten() }, { status: 400 });
    }

    const repo = await getRepository();
    const result = await repo.reverseReconciliation(
      auth.user.id,
      validId,
      parsed.data.reason,
      auth.user.id
    );
    return noStoreJson(
      { original: result.original, reversal: result.reversal },
      { status: 201 }
    );
  } catch (err) {
    return applyNoStoreHeaders(toErrorResponse(err, 500));
  }
}
