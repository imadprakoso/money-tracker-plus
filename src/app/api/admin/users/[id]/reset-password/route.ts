import { NextRequest } from "next/server";
import { NotFoundError } from "@/domain/errors";
import { requireAdminUser } from "@/lib/admin/auth";
import { adminSendPasswordReset } from "@/lib/admin/service";
import { resolveSafeAuthOrigin } from "@/lib/auth-redirect";
import { noStoreJson } from "@/lib/http";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminUser(req);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  try {
    const result = await adminSendPasswordReset({
      adminUserId: auth.admin.id,
      targetUserId: id,
      origin: resolveSafeAuthOrigin(req),
    });
    return noStoreJson({
      ok: true,
      email: result.email,
      message: "Tautan atur ulang kata sandi telah dikirim.",
    });
  } catch (err) {
    if (err instanceof NotFoundError) {
      return noStoreJson({ error: err.message }, { status: 404 });
    }
    return noStoreJson(
      {
        error:
          err instanceof Error
            ? err.message
            : "Gagal mengirim email reset kata sandi.",
      },
      { status: 500 }
    );
  }
}
