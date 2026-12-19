import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { applyNoStoreHeaders, NO_STORE_HEADERS, noStoreJson } from "@/lib/http";
import { filterTransactions } from "@/domain/ledger";
import { serializeCsv } from "@/domain/csv";

const ExportCurrencySchema = z.enum(["IDR", "USD", "SGD", "JPY"]);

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
    status: (sp.get("status") as "draft" | "posted") || undefined,
    search: sp.get("search") || undefined,
  }).filter((tx) => (!currencyFilter ? true : tx.currency === currencyFilter));

  const csv = serializeCsv(
    [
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
    ],
    filtered.map((tx) => [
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
    ])
  );

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="money-tracker-export.csv"',
      ...NO_STORE_HEADERS,
    },
  });
}
