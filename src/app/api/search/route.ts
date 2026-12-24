import { NextRequest } from "next/server";
import {
  normalizeSearchQuery,
  parseSearchAmountMinor,
  parseSearchLimit,
} from "@/domain/search";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { applyNoStoreHeaders, noStoreJson, toErrorResponse } from "@/lib/http";
import { enforceServerRateLimit } from "@/lib/rate-limit/server";

export async function GET(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return applyNoStoreHeaders(auth.response);

  const rawQuery = req.nextUrl.searchParams.get("q");
  const query = normalizeSearchQuery(rawQuery);
  if (!query) {
    return noStoreJson(
      {
        code: "missing_information",
        error: "Kata kunci pencarian wajib diisi (1–100 karakter).",
      },
      { status: 400 }
    );
  }

  const limit = parseSearchLimit(req.nextUrl.searchParams.get("limit"));
  const limited = await enforceServerRateLimit(
    `search:${auth.user.id}`,
    120,
    60,
    "Terlalu banyak pencarian. Coba lagi sebentar."
  );
  if (limited) return applyNoStoreHeaders(limited);

  try {
    const amountMinor = parseSearchAmountMinor(query);
    const repo = await getRepository();
    const result = await repo.globalSearch(auth.user.id, {
      query,
      amountMinor,
      limit,
    });
    return noStoreJson({ query, ...result });
  } catch (err) {
    return applyNoStoreHeaders(toErrorResponse(err, 500));
  }
}
