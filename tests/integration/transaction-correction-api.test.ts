import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const cookieJar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get(name: string) {
      const value = cookieJar.get(name);
      return value !== undefined ? { name, value } : undefined;
    },
    getAll() {
      return Array.from(cookieJar.entries()).map(([name, value]) => ({ name, value }));
    },
    set(name: string, value: string) {
      cookieJar.set(name, value);
    },
    delete(name: string) {
      cookieJar.delete(name);
    },
  }),
}));

import { resetLocalRepositoryCacheForTest } from "@/lib/data";
import { LOCAL_SESSION_COOKIE } from "@/lib/auth";
import { signSessionToken } from "@/lib/security";
import { LocalLedgerRepository } from "@/lib/data/local-repository";
import { POST as correctRoute } from "@/app/api/transactions/[id]/correct/route";
import { GET as historyRoute } from "@/app/api/transactions/[id]/history/route";
import { POST as voidRoute } from "@/app/api/transactions/[id]/void/route";
import { GET as accountsRoute } from "@/app/api/accounts/route";
import { GET as dashboardRoute } from "@/app/api/dashboard/route";
import { GET as reportsRoute } from "@/app/api/reports/route";
import { GET as transactionsRoute } from "@/app/api/transactions/route";
import { GET as exportCsvRoute } from "@/app/api/export/csv/route";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-tx-correct-"));

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

function loginAs(user: { id: string; email: string }) {
  cookieJar.clear();
  cookieJar.set(
    LOCAL_SESSION_COOKIE,
    signSessionToken({ userId: user.id, email: user.email })
  );
}

