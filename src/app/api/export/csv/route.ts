import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { applyNoStoreHeaders, NO_STORE_HEADERS, noStoreJson } from "@/lib/http";
import { filterTransactions } from "@/domain/ledger";
import { serializeCsv } from "@/domain/csv";

const ExportCurrencySchema = z.enum(["IDR", "USD", "SGD", "JPY"]);
const ExportViewSchema = z.enum(["active", "audit"]);

export async function GET(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return applyNoStoreHeaders(auth.response);

  const sp = req.nextUrl.searchParams;
  let currencyFilter: z.infer<typeof ExportCurrencySchema> | undefined;
  if (sp.has("currency")) {
    const parsedCurrency = ExportCurrencySchema.safeParse(sp.get("currency"));
    if (!parsedCurrency.success) {
      return noStoreJson(
        { error: "Mata uang ekspor tidak valid." },
        { status: 400 }
      );
    }
    currencyFilter = parsedCurrency.data;
  }

  let viewFilter: z.infer<typeof ExportViewSchema> | undefined;
  if (sp.has("view")) {
    const parsedView = ExportViewSchema.safeParse(sp.get("view"));
    if (!parsedView.success) {
      return noStoreJson(
        { error: "Tampilan ekspor tidak valid. Gunakan active atau audit." },
        { status: 400 }
      );
    }
    viewFilter = parsedView.data;
  }

  const repo = await getRepository();
  const [accounts, categories, allTxs] = await Promise.all([
    repo.listAccounts(auth.user.id, true),
    repo.listCategories(auth.user.id, true),
    repo.listTransactions(auth.user.id),
  ]);

  const accMap = new Map(accounts.map((a) => [a.id, a.name]));
  const catMap = new Map(categories.map((c) => [c.id, c.name]));

  const filtered = filterTransactions(allTxs, {
    startDate: sp.get("startDate") || undefined,
    endDate: sp.get("endDate") || undefined,
    accountId: sp.get("accountId") || undefined,
    categoryId: sp.get("categoryId") || undefined,
    type:
      (sp.get("type") as "income" | "expense" | "transfer" | "adjustment") ||
      undefined,
    status: (sp.get("status") as "draft" | "posted" | "voided") || undefined,
    view: viewFilter,
    search: sp.get("search") || undefined,
  }).filter((tx) => (!currencyFilter ? true : tx.currency === currencyFilter));

  if (viewFilter === "audit") {
    const auditCsv = serializeCsv(
      [
        "id",
        "audit_role",
        "local_date",
        "occurred_at",
        "type",
        "status",
        "account",
        "destination_account",
        "category",
        "amount_minor",
        "currency",
        "merchant",
        "description",
        "notes",
        "input_source",
        "edited_at",
        "edit_count",
        "voided_at",
        "void_reason",
        "reversal_transaction_id",
        "reverses_transaction_id",
      ],
      filtered.map((tx) => [
        tx.id,
        tx.reverses_transaction_id ? "reversal" : "voided_original",
        tx.local_date,
        tx.occurred_at,
        tx.type,
        tx.status,
        accMap.get(tx.account_id) ?? tx.account_id,
        tx.destination_account_id ? accMap.get(tx.destination_account_id) ?? "" : "",
        tx.category_id ? catMap.get(tx.category_id) ?? tx.category_name_snapshot ?? "" : "",
        tx.amount_minor,
        tx.currency,
        tx.merchant ?? "",
        tx.description,
        tx.notes,
        tx.input_source,
        tx.edited_at ?? "",
        tx.edit_count ?? 0,
        tx.voided_at ?? "",
        tx.void_reason ?? "",
        tx.reversal_transaction_id ?? "",
        tx.reverses_transaction_id ?? "",
      ])
    );

    return new NextResponse(auditCsv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="money-tracker-audit-export.csv"',
        ...NO_STORE_HEADERS,
      },
    });
  }

  const includeEditTrace = viewFilter === "active";
  const headers = includeEditTrace
    ? [
        "id",
        "local_date",
        "type",
        "status",
        "account",
        "destination_account",
        "category",
        "amount_minor",
        "currency",
        "merchant",
        "description",
        "notes",
        "input_source",
        "edited_at",
        "edit_count",
      ]
    : [
        "id",
        "local_date",
        "type",
        "status",
        "account",
        "destination_account",
        "category",
        "amount_minor",
        "currency",
        "merchant",
        "description",
        "notes",
        "input_source",
      ];

  const csv = serializeCsv(
    headers,
    filtered.map((tx) => {
      const base = [
        tx.id,
        tx.local_date,
        tx.type,
        tx.status,
        accMap.get(tx.account_id) ?? tx.account_id,
        tx.destination_account_id ? accMap.get(tx.destination_account_id) ?? "" : "",
        tx.category_id ? catMap.get(tx.category_id) ?? tx.category_name_snapshot ?? "" : "",
        tx.amount_minor,
        tx.currency,
        tx.merchant ?? "",
        tx.description,
        tx.notes,
        tx.input_source,
      ];
      return includeEditTrace ? [...base, tx.edited_at ?? "", tx.edit_count ?? 0] : base;
    })
  );

  const filename =
    viewFilter === "active"
      ? "money-tracker-transactions.csv"
      : "money-tracker-export.csv";

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      ...NO_STORE_HEADERS,
    },
  });
}
