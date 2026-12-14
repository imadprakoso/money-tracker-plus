import { NextRequest, NextResponse } from "next/server";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { verifyReceiptDownloadToken } from "@/lib/security";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  const repo = await getRepository();

  // Issue short-lived signed URL (<= 120s) without downloading bytes yet
  if (req.nextUrl.searchParams.get("mode") === "signed") {
    const ttlParam = Number(req.nextUrl.searchParams.get("ttl") || "60");
    const ttl = Number.isFinite(ttlParam) ? ttlParam : 60;
    const signed = await repo.createSignedReceiptUrl(auth.user.id, id, ttl);
    if (!signed) {
      return NextResponse.json({ error: "Receipt not found or unauthorized" }, { status: 404 });
    }
    return NextResponse.json(signed, {
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  // If short-lived signed token is presented, validate expiry and owner binding strictly
  const token = req.nextUrl.searchParams.get("token");
  if (token !== null) {
    const verified = verifyReceiptDownloadToken(token, id, auth.user.id);
    if (!verified) {
      return NextResponse.json(
        { error: "Signed receipt URL expired or invalid" },
        { status: 401 }
      );
    }
  }

  const data = await repo.readReceiptBytes(auth.user.id, id);
  if (!data) {
    return NextResponse.json({ error: "Receipt not found or unauthorized" }, { status: 404 });
  }

  return new NextResponse(Buffer.from(data.bytes), {
    status: 200,
    headers: {
      "Content-Type": data.mimeType,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  const repo = await getRepository();
  const ok = await repo.deleteReceiptBinary(auth.user.id, id, "deleted");
  if (!ok) {
    return NextResponse.json({ error: "Receipt not found" }, { status: 404 });
  }
  return NextResponse.json({ deleted: true });
}
