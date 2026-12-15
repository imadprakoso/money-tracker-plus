/**
 * Read-only audit for legacy soft-deleted transactions (`deleted_at IS NOT NULL`).
 * Does NOT mutate any row, restore any row, or print PII/descriptions/merchants/secrets.
 */
import { createClient } from "@supabase/supabase-js";
import { loadLocalEnvFile } from "../src/lib/supabase/env-loader.ts";
import { getSupabaseSecretKey, getSupabaseUrl } from "../src/lib/supabase/env.ts";

interface LegacyRow {
  status: string;
  type: string;
  amount_minor: number | string;
  account_id: string;
  destination_account_id: string | null;
  is_refund: boolean;
  is_expected: boolean;
  adjustment_direction: string | null;
}

async function main() {
  loadLocalEnvFile(".env.local");
  const url = getSupabaseUrl();
  const secret = getSupabaseSecretKey();
  if (!url || !secret) {
    console.error("AUDIT_ABORTED: missing hosted Supabase env");
    process.exit(2);
  }

  const admin = createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const all: LegacyRow[] = [];
  const pageSize = 1000;
  let from = 0;

  while (true) {
    const { data, error } = await admin
      .from("transactions")
      .select(
        "status, type, amount_minor, account_id, destination_account_id, is_refund, is_expected, adjustment_direction"
      )
      .not("deleted_at", "is", null)
      .range(from, from + pageSize - 1);

    if (error) {
      console.error("AUDIT_QUERY_ERROR:", error.message);
      process.exit(1);
    }

    const batch = (data ?? []) as LegacyRow[];
    all.push(...batch);
    if (batch.length < pageSize) break;
    from += pageSize;
  }

  const byStatus = { draft: 0, posted: 0, other: 0 };
  const deltaByAccount = new Map<string, number>();

  const addDelta = (accountId: string, delta: number) => {
    deltaByAccount.set(accountId, (deltaByAccount.get(accountId) ?? 0) + delta);
  };

  for (const row of all) {
    if (row.status === "draft") byStatus.draft += 1;
    else if (row.status === "posted") byStatus.posted += 1;
    else byStatus.other += 1;

    if (row.status !== "posted" || row.is_expected) continue;
    const amt = Number(row.amount_minor ?? 0);
    if (!Number.isSafeInteger(amt)) continue;

    if (row.type === "income") {
      addDelta(row.account_id, amt);
    } else if (row.type === "expense") {
      addDelta(row.account_id, row.is_refund ? amt : -amt);
    } else if (row.type === "transfer") {
      addDelta(row.account_id, -amt);
      if (row.destination_account_id) {
        addDelta(row.destination_account_id, amt);
      }
    } else if (row.type === "adjustment") {
      addDelta(row.account_id, row.adjustment_direction === "debit" ? -amt : amt);
    }
  }

  const aggregateDeltaByAccountMinor = Array.from(deltaByAccount.entries()).map(
    ([accountId, deltaMinor], idx) => ({
      account_ref: `acct_${idx + 1}_${accountId.slice(0, 8)}`,
      posted_delta_minor: deltaMinor,
    })
  );

  console.log(
    "LEGACY_SOFT_DELETED_AUDIT:",
    JSON.stringify({
      total_legacy_deleted: all.length,
      by_status: byStatus,
      aggregate_delta_by_account_count: aggregateDeltaByAccountMinor.length,
      aggregate_delta_by_account_minor: aggregateDeltaByAccountMinor,
    })
  );
}

main().catch((err) => {
  console.error("AUDIT_ERROR:", err instanceof Error ? err.message : "unknown");
  process.exit(1);
});
