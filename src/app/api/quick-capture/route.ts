import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { hasProvenanceFields } from "@/domain/provenance";
import {
  DEFAULT_TIMEZONE,
  isValidExplicitIsoTimestamp,
  isValidIsoDate,
  toLocalDate,
} from "@/domain/dates";
import {
  isSameQuickCapturePayload,
  QuickCaptureRequestSchema,
} from "@/lib/quick-capture/validation";
import { noStoreJson, verifySameOrigin } from "@/lib/http";

const IdempotencyKeyQuerySchema = z.string().trim().min(8).max(120);
const ExpectedOwnerQuerySchema = z.string().uuid();

/**
 * Authoritative read-only lookup for reconciling an outcome_unknown Quick Capture
 * operation by user-scoped idempotency_key.
 */
export async function GET(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) {
    return auth.response;
  }

  const expectedOwnerRaw = req.nextUrl.searchParams.get("expected_owner_id");
  if (expectedOwnerRaw !== null) {
    const parsedOwner = ExpectedOwnerQuerySchema.safeParse(expectedOwnerRaw);
    if (!parsedOwner.success || parsedOwner.data !== auth.user.id) {
      return noStoreJson(
        {
          code: "owner_mismatch",
          error: "Sesi akun tidak cocok dengan pemilik catatan ini.",
        },
        { status: 403 }
      );
    }
  }

  const keyRaw = req.nextUrl.searchParams.get("idempotency_key");
  const parsedKey = IdempotencyKeyQuerySchema.safeParse(keyRaw ?? "");
  if (!parsedKey.success) {
    return noStoreJson(
      {
        code: "invalid_idempotency_key",
        error: "Kunci idempotensi tidak valid.",
      },
      { status: 400 }
    );
  }

  const repo = await getRepository();
  const tx = await repo.findTransactionByIdempotency(
    auth.user.id,
    parsedKey.data
  );

  return noStoreJson({
    found: Boolean(tx),
    transaction: tx ?? null,
  });
}

