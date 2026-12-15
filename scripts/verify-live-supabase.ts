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

    // 8b. Posted Immutability, Direct-Void Bypass Block, Reversal Immutability & Cross-User Forging Block (202612150002)
    const editPosted = await clientA.from("transactions").update({ amount_minor: 99999 }).eq("id", draftId);
    const editPostedMeta = await clientA.from("transactions").update({ description: "Mutated posted desc", receipt_id: null }).eq("id", draftId);
    const directFakeVoid = await clientA
      .from("transactions")
      .update({ voided_at: new Date().toISOString(), void_reason: "Direct bypass", reversal_transaction_id: null })
      .eq("id", draftId);
    const softDelPosted = await clientA.from("transactions").update({ deleted_at: new Date().toISOString() }).eq("id", draftId);
    const hardDelRls = await clientA.from("transactions").delete().eq("id", draftId).select("id");
    const hardDelAdmin = await admin.from("transactions").delete().eq("id", draftId);
    assert(Boolean(editPosted.error), "DB trigger blocked financial edit on posted transaction");
    assert(Boolean(editPostedMeta.error), "DB trigger blocked metadata/receipt_id edit on posted transaction");
    assert(Boolean(directFakeVoid.error), "DB trigger blocked direct PostgREST void bypass");
    assert(Boolean(softDelPosted.error), "DB trigger blocked soft-delete on posted transaction");
    assert(
      (hardDelRls.error !== null || (hardDelRls.data ?? []).length === 0) && Boolean(hardDelAdmin.error),
      "RLS + DB trigger blocked hard-delete on posted transaction"
    );

    // Cross-user INSERT forging reverses_transaction_id targeting User A tx must be denied
    const { data: accB1 } = await clientB
      .from("accounts")
      .insert({ owner_id: userBId, name: "BCA Bob", type: "bank", opening_balance_minor: 100000 })
      .select("id")
      .single();
    assert(Boolean(accB1), "User B created account");
    const crossForge = await clientB.from("transactions").insert({
      owner_id: userBId,
      occurred_at: new Date().toISOString(),
      local_date: "2026-12-15",
      type: "expense",
      status: "posted",
      account_id: accB1!.id,
      amount_minor: 45000,
      reverses_transaction_id: draftId,
    });
    assert(Boolean(crossForge.error), "Cross-user reverses_transaction_id forging blocked");

    // Same-owner direct INSERT with reverses_transaction_id must also be blocked outside void_transaction_atomic
    const ownerForgeRev = await clientA.from("transactions").insert({
      owner_id: userAId,
      occurred_at: new Date().toISOString(),
      local_date: "2026-12-15",
      type: "expense",
      status: "posted",
      account_id: accA1.id,
      amount_minor: 45000,
      reverses_transaction_id: draftId,
    });
    assert(Boolean(ownerForgeRev.error), "Same-owner direct reversal INSERT without RPC blocked");

    // Cross-owner categories.parent_id blocked
    const crossParentCat = await clientB.from("categories").insert({
      owner_id: userBId,
      name: "Bob Cross Parent",
      kind: "expense",
      parent_id: catA.id,
    });
    assert(Boolean(crossParentCat.error), "Cross-owner categories.parent_id rejected by RLS");

    // Posted transaction_splits protected against direct mutation
    const { data: splitTxRes, error: splitTxErr } = await clientA.rpc("create_transaction_atomic", {
      p_payload: {
        owner_id: userAId,
        local_date: "2026-12-15",
        type: "expense",
        status: "posted",
        account_id: accA1.id,
        amount_minor: 60000,
        description: "Posted Split Immutable",
      },
      p_splits: [{ category_id: catA.id, amount_minor: 60000, description: "Full split" }],
    });
    assert(!splitTxErr && splitTxRes, "Created posted transaction with split");
    const splitTxId = (splitTxRes as { transaction_id: string }).transaction_id;
    const { data: splitRows } = await clientA.from("transaction_splits").select("id").eq("transaction_id", splitTxId);
    assert((splitRows ?? []).length === 1, "Split created for posted tx");
    const mutSplit = await clientA.from("transaction_splits").update({ amount_minor: 1000 }).eq("id", splitRows![0].id);
    const delSplit = await clientA.from("transaction_splits").delete().eq("id", splitRows![0].id);
    assert(Boolean(mutSplit.error) && Boolean(delSplit.error), "DB trigger blocked mutating/deleting splits of posted tx");

    // 8c. Atomic Void & Reversal RPC (concurrent Promise.all, transfer swaps source/dest, cross-user & anon denied)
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

    const anonClient = createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const anonVoid = await anonClient.rpc("void_transaction_atomic", { p_tx_id: xferId, p_reason: "Anon try" });
    const anonAdj = await anonClient.rpc("adjust_account_opening_balance", {
      p_account_id: accA2.id,
      p_new_opening_balance_minor: 999,
      p_reason: "Anon try",
    });
    assert(Boolean(anonVoid.error) && Boolean(anonAdj.error), "Anon role denied executing security-sensitive RPCs");

    const crossVoid = await clientB.rpc("void_transaction_atomic", {
      p_tx_id: xferId,
      p_reason: "Unauthorized cross user void",
    });
    assert(Boolean(crossVoid.error), "Cross-user void_transaction_atomic rejected");

    const [voidResA, voidResB] = await Promise.all([
      clientA.rpc("void_transaction_atomic", { p_tx_id: xferId, p_reason: "Salah nominal transfer" }),
      clientA.rpc("void_transaction_atomic", { p_tx_id: xferId, p_reason: "Salah nominal transfer" }),
    ]);
    assert(!voidResA.error && !voidResB.error, "Concurrent void_transaction_atomic handled safely without DB crash");
    const vObjA = voidResA.data as { original_id: string; reversal_id: string; already_voided: boolean };
    const vObjB = voidResB.data as { original_id: string; reversal_id: string; already_voided: boolean };
    const createdVoid = !vObjA.already_voided ? vObjA : vObjB;
    const dupVoid = vObjA.already_voided ? vObjA : vObjB;
    assert(
      !createdVoid.already_voided &&
        dupVoid.already_voided &&
        Boolean(createdVoid.reversal_id) &&
        createdVoid.reversal_id === dupVoid.reversal_id,
      "Concurrent void_transaction_atomic produced exactly ONE reversal"
    );

    const { data: revRow } = await clientA.from("transactions").select("*").eq("id", createdVoid.reversal_id).single();
    assert(
      revRow && revRow.account_id === accA2.id && revRow.destination_account_id === accA1.id && revRow.reverses_transaction_id === xferId,
      "Transfer reversal swapped source and destination accounts"
    );

    const voidRev = await clientA.rpc("void_transaction_atomic", {
      p_tx_id: createdVoid.reversal_id,
      p_reason: "Void reversal attempt",
    });
    const mutRev = await clientA.from("transactions").update({ description: "Edit rev" }).eq("id", createdVoid.reversal_id);
    assert(Boolean(voidRev.error) && Boolean(mutRev.error), "Reversal transaction cannot be voided or edited");

    // 8d. Explicit Opening Balance Adjustment RPC + direct update block
    const directOpeningEdit = await clientA.from("accounts").update({ opening_balance_minor: 999999 }).eq("id", accA2.id);
    assert(Boolean(directOpeningEdit.error), "DB trigger blocked direct accounts.opening_balance_minor edit without RPC");

    const adjBlank = await clientA.rpc("adjust_account_opening_balance", {
      p_account_id: accA2.id,
      p_new_opening_balance_minor: 550000,
      p_reason: "   ",
    });
    const adjCross = await clientB.rpc("adjust_account_opening_balance", {
      p_account_id: accA2.id,
      p_new_opening_balance_minor: 550000,
      p_reason: "Cross user",
    });
    assert(Boolean(adjBlank.error) && Boolean(adjCross.error), "adjust_account_opening_balance rejected blank reason and cross-user");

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

    // Create budget, goal, import_job, tag for User A to test cross-user RLS denial, lifecycle & audit logs
    await clientA.from("budgets").insert({ owner_id: userAId, category_id: catA.id, month_key: "2026-12", amount_minor: 500000 });
    const { data: goalSyn } = await clientA
      .from("savings_goals")
      .insert({ owner_id: userAId, name: "Goal Syn", target_amount_minor: 1000000, linked_account_id: accA1.id })
      .select("id")
      .single();
    assert(Boolean(goalSyn), "Created synthetic savings goal");
    await clientA
      .from("savings_goals")
      .update({ status: "completed", completed_at: new Date().toISOString() })
      .eq("id", goalSyn!.id);
    const badGoalTrans = await clientA.from("savings_goals").update({ status: "active" }).eq("id", goalSyn!.id);
    const badGoalDel = await clientA.from("savings_goals").delete().eq("id", goalSyn!.id);
    assert(Boolean(badGoalTrans.error) && Boolean(badGoalDel.error), "DB trigger blocked invalid goal transition & unsafe delete");

    await clientA.from("import_jobs").insert({ owner_id: userAId, source_name: "notion_csv", filename: "syn.csv", dry_run: true });
    await clientA.from("tags").insert({ owner_id: userAId, name: `tag-${runTag}` });

    // 10. Audit trigger & immutability (transactions, void, accounts, budgets, savings_goals)
    const { data: auditRows } = await clientA.from("audit_logs").select("id, entity_type, action, reason").eq("owner_id", userAId);
    assert((auditRows ?? []).length >= 5, "Audit triggers generated rows automatically");
    const postAudits = (auditRows ?? []).filter((r) => r.action === "post");
    const voidAudits = (auditRows ?? []).filter((r) => r.action === "void" && r.reason === "Salah nominal transfer");
    const budgetAudits = (auditRows ?? []).filter((r) => r.entity_type === "budgets");
    const goalAudits = (auditRows ?? []).filter((r) => r.entity_type === "savings_goals");
    assert(
      postAudits.length >= 1 && voidAudits.length === 1 && budgetAudits.length >= 1 && goalAudits.length >= 1,
      "Audit logs recorded post, void (with reason), budgets, and savings_goals"
    );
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
    const { data: recIns } = await clientA
      .from("receipt_uploads")
      .insert({
        owner_id: userAId,
        storage_path: storagePath,
        mime_type: "image/png",
        file_size_bytes: pngBytes.byteLength,
        original_filename: "syn.png",
        retention_policy: "keep",
        status: "extracted",
      })
      .select("id")
      .single();
    assert(Boolean(recIns), "Inserted synthetic receipt row");
    const { error: recTxErr } = await clientA.rpc("create_transaction_atomic", {
      p_payload: {
        owner_id: userAId,
        local_date: "2026-12-15",
        type: "expense",
        status: "posted",
        account_id: accA1.id,
        amount_minor: 12000,
        description: "Posted tx with receipt",
        receipt_id: recIns!.id,
      },
      p_splits: [],
    });
    assert(!recTxErr, "Linked receipt to posted transaction");
    const delPostedRec = await clientA.from("receipt_uploads").delete().eq("id", recIns!.id);
    assert(Boolean(delPostedRec.error), "DB trigger blocked direct DELETE on receipt linked to posted tx");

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
