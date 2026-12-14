import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireSessionUser } from "@/lib/auth";
import { getRepository } from "@/lib/data";
import {
  detectNotionCsvMapping,
  parseCsvText,
  previewMappedCsvRows,
  serializeCsv,
} from "@/domain/csv";

const ImportCsvSchema = z.object({
  filename: z.string().default("import.csv"),
  csv_text: z.string().min(1),
  dry_run: z.boolean().default(true),
  skip_duplicates: z.boolean().default(true),
  mapping: z
    .object({
      title: z.string(),
      date: z.string(),
      amount: z.string(),
      type: z.string().optional(),
      account: z.string().optional(),
      destination_account: z.string().optional(),
      category: z.string().optional(),
      notes: z.string().optional(),
      external_id: z.string().optional(),
    })
    .optional(),
});

export async function POST(req: NextRequest) {
  const auth = await requireSessionUser();
  if ("response" in auth) return auth.response;

  const parsed = ImportCsvSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const { headers, rows } = parseCsvText(parsed.data.csv_text);
  if (headers.length === 0 || rows.length === 0) {
    return NextResponse.json(
      { error: "CSV kosong atau header tidak terbaca." },
      { status: 400 }
    );
  }

  const mapping = parsed.data.mapping ?? detectNotionCsvMapping(headers);
  const repo = await getRepository();
  const [accounts, categories, existingTransactions] = await Promise.all([
    repo.listAccounts(auth.user.id, true),
    repo.listCategories(auth.user.id, true),
    repo.listTransactions(auth.user.id),
  ]);

  const preview = previewMappedCsvRows({
    rows,
    mapping,
    existingTransactions,
  });

  const validRows = preview.filter((p) => p.valid && (!p.duplicate || !parsed.data.skip_duplicates));
  const duplicateRows = preview.filter((p) => p.valid && p.duplicate);
  const errorRows = preview.filter((p) => !p.valid);

  const errorCsv =
    errorRows.length > 0
      ? serializeCsv(
          ["row_number", "error", ...headers],
          errorRows.map((e) => [
            e.rowNumber,
            e.error ?? "",
            ...headers.map((h) => e.raw[h] ?? ""),
          ])
        )
      : null;

  let importedCount = 0;

  if (!parsed.data.dry_run) {
    const accMap = new Map(accounts.map((a) => [a.name.toLowerCase(), a]));
    const catMap = new Map(categories.map((c) => [`${c.kind}:${c.name.toLowerCase()}`, c]));

    for (const item of validRows) {
      const n = item.normalized!;
      let sourceAcc = accMap.get(n.account_name.toLowerCase());
      if (!sourceAcc) {
        sourceAcc = await repo.createAccount(
          auth.user.id,
          { name: n.account_name, type: "other" },
          "csv_import"
        );
        accMap.set(sourceAcc.name.toLowerCase(), sourceAcc);
      }

      let destAccId: string | null = null;
      if (n.type === "transfer" && n.destination_account_name) {
        let destAcc = accMap.get(n.destination_account_name.toLowerCase());
        if (!destAcc) {
          destAcc = await repo.createAccount(
            auth.user.id,
            { name: n.destination_account_name, type: "other" },
            "csv_import"
          );
          accMap.set(destAcc.name.toLowerCase(), destAcc);
        }
        destAccId = destAcc.id;
      }

      let catId: string | null = null;
      if (n.category_name && n.type !== "transfer" && n.type !== "adjustment") {
        const kind = n.type === "income" ? "income" : "expense";
        let cat = catMap.get(`${kind}:${n.category_name.toLowerCase()}`);
        if (!cat) {
          cat = await repo.createCategory(
            auth.user.id,
            { name: n.category_name, kind },
            "csv_import"
          );
          catMap.set(`${kind}:${cat.name.toLowerCase()}`, cat);
        }
        catId = cat.id;
      }

      await repo.createTransaction(
        auth.user.id,
        {
          local_date: n.local_date,
          type: n.type,
          status: "posted",
          account_id: sourceAcc.id,
          destination_account_id: destAccId,
          amount_minor: n.amount_minor,
          category_id: catId,
          description: n.description,
          notes: n.notes,
          external_id: n.external_id,
          input_source: "csv_import",
        },
        "csv_import"
      );
      importedCount += 1;
    }
  }

  await repo.logImportJob(auth.user.id, {
    source_name: "notion_csv",
    filename: parsed.data.filename,
    dry_run: parsed.data.dry_run,
    total_rows: rows.length,
    imported_rows: importedCount,
    duplicate_rows: duplicateRows.length,
    error_rows: errorRows.length,
    error_summary: errorRows.map((e) => ({ row: e.rowNumber, reason: e.error ?? "" })),
  });

  return NextResponse.json({
    headers,
    mapping,
    dry_run: parsed.data.dry_run,
    total_rows: rows.length,
    valid_count: validRows.length,
    duplicate_count: duplicateRows.length,
    error_count: errorRows.length,
    imported_count: importedCount,
    preview: preview.slice(0, 100),
    error_csv: errorCsv,
  });
}
