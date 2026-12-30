import { NextRequest } from "next/server";
import { requireAdminUser } from "@/lib/admin/auth";
import { getAdminOverview } from "@/lib/admin/service";
import type { AdminPeriod } from "@/lib/admin/types";
import { noStoreJson } from "@/lib/http";

export async function GET(req: NextRequest) {
  const auth = await requireAdminUser(req);
  if ("response" in auth) return auth.response;

  const rawPeriod = req.nextUrl.searchParams.get("period") ?? "30d";
  const period: AdminPeriod =
    rawPeriod === "90d" || rawPeriod === "all" ? rawPeriod : "30d";

  try {
    const overview = await getAdminOverview(period);
    return noStoreJson(overview);
  } catch (err) {
    return noStoreJson(
      {
        error:
          err instanceof Error
            ? err.message
            : "Gagal memuat ringkasan admin.",
      },
      { status: 500 }
    );
  }
}
