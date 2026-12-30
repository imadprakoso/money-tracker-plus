import { NextRequest } from "next/server";
import { requireAdminUser } from "@/lib/admin/auth";
import { listAdminActivity } from "@/lib/admin/service";
import { ADMIN_AUDIT_ACTIONS, type AdminAuditAction } from "@/lib/admin/types";
import { noStoreJson } from "@/lib/http";

export async function GET(req: NextRequest) {
  const auth = await requireAdminUser(req);
  if ("response" in auth) return auth.response;

  const sp = req.nextUrl.searchParams;
  const rawAction = sp.get("action") ?? "all";
  const action: AdminAuditAction | "all" = (
    ADMIN_AUDIT_ACTIONS as readonly string[]
  ).includes(rawAction)
    ? (rawAction as AdminAuditAction)
    : "all";
  const targetUserId = sp.get("target_user_id") || undefined;
  const page = Number(sp.get("page") ?? "1") || 1;
  const pageSize = Number(sp.get("page_size") ?? "25") || 25;

  try {
    const result = await listAdminActivity({
      action,
      targetUserId,
      page,
      pageSize,
    });
    return noStoreJson(result);
  } catch (err) {
    return noStoreJson(
      {
        error:
          err instanceof Error
            ? err.message
            : "Gagal memuat log aktivitas admin.",
      },
      { status: 500 }
    );
  }
}
