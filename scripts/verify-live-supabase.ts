/**
 * Hosted / Live Supabase Commissioning Verification Runner.
 * Loads `.env.local` safely without ever overwriting explicit env vars or printing secrets.
 * Executes all 15 Phase-4 hosted checks using strictly synthetic identities and data.
 */

import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { loadLocalEnvFile } from "../src/lib/supabase/env-loader.ts";
import {
  getSupabasePublishableKey,
  getSupabaseSecretKey,
  getSupabaseUrl,
  inspectHostedEnvReadiness,
} from "../src/lib/supabase/env.ts";
import {
  cleanupSyntheticUsers,
  formatSanitizedAuthError,
  generateSyntheticUserIdentity,
} from "./lib/commissioning-utils.ts";

function assert(cond: unknown, message: string): asserts cond {
  if (!cond) {
    throw new Error(`COMMISSIONING_ASSERTION_FAILED: ${message}`);
  }
}

function hashSha256(val: string): string {
  return crypto.createHash("sha256").update(val, "utf8").digest("hex");
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  const envLoad = loadLocalEnvFile(".env.local");
  const readiness = inspectHostedEnvReadiness(process.env);

  console.log(
    "ENV_READINESS:",
    JSON.stringify({
      env_local_exists: envLoad.exists,
      restrictive_permissions: envLoad.restrictivePermissions,
      ...readiness,
    })
  );

  if (!readiness.ready) {
    console.error("ABORTED: Missing required hosted Supabase variables:", readiness.missing_variables);
    process.exit(2);
  }

  const url = getSupabaseUrl()!;
  const publishableKey = getSupabasePublishableKey()!;
  const secretKey = getSupabaseSecretKey()!;

  const admin = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const userAIdent = generateSyntheticUserIdentity("a");
  const userBIdent = generateSyntheticUserIdentity("b");

  let userAId = "";
  let userBId = "";
  const uploadedPaths: string[] = [];
  const rateLimitKeys: string[] = [];

  try {
    // Phase 2 Diagnostic User Creation (A then B) with sanitized error reporting
    const resA = await admin.auth.admin.createUser({
      email: userAIdent.email,
      password: userAIdent.password,
      email_confirm: true,
    });
    if (resA.error || !resA.data.user) {
      console.error(
        "USER_CREATION_DIAGNOSTIC:",
        JSON.stringify(formatSanitizedAuthError("create_user_a", resA.error ?? "Missing user object"))
      );
      process.exit(1);
    }
    userAId = resA.data.user.id;

    const resB = await admin.auth.admin.createUser({
      email: userBIdent.email,
      password: userBIdent.password,
      email_confirm: true,
    });
    if (resB.error || !resB.data.user) {
      console.error(
        "USER_CREATION_DIAGNOSTIC:",
        JSON.stringify(formatSanitizedAuthError("create_user_b", resB.error ?? "Missing user object"))
      );
      process.exit(1);
    }
    userBId = resB.data.user.id;
    console.log("CHECK 01 PASSED: Created both isolated synthetic users");

    // Sign in both users via publishable key
    const clientA = createClient(url, publishableKey, { auth: { persistSession: false } });
    const clientB = createClient(url, publishableKey, { auth: { persistSession: false } });

    const signInA = await clientA.auth.signInWithPassword({
      email: userAIdent.email,
      password: userAIdent.password,
    });
    assert(!signInA.error && signInA.data.session, "User A signed in with publishable key");

    const signInB = await clientB.auth.signInWithPassword({
      email: userBIdent.email,
      password: userBIdent.password,
    });
    assert(!signInB.error && signInB.data.session, "User B signed in with publishable key");

    // 2-4. Create User A resources across accounts, categories, transactions, budgets, goals, import_jobs, tags, tokens
    const { data: accA1, error: accErr } = await clientA
      .from("accounts")
      .insert({ owner_id: userAId, name: "BCA Syn", type: "bank", opening_balance_minor: 5000000 })
      .select("*")
      .single();
    assert(!accErr && accA1, `User A created account 1: ${accErr?.message ?? ""}`);

    const { data: accA2 } = await clientA
      .from("accounts")
      .insert({ owner_id: userAId, name: "GoPay Syn", type: "ewallet", opening_balance_minor: 500000 })
      .select("*")
      .single();
    assert(accA2, "User A created account 2");

    const { data: catA } = await clientA
      .from("categories")
      .insert({ owner_id: userAId, name: "Coffee Syn", kind: "expense" })
      .select("*")
      .single();
    assert(catA, "User A created category");

    // 5. Atomic Transaction Creation RPC + Draft
    const runTag = crypto.randomUUID().slice(0, 8);
    const { data: atomicDraft, error: atomicErr } = await clientA.rpc("create_transaction_atomic", {
      p_payload: {
        owner_id: userAId,
        local_date: "2026-12-14",
        type: "expense",
        status: "draft",
        account_id: accA1.id,
        category_id: catA.id,
        amount_minor: 45000,
        description: "Synthetic Coffee Draft",
        idempotency_key: `draft-${runTag}`,
      },
      p_splits: [],
    });
    assert(!atomicErr && atomicDraft, `Atomic transaction RPC failed: ${atomicErr?.message ?? ""}`);
    const draftId = (atomicDraft as { transaction_id: string }).transaction_id;

    // 6. Atomic Transfer Rollback (invalid same account + mismatched split)
    const { error: badTransferErr } = await clientA.rpc("create_transaction_atomic", {
      p_payload: {
        owner_id: userAId,
        local_date: "2026-12-14",
        type: "transfer",
        status: "posted",
        account_id: accA1.id,
        destination_account_id: accA1.id,
        amount_minor: 100000,
        description: "Invalid same account transfer",
      },
      p_splits: [],
    });
    assert(Boolean(badTransferErr), "Invalid same-account transfer rolled back");

    const { error: badSplitErr } = await clientA.rpc("create_transaction_atomic", {
      p_payload: {
        owner_id: userAId,
        local_date: "2026-12-14",
        type: "expense",
        status: "posted",
        account_id: accA1.id,
        amount_minor: 100000,
        description: "Mismatched split",
      },
      p_splits: [{ category_id: catA.id, amount_minor: 40000, description: "Half only" }],
    });
    assert(Boolean(badSplitErr), "Mismatched split sum rolled back");

    // 7. Concurrent Idempotency (5 parallel calls -> 1 transaction_id)
    const raceKey = `race-${runTag}`;
    const parallel = await Promise.all(
      Array.from({ length: 5 }, () =>
        clientA.rpc("create_transaction_atomic", {
          p_payload: {
            owner_id: userAId,
            local_date: "2026-12-14",
            type: "expense",
            status: "draft",
            account_id: accA1.id,
            amount_minor: 20000,
            description: "Concurrent retry test",
            idempotency_key: raceKey,
          },
          p_splits: [],
        })
      )
    );
    const raceIds = new Set(parallel.map((r) => (r.data as { transaction_id: string }).transaction_id));
    assert(raceIds.size === 1, `Concurrent idempotency created 1 row (got ${raceIds.size})`);

    // 8. Idempotent Draft Posting
    const post1 = await clientA.rpc("post_draft_atomic", { p_tx_id: draftId });
    const post2 = await clientA.rpc("post_draft_atomic", { p_tx_id: draftId });
    assert(!post1.error && !post2.error, "post_draft_atomic succeeded twice idempotently");
    assert((post2.data as { status: string }).status === "posted", "Draft transitioned cleanly to posted");

    // 8b. Posted Immutability & Delete Guard Trigger + RLS (migration 202612150001)
    const editPosted = await clientA.from("transactions").update({ amount_minor: 99999 }).eq("id", draftId);
    const softDelPosted = await clientA.from("transactions").update({ deleted_at: new Date().toISOString() }).eq("id", draftId);
    const hardDelRls = await clientA.from("transactions").delete().eq("id", draftId).select("id");
    const hardDelAdmin = await admin.from("transactions").delete().eq("id", draftId);
    assert(Boolean(editPosted.error), "DB trigger blocked financial edit on posted transaction");
    assert(Boolean(softDelPosted.error), "DB trigger blocked soft-delete on posted transaction");
    assert(
      (hardDelRls.error !== null || (hardDelRls.data ?? []).length === 0) && Boolean(hardDelAdmin.error),
      "RLS + DB trigger blocked hard-delete on posted transaction"
    );

    // 8c. Atomic Void & Reversal RPC (transfer swaps source/dest, repeated void idempotent, cross-user denied)
    const { data: xferCreated, error: xferErr } = await clientA.rpc("create_transaction_atomic", {
      p_payload: {
        owner_id: userAId,
        local_date: "2026-12-15",
        type: "transfer",
        status: "posted",
        account_id: accA1.id,
        destination_account_id: accA2.id,
        amount_minor: 200000,
        description: "Synthetic Transfer Void Test",
      },
      p_splits: [],
    });
    assert(!xferErr && xferCreated, "Created posted transfer for live void test");
    const xferId = (xferCreated as { transaction_id: string }).transaction_id;

    const crossVoid = await clientB.rpc("void_transaction_atomic", {
      p_tx_id: xferId,
      p_reason: "Unauthorized cross user void",
    });
    assert(Boolean(crossVoid.error), "Cross-user void_transaction_atomic rejected");

    const void1 = await clientA.rpc("void_transaction_atomic", {
      p_tx_id: xferId,
      p_reason: "Salah nominal transfer",
    });
    assert(!void1.error && void1.data, `void_transaction_atomic succeeded: ${void1.error?.message ?? ""}`);
    const void1Obj = void1.data as { original_id: string; reversal_id: string; already_voided: boolean };
    assert(void1Obj.already_voided === false && Boolean(void1Obj.reversal_id), "Void created one reversal row");

    const void2 = await clientA.rpc("void_transaction_atomic", {
      p_tx_id: xferId,
      p_reason: "Duplicate void attempt",
    });
    assert(!void2.error && void2.data, "Repeated void_transaction_atomic did not duplicate");
    const void2Obj = void2.data as { reversal_id: string; already_voided: boolean };
    assert(void2Obj.already_voided === true && void2Obj.reversal_id === void1Obj.reversal_id, "Repeated void returned existing reversal");

    const { data: revRow } = await clientA.from("transactions").select("*").eq("id", void1Obj.reversal_id).single();
    assert(
      revRow && revRow.account_id === accA2.id && revRow.destination_account_id === accA1.id && revRow.reverses_transaction_id === xferId,
      "Transfer reversal swapped source and destination accounts"
    );

    const voidRev = await clientA.rpc("void_transaction_atomic", {
      p_tx_id: void1Obj.reversal_id,
      p_reason: "Void reversal attempt",
    });
    assert(Boolean(voidRev.error), "Reversal transaction cannot be voided");

    // 8d. Explicit Opening Balance Adjustment RPC
    const adjBal = await clientA.rpc("adjust_account_opening_balance", {
      p_account_id: accA2.id,
      p_new_opening_balance_minor: 550000,
      p_reason: "Koreksi saldo awal syn",
    });
    assert(!adjBal.error && (adjBal.data as { opening_balance_minor: number }).opening_balance_minor === 550000, "adjust_account_opening_balance updated opening balance");

    // 9. Rate-limit RPC behavior
    const rlBucket = `comm-rl:${userAId}:${runTag}`;
    rateLimitKeys.push(rlBucket);
    const rl1 = await admin.rpc("check_and_increment_rate_limit", { p_bucket_key: rlBucket, p_limit: 2, p_window_seconds: 60 });
    const rl2 = await admin.rpc("check_and_increment_rate_limit", { p_bucket_key: rlBucket, p_limit: 2, p_window_seconds: 60 });
    const rl3 = await admin.rpc("check_and_increment_rate_limit", { p_bucket_key: rlBucket, p_limit: 2, p_window_seconds: 60 });
    assert(rl1.data === true && rl2.data === true && rl3.data === false, "Rate limit RPC allowed 2 and rejected 3rd");

    // Create budget, goal, import_job, tag for User A to test cross-user RLS denial across ALL private tables
    await clientA.from("budgets").insert({ owner_id: userAId, category_id: catA.id, month_key: "2026-12", amount_minor: 500000 });
    await clientA.from("savings_goals").insert({ owner_id: userAId, name: "Goal Syn", target_amount_minor: 1000000, linked_account_id: accA1.id });
    await clientA.from("import_jobs").insert({ owner_id: userAId, source_name: "notion_csv", filename: "syn.csv", dry_run: true });
    await clientA.from("tags").insert({ owner_id: userAId, name: `tag-${runTag}` });

    // 10. Audit trigger & immutability
    const { data: auditRows } = await clientA.from("audit_logs").select("id, action").eq("owner_id", userAId);
    assert((auditRows ?? []).length >= 3, "Audit triggers generated rows automatically");
    const postAudits = (auditRows ?? []).filter((r) => r.action === "post");
    assert(postAudits.length >= 1, "Draft post recorded audit log");
    const targetAudit = auditRows![0];
    const targetAuditId = targetAudit.id;

    // 10a. RLS prevents authenticated user from updating or deleting audit_logs (0 rows affected)
    const updAudit = await clientA.from("audit_logs").update({ action: "edit" }).eq("id", targetAuditId).select("id");
    const delAudit = await clientA.from("audit_logs").delete().eq("id", targetAuditId).select("id");
    assert(
      (updAudit.error !== null || (updAudit.data ?? []).length === 0) &&
        (delAudit.error !== null || (delAudit.data ?? []).length === 0),
      "Authenticated user denied updating or deleting audit_logs"
    );
    const { data: verifyAuditStillIntact } = await clientA
      .from("audit_logs")
      .select("id, action")
      .eq("id", targetAuditId)
      .single();
    assert(
      verifyAuditStillIntact?.action === targetAudit.action,
      "Audit row remained intact after authenticated update/delete attempts"
    );

    // 10b. DB trigger blocks mutation even under admin/service-role while owner exists
    const adminUpd = await admin.from("audit_logs").update({ action: "edit" }).eq("id", targetAuditId);
    const adminDel = await admin.from("audit_logs").delete().eq("id", targetAuditId);
    assert(
      Boolean(adminUpd.error) && Boolean(adminDel.error),
      "Audit immutability trigger blocked even privileged update/delete while user exists"
    );

    // 11-13. Private Storage upload, owner-only access, and Signed URL expiration
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 1]);
    const storagePath = `${userAId}/syn-${runTag}.png`;
    uploadedPaths.push(storagePath);
    const { error: upErr } = await clientA.storage.from("receipts").upload(storagePath, pngBytes, { contentType: "image/png" });
    assert(!upErr, `Private storage upload succeeded: ${upErr?.message ?? ""}`);
    await clientA.from("receipt_uploads").insert({
      owner_id: userAId,
      storage_path: storagePath,
      mime_type: "image/png",
      file_size_bytes: pngBytes.byteLength,
      original_filename: "syn.png",
      retention_policy: "keep",
      status: "extracted",
    });

    const bDownload = await clientB.storage.from("receipts").download(storagePath);
    assert(Boolean(bDownload.error), "User B denied downloading User A receipt from private storage");

    const { data: signedData } = await clientA.storage.from("receipts").createSignedUrl(storagePath, 2);
    assert(Boolean(signedData?.signedUrl), "Signed receipt URL issued");
    const immediateFetch = await fetch(signedData!.signedUrl);
    assert(immediateFetch.ok, "Short-lived signed receipt URL works before expiry");
    await sleep(3200);
    const expiredFetch = await fetch(signedData!.signedUrl);
    assert(!expiredFetch.ok, `Signed receipt URL rejected after expiry (status=${expiredFetch.status})`);

    // 14. Personal API token create, verify, revoke, reject after revocation
    const rawPersonalToken = `mtp_live_${crypto.randomBytes(18).toString("base64url")}`;
    const tokenHash = hashSha256(rawPersonalToken);
    const { data: tokRow, error: tokErr } = await clientA
      .from("personal_api_tokens")
      .insert({
        owner_id: userAId,
        label: "Commissioning Shortcut",
        token_hash: tokenHash,
        token_prefix: rawPersonalToken.slice(0, 14),
      })
      .select("id")
      .single();
    assert(!tokErr && tokRow, `Personal API token created: ${tokErr?.message ?? ""}`);

    // User B RLS denial checks across ALL private tables
    const privateTables = [
      "profiles",
      "accounts",
      "categories",
      "transactions",
      "transaction_splits",
      "tags",
      "transaction_tags",
      "budgets",
      "recurring_rules",
      "savings_goals",
      "receipt_uploads",
      "ai_extraction_jobs",
      "import_jobs",
      "personal_api_tokens",
      "audit_logs",
    ];
    for (const tbl of privateTables) {
      const col = tbl === "profiles" ? "id" : "owner_id";
      const { data: leakedRows } = await clientB.from(tbl).select("*").eq(col, userAId);
      assert((leakedRows ?? []).length === 0, `RLS denied User B read on ${tbl}`);
    }

    // 15. Deployed shortcut-ingest Edge Function checks
    const edgeUrl = `${url}/functions/v1/shortcut-ingest`;
    const shortcutRlKey = `shortcut:${userAId}`;
    rateLimitKeys.push(shortcutRlKey);

    // 15a. No token -> 401
    const edgeNoTok = await fetch(edgeUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": `edge-no-${runTag}` },
      body: JSON.stringify({ mode: "shortcut_text", text: "Kopi 10 ribu" }),
    });
    assert(edgeNoTok.status === 401, `Edge Function rejected missing token (status=${edgeNoTok.status})`);

    // 15b. Invalid token -> 401
    const edgeBadTok = await fetch(edgeUrl, {
      method: "POST",
      headers: {
        Authorization: "Bearer mtp_live_invalid_token_value",
        "Content-Type": "application/json",
        "Idempotency-Key": `edge-badtok-${runTag}`,
      },
      body: JSON.stringify({ mode: "shortcut_text", text: "Kopi 10 ribu" }),
    });
    assert(edgeBadTok.status === 401, `Edge Function rejected invalid token (status=${edgeBadTok.status})`);

    // 15c. Malformed payload (missing Idempotency-Key + invalid JSON/mode) -> 4xx
    const edgeMalformed = await fetch(edgeUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${rawPersonalToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ mode: "unsupported_mode", text: "Kopi 10 ribu" }),
    });
    assert(edgeMalformed.status >= 400 && edgeMalformed.status < 500, `Edge Function rejected malformed payload (status=${edgeMalformed.status})`);

    // 15d. Valid token -> 201
    const edgeKey = `edge-${runTag}`;
    const edgeRes1 = await fetch(edgeUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${rawPersonalToken}`,
        "Idempotency-Key": edgeKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ mode: "shortcut_text", text: "Kopi 35 ribu pakai BCA" }),
    });
    const edgeBody1 = (await edgeRes1.json().catch(() => ({}))) as Record<string, unknown>;
    assert(edgeRes1.status === 201, `Edge shortcut-ingest create status=${edgeRes1.status} code=${String(edgeBody1.code ?? "")}`);

    // 15e. Duplicate idempotency key -> no duplicate transaction
    const edgeRetry = await fetch(edgeUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${rawPersonalToken}`,
        "Idempotency-Key": edgeKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ mode: "shortcut_text", text: "Kopi 35 ribu pakai BCA" }),
    });
    const edgeRetryJson = (await edgeRetry.json().catch(() => ({}))) as Record<string, unknown>;
    assert(
      edgeRetry.ok && edgeRetryJson.duplicate_retry === true && edgeRetryJson.transaction_id === edgeBody1.transaction_id,
      "Edge shortcut-ingest deduplicated retry with identical transaction_id"
    );

    // 15f. Rate limit enforced (advance bucket to 30 hits in window -> next call gets 429)
    // Note: 15c, 15d, 15e already incremented `shortcut:${userAId}` 3 times; consume remaining 27 slots
    for (let i = 0; i < 27; i++) {
      await admin.rpc("check_and_increment_rate_limit", {
        p_bucket_key: shortcutRlKey,
        p_limit: 30,
        p_window_seconds: 60,
      });
    }
    const edgeRateLimited = await fetch(edgeUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${rawPersonalToken}`,
        "Idempotency-Key": `edge-rl-${runTag}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ mode: "shortcut_text", text: "Teh 20 ribu" }),
    });
    assert(edgeRateLimited.status === 429, `Edge Function enforced rate limit (status=${edgeRateLimited.status})`);

    // 15g. Revoke previously active token -> rejected with 401
    await clientA.from("personal_api_tokens").update({ revoked_at: new Date().toISOString() }).eq("id", tokRow.id);
    const edgeRevoked = await fetch(edgeUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${rawPersonalToken}`,
        "Idempotency-Key": `edge-rev-${runTag}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ mode: "shortcut_text", text: "Teh 15 ribu" }),
    });
    assert(edgeRevoked.status === 401, `Revoked token rejected by Edge Function (status=${edgeRevoked.status})`);

    console.log("ALL 15 HOSTED SUPABASE COMMISSIONING CHECKS PASSED");
  } finally {
    const cleanup = await cleanupSyntheticUsers(
      (uid) => admin.auth.admin.deleteUser(uid),
      [userAId, userBId],
      async () => {
        if (uploadedPaths.length > 0) {
          await admin.storage.from("receipts").remove(uploadedPaths);
        }
        for (const rlKey of rateLimitKeys) {
          await admin.from("api_rate_limits").delete().eq("bucket_key", rlKey);
        }
      }
    );
    console.log("CLEANUP_SUMMARY:", JSON.stringify(cleanup));

    const remainingUsers: string[] = [];
    for (const uid of [userAId, userBId]) {
      if (!uid) continue;
      const chk = await admin.auth.admin.getUserById(uid);
      if (chk.data?.user) {
        remainingUsers.push(uid);
      }
    }
    const remainingObjects: string[] = [];
    if (userAId) {
      const { data: objs } = await admin.storage.from("receipts").list(userAId);
      if (objs && objs.length > 0) {
        remainingObjects.push(...objs.map((o) => `${userAId}/${o.name}`));
      }
    }
    const { data: remainingRateLimits } = rateLimitKeys.length
      ? await admin.from("api_rate_limits").select("bucket_key").in("bucket_key", rateLimitKeys)
      : { data: [] };

    const cleanupVerified = {
      remainingUsersCount: remainingUsers.length,
      remainingStorageObjectsCount: remainingObjects.length,
      remainingRateLimitRowsCount: (remainingRateLimits ?? []).length,
    };
    console.log("CLEANUP_VERIFIED:", JSON.stringify(cleanupVerified));

    if (
      cleanup.failedUserIds.length > 0 ||
      cleanupVerified.remainingUsersCount > 0 ||
      cleanupVerified.remainingStorageObjectsCount > 0 ||
      cleanupVerified.remainingRateLimitRowsCount > 0
    ) {
      console.error("CLEANUP_FAILED_USER_IDS:", JSON.stringify(cleanup.failedUserIds));
      process.exitCode = 1;
    }
  }
}

main().catch((err) => {
  console.error("COMMISSIONING_ERROR:", JSON.stringify(formatSanitizedAuthError("verify_live_supabase", err)));
  process.exit(1);
});