export async function POST(req: NextRequest) {
  if (!verifySameOrigin(req)) {
    return noStoreJson(
      { code: "forbidden_origin", error: "Asal permintaan tidak diizinkan." },
      { status: 403 }
    );
  }

  const auth = await requireSessionUser();
  if ("response" in auth) {
    return auth.response;
  }

  const rawBody = await req.json().catch(() => null);
  if (hasProvenanceFields(rawBody)) {
    return noStoreJson(
      {
        code: "provenance_write_forbidden",
        error: "Metadata provenance impor hanya dapat ditulis melalui jalur migrasi server.",
      },
      { status: 400 }
    );
  }

  const parsed = QuickCaptureRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message ?? "Data catat cepat tidak valid.";
    return noStoreJson(
      { code: "invalid_payload", error: firstIssue, details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const data = parsed.data;
  if (data.expected_owner_id && data.expected_owner_id !== auth.user.id) {
    return noStoreJson(
      {
        code: "owner_mismatch",
        error: "Sesi akun tidak cocok dengan pemilik catatan ini.",
      },
      { status: 403 }
    );
  }

  if (!isValidIsoDate(data.local_date)) {
    return noStoreJson(
      { code: "invalid_date", error: "Tanggal transaksi tidak valid." },
      { status: 400 }
    );
  }

  if (data.occurred_at !== undefined) {
    if (!isValidExplicitIsoTimestamp(data.occurred_at)) {
      return noStoreJson(
        {
          code: "invalid_timestamp",
          error: "Waktu transaksi harus berupa ISO-8601 valid dengan offset eksplisit atau Z.",
        },
        { status: 400 }
      );
    }
    if (toLocalDate(data.occurred_at, DEFAULT_TIMEZONE) !== data.local_date) {
      return noStoreJson(
        {
          code: "date_timestamp_mismatch",
          error: "Tanggal pada waktu transaksi tidak sesuai dengan tanggal yang dipilih.",
        },
        { status: 400 }
      );
    }
  }

  const repo = await getRepository();

  const canonicalIncoming = {
    type: data.type,
    account_id: data.account_id,
    destination_account_id:
      data.type === "transfer" ? data.destination_account_id ?? null : null,
    category_id: data.type === "transfer" ? null : data.category_id ?? null,
    amount_minor: data.amount_minor,
    currency: data.currency,
    local_date: data.local_date,
    description: data.description.trim(),
  };

  // Pre-check durable user-scoped idempotency so exact retries succeed even if
  // an account/category was later archived, and mismatched payloads fail 409.
  const existingByKey = await repo.findTransactionByIdempotency(
    auth.user.id,
    data.idempotency_key
  );
  if (existingByKey) {
    if (!isSameQuickCapturePayload(existingByKey, canonicalIncoming)) {
      return noStoreJson(
        {
          code: "idempotency_conflict",
          error: "Kunci operasi sudah digunakan untuk data transaksi berbeda.",
        },
        { status: 409 }
      );
    }
    return noStoreJson(
      { transaction: existingByKey, deduplicated: true },
      { status: 200 }
    );
  }

  const sourceAccount = await repo.getAccount(auth.user.id, data.account_id);
  if (!sourceAccount) {
    return noStoreJson(
      { code: "invalid_account", error: "Akun tidak ditemukan atau tidak dapat diakses." },
      { status: 400 }
    );
  }
  if (sourceAccount.is_archived) {
    return noStoreJson(
      { code: "archived_account", error: "Akun yang diarsipkan tidak dapat digunakan." },
      { status: 400 }
    );
  }
  if (sourceAccount.currency !== data.currency) {
    return noStoreJson(
      { code: "currency_mismatch", error: "Mata uang tidak sesuai dengan akun yang dipilih." },
      { status: 400 }
    );
  }

  let destinationAccountId: string | null = null;
  let categoryId: string | null = null;

  if (data.type === "transfer") {
    const destId = data.destination_account_id;
    if (!destId || destId === data.account_id) {
      return noStoreJson(
        { code: "invalid_destination", error: "Transfer wajib memilih akun tujuan yang berbeda." },
        { status: 400 }
      );
    }
    const destAccount = await repo.getAccount(auth.user.id, destId);
    if (!destAccount) {
      return noStoreJson(
        { code: "invalid_destination", error: "Akun tujuan tidak ditemukan atau tidak dapat diakses." },
        { status: 400 }
      );
    }
    if (destAccount.is_archived) {
      return noStoreJson(
        { code: "archived_account", error: "Akun tujuan yang diarsipkan tidak dapat digunakan." },
        { status: 400 }
      );
    }
    if (destAccount.currency !== sourceAccount.currency) {
      return noStoreJson(
        {
          code: "cross_currency_transfer_unsupported",
          error: "Transfer lintas mata uang belum didukung.",
        },
        { status: 400 }
      );
    }
    destinationAccountId = destAccount.id;
    categoryId = null;
  } else if (data.category_id) {
    const allCategories = await repo.listCategories(auth.user.id, true);
    const category = allCategories.find((c) => c.id === data.category_id);
    if (!category) {
      return noStoreJson(
        { code: "invalid_category", error: "Kategori tidak ditemukan atau tidak dapat diakses." },
        { status: 400 }
      );
    }
    if (category.is_archived) {
      return noStoreJson(
        { code: "archived_category", error: "Kategori yang diarsipkan tidak dapat digunakan." },
        { status: 400 }
      );
    }
    if (category.kind !== data.type) {
      return noStoreJson(
        {
          code: "category_kind_mismatch",
          error: "Kategori tidak sesuai dengan jenis transaksi yang dipilih.",
        },
        { status: 400 }
      );
    }
    categoryId = category.id;
  }

  try {
    const { transaction, deduplicated } = await repo.createTransaction(auth.user.id, {
      local_date: data.local_date,
      occurred_at: data.occurred_at,
      type: data.type,
      status: "draft",
      account_id: sourceAccount.id,
      destination_account_id: destinationAccountId,
      category_id: categoryId,
      amount_minor: data.amount_minor,
      currency: sourceAccount.currency,
      description: data.description.trim(),
      notes: "",
      input_source: "manual",
      idempotency_key: data.idempotency_key,
    });

    if (
      deduplicated &&
      !isSameQuickCapturePayload(transaction, canonicalIncoming)
    ) {
      return noStoreJson(
        {
          code: "idempotency_conflict",
          error: "Kunci operasi sudah digunakan untuk data transaksi berbeda.",
        },
        { status: 409 }
      );
    }

    return noStoreJson(
      { transaction, deduplicated },
      { status: deduplicated ? 200 : 201 }
    );
  } catch (err) {
    return noStoreJson(
      {
        code: "quick_capture_failed",
        error: err instanceof Error ? err.message : "Gagal menyimpan draf.",
      },
      { status: 400 }
    );
  }
}
