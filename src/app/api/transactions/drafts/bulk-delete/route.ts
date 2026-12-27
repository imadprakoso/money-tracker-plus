import { NextRequest } from "next/server";
import { z } from "zod";
import { DomainError } from "@/domain/errors";
import type { BulkDraftDeleteResponse, BulkDraftItemResult } from "@/domain/draft-review";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { applyNoStoreHeaders, noStoreJson } from "@/lib/http";

const BulkDeleteSchema = z
  .object({
    ids: z.array(z.string().uuid()).min(1).max(100),
  })
  .strict();

export async function POST(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return applyNoStoreHeaders(auth.response);

  const rawBody = await req.json().catch(() => null);
  const parsed = BulkDeleteSchema.safeParse(rawBody);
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
  let deletedCount = 0;
  let failedCount = 0;

  for (const id of uniqueIds) {
    try {
      const existing = await repo.getTransaction(auth.user.id, id);
      if (!existing) {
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

      if (
        existing.status !== "draft" ||
        existing.voided_at ||
        existing.reverses_transaction_id
      ) {
        failedCount += 1;
        results.push({
          id,
          ok: false,
          status: "failed",
          code: "cannot_delete_posted",
          error: "Hanya draf pending yang dapat dihapus.",
        });
        continue;
      }

      const deleted = await repo.softDeleteTransaction(auth.user.id, id, auth.user.id);
      if (!deleted) {
        failedCount += 1;
        results.push({
          id,
          ok: false,
          status: "failed",
          code: "not_found",
          error: "Draf tidak ditemukan atau sudah berubah status.",
        });
        continue;
      }

      deletedCount += 1;
      results.push({
        id,
        ok: true,
        status: "deleted",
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
          code: "delete_failed",
          error: err instanceof Error ? err.message : "Gagal menghapus draf.",
        });
      }
    }
  }

  const responseBody: BulkDraftDeleteResponse = {
    total_requested: uniqueIds.length,
    deleted_count: deletedCount,
    failed_count: failedCount,
    results,
  };

  return noStoreJson(responseBody, { status: 200 });
}
