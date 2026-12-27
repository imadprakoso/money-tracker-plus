import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { parseTransactionPageQuery } from "@/lib/data/transaction-cursor";
import { detectPossibleDuplicate, filterTransactions } from "@/domain/ledger";
import { hasProvenanceFields } from "@/domain/provenance";
import {
  DEFAULT_TIMEZONE,
  isValidExplicitIsoTimestamp,
  isValidIsoDate,
  toLocalDate,
} from "@/domain/dates";
import { applyNoStoreHeaders, noStoreJson, toErrorResponse } from "@/lib/http";

const SplitSchema = z.object({
  category_id: z.string().uuid().nullable(),
  amount_minor: z.number().int().positive(),
  description: z.string().max(160).optional(),
});

const CreateTransactionSchema = z.object({
  local_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .default(() => toLocalDate(new Date())),
  occurred_at: z.string().optional(),
  type: z.enum(["income", "expense", "transfer", "adjustment"]),
  status: z.enum(["draft", "posted"]).default("posted"),
  is_expected: z.boolean().optional(),
  is_refund: z.boolean().optional(),
  adjustment_direction: z.enum(["credit", "debit"]).nullable().optional(),
  account_id: z.string().uuid(),
  destination_account_id: z.string().uuid().nullable().optional(),
  amount_minor: z.number().int().positive(),
  currency: z.enum(["IDR", "USD", "SGD", "JPY"]).default("IDR"),
  category_id: z.string().uuid().nullable().optional(),
  merchant: z.string().max(160).nullable().optional(),
  description: z.string().max(240).default(""),
  notes: z.string().max(1000).default(""),
  input_source: z
    .enum([
      "manual",
      "nlp",
      "receipt",
      "shortcut_text",
      "shortcut_voice",
      "shortcut_form",
      "shortcut_image",
      "csv_import",
      "system",
    ])
    .default("manual"),
  ai_confidence: z.number().min(0).max(1).nullable().optional(),
  ai_field_confidence: z.record(z.string(), z.number()).nullable().optional(),
  receipt_id: z.string().uuid().nullable().optional(),
  idempotency_key: z.string().max(120).nullable().optional(),
  tags: z.array(z.string().max(40)).optional(),
  splits: z.array(SplitSchema).optional(),
});

export async function GET(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return applyNoStoreHeaders(auth.response);

  const sp = req.nextUrl.searchParams;
  const paginationMode = sp.get("pagination");

  if (paginationMode !== null && paginationMode !== "") {
    if (paginationMode !== "cursor") {
      return noStoreJson(
        { error: "Parameter pagination tidak valid. Gunakan pagination=cursor." },
        { status: 400 }
      );
    }
    try {
      const query = parseTransactionPageQuery(sp);
      const repo = await getRepository();
      const result = await repo.listTransactionsPage(auth.user.id, query);
      return noStoreJson({
        response_version: 2,
        transactions: result.transactions,
        page: {
          limit: query.limit,
          total_count: result.total_count,
          draft_count: result.draft_count ?? 0,
          next_cursor: result.next_cursor,
          has_more: result.has_more,
        },
      });
    } catch (err) {
      return applyNoStoreHeaders(toErrorResponse(err, 400));
    }
  }

  const repo = await getRepository();
  const viewRaw = sp.has("view") ? sp.get("view") ?? "" : undefined;
  if (
    viewRaw !== undefined &&
    viewRaw !== "active" &&
    viewRaw !== "drafts" &&
    viewRaw !== "audit"
  ) {
    return noStoreJson(
      { error: "Parameter view tidak valid. Gunakan active, drafts, atau audit." },
      { status: 400 }
    );
  }
  const all = await repo.listTransactions(auth.user.id);

  const filtered = filterTransactions(all, {
    startDate: sp.get("startDate") || undefined,
    endDate: sp.get("endDate") || undefined,
    accountId: sp.get("accountId") || undefined,
    categoryId: sp.get("categoryId") || undefined,
    type: (sp.get("type") as "income" | "expense" | "transfer" | "adjustment") || undefined,
    status: (sp.get("status") as "draft" | "posted" | "voided") || undefined,
    view: viewRaw,
    tag: sp.get("tag") || undefined,
    search: sp.get("search") || undefined,
  });

  return NextResponse.json({ transactions: filtered });
}

export async function POST(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  const rawBody = await req.json().catch(() => null);
  // Import provenance fields (source_system, source_external_id, migration_batch_id,
  // source_checksum) are server-only metadata written by separately reviewed migration
  // workers. The public POST /api/transactions endpoint is not the migration entry point.
  if (hasProvenanceFields(rawBody)) {
    return NextResponse.json(
      { error: "Metadata provenance impor hanya dapat ditulis melalui jalur migrasi server." },
      { status: 400 }
    );
  }

  const parsed = CreateTransactionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const data = parsed.data;
  if (!isValidIsoDate(data.local_date)) {
    return NextResponse.json(
      { error: "Tanggal transaksi (local_date) tidak valid." },
      { status: 400 }
    );
  }
  if (data.occurred_at !== undefined) {
    if (!isValidExplicitIsoTimestamp(data.occurred_at)) {
      return NextResponse.json(
        {
          error:
            "Waktu transaksi (occurred_at) harus berupa ISO-8601 valid dengan offset eksplisit atau Z.",
        },
        { status: 400 }
      );
    }
    if (toLocalDate(data.occurred_at, DEFAULT_TIMEZONE) !== data.local_date) {
      return NextResponse.json(
        {
          error:
            "Tanggal pada waktu transaksi (occurred_at) di zona Asia/Jakarta tidak sesuai dengan local_date.",
        },
        { status: 400 }
      );
    }
  }
  if (data.type === "adjustment" && !data.description.trim() && !data.notes.trim()) {
    return NextResponse.json(
      { error: "Transaksi penyesuaian (adjustment) wajib menyertakan alasan pada keterangan atau catatan." },
      { status: 400 }
    );
  }
  if (data.splits && data.splits.length > 0) {
    const splitSum = data.splits.reduce((s, x) => s + x.amount_minor, 0);
    if (splitSum !== data.amount_minor) {
      return NextResponse.json(
        { error: "Total split transaksi harus sama dengan nominal transaksi." },
        { status: 400 }
      );
    }
  }

  const repo = await getRepository();
  const existing = await repo.listTransactions(auth.user.id);
  const dupCheck = detectPossibleDuplicate(
    {
      local_date: data.local_date,
      amount_minor: data.amount_minor,
      type: data.type,
      account_id: data.account_id,
      merchant: data.merchant,
      description: data.description,
    },
    existing
  );

  try {
    const { transaction, deduplicated } = await repo.createTransaction(
      auth.user.id,
      data
    );

    // Apply delete_after_confirm policy if posting with receipt
    if (transaction.status === "posted" && transaction.receipt_id) {
      const rec = await repo.getReceiptUpload(auth.user.id, transaction.receipt_id);
      if (rec && rec.retention_policy === "delete_after_confirm") {
        await repo.deleteReceiptBinary(auth.user.id, rec.id, "confirmed");
      }
    }

    return NextResponse.json(
      {
        transaction,
        deduplicated,
        possible_duplicate_warning: dupCheck.duplicate ? dupCheck.reason : null,
      },
      { status: deduplicated ? 200 : 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Gagal menyimpan transaksi" },
      { status: 400 }
    );
  }
}
