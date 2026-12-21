import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, describe, expect, it, vi } from "vitest";
import { ConflictError, ValidationError } from "@/domain/errors";
import { computeAccountBalance } from "@/domain/ledger";
import { LocalLedgerRepository } from "@/lib/data/local-repository";
import { SupabaseLedgerRepository } from "@/lib/data/supabase-repository";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-provenance-"));

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

function createRepo(name: string) {
  return new LocalLedgerRepository(path.join(tmpRoot, `${name}.json`));
}

const CHECKSUM_A = "a".repeat(64);
const CHECKSUM_B = "b".repeat(64);

describe("transaction import provenance and idempotency (LocalLedgerRepository)", () => {
  it("allows multiple normal non-imported writes with null provenance", async () => {
    const repo = createRepo("normal-writes");
    const user = await repo.registerUser!("normal@example.com", "Pass1234!", "Normal");
    const acc = await repo.createAccount(user.id, {
      name: "BCA",
      type: "bank",
      opening_balance_minor: 500_000,
    });

    const first = await repo.createTransaction(user.id, {
      local_date: "2026-12-20",
      type: "expense",
      status: "posted",
      account_id: acc.id,
      amount_minor: 25_000,
      description: "Kopi 1",
    });
    const second = await repo.createTransaction(user.id, {
      local_date: "2026-12-20",
      type: "expense",
      status: "posted",
      account_id: acc.id,
      amount_minor: 25_000,
      description: "Kopi 2",
    });

    expect(first.deduplicated).toBe(false);
    expect(second.deduplicated).toBe(false);
    expect(first.transaction.id).not.toBe(second.transaction.id);
    expect(first.transaction.source_system).toBeNull();
    expect(first.transaction.source_external_id).toBeNull();
    expect(first.transaction.migration_batch_id).toBeNull();
    expect(first.transaction.source_checksum).toBeNull();

    const txs = await repo.listTransactions(user.id);
    expect(txs).toHaveLength(2);
    expect(computeAccountBalance(acc, txs)).toBe(450_000);
  });

  it("deduplicates repeat imports for the same owner, source_system, and source_external_id without mutating balances", async () => {
    const repo = createRepo("idempotent-import");
    const user = await repo.registerUser!("import@example.com", "Pass1234!", "Importer");
    const acc = await repo.createAccount(user.id, {
      name: "BCA Mobile",
      type: "bank",
      opening_balance_minor: 1_000_000,
    });

    const first = await repo.createTransaction(user.id, {
      local_date: "2026-01-15",
      type: "expense",
      status: "posted",
      account_id: acc.id,
      amount_minor: 120_000,
      description: "Makan siang",
      input_source: "csv_import",
      source_system: "notion",
      source_external_id: "notion-page-001",
      migration_batch_id: "batch-001",
      source_checksum: CHECKSUM_A,
    });

    const repeat = await repo.createTransaction(user.id, {
      local_date: "2026-01-15",
      type: "expense",
      status: "posted",
      account_id: acc.id,
      amount_minor: 120_000,
      description: "Makan siang",
      input_source: "csv_import",
      source_system: "notion",
      source_external_id: "notion-page-001",
      migration_batch_id: "batch-002",
      source_checksum: CHECKSUM_A.toUpperCase(),
    });

    expect(first.deduplicated).toBe(false);
    expect(repeat.deduplicated).toBe(true);
    expect(repeat.transaction.id).toBe(first.transaction.id);
    expect(repeat.transaction.migration_batch_id).toBe("batch-001");

    const found = await repo.findTransactionByProvenance(user.id, "notion", "notion-page-001");
    expect(found?.id).toBe(first.transaction.id);

    const txs = await repo.listTransactions(user.id);
    expect(txs).toHaveLength(1);
    expect(computeAccountBalance(acc, txs)).toBe(880_000);
  });

  it("raises ConflictError when repeat import has a different source_checksum", async () => {
    const repo = createRepo("checksum-conflict");
    const user = await repo.registerUser!("drift@example.com", "Pass1234!", "Drift");
    const acc = await repo.createAccount(user.id, {
      name: "BRI",
      type: "bank",
      opening_balance_minor: 200_000,
    });

    const created = await repo.createTransaction(user.id, {
      local_date: "2026-02-01",
      type: "expense",
      status: "posted",
      account_id: acc.id,
      amount_minor: 50_000,
      source_system: "notion",
      source_external_id: "notion-page-drift",
      source_checksum: CHECKSUM_A,
    });

    await expect(
      repo.createTransaction(user.id, {
        local_date: "2026-02-01",
        type: "expense",
        status: "posted",
        account_id: acc.id,
        amount_minor: 55_000,
        source_system: "notion",
        source_external_id: "notion-page-drift",
        source_checksum: CHECKSUM_B,
      })
    ).rejects.toMatchObject({
      name: "ConflictError",
      statusCode: 409,
      code: "provenance_checksum_mismatch",
    } satisfies Partial<ConflictError>);

    const stored = await repo.getTransaction(user.id, created.transaction.id);
    expect(stored?.amount_minor).toBe(50_000);
    expect(stored?.source_checksum).toBe(CHECKSUM_A);
  });

  it("scopes uniqueness strictly per owner", async () => {
    const repo = createRepo("owner-isolation");
    const userA = await repo.registerUser!("a@example.com", "Pass1234!", "User A");
    const userB = await repo.registerUser!("b@example.com", "Pass1234!", "User B");
    const accA = await repo.createAccount(userA.id, { name: "Bank A", type: "bank" });
    const accB = await repo.createAccount(userB.id, { name: "Bank B", type: "bank" });

    const txA = await repo.createTransaction(userA.id, {
      local_date: "2026-03-01",
      type: "income",
      status: "posted",
      account_id: accA.id,
      amount_minor: 1_000_000,
      source_system: "notion",
      source_external_id: "shared-page-id",
      source_checksum: CHECKSUM_A,
    });
    const txB = await repo.createTransaction(userB.id, {
      local_date: "2026-03-01",
      type: "income",
      status: "posted",
      account_id: accB.id,
      amount_minor: 2_000_000,
      source_system: "notion",
      source_external_id: "shared-page-id",
      source_checksum: CHECKSUM_B,
    });

    expect(txA.deduplicated).toBe(false);
    expect(txB.deduplicated).toBe(false);
    expect(txA.transaction.id).not.toBe(txB.transaction.id);
    expect((await repo.findTransactionByProvenance(userA.id, "notion", "shared-page-id"))?.id).toBe(
      txA.transaction.id
    );
    expect((await repo.findTransactionByProvenance(userB.id, "notion", "shared-page-id"))?.id).toBe(
      txB.transaction.id
    );
  });

  it("clears provenance on reversal transactions when voiding an imported posted transaction", async () => {
    const repo = createRepo("void-provenance");
    const user = await repo.registerUser!("void@example.com", "Pass1234!", "Void");
    const acc = await repo.createAccount(user.id, {
      name: "Wallet",
      type: "ewallet",
      opening_balance_minor: 300_000,
    });

    const { transaction: orig } = await repo.createTransaction(user.id, {
      local_date: "2026-04-10",
      type: "expense",
      status: "posted",
      account_id: acc.id,
      amount_minor: 75_000,
      source_system: "notion",
      source_external_id: "notion-page-void",
      migration_batch_id: "batch-void",
      source_checksum: CHECKSUM_A,
    });

    const { reversal } = await repo.voidTransaction(user.id, orig.id, "Duplikat impor");
    expect(reversal.source_system).toBeNull();
    expect(reversal.source_external_id).toBeNull();
    expect(reversal.migration_batch_id).toBeNull();
    expect(reversal.source_checksum).toBeNull();

    const txs = await repo.listTransactions(user.id);
    expect(computeAccountBalance(acc, txs)).toBe(300_000);
  });

  it("rejects partial or malformed provenance inputs", async () => {
    const repo = createRepo("invalid-provenance");
    const user = await repo.registerUser!("invalid@example.com", "Pass1234!", "Invalid");
    const acc = await repo.createAccount(user.id, { name: "Cash", type: "cash" });

    await expect(
      repo.createTransaction(user.id, {
        local_date: "2026-05-01",
        type: "expense",
        status: "draft",
        account_id: acc.id,
        amount_minor: 10_000,
        source_system: "notion",
      })
    ).rejects.toThrow(ValidationError);

    await expect(
      repo.createTransaction(user.id, {
        local_date: "2026-05-01",
        type: "expense",
        status: "draft",
        account_id: acc.id,
        amount_minor: 10_000,
        source_system: "notion",
        source_external_id: "p1",
        source_checksum: "bad",
      })
    ).rejects.toThrow(ValidationError);
  });
});

