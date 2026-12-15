import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { assertValidUuid, NotFoundError } from "@/domain/errors";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { toErrorResponse } from "@/lib/http";
import { verifyReceiptDownloadToken } from "@/lib/security";

const PatchReceiptMetadataSchema = z.object({
  original_filename: z.string().trim().min(1).max(160).optional(),
  retention_policy: z
    .enum(["keep", "delete_after_extraction", "delete_after_confirm"])
    .optional(),
});

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  try {
    const { id } = await context.params;
    const validId = assertValidUuid(id, "receipt_id");
    const repo = await getRepository();
    const mode = req.nextUrl.searchParams.get("mode");

    if (mode === "metadata") {
      const receipt = await repo.getReceiptWithLink(auth.user.id, validId);
      if (!receipt) {
        throw new NotFoundError("Receipt not found or unauthorized");
      }
      return NextResponse.json(
        { receipt: { ...receipt, storage_path: null } },
        { headers: { "Cache-Control": "private, no-store" } }
      );
    }

    // Issue short-lived signed URL (<= 120s) without downloading bytes yet
    if (mode === "signed") {
      const ttlParam = Number(req.nextUrl.searchParams.get("ttl") || "60");
      const ttl = Number.isFinite(ttlParam) ? ttlParam : 60;
      const signed = await repo.createSignedReceiptUrl(auth.user.id, validId, ttl);
      if (!signed) {
        throw new NotFoundError("Receipt not found or unauthorized");
      }
      return NextResponse.json(signed, {
        headers: { "Cache-Control": "private, no-store" },
      });
    }

    // If short-lived signed token is presented, validate expiry and owner binding strictly
    const token = req.nextUrl.searchParams.get("token");
    if (token !== null) {
      const verified = verifyReceiptDownloadToken(token, validId, auth.user.id);
      if (!verified) {
        return NextResponse.json(
          { error: "Signed receipt URL expired or invalid" },
          { status: 401 }
        );
      }
    }

    const data = await repo.readReceiptBytes(auth.user.id, validId);
    if (!data) {
      throw new NotFoundError("Receipt not found or unauthorized");
    }

    return new NextResponse(Buffer.from(data.bytes), {
      status: 200,
      headers: {
        "Content-Type": data.mimeType,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return toErrorResponse(err, 400);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  try {
    const { id } = await context.params;
    const validId = assertValidUuid(id, "receipt_id");
    const parsed = PatchReceiptMetadataSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
    }

    const repo = await getRepository();
    const receipt = await repo.updateReceiptMetadata(auth.user.id, validId, parsed.data);
    if (!receipt) {
      throw new NotFoundError("Receipt not found");
    }
    return NextResponse.json({ receipt: { ...receipt, storage_path: null } });
  } catch (err) {
    return toErrorResponse(err, 400);
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  try {
    const { id } = await context.params;
    const validId = assertValidUuid(id, "receipt_id");
    const repo = await getRepository();
    const ok = await repo.deleteReceiptSafe(auth.user.id, validId);
    if (!ok) {
      throw new NotFoundError("Receipt not found");
    }
    return NextResponse.json({ deleted: true });
  } catch (err) {
    return toErrorResponse(err, 400);
  }
}