describe("Transaction Correction Engine API (POST /correct & GET /history)", () => {
  let repo: LocalLedgerRepository;
  let userA: { id: string; email: string };
  let userB: { id: string; email: string };
  let tokopediaCard: { id: string };
  let briAcc: { id: string };
  let bcaAcc: { id: string };
  let otherUserAcc: { id: string };
  let foodCat: { id: string };
  let transportCat: { id: string };
  let salaryCat: { id: string };
  let otherUserCat: { id: string };
  let testIdx = 0;

  beforeEach(async () => {
    testIdx += 1;
    const testDir = path.join(tmpRoot, `case-${testIdx}`);
    process.env.APP_ENV = "test";
    process.env.DATA_PROVIDER = "local";
    process.env.LOCAL_DATA_DIR = testDir;
    resetLocalRepositoryCacheForTest();

    repo = new LocalLedgerRepository(testDir);
    userA = (await repo.registerUser("owner-a@example.com", "StrongPass123!", "Owner A"))!;
    userB = (await repo.registerUser("owner-b@example.com", "StrongPass123!", "Owner B"))!;

    tokopediaCard = await repo.createAccount(userA.id, {
      name: "Tokopedia Card",
      type: "credit_card",
      currency: "IDR",
      opening_balance_minor: 0,
    });
    briAcc = await repo.createAccount(userA.id, {
      name: "BRI",
      type: "bank",
      currency: "IDR",
      opening_balance_minor: 1_000_000,
    });
    bcaAcc = await repo.createAccount(userA.id, {
      name: "BCA Mobile",
      type: "bank",
      currency: "IDR",
      opening_balance_minor: 2_000_000,
    });
    otherUserAcc = await repo.createAccount(userB.id, {
      name: "User B Bank",
      type: "bank",
      currency: "IDR",
      opening_balance_minor: 500_000,
    });

    foodCat = await repo.createCategory(userA.id, {
      name: "Food & Drink",
      kind: "expense",
    });
    transportCat = await repo.createCategory(userA.id, {
      name: "Transport",
      kind: "expense",
    });
    salaryCat = await repo.createCategory(userA.id, {
      name: "Salary",
      kind: "income",
    });
    otherUserCat = await repo.createCategory(userB.id, {
      name: "Secret B Cat",
      kind: "expense",
    });

    loginAs(userA);
  });

  async function getBalancesMap() {
    const res = await accountsRoute(
      new NextRequest("http://localhost/api/accounts?includeArchived=true")
    );
    const json = await res.json();
    return new Map<string, number>(
      (json.accounts as Array<{ id: string; current_balance_minor: number }>).map((a) => [
        a.id,
        a.current_balance_minor,
      ])
    );
  }

  async function callCorrect(
    txId: string,
    body: Record<string, unknown>,
    headers: Record<string, string> = {}
  ) {
    return correctRoute(
      new NextRequest(`http://localhost/api/transactions/${txId}/correct`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id: txId }) }
    );
  }

  async function callHistory(txId: string) {
    return historyRoute(
      new NextRequest(`http://localhost/api/transactions/${txId}/history`),
      { params: Promise.resolve({ id: txId }) }
    );
  }

  async function callVoid(txId: string, reason = "Salah catat") {
    return voidRoute(
      new NextRequest(`http://localhost/api/transactions/${txId}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      }),
      { params: Promise.resolve({ id: txId }) }
    );
  }

  it("handles metadata-only expense edits (description & category) without changing balances", async () => {
    const { transaction: tx } = await repo.createTransaction(userA.id, {
      local_date: "2026-12-20",
      occurred_at: "2026-12-20T03:00:00.000Z",
      type: "expense",
      status: "posted",
      account_id: tokopediaCard.id,
      category_id: foodCat.id,
      amount_minor: 27_000,
      description: "Kopi awal",
    });

    const beforeBalances = await getBalancesMap();
    const res1 = await callCorrect(tx.id, {
      description: "Kopi susu gula aren",
      category_id: transportCat.id,
      reason: "Koreksi metadata",
    });
    expect(res1.status).toBe(200);
    const j1 = await res1.json();
    expect(j1.strategy).toBe("metadata_only");
    expect(j1.no_op).toBe(false);
    expect(j1.changed_fields).toEqual(["category_id", "description"]);
    expect(j1.transaction.description).toBe("Kopi susu gula aren");
    expect(j1.transaction.category_id).toBe(transportCat.id);
    expect(j1.transaction.category_name_snapshot).toBe("Transport");
    expect(j1.transaction.edit_count).toBe(1);

    const afterBalances = await getBalancesMap();
    expect(afterBalances.get(tokopediaCard.id)).toBe(beforeBalances.get(tokopediaCard.id));
    expect(afterBalances.get(briAcc.id)).toBe(beforeBalances.get(briAcc.id));

    const histRes = await callHistory(tx.id);
    expect(histRes.status).toBe(200);
    const histJson = await histRes.json();
    expect(histJson.history).toHaveLength(1);
    expect(histJson.history[0].strategy).toBe("metadata_only");
    expect(histJson.history[0].reason).toBe("Koreksi metadata");
    expect(histJson.history[0].before_values).toMatchObject({
      description: "Kopi awal",
      category_id: foodCat.id,
    });
    expect(histJson.history[0].after_values).toMatchObject({
      description: "Kopi susu gula aren",
      category_id: transportCat.id,
    });
  });

  it("handles expense account swap (credit card Tokopedia Card -> BRI) and amount increase/decrease accurately", async () => {
    const { transaction: tx } = await repo.createTransaction(userA.id, {
      local_date: "2026-12-20",
      occurred_at: "2026-12-20T03:00:00.000Z",
      type: "expense",
      status: "posted",
      account_id: tokopediaCard.id,
      category_id: foodCat.id,
      amount_minor: 27_000,
      description: "Makan siang",
    });

    // Tokopedia Card is -27,000; BRI is 1,000,000
    let bal = await getBalancesMap();
    expect(bal.get(tokopediaCard.id)).toBe(-27_000);
    expect(bal.get(briAcc.id)).toBe(1_000_000);

    // Move expense from Tokopedia Card -> BRI
    const swapRes = await callCorrect(tx.id, {
      account_id: briAcc.id,
      expected_edit_count: 0,
    });
    expect(swapRes.status).toBe(200);
    expect((await swapRes.json()).strategy).toBe("in_place_financial_correction");

    bal = await getBalancesMap();
    expect(bal.get(tokopediaCard.id)).toBe(0);
    expect(bal.get(briAcc.id)).toBe(973_000);

    // Increase expense amount 27,000 -> 50,000
    const incRes = await callCorrect(tx.id, {
      amount_minor: 50_000,
      expected_edit_count: 1,
    });
    expect(incRes.status).toBe(200);
    bal = await getBalancesMap();
    expect(bal.get(briAcc.id)).toBe(950_000);

    // Decrease expense amount 50,000 -> 15,000
    const decRes = await callCorrect(tx.id, {
      amount_minor: 15_000,
      expected_edit_count: 2,
    });
    expect(decRes.status).toBe(200);
    bal = await getBalancesMap();
    expect(bal.get(briAcc.id)).toBe(985_000);
    expect(bal.get(tokopediaCard.id)).toBe(0);
  });

  it("corrects income account/amount and transfer source/destination/amount while excluding transfers from P&L", async () => {
    const { transaction: incomeTx } = await repo.createTransaction(userA.id, {
      local_date: "2026-12-10",
      occurred_at: "2026-12-10T02:00:00.000Z",
      type: "income",
      status: "posted",
      account_id: briAcc.id,
      category_id: salaryCat.id,
      amount_minor: 500_000,
      description: "Bonus",
    });

    const incEdit = await callCorrect(incomeTx.id, {
      account_id: bcaAcc.id,
      amount_minor: 750_000,
    });
    expect(incEdit.status).toBe(200);
    let bal = await getBalancesMap();
    expect(bal.get(briAcc.id)).toBe(1_000_000);
    expect(bal.get(bcaAcc.id)).toBe(2_750_000);

    const { transaction: tfTx } = await repo.createTransaction(userA.id, {
      local_date: "2026-12-12",
      occurred_at: "2026-12-12T04:00:00.000Z",
      type: "transfer",
      status: "posted",
      account_id: bcaAcc.id,
      destination_account_id: briAcc.id,
      amount_minor: 200_000,
      description: "Transfer awal",
    });

    // Reject identical source and destination
    const sameRes = await callCorrect(tfTx.id, {
      account_id: briAcc.id,
      destination_account_id: briAcc.id,
    });
    expect(sameRes.status).toBe(400);

    // Edit source, destination (pay Tokopedia Card), and amount
    const tfEdit = await callCorrect(tfTx.id, {
      account_id: briAcc.id,
      destination_account_id: tokopediaCard.id,
      amount_minor: 100_000,
    });
    expect(tfEdit.status).toBe(200);

    bal = await getBalancesMap();
    expect(bal.get(bcaAcc.id)).toBe(2_750_000);
    expect(bal.get(briAcc.id)).toBe(900_000);
    expect(bal.get(tokopediaCard.id)).toBe(100_000);

    // Transfers must stay excluded from income/expense totals
    const dashRes = await dashboardRoute(
      new NextRequest("http://localhost/api/dashboard?month=2026-12")
    );
    const dashJson = await dashRes.json();
    expect(dashJson.summary.income_minor).toBe(750_000);
    expect(dashJson.summary.expense_minor).toBe(0);
  });

  it("updates reporting periods, preserves Asia/Jakarta time, search, filters, and CSV export traceability", async () => {
    const { transaction: tx } = await repo.createTransaction(userA.id, {
      local_date: "2026-11-30",
      occurred_at: "2026-11-30T03:45:00.000Z", // 10:45 WIB
      type: "expense",
      status: "posted",
      account_id: briAcc.id,
      category_id: foodCat.id,
      amount_minor: 40_000,
      description: "Dinner Nov",
    });

    const editRes = await callCorrect(tx.id, {
      local_date: "2026-12-01",
      description: "Dinner Dec Corrected",
      category_id: transportCat.id,
    });
    expect(editRes.status).toBe(200);
    const editedTx = (await editRes.json()).transaction;
    expect(editedTx.occurred_at).toBe("2026-12-01T03:45:00.000Z"); // 10:45 WIB

    const novReport = await (
      await reportsRoute(
        new NextRequest(
          "http://localhost/api/reports?start=2026-11-01&end=2026-11-30&currency=IDR"
        )
      )
    ).json();
    const decReport = await (
      await reportsRoute(
        new NextRequest(
          "http://localhost/api/reports?start=2026-12-01&end=2026-12-31&currency=IDR"
        )
      )
    ).json();
    expect(novReport.report.rows).toHaveLength(0);
    expect(decReport.report.rows).toHaveLength(1);
    expect(decReport.report.rows[0].description).toBe("Dinner Dec Corrected");

    const searchRes = await (
      await transactionsRoute(
        new NextRequest(
          `http://localhost/api/transactions?pagination=cursor&limit=20&currency=IDR&categoryId=${transportCat.id}&accountId=${briAcc.id}&startDate=2026-12-01&endDate=2026-12-31`
        )
      )
    ).json();
    expect(searchRes.transactions).toHaveLength(1);
    expect(searchRes.transactions[0].edit_count).toBe(1);

    const csvText = await (
      await exportCsvRoute(
        new NextRequest("http://localhost/api/export/csv?currency=IDR&view=active")
      )
    ).text();
    expect(csvText).toContain("edited_at");
    expect(csvText).toContain("edit_count");
    expect(csvText).toContain("Dinner Dec Corrected");
    expect(csvText).toContain("2026-12-01");
    expect(csvText.trimEnd()).toMatch(/,1$/);
  });

  it("preserves original input_source, receipt attachment, and extracted AI payload untouched", async () => {
    const recPayload = {
      merchant: "Tokopedia",
      occurred_date: "2026-12-20",
      occurred_time: "09:15",
      total_minor: 27_000,
      tax_minor: 0,
      service_charge_minor: 0,
      discount_minor: 0,
      payment_method_hint: "Tokopedia Card",
      currency: "IDR" as const,
      receipt_number: "RCP-1",
      suggested_category_name: "Food",
      line_items: [],
      field_confidence: { total_minor: 0.99 },
      unresolved_fields: [],
    };
    const receipt = await repo.createReceiptUpload(userA.id, {
      mime_type: "image/jpeg",
      file_size_bytes: 16,
      original_filename: "receipt.jpg",
      retention_policy: "keep",
      bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
      status: "confirmed",
      extracted_payload: recPayload,
    });
    const { transaction: tx } = await repo.createTransaction(userA.id, {
      local_date: "2026-12-20",
      occurred_at: "2026-12-20T02:15:00.000Z",
      type: "expense",
      status: "posted",
      account_id: tokopediaCard.id,
      category_id: foodCat.id,
      amount_minor: 27_000,
      description: "Tokopedia Order",
      input_source: "shortcut_image",
      receipt_id: receipt.id,
      ai_confidence: 0.99,
    });

    const res = await callCorrect(tx.id, {
      account_id: briAcc.id,
      amount_minor: 30_000,
      description: "Tokopedia Order Fixed",
    });
    expect(res.status).toBe(200);
    const updated = (await res.json()).transaction;
    expect(updated.input_source).toBe("shortcut_image");
    expect(updated.receipt_id).toBe(receipt.id);
    expect(updated.ai_confidence).toBe(0.99);

    const savedReceipt = await repo.getReceiptUpload(userA.id, receipt.id);
    expect(savedReceipt?.extracted_payload?.payment_method_hint).toBe("Tokopedia Card");
    expect(savedReceipt?.extracted_payload?.total_minor).toBe(27_000);
  });

  it("enforces ownership, validation, immutable fields, voided/reversal guards, and rollback on failure", async () => {
    const { transaction: tx } = await repo.createTransaction(userA.id, {
      local_date: "2026-12-20",
      occurred_at: "2026-12-20T03:00:00.000Z",
      type: "expense",
      status: "posted",
      account_id: briAcc.id,
      category_id: foodCat.id,
      amount_minor: 20_000,
      description: "Guard test",
    });

    // Cross-user transaction access rejected (404)
    loginAs(userB);
    expect((await callCorrect(tx.id, { description: "Hack" })).status).toBe(404);
    expect((await callHistory(tx.id)).status).toBe(404);

    // Cross-user account / category references rejected (400) with zero mutation
    loginAs(userA);
    expect((await callCorrect(tx.id, { account_id: otherUserAcc.id })).status).toBe(400);
    expect((await callCorrect(tx.id, { category_id: otherUserCat.id })).status).toBe(400);

    // Invalid amount and immutable field tampering rejected (400)
    expect((await callCorrect(tx.id, { amount_minor: -100 })).status).toBe(400);
    expect((await callCorrect(tx.id, { type: "income" })).status).toBe(400);
    expect((await callCorrect(tx.id, { currency: "USD" })).status).toBe(400);

    // Confirm zero mutation occurred on failed attempts
    expect((await repo.getTransaction(userA.id, tx.id))?.edit_count).toBe(0);
    expect((await getBalancesMap()).get(briAcc.id)).toBe(980_000);
    expect((await (await callHistory(tx.id)).json()).history).toHaveLength(0);

    // Void transaction -> both original voided AND reversal must reject edits (409)
    const voidRes = await callVoid(tx.id, "Duplicate entry");
    expect(voidRes.status).toBe(201);
    const { reversal } = await voidRes.json();
    expect((await callCorrect(tx.id, { description: "Edit voided" })).status).toBe(409);
    expect((await callCorrect(reversal.id, { description: "Edit rev" })).status).toBe(409);
  });

  it("handles idempotent retry, no-op edits, concurrent edits, edit+void race, and subsequent void of corrected tx", async () => {
    const { transaction: tx } = await repo.createTransaction(userA.id, {
      local_date: "2026-12-20",
      occurred_at: "2026-12-20T03:00:00.000Z",
      type: "expense",
      status: "posted",
      account_id: tokopediaCard.id,
      category_id: foodCat.id,
      amount_minor: 27_000,
      description: "Race test",
    });

    // No-op edit writes nothing
    const noOpRes = await callCorrect(tx.id, {
      amount_minor: 27_000,
      account_id: tokopediaCard.id,
      description: "Race test",
    });
    expect(noOpRes.status).toBe(200);
    expect((await noOpRes.json()).no_op).toBe(true);
    expect((await (await callHistory(tx.id)).json()).history).toHaveLength(0);

    // Idempotent retry prevents double financial impact
    const idem1 = await callCorrect(
      tx.id,
      { amount_minor: 50_000, expected_edit_count: 0 },
      { "Idempotency-Key": "corr-idem-1" }
    );
    const idem2 = await callCorrect(
      tx.id,
      { amount_minor: 50_000, expected_edit_count: 0 },
      { "Idempotency-Key": "corr-idem-1" }
    );
    expect(idem1.status).toBe(200);
    expect(idem2.status).toBe(200);
    expect((await idem2.json()).deduplicated).toBe(true);
    expect((await getBalancesMap()).get(tokopediaCard.id)).toBe(-50_000);
    expect((await (await callHistory(tx.id)).json()).history).toHaveLength(1);

    // Concurrent edits with same expected_edit_count=1: exactly one wins, one gets 409
    const [raceA, raceB] = await Promise.all([
      callCorrect(tx.id, { amount_minor: 60_000, expected_edit_count: 1 }),
      callCorrect(tx.id, { amount_minor: 70_000, expected_edit_count: 1 }),
    ]);
    const statuses = [raceA.status, raceB.status].sort();
    expect(statuses).toEqual([200, 409]);

    // Corrected transaction can subsequently be voided cleanly -> net balance returns to 0
    const voidRes = await callVoid(tx.id, "Void after correction");
    expect(voidRes.status).toBe(201);
    const balAfterVoid = await getBalancesMap();
    expect(balAfterVoid.get(tokopediaCard.id)).toBe(0);

    // Edit + void race on a fresh transaction: final balance is always consistent
    const { transaction: tx2 } = await repo.createTransaction(userA.id, {
      local_date: "2026-12-21",
      occurred_at: "2026-12-21T03:00:00.000Z",
      type: "expense",
      status: "posted",
      account_id: briAcc.id,
      category_id: foodCat.id,
      amount_minor: 100_000,
      description: "Edit vs Void",
    });
    const [editOutcome, voidOutcome] = await Promise.all([
      callCorrect(tx2.id, { amount_minor: 150_000, expected_edit_count: 0 }),
      callVoid(tx2.id, "Concurrent void"),
    ]);
    const balFinal = await getBalancesMap();
    if (voidOutcome.status === 201) {
      // Void happened -> net impact of tx2 is 0 regardless of edit order
      expect(balFinal.get(briAcc.id)).toBe(1_000_000);
    } else {
      // Edit won and void rejected -> exact edited amount applied
      expect(editOutcome.status).toBe(200);
      expect(balFinal.get(briAcc.id)).toBe(850_000);
    }
  });
});