describe("SupabaseLedgerRepository provenance forwarding and error mapping", () => {
  it("forwards normalized provenance to create_transaction_atomic and hydrates fields", async () => {
    const txId = "11111111-1111-4111-8111-111111111111";
    const ownerId = "22222222-2222-4222-8222-222222222222";
    const accountId = "33333333-3333-4333-8333-333333333333";

    const rpc = vi.fn().mockResolvedValue({
      data: { transaction_id: txId, deduplicated: false },
      error: null,
    });

    const hydratedRow = {
      id: txId,
      owner_id: ownerId,
      occurred_at: "2026-06-01T05:00:00.000Z",
      local_date: "2026-06-01",
      type: "expense",
      status: "posted",
      is_expected: false,
      is_refund: false,
      adjustment_direction: null,
      account_id: accountId,
      destination_account_id: null,
      transfer_group_id: null,
      amount_minor: 45_000,
      currency: "IDR",
      category_id: null,
      category_name_snapshot: null,
      merchant: null,
      description: "Test",
      notes: "",
      input_source: "csv_import",
      ai_confidence: null,
      ai_field_confidence: null,
      receipt_id: null,
      external_id: null,
      idempotency_key: null,
      source_system: "notion",
      source_external_id: "page-123",
      migration_batch_id: "batch-xyz",
      source_checksum: CHECKSUM_A,
      deleted_at: null,
      created_at: "2026-06-01T05:00:00.000Z",
      updated_at: "2026-06-01T05:00:00.000Z",
      splits: [],
    };

    const queryChain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: hydratedRow, error: null }),
    };

    const client = {
      rpc,
      from: vi.fn(() => queryChain),
    } as unknown as SupabaseClient;

    const repo = new SupabaseLedgerRepository(client);
    const res = await repo.createTransaction(ownerId, {
      local_date: "2026-06-01",
      type: "expense",
      status: "posted",
      account_id: accountId,
      amount_minor: 45_000,
      input_source: "csv_import",
      source_system: "  notion ",
      source_external_id: " page-123  ",
      migration_batch_id: " batch-xyz ",
      source_checksum: ` ${CHECKSUM_A.toUpperCase()} `,
    });

    expect(rpc).toHaveBeenCalledWith(
      "create_transaction_atomic",
      expect.objectContaining({
        p_payload: expect.objectContaining({
          source_system: "notion",
          source_external_id: "page-123",
          migration_batch_id: "batch-xyz",
          source_checksum: CHECKSUM_A,
        }),
      })
    );
    expect(res.deduplicated).toBe(false);
    expect(res.transaction.source_system).toBe("notion");
    expect(res.transaction.source_external_id).toBe("page-123");
    expect(res.transaction.migration_batch_id).toBe("batch-xyz");
    expect(res.transaction.source_checksum).toBe(CHECKSUM_A);
  });

  it("maps PROVENANCE_CHECKSUM_MISMATCH RPC errors to ConflictError", async () => {
    const client = {
      rpc: vi.fn().mockResolvedValue({
        data: null,
        error: {
          message:
            "PROVENANCE_CHECKSUM_MISMATCH: Existing imported transaction has a different source_checksum",
        },
      }),
    } as unknown as SupabaseClient;

    const repo = new SupabaseLedgerRepository(client);
    await expect(
      repo.createTransaction("22222222-2222-4222-8222-222222222222", {
        local_date: "2026-06-01",
        type: "expense",
        status: "posted",
        account_id: "33333333-3333-4333-8333-333333333333",
        amount_minor: 45_000,
        source_system: "notion",
        source_external_id: "page-123",
        source_checksum: CHECKSUM_B,
      })
    ).rejects.toMatchObject({
      name: "ConflictError",
      statusCode: 409,
      code: "provenance_checksum_mismatch",
    } satisfies Partial<ConflictError>);
  });
});
