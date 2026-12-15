import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  AiUnavailableError,
  ConfigurationError,
  getLocalSessionSecret,
  isDemoAuthEnabled,
  resolveAiProviderMode,
  resolveDataProvider,
} from "@/lib/config";
import { LocalLedgerRepository } from "@/lib/data/local-repository";
import {
  generatePersonalToken,
  hashToken,
  signReceiptDownloadToken,
  signSessionToken,
  verifyReceiptDownloadToken,
  verifySessionToken,
} from "@/lib/security";
import { computeAccountBalance, computeMonthlyReport } from "@/domain/ledger";
import { getMonthDateBounds, toLocalDate } from "@/domain/dates";
import { evaluateReceiptExtraction } from "../../eval/receipt-eval";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-comm-"));

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe("1. Production fail-closed configuration & demo/mock guards", () => {
  it("forbids local repository and missing Supabase keys in production", () => {
    expect(() =>
      resolveDataProvider({
        NODE_ENV: "production",
        DATA_PROVIDER: "local",
      } as NodeJS.ProcessEnv)
    ).toThrow(ConfigurationError);

    expect(() =>
      resolveDataProvider({
        NODE_ENV: "production",
      } as NodeJS.ProcessEnv)
    ).toThrow(ConfigurationError);

    expect(
      resolveDataProvider({
        NODE_ENV: "production",
        DATA_PROVIDER: "supabase",
        NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key",
      } as NodeJS.ProcessEnv)
    ).toBe("supabase");
  });

  it("disables demo login & local session signing in production", () => {
    expect(
      isDemoAuthEnabled({
        NODE_ENV: "production",
        DATA_PROVIDER: "local",
      } as NodeJS.ProcessEnv)
    ).toBe(false);

    expect(
      isDemoAuthEnabled({
        NODE_ENV: "development",
        APP_ENV: "production",
        NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
      } as NodeJS.ProcessEnv)
    ).toBe(false);

    expect(() =>
      getLocalSessionSecret({ NODE_ENV: "production" } as NodeJS.ProcessEnv)
    ).toThrow(ConfigurationError);
  });

  it("forbids silent Mock AI fallback in production while leaving manual ledger config separate", () => {
    expect(() =>
      resolveAiProviderMode({
        NODE_ENV: "production",
      } as NodeJS.ProcessEnv)
    ).toThrow(AiUnavailableError);

    expect(() =>
      resolveAiProviderMode({
        NODE_ENV: "production",
        AI_PROVIDER: "mock",
      } as NodeJS.ProcessEnv)
    ).toThrow(AiUnavailableError);

    expect(
      resolveAiProviderMode({
        NODE_ENV: "production",
        GEMINI_API_KEY: "test-server-key",
      } as NodeJS.ProcessEnv)
    ).toBe("gemini");
  });
});

