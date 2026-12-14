import { NextRequest, NextResponse } from "next/server";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import { filterTransactions } from "@/domain/ledger";
import { serializeCsv } from "@/domain/csv";

export async function GET(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  const sp = req.nextUrl.searchParams;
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
  });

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
      "Cache-Control": "private, no-store",
    },
  });
}
