import { NextResponse } from "next/server";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";

export async function GET() {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  const repo = await getRepository();
  const receipts = await repo.listReceiptUploads(auth.user.id);
  return NextResponse.json({
    receipts: receipts.map((r) => ({ ...r, storage_path: null })),
  });
}
