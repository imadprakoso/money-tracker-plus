import { NextRequest, NextResponse } from "next/server";
import { assertValidUuid } from "@/domain/errors";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { toErrorResponse } from "@/lib/http";

export async function GET(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  try {
    const sp = req.nextUrl.searchParams;
    const limitRaw = Number(sp.get("limit") || "50");
    const limit = Number.isFinite(limitRaw)
      ? Math.max(1, Math.min(200, Math.floor(limitRaw)))
      : 50;
    const entityType = sp.get("entity_type")?.trim() || undefined;
    const entityIdRaw = sp.get("entity_id")?.trim() || undefined;
    const entityId = entityIdRaw ? assertValidUuid(entityIdRaw, "entity_id") : undefined;

    const repo = await getRepository();
    const auditLogs = await repo.listAuditLogs(auth.user.id, limit, {
      entityType,
      entityId,
    });
    return NextResponse.json({ audit_logs: auditLogs });
  } catch (err) {
    return toErrorResponse(err, 400);
  }
}