describe("2. Commissioning: Two-user isolation, Audit immutability, Idempotency & Integrity", () => {
  let repo: LocalLedgerRepository;
  let userA: string;
  let userB: string;

  beforeEach(async () => {
    const dir = fs.mkdtempSync(path.join(tmpRoot, "suite-"));
    repo = new LocalLedgerRepository(dir);
    const a = await repo.registerUser("alice@comm.local", "AlicePass123!", "Alice");
    const b = await repo.registerUser("bob@comm.local", "BobPass123!", "Bob");
    userA = a.id;
    userB = b.id;
  });

  it("enforces two-user isolation across accounts, categories, transactions, budgets, goals, tokens, receipts & audits", async () => {
    const accA = await repo.createAccount(userA, {
      name: "BCA Alice",
      type: "bank",
      opening_balance_minor: 5_000_000,
    });
    const catA = await repo.createCategory(userA, {
      name: "Kopi Alice",
      kind: "expense",
    });
    const txA = await repo.createTransaction(userA, {
      local_date: "2026-12-10",
      type: "expense",
      status: "posted",
      account_id: accA.id,
      category_id: catA.id,
      amount_minor: 35_000,
      description: "Kopi",
    });
    await repo.upsertBudget(userA, {
      category_id: catA.id,
      month_key: "2026-12",
      amount_minor: 500_000,
    });
    const goalA = await repo.createSavingsGoal(userA, {
      name: "Goal Alice",
      target_amount_minor: 2_000_000,
      linked_account_id: accA.id,
    });
    const tokA = generatePersonalToken();
    const savedTokA = await repo.createPersonalToken(userA, {
      label: "Alice Phone",
      token_hash: tokA.tokenHash,
      token_prefix: tokA.tokenPrefix,
    });
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const recA = await repo.createReceiptUpload(userA, {
      mime_type: "image/png",
      file_size_bytes: png.byteLength,
      original_filename: "alice.png",
      retention_policy: "keep",
      bytes: png,
      status: "extracted",
      extracted_payload: null,
    });

    // User B sees NONE of User A's entities
    expect(await repo.getAccount(userB, accA.id)).toBeNull();
    expect(await repo.getTransaction(userB, txA.transaction.id)).toBeNull();
    expect((await repo.listCategories(userB)).some((c) => c.id === catA.id)).toBe(false);
    expect((await repo.listBudgets(userB, "2026-12")).length).toBe(0);
    expect((await repo.listSavingsGoals(userB)).some((g) => g.id === goalA.id)).toBe(false);
    expect(await repo.revokePersonalToken(userB, savedTokA.id)).toBe(false);
    expect(await repo.verifyPersonalTokenHash(hashToken(tokA.rawToken))).not.toBeNull();
    expect(await repo.getReceiptUpload(userB, recA.id)).toBeNull();
    expect(await repo.readReceiptBytes(userB, recA.id)).toBeNull();
    expect(await repo.createSignedReceiptUrl(userB, recA.id, 60)).toBeNull();
    expect((await repo.listAuditLogs(userB)).some((l) => l.entity_id === txA.transaction.id)).toBe(false);

    // Cross-owner mutations rejected
    await expect(
      repo.upsertBudget(userB, { category_id: catA.id, month_key: "2026-12", amount_minor: 1000 })
    ).rejects.toThrow();
    await expect(
      repo.createSavingsGoal(userB, {
        name: "Steal",
        target_amount_minor: 1000,
        linked_account_id: accA.id,
      })
    ).rejects.toThrow();
  });

  it("handles concurrent idempotent requests into one single logical transaction", async () => {
    const acc = await repo.createAccount(userA, { name: "BCA", type: "bank" });
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        repo.createTransaction(userA, {
          local_date: "2026-12-10",
          type: "expense",
          status: "draft",
          account_id: acc.id,
          amount_minor: 75_000,
          description: "Concurrent retry",
          idempotency_key: "idem-concurrent-key-1",
          input_source: "shortcut_text",
        })
      )
    );

    const uniqueIds = new Set(results.map((r) => r.transaction.id));
    expect(uniqueIds.size).toBe(1);
    const createdCount = results.filter((r) => !r.deduplicated).length;
    const dupCount = results.filter((r) => r.deduplicated).length;
    expect(createdCount).toBe(1);
    expect(dupCount).toBe(9);
  });

  it("rolls back atomic transfer/split failures without partial ledger mutations & enforces adjustment reasons", async () => {
    const acc1 = await repo.createAccount(userA, {
      name: "BCA",
      type: "bank",
      opening_balance_minor: 1_000_000,
    });
    const cat = await repo.createCategory(userA, { name: "Food", kind: "expense" });

    // Same source and destination transfer must fail cleanly
    await expect(
      repo.createTransaction(userA, {
        local_date: "2026-12-10",
        type: "transfer",
        status: "posted",
        account_id: acc1.id,
        destination_account_id: acc1.id,
        amount_minor: 200_000,
      })
    ).rejects.toThrow();

    // Mismatched split sum must fail cleanly with zero partial writes
    await expect(
      repo.createTransaction(userA, {
        local_date: "2026-12-10",
        type: "expense",
        status: "posted",
        account_id: acc1.id,
        amount_minor: 100_000,
        splits: [
          { category_id: cat.id, amount_minor: 40_000 },
          { category_id: cat.id, amount_minor: 40_000 }, // only 80k!
        ],
      })
    ).rejects.toThrow();

    // Adjustment without explicit reason must fail cleanly
    await expect(
      repo.createTransaction(userA, {
        local_date: "2026-12-10",
        type: "adjustment",
        status: "posted",
        account_id: acc1.id,
        amount_minor: 10_000,
        adjustment_direction: "debit",
        description: "   ",
        notes: "",
      })
    ).rejects.toThrow();

    const txs = await repo.listTransactions(userA);
    expect(txs.length).toBe(0);
    expect(computeAccountBalance(acc1, txs)).toBe(1_000_000);
  });

  it("posts drafts idempotently, rejects posted deletion, supports void reversals, and excludes deleted drafts from balances while preserving audits", async () => {
    const acc = await repo.createAccount(userA, {
      name: "Cash",
      type: "cash",
      opening_balance_minor: 500_000,
    });
    const { transaction: draft } = await repo.createTransaction(userA, {
      local_date: "2026-12-10",
      type: "expense",
      status: "draft",
      account_id: acc.id,
      amount_minor: 50_000,
      description: "Sarapan",
    });

    // Another draft can be soft-deleted cleanly before posting
    const { transaction: disposableDraft } = await repo.createTransaction(userA, {
      local_date: "2026-12-10",
      type: "expense",
      status: "draft",
      account_id: acc.id,
      amount_minor: 20_000,
      description: "Draft batal",
    });
    expect(await repo.softDeleteTransaction(userA, disposableDraft.id)).toBe(true);
    expect(await repo.postDraft(userA, disposableDraft.id)).toBeNull();

    const p1 = await repo.postDraft(userA, draft.id);
    const p2 = await repo.postDraft(userA, draft.id);
    expect(p1?.status).toBe("posted");
    expect(p2?.status).toBe("posted");

    const postAudits = (await repo.listAuditLogs(userA)).filter(
      (l) => l.entity_id === draft.id && l.action === "post"
    );
    expect(postAudits.length).toBe(1);

    // Posted transaction CANNOT be deleted directly; must use void + reversal
    await expect(repo.softDeleteTransaction(userA, draft.id)).rejects.toThrow();

    const { original, reversal } = await repo.voidTransaction(userA, draft.id, "Salah nominal");
    expect(original.voided_at).toBeTruthy();
    expect(original.reversal_transaction_id).toBe(reversal.id);
    expect(reversal.reverses_transaction_id).toBe(draft.id);

    const activeTxs = await repo.listTransactions(userA);
    expect(computeAccountBalance(acc, activeTxs)).toBe(500_000);

    const deleteAudits = (await repo.listAuditLogs(userA)).filter(
      (l) => l.entity_id === disposableDraft.id && l.action === "delete"
    );
    expect(deleteAudits.length).toBe(1);
    expect(deleteAudits[0].before_state).toBeTruthy();
    expect(deleteAudits[0].after_state).toBeTruthy();

    const voidAudits = (await repo.listAuditLogs(userA)).filter(
      (l) => l.entity_id === draft.id && l.action === "void"
    );
    expect(voidAudits.length).toBe(1);
    expect(voidAudits[0].reason).toBe("Salah nominal");
  });

  it("enforces audit-log immutability and strips sensitive secrets from audit metadata", async () => {
    const tok = generatePersonalToken();
    await repo.createPersonalToken(userA, {
      label: "Test",
      token_hash: tok.tokenHash,
      token_prefix: tok.tokenPrefix,
    });

    const logs = await repo.listAuditLogs(userA);
    const serialized = JSON.stringify(logs);
    expect(serialized).not.toContain(tok.rawToken);
    expect(serialized).not.toContain(tok.tokenHash);
    expect(Object.isFrozen(logs[0])).toBe(true);

    await expect(repo.updateAuditLog()).rejects.toThrow(/immutable/i);
    await expect(repo.deleteAuditLog()).rejects.toThrow(/immutable/i);
  });

  it("enforces signed receipt URL expiry (<= 120s) and owner verification + session token expiry", () => {
    const issuedAt = 1_700_000_000_000;
    const { token, expiresInSeconds } = signReceiptDownloadToken({
      receiptId: "rec-123",
      ownerId: userA,
      expiresInSeconds: 600, // attempts 10m -> must clamp to <= 120s
      nowMs: issuedAt,
    });
    expect(expiresInSeconds).toBe(120);

    // Valid within TTL
    expect(verifyReceiptDownloadToken(token, "rec-123", userA, issuedAt + 60_000)).not.toBeNull();
    // Denied for wrong user
    expect(verifyReceiptDownloadToken(token, "rec-123", userB, issuedAt + 10_000)).toBeNull();
    // Denied after expiry
    expect(verifyReceiptDownloadToken(token, "rec-123", userA, issuedAt + 125_000)).toBeNull();

    // Session cookie expiry check
    const sess = signSessionToken({ userId: userA, email: "alice@comm.local" }, 10_000);
    expect(verifySessionToken(sess, Date.now())).not.toBeNull();
    expect(verifySessionToken(sess, Date.now() + 20_000)).toBeNull();
  });

  it("handles Asia/Jakarta midnight month boundaries and credit card purchases/payments cleanly", async () => {
    const decEnd = toLocalDate("2026-12-31T16:59:59Z"); // 23:59:59 WIB Dec 31
    const janStart = toLocalDate("2026-12-31T17:00:00Z"); // 00:00:00 WIB Jan 1
    expect(decEnd).toBe("2026-12-31");
    expect(janStart).toBe("2027-01-01");
    expect(getMonthDateBounds("2026-12").endDate).toBe("2026-12-31");

    const bca = await repo.createAccount(userA, {
      name: "BCA",
      type: "bank",
      opening_balance_minor: 2_000_000,
    });
    const cc = await repo.createAccount(userA, {
      name: "Kartu Kredit",
      type: "credit_card",
      opening_balance_minor: 0,
    });

    await repo.createTransaction(userA, {
      local_date: decEnd,
      type: "expense",
      status: "posted",
      account_id: cc.id,
      amount_minor: 450_000,
      description: "Dinner CC",
    });
    await repo.createTransaction(userA, {
      local_date: decEnd,
      type: "transfer",
      status: "posted",
      account_id: bca.id,
      destination_account_id: cc.id,
      amount_minor: 450_000,
      description: "Bayar tagihan CC",
    });

    const accs = await repo.listAccounts(userA, true);
    const txs = await repo.listTransactions(userA);
    const report = computeMonthlyReport({
      monthKey: "2026-12",
      accounts: accs,
      categories: await repo.listCategories(userA, true),
      transactions: txs,
      budgets: [],
      savingsGoals: [],
    });

    expect(report.expense_minor).toBe(450_000); // CC purchase counted once; transfer payment excluded
    expect(computeAccountBalance(bca, txs)).toBe(1_550_000);
    expect(computeAccountBalance(cc, txs)).toBe(0);
  });

  it("verifies hardened SQL migrations enforce immutable audits, triggers, safe jsonb profile auditing, no transaction hard deletes, and FK checks", () => {
    const sql3 = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/202612140003_security_hardening_and_atomicity.sql"),
      "utf8"
    );
    const sql4 = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/202612140004_fix_audit_trigger_and_cascade.sql"),
      "utf8"
    );
    const sql4Body = sql4.replace(/--.*$/gm, "");
    expect(sql3).toContain('DROP POLICY IF EXISTS "transactions_delete_own" ON public.transactions');
    expect(sql3).toContain('DROP POLICY IF EXISTS "audit_logs_insert_own" ON public.audit_logs');
    expect(sql3).toContain("prevent_audit_log_mutation");
    expect(sql3).toContain("CREATE OR REPLACE FUNCTION public.create_transaction_atomic");
    expect(sql3).toContain("CREATE OR REPLACE FUNCTION public.post_draft_atomic");
    expect(sql3).toContain("CREATE OR REPLACE FUNCTION public.check_and_increment_rate_limit");
    expect(sql3).toContain("chk_adjustment_reason");
    // Migration 0004 regression guards: audit_row_change uses to_jsonb(NEW) instead of NEW.owner_id
    expect(sql4Body).toContain("to_jsonb(NEW)");
    expect(sql4Body).not.toMatch(/NEW\.owner_id\b/);
    expect(sql4Body).not.toMatch(/NEW\.status\b/);
    expect(sql4Body).toContain("prevent_audit_log_mutation");
  });

  it("penalizes fabricated receipt values more heavily than honest unresolved nulls in eval harness", () => {
    const expected = {
      merchant: null,
      occurred_date: null,
      occurred_time: null,
      total_minor: null,
      tax_minor: null,
      service_charge_minor: null,
      discount_minor: null,
      payment_method_hint: null,
      receipt_number: null,
      suggested_category_name: null,
      line_items_min_count: 0,
      expected_unresolved: ["merchant", "total_minor"],
    };

    const honest = evaluateReceiptExtraction("honest", expected, {
      merchant: null,
      occurred_date: null,
      occurred_time: null,
      total_minor: null,
      tax_minor: null,
      service_charge_minor: null,
      discount_minor: null,
      payment_method_hint: null,
      receipt_number: null,
      suggested_category_name: null,
      line_items: [],
      unresolved_fields: ["merchant", "total_minor"],
    });

    const fabricated = evaluateReceiptExtraction("fab", expected, {
      merchant: "Fake Store",
      occurred_date: "2026-12-10",
      occurred_time: "12:00",
      total_minor: 99000,
      tax_minor: 0,
      service_charge_minor: 0,
      discount_minor: 0,
      payment_method_hint: "BCA",
      receipt_number: "001",
      suggested_category_name: "Shopping",
      line_items: [{ name: "Fake", quantity: 1, amount_minor: 99000 }],
      unresolved_fields: [],
    });

    expect(honest.fabricationCount).toBe(0);
    expect(fabricated.fabricationCount).toBeGreaterThan(0);
    expect(fabricated.score).toBeLessThan(honest.score);
  });
});
