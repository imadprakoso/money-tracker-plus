import { NextRequest } from "next/server";
import { ConflictError } from "@/domain/errors";
import { requireAdminUser } from "@/lib/admin/auth";
import { adminCreateUser, getAdminUsersPage } from "@/lib/admin/service";
import {
  AdminCreateUserSchema,
  type AccountStatus,
} from "@/lib/admin/types";
import { noStoreJson } from "@/lib/http";

export async function GET(req: NextRequest) {
  const auth = await requireAdminUser(req);
  if ("response" in auth) return auth.response;

  const sp = req.nextUrl.searchParams;
  const search = sp.get("search") ?? "";
  const rawStatus = sp.get("status") ?? "all";
  const status: "all" | AccountStatus =
    rawStatus === "active" || rawStatus === "suspended" ? rawStatus : "all";
  const rawAi = sp.get("ai") ?? "all";
  const ai: "all" | "enabled" | "disabled" =
    rawAi === "enabled" || rawAi === "disabled" ? rawAi : "all";
  const sort: "newest" | "oldest" =
    sp.get("sort") === "oldest" ? "oldest" : "newest";
  const page = Number(sp.get("page") ?? "1") || 1;
  const pageSize = Number(sp.get("page_size") ?? "20") || 20;

  try {
    const result = await getAdminUsersPage({
      search,
      status,
      ai,
      sort,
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
            : "Gagal memuat daftar pengguna.",
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminUser(req);
  if ("response" in auth) return auth.response;

  const rawBody = await req.json().catch(() => null);
  const parsed = AdminCreateUserSchema.safeParse(rawBody);
  if (!parsed.success) {
    return noStoreJson(
      {
        code: "invalid_payload",
        error: parsed.error.issues[0]?.message ?? "Data pengguna tidak valid.",
      },
      { status: 400 }
    );
  }

  try {
    const idempotencyKey =
      parsed.data.idempotency_key ||
      req.headers.get("idempotency-key")?.trim() ||
      undefined;
    const result = await adminCreateUser({
      adminUserId: auth.admin.id,
      fullName: parsed.data.full_name,
      email: parsed.data.email,
      password: parsed.data.password,
      aiReceiptScan: parsed.data.ai_receipt_scan,
      idempotencyKey,
    });
    return noStoreJson(result, { status: result.deduplicated ? 200 : 201 });
  } catch (err) {
    if (err instanceof ConflictError) {
      return noStoreJson(
        { code: "email_exists", error: err.message },
        { status: 409 }
      );
    }
    return noStoreJson(
      {
        code: "create_user_failed",
        error:
          err instanceof Error ? err.message : "Gagal membuat akun pengguna.",
      },
      { status: 500 }
    );
  }
}
