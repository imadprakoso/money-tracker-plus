import { NextRequest } from "next/server";
import { NotFoundError } from "@/domain/errors";
import { requireAdminUser } from "@/lib/admin/auth";
import { adminSetFeatureEntitlement } from "@/lib/admin/service";
import { AdminUpdateEntitlementSchema } from "@/lib/admin/types";
import { noStoreJson } from "@/lib/http";

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminUser(req);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  const parsed = AdminUpdateEntitlementSchema.safeParse(
    await req.json().catch(() => null)
  );
  if (!parsed.success) {
    return noStoreJson(
      {
        code: "invalid_payload",
        error: "Permintaan perubahan akses fitur tidak valid.",
      },
      { status: 400 }
    );
  }

  try {
    const user = await adminSetFeatureEntitlement({
      adminUserId: auth.admin.id,
      targetUserId: id,
      featureKey: parsed.data.feature_key,
      enabled: parsed.data.enabled,
    });
    return noStoreJson({ user });
  } catch (err) {
    if (err instanceof NotFoundError) {
      return noStoreJson({ error: err.message }, { status: 404 });
    }
    return noStoreJson(
      {
        error:
          err instanceof Error
            ? err.message
            : "Gagal memperbarui akses fitur.",
      },
      { status: 500 }
    );
  }
}
