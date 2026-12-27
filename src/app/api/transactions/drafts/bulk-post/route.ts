import { NextRequest } from "next/server";
import { z } from "zod";
import { DomainError } from "@/domain/errors";
import type { BulkDraftItemResult, BulkDraftPostResponse } from "@/domain/draft-review";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { applyNoStoreHeaders, noStoreJson } from "@/lib/http";

const BulkPostSchema = z
  .object({
    ids: z.array(z.string().uuid()).min(1).max(100),
  })
  .strict();

export async function POST(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return applyNoStoreHeaders(auth.response);

  const rawBody = await req.json().catch(() => null);
  const parsed = BulkPostSchema.safeParse(rawBody);
  if (!parsed.success) {
    return noStoreJson(
      {
        error: "Daftar ID draf tidak valid (wajib 1–100 UUID valid).",
        code: "invalid_ids",
      },
      { status: 400 }
    );
  }

  const uniqueIds = Array.from(new Set(parsed.data.ids));
  const repo = await getRepository();

  const results: BulkDraftItemResult[] = [];
  let postedCount = 0;
  let alreadyPostedCount = 0;
  let failedCount = 0;

  for (const id of uniqueIds) {
    try {
      const res = await repo.postDraftIfPending(auth.user.id, id, auth.user.id);
      if (!res) {
        failedCount += 1;
        results.push({
          id,
          ok: false,
          status: "failed",
          code: "not_found",
          error: "Draf tidak ditemukan.",
        });
        continue;
      }

      if (res.already_posted) {
        alreadyPostedCount += 1;
        results.push({
          id,
          ok: false,
          status: "already_posted",
          code: "already_posted",
          error: "Transaksi sudah diposting sebelumnya.",
          transaction_id: res.transaction.id,
        });
        continue;
      }

      if (res.transaction.receipt_id) {
        const rec = await repo.getReceiptUpload(auth.user.id, res.transaction.receipt_id);
        if (rec && rec.retention_policy === "delete_after_confirm") {
          await repo.deleteReceiptBinary(auth.user.id, rec.id, "confirmed");
        }
      }

      postedCount += 1;
      results.push({
        id,
        ok: true,
        status: "posted",
        transaction_id: res.transaction.id,
      });
    } catch (err) {
      failedCount += 1;
      if (err instanceof DomainError) {
        results.push({
          id,
          ok: false,
          status: "failed",
          code: err.code,
          error: err.message,
        });
      } else {
        results.push({
          id,
          ok: false,
          status: "failed",
          code: "post_failed",
          error: err instanceof Error ? err.message : "Gagal memposting draf.",
        });
      }
    }
  }

  const responseBody: BulkDraftPostResponse = {
    total_requested: uniqueIds.length,
    posted_count: postedCount,
    already_posted_count: alreadyPostedCount,
    failed_count: failedCount,
    results,
  };

  return noStoreJson(responseBody, { status: 200 });
}
