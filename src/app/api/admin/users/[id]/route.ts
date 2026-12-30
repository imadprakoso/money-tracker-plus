import { NextRequest } from "next/server";
import { NotFoundError } from "@/domain/errors";
import { requireAdminUser } from "@/lib/admin/auth";
import { getAdminUserDetail } from "@/lib/admin/service";
import { noStoreJson } from "@/lib/http";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminUser(req);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  try {
    const detail = await getAdminUserDetail(id);
    return noStoreJson(detail);
  } catch (err) {
    if (err instanceof NotFoundError) {
      return noStoreJson({ error: err.message }, { status: 404 });
    }
    return noStoreJson(
      {
        error:
          err instanceof Error
            ? err.message
            : "Gagal memuat detail pengguna.",
      },
      { status: 500 }
    );
  }
}
