import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { LocalLedgerRepository } from "@/lib/data/local-repository";
import { generatePersonalToken, hashToken, validateReceiptFile } from "@/lib/security";
import { parseIdrAmount } from "@/domain/money";
import { MockAiProvider } from "@/lib/ai/mock-provider";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-sec-test-"));

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe("Security, Idempotency, Receipt Validation & RLS Owner Isolation", () => {
  let repo: LocalLedgerRepository;
  let userAId: string;
  let userBId: string;

  beforeEach(async () => {
    const testDir = fs.mkdtempSync(path.join(tmpRoot, "run-"));
    repo = new LocalLedgerRepository(testDir);
    const a = await repo.registerUser("alice@example.com", "AlicePass123!", "Alice");
    const b = await repo.registerUser("bob@example.com", "BobPass123!", "Bob");
    userAId = a.id;
    userBId = b.id;
  });

  it("prevents cross-user access across accounts, transactions, tokens, and private receipt binaries (owner isolation)", async () => {
    const accA = await repo.createAccount(userAId, {
      name: "Alice BCA",
      type: "bank",
      opening_balance_minor: 1_000_000,
    });
    const accB = await repo.createAccount(userBId, {
      name: "Bob BCA",
      type: "bank",
      opening_balance_minor: 2_000_000,
    });

    // User B cannot fetch User A's account
    expect(await repo.getAccount(userBId, accA.id)).toBeNull();
    expect((await repo.listAccounts(userBId)).some((a) => a.id === accA.id)).toBe(false);

    // User B cannot record a transaction against User A's account
    await expect(
      repo.createTransaction(userBId, {
        local_date: "2026-12-10",
        type: "expense",
        status: "posted",
        account_id: accA.id,
        amount_minor: 50_000,
      })
    ).rejects.toThrow();

    // User A creates transaction & private receipt
    const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const recA = await repo.createReceiptUpload(userAId, {
      mime_type: "image/png",
      file_size_bytes: pngHeader.byteLength,
      original_filename: "alice-receipt.png",
      retention_policy: "keep",
      bytes: pngHeader,
      status: "extracted",
      extracted_payload: null,
    });

    // User B cannot read User A's receipt metadata or bytes
    expect(await repo.getReceiptUpload(userBId, recA.id)).toBeNull();
    expect(await repo.readReceiptBytes(userBId, recA.id)).toBeNull();
    // User A CAN read their own receipt bytes
    expect(await repo.readReceiptBytes(userAId, recA.id)).not.toBeNull();
    expect((await repo.listAccounts(userBId)).map((a) => a.id)).toContain(accB.id);
  });

  it("enforces personal token verification & revocation without storing plaintext token", async () => {
    const { rawToken, tokenHash, tokenPrefix } = generatePersonalToken();
    const created = await repo.createPersonalToken(userAId, {
      label: "iPhone Shortcut",
      token_hash: tokenHash,
      token_prefix: tokenPrefix,
    });

    expect(created.token_hash).not.toBe(rawToken);
    expect(created.token_hash).toBe(hashToken(rawToken));

    const validCheck = await repo.verifyPersonalTokenHash(hashToken(rawToken));
    expect(validCheck?.owner_id).toBe(userAId);

    const invalidCheck = await repo.verifyPersonalTokenHash(hashToken("mtp_live_invalid"));
    expect(invalidCheck).toBeNull();

    // Revoke token -> subsequent verification must fail
    expect(await repo.revokePersonalToken(userAId, created.id)).toBe(true);
    expect(await repo.verifyPersonalTokenHash(hashToken(rawToken))).toBeNull();
  });

  it("prevents duplicate transactions on repeated idempotency keys and enforces rate limits", async () => {
    const accA = await repo.createAccount(userAId, { name: "BCA", type: "bank" });
    const first = await repo.createTransaction(userAId, {
      local_date: "2026-12-10",
      type: "expense",
      status: "draft",
      account_id: accA.id,
      amount_minor: parseIdrAmount("45 ribu")!,
      description: "Makan siang",
      idempotency_key: "shortcut-req-abc-123",
      input_source: "shortcut_text",
    });

    const retry = await repo.createTransaction(userAId, {
      local_date: "2026-12-10",
      type: "expense",
      status: "draft",
      account_id: accA.id,
      amount_minor: 45_000,
      description: "Makan siang",
      idempotency_key: "shortcut-req-abc-123",
      input_source: "shortcut_text",
    });

    expect(first.deduplicated).toBe(false);
    expect(retry.deduplicated).toBe(true);
    expect(retry.transaction.id).toBe(first.transaction.id);

    // Rate limit enforcement
    expect(await repo.checkAndIncrementRateLimit(`rl:${userAId}`, 2, 60)).toBe(true);
    expect(await repo.checkAndIncrementRateLimit(`rl:${userAId}`, 2, 60)).toBe(true);
    expect(await repo.checkAndIncrementRateLimit(`rl:${userAId}`, 2, 60)).toBe(false);
  });

  it("enforces receipt upload size (>5MB), magic-byte validation, and retention deletion policies", async () => {
    // Reject > 5MB
    const tooLarge = validateReceiptFile({
      mimeType: "image/png",
      sizeBytes: 5 * 1024 * 1024 + 1,
      bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    });
    expect(tooLarge.valid).toBe(false);
    if (!tooLarge.valid) expect(tooLarge.code).toBe("file_too_large");

    // Reject spoofed executable pretending to be PNG
    const spoofed = validateReceiptFile({
      mimeType: "image/png",
      sizeBytes: 16,
      bytes: new Uint8Array([0x4d, 0x5a, 0x90, 0x00]),
    });
    expect(spoofed.valid).toBe(false);

    // delete_after_extraction removes binary immediately
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const ai = new MockAiProvider();
    const extracted = await ai.extractReceipt({
      bytes: pngBytes,
      mimeType: "image/png",
      filename: "blurry-unreadable.png",
      categories: [],
    });
    expect(extracted.merchant).toBeNull();
    expect(extracted.unresolved_fields).toContain("total_minor");

    const ephemeral = await repo.createReceiptUpload(userAId, {
      mime_type: "image/png",
      file_size_bytes: pngBytes.byteLength,
      original_filename: "blurry.png",
      retention_policy: "delete_after_extraction",
      bytes: pngBytes,
      status: "extracted",
      extracted_payload: extracted,
    });
    expect(ephemeral.storage_path).toBeNull();
    expect(await repo.readReceiptBytes(userAId, ephemeral.id)).toBeNull();
  });

  it("contains complete SQL RLS, FORCE RLS, and private Storage policies for every private table", () => {
    const schemaSql = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/202612140001_initial_schema.sql"),
      "utf8"
    );
    const rlsSql = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/202612140002_rls_and_storage.sql"),
      "utf8"
    );

    const expectedTables = [
      "profiles",
      "accounts",
      "categories",
      "receipt_uploads",
      "transactions",
      "transaction_splits",
      "tags",
      "transaction_tags",
      "budgets",
      "recurring_rules",
      "savings_goals",
      "ai_extraction_jobs",
      "import_jobs",
      "personal_api_tokens",
      "api_rate_limits",
      "audit_logs",
    ];

    for (const tbl of expectedTables) {
      expect(schemaSql).toContain(`public.${tbl}`);
      expect(rlsSql).toContain(`ALTER TABLE public.${tbl} ENABLE ROW LEVEL SECURITY`);
      expect(rlsSql).toContain(`ALTER TABLE public.${tbl} FORCE ROW LEVEL SECURITY`);
    }
    expect(rlsSql).toContain("'receipts'");
    expect(rlsSql).toContain("public = false");
  });
});
