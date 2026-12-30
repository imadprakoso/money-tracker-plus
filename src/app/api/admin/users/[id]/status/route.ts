import { NextRequest } from "next/server";
import { NotFoundError, ValidationError } from "@/domain/errors";
import { requireAdminUser } from "@/lib/admin/auth";
import { adminSetUserStatus } from "@/lib/admin/service";
import { AdminUpdateStatusSchema } from "@/lib/admin/types";
import { noStoreJson } from "@/lib/http";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminUser(req);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  const parsed = AdminUpdateStatusSchema.safeParse(
    await req.json().catch(() => null)
  );
  if (!parsed.success) {
    return noStoreJson(
      {
        code: "invalid_payload",
        error: parsed.error.issues[0]?.message ?? "Status akun tidak valid.",
      },
      { status: 400 }
    );
  }

  try {
    const user = await adminSetUserStatus({
      adminUserId: auth.admin.id,
      targetUserId: id,
      nextStatus: parsed.data.status,
      reason: parsed.data.reason,
    });
    return noStoreJson({ user });
  } catch (err) {
    if (err instanceof ValidationError) {
      return noStoreJson(
        { code: "self_action_forbidden", error: err.message },
        { status: 400 }
      );
    }
    if (err instanceof NotFoundError) {
      return noStoreJson({ error: err.message }, { status: 404 });
    }
    return noStoreJson(
      {
        error:
          err instanceof Error
            ? err.message
            : "Gagal memperbarui status akun.",
      },
      { status: 500 }
    );
  }
}
