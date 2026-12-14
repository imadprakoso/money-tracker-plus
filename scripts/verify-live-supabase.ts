/**
 * Live / Local Docker Supabase Commissioning Verification Script.
 * Run only when Docker local Supabase (`supabase start`) or an explicit staging Supabase project is running.
 * NEVER fabricates results: exits non-zero if required env vars are absent.
 */

import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";

function assert(cond: unknown, message: string): asserts cond {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !anonKey || !serviceKey) {
    console.error(
      "UNVERIFIED BOUNDARY: Missing NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, or SUPABASE_SERVICE_ROLE_KEY."
    );
    console.error("Start local Supabase (`supabase start`) and export env vars before running.");
    process.exit(2);
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const suffix = crypto.randomUUID().slice(0, 8);
  const emailA = `comm-a-${suffix}@example.com`;
  const emailB = `comm-b-${suffix}@example.com`;
  const password = `CommPass_${suffix}!`;

  let userAId = "";
  let userBId = "";

  try {
    const resA = await admin.auth.admin.createUser({
      email: emailA,
      password,
      email_confirm: true,
    });
    const resB = await admin.auth.admin.createUser({
      email: emailB,
      password,
      email_confirm: true,
    });
    assert(resA.data.user && resB.data.user, "Created both isolated users");
    userAId = resA.data.user.id;
    userBId = resB.data.user.id;

    const clientA = createClient(url, anonKey, { auth: { persistSession: false } });
    const clientB = createClient(url, anonKey, { auth: { persistSession: false } });
    await clientA.auth.signInWithPassword({ email: emailA, password });
    await clientB.auth.signInWithPassword({ email: emailB, password });

    // 1. User A creates account + transaction atomically
    const accARes = await clientA
      .from("accounts")
      .insert({ owner_id: userAId, name: "BCA A", type: "bank", opening_balance_minor: 5000000 })
      .select("*")
      .single();
    assert(accARes.data, `User A created account: ${accARes.error?.message}`);

    const txRpc = await clientA.rpc("create_transaction_atomic", {
      p_payload: {
        owner_id: userAId,
        local_date: "2026-12-14",
        type: "expense",
        status: "draft",
        account_id: accARes.data.id,
        amount_minor: 45000,
        description: "Commissioning test",
        idempotency_key: `comm-${suffix}`,
      },
      p_splits: [],
    });
    assert(!txRpc.error, `Atomic create_transaction_atomic: ${txRpc.error?.message}`);
    const txId = (txRpc.data as { transaction_id: string }).transaction_id;

    // 2. RLS Isolation: User B cannot read or mutate User A's accounts/transactions/audit_logs
    const bReadAcc = await clientB.from("accounts").select("*").eq("id", accARes.data.id);
    assert((bReadAcc.data ?? []).length === 0, "User B cannot read User A accounts");

    const bReadTx = await clientB.from("transactions").select("*").eq("id", txId);
    assert((bReadTx.data ?? []).length === 0, "User B cannot read User A transactions");

    // 3. Audit Log Immutability: even User A cannot UPDATE or DELETE audit_logs
    const aAudit = await clientA.from("audit_logs").select("id").limit(1);
    assert((aAudit.data ?? []).length > 0, "Trigger populated audit_logs automatically");
    const auditId = aAudit.data![0].id;

    const delAudit = await clientA.from("audit_logs").delete().eq("id", auditId);
    assert(delAudit.error !== null || (await clientA.from("audit_logs").select("id").eq("id", auditId)).data?.length === 1, "User cannot delete audit_logs");

    const updAudit = await clientA
      .from("audit_logs")
      .update({ action: "edit" })
      .eq("id", auditId);
    assert(updAudit.error !== null, "User cannot update audit_logs");

    // 4. Private Storage isolation & signed URL retrieval
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const pathA = `${userAId}/test-${suffix}.png`;
    const upA = await clientA.storage.from("receipts").upload(pathA, pngBytes, { contentType: "image/png" });
    assert(!upA.error, `User A uploaded private receipt: ${upA.error?.message}`);

    const signedA = await clientA.storage.from("receipts").createSignedUrl(pathA, 60);
    assert(Boolean(signedA.data?.signedUrl), "User A created 60s signed URL");

    const bDownloadA = await clientB.storage.from("receipts").download(pathA);
    assert(bDownloadA.error !== null, "User B denied downloading User A private receipt");

    // 5. Concurrent idempotency RPC (5 parallel calls -> same transaction_id)
    const idemKey = `race-${suffix}`;
    const parallel = await Promise.all(
      Array.from({ length: 5 }, () =>
        clientA.rpc("create_transaction_atomic", {
          p_payload: {
            owner_id: userAId,
            local_date: "2026-12-14",
            type: "expense",
            status: "draft",
            account_id: accARes.data.id,
            amount_minor: 15000,
            description: "Race check",
            idempotency_key: idemKey,
          },
          p_splits: [],
        })
      )
    );
    const ids = new Set(parallel.map((r) => (r.data as { transaction_id: string }).transaction_id));
    assert(ids.size === 1, `Concurrent idempotency yielded single transaction (${ids.size})`);

    console.log("ALL LIVE SUPABASE COMMISSIONING CHECKS PASSED");
  } finally {
    if (userAId) await admin.auth.admin.deleteUser(userAId);
    if (userBId) await admin.auth.admin.deleteUser(userBId);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
