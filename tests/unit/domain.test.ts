import { describe, expect, it } from "vitest";
import { formatMoney, parseIdrAmount } from "@/domain/money";
import { getMonthDateBounds, toLocalDate } from "@/domain/dates";
import { computeAccountBalance, computeMonthlyReport } from "@/domain/ledger";
import { parseIndonesianTransactionText } from "@/domain/nlp-parser";
import { detectNotionCsvMapping, parseCsvText, previewMappedCsvRows, sanitizeCsvCell, serializeCsv } from "@/domain/csv";
import { AiReceiptExtractionSchema, AiTextParseResultSchema } from "@/lib/ai/schemas";
import type { Account, Budget, Category, SavingsGoal, Transaction } from "@/domain/types";

const ownerId = "owner-1";

function makeAccount(partial: Partial<Account> & { id: string; name: string }): Account {
  return {
    owner_id: ownerId,
    type: "bank",
    currency: "IDR",
    opening_balance_minor: 0,
    institution: null,
    icon: "wallet",
    color: "#0f766e",
    is_archived: false,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...partial,
  };
}

function makeCategory(partial: Partial<Category> & { id: string; name: string }): Category {
  return {
    owner_id: ownerId,
    kind: "expense",
    parent_id: null,
    icon: "tag",
    color: "#ea580c",
    is_archived: false,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...partial,
  };
}

function makeTx(partial: Partial<Transaction> & { id: string; type: Transaction["type"]; amount_minor: number }): Transaction {
  return {
    owner_id: ownerId,
    occurred_at: "2026-12-05T05:00:00Z",
    local_date: "2026-12-05",
    status: "posted",
    is_expected: false,
    is_refund: false,
    adjustment_direction: null,
    account_id: "acc-bca",
    destination_account_id: null,
    transfer_group_id: null,
    currency: "IDR",
    category_id: null,
    category_name_snapshot: null,
    merchant: null,
    description: "",
    notes: "",
    input_source: "manual",
    ai_confidence: null,
    ai_field_confidence: null,
    receipt_id: null,
    external_id: null,
    idempotency_key: null,
    tags: [],
    splits: [],
    deleted_at: null,
    created_at: "2026-12-05T05:00:00Z",
    updated_at: "2026-12-05T05:00:00Z",
    ...partial,
  };
}

describe("IDR amount parsing & integer money formatting", () => {
  it("parses Indonesian shorthands accurately", () => {
    expect(parseIdrAmount("45 ribu")).toBe(45000);
    expect(parseIdrAmount("45rb")).toBe(45000);
    expect(parseIdrAmount("150k")).toBe(150000);
    expect(parseIdrAmount("8 juta")).toBe(8000000);
    expect(parseIdrAmount("1,5 jt")).toBe(1500000);
    expect(parseIdrAmount("Rp 1.250.000")).toBe(1250000);
    expect(parseIdrAmount("-50000")).toBeNull();
    expect(parseIdrAmount("0")).toBeNull();
    expect(parseIdrAmount("abc")).toBeNull();
  });

  it("formats integer minor units cleanly", () => {
    expect(formatMoney(45000)).toContain("45.000");
    expect(formatMoney(-150000)).toContain("-Rp");
  });
});

describe("Asia/Jakarta timezone boundaries", () => {
  it("converts late UTC timestamps to Asia/Jakarta next calendar day", () => {
    // 2026-12-31 18:30 UTC is 2027-01-01 01:30 WIB (Asia/Jakarta, UTC+7)
    expect(toLocalDate("2026-12-31T18:30:00Z")).toBe("2027-01-01");
    // 2026-12-31 16:59 UTC is 2026-12-31 23:59 WIB
    expect(toLocalDate("2026-12-31T16:59:59Z")).toBe("2026-12-31");
  });

  it("computes month date bounds accurately", () => {
    expect(getMonthDateBounds("2026-02")).toEqual({
      monthKey: "2026-02",
      startDate: "2026-02-01",
      endDate: "2026-02-28",
    });
  });
});

describe("Ledger calculations: income, expense, transfers, credit cards, drafts, archived accounts", () => {
  const bca = makeAccount({ id: "acc-bca", name: "BCA", type: "bank", opening_balance_minor: 5_000_000 });
  const gopay = makeAccount({ id: "acc-gopay", name: "GoPay", type: "ewallet", opening_balance_minor: 100_000 });
  const cc = makeAccount({ id: "acc-cc", name: "Tokopedia Card", type: "credit_card", opening_balance_minor: 0 });
  const oldBank = makeAccount({
    id: "acc-old",
    name: "Mandiri Lama",
    type: "bank",
    opening_balance_minor: 1_000_000,
    is_archived: true,
  });

  const catFood = makeCategory({ id: "cat-food", name: "Food & Dining", kind: "expense" });
  const catSalary = makeCategory({ id: "cat-sal", name: "Salary", kind: "income" });

  const txs: Transaction[] = [
    // Posted salary income +8,000,000 -> BCA
    makeTx({ id: "t1", type: "income", amount_minor: 8_000_000, account_id: bca.id, category_id: catSalary.id, local_date: "2026-12-01" }),
    // Expected bonus +5,000,000 (NOT received yet -> must be excluded from cash & income!)
    makeTx({ id: "t2", type: "income", amount_minor: 5_000_000, account_id: bca.id, category_id: catSalary.id, is_expected: true, local_date: "2026-12-20" }),
    // Posted expense on archived account -200,000 (must stay in historical report!)
    makeTx({ id: "t3", type: "expense", amount_minor: 200_000, account_id: oldBank.id, category_id: catFood.id, local_date: "2026-12-03" }),
    // Transfer BCA -> GoPay 500,000 (must NOT count as income or expense)
    makeTx({ id: "t4", type: "transfer", amount_minor: 500_000, account_id: bca.id, destination_account_id: gopay.id, transfer_group_id: "tg-1", local_date: "2026-12-04" }),
    // Credit card expense 300,000
    makeTx({ id: "t5", type: "expense", amount_minor: 300_000, account_id: cc.id, category_id: catFood.id, local_date: "2026-12-05" }),
    // Credit card payment via Transfer BCA -> CC 300,000 (must NOT double count expense!)
    makeTx({ id: "t6", type: "transfer", amount_minor: 300_000, account_id: bca.id, destination_account_id: cc.id, transfer_group_id: "tg-2", local_date: "2026-12-06" }),
    // Draft expense 999,000 (must NOT affect balances or monthly report!)
    makeTx({ id: "t7", type: "expense", status: "draft", amount_minor: 999_000, account_id: bca.id, category_id: catFood.id, local_date: "2026-12-07" }),
  ];

  it("derives exact account balances and credit-card balance without double counting", () => {
    expect(computeAccountBalance(bca, txs)).toBe(5_000_000 + 8_000_000 - 500_000 - 300_000); // 12,200,000
    expect(computeAccountBalance(gopay, txs)).toBe(100_000 + 500_000); // 600,000
    expect(computeAccountBalance(cc, txs)).toBe(0 - 300_000 + 300_000); // 0 after paying bill
    expect(computeAccountBalance(oldBank, txs)).toBe(800_000);
  });

  it("excludes transfers, drafts, and expected income from posted cashflow while preserving archived-account expenses", () => {
    const budgets: Budget[] = [];
    const goals: SavingsGoal[] = [];
    const report = computeMonthlyReport({
      monthKey: "2026-12",
      accounts: [bca, gopay, cc, oldBank],
      categories: [catFood, catSalary],
      transactions: txs,
      budgets,
      savingsGoals: goals,
    });

    expect(report.income_minor).toBe(8_000_000);
    expect(report.expected_income_minor).toBe(5_000_000);
    expect(report.expense_minor).toBe(500_000); // 200k archived + 300k CC spend (CC payment not counted!)
    expect(report.net_cash_flow_minor).toBe(7_500_000);
    expect(report.transfer_volume_minor).toBe(800_000);
    expect(report.draft_count).toBe(1);
    expect(report.total_active_balance_minor).toBe(12_800_000); // 12.2M BCA + 0.6M GoPay + 0 CC
  });
});

describe("Indonesian NLP & AI Zod schema validation", () => {
  const accounts = [
    makeAccount({ id: "a-bca", name: "BCA", type: "bank" }),
    makeAccount({ id: "a-gopay", name: "GoPay", type: "ewallet" }),
    makeAccount({ id: "a-cash", name: "Cash", type: "cash" }),
  ];
  const categories = [
    makeCategory({ id: "c-food", name: "Food & Dining", kind: "expense" }),
    makeCategory({ id: "c-trans", name: "Transport", kind: "expense" }),
    makeCategory({ id: "c-sal", name: "Salary", kind: "income" }),
  ];
  const refNow = new Date("2026-12-10T05:00:00Z"); // 2026-12-10 WIB

  it("parses all prompt examples accurately", () => {
    const p1 = parseIndonesianTransactionText("Makan siang 45 ribu pakai BCA hari ini", accounts, categories, refNow);
    expect(p1.type).toBe("expense");
    expect(p1.amount_minor).toBe(45000);
    expect(p1.account_id).toBe("a-bca");
    expect(p1.local_date).toBe("2026-12-10");

    const p2 = parseIndonesianTransactionText("Gaji masuk 8 juta ke BCA tanggal 25", accounts, categories, refNow);
    expect(p2.type).toBe("income");
    expect(p2.amount_minor).toBe(8000000);
    expect(p2.account_id).toBe("a-bca");
    expect(p2.local_date).toBe("2026-12-25");
    expect(p2.ambiguous_date).toBe(true);

    const p3 = parseIndonesianTransactionText("Transfer 500 ribu dari BCA ke GoPay", accounts, categories, refNow);
    expect(p3.type).toBe("transfer");
    expect(p3.amount_minor).toBe(500000);
    expect(p3.account_id).toBe("a-bca");
    expect(p3.destination_account_id).toBe("a-gopay");

    const p4 = parseIndonesianTransactionText("Beli bensin 150k cash kemarin", accounts, categories, refNow);
    expect(p4.type).toBe("expense");
    expect(p4.amount_minor).toBe(150000);
    expect(p4.account_id).toBe("a-cash");
    expect(p4.local_date).toBe("2026-12-09");
  });

  it("rejects malformed or floating amounts via Zod schemas", () => {
    expect(() =>
      AiTextParseResultSchema.parse({
        type: "expense",
        amount_minor: 45.5,
        currency: "IDR",
        local_date: "2026-12-10",
        account_id: null,
        account_name: null,
        destination_account_id: null,
        destination_account_name: null,
        category_id: null,
        category_name: null,
        merchant: null,
        description: "Test",
        field_confidence: {},
        missing_fields: [],
        warnings: [],
        ambiguous_date: false,
      })
    ).toThrow();

    expect(() =>
      AiReceiptExtractionSchema.parse({
        merchant: "Test",
        occurred_date: "2026-12-10",
        occurred_time: null,
        total_minor: -100,
        tax_minor: null,
        service_charge_minor: null,
        discount_minor: null,
        payment_method_hint: null,
        currency: "IDR",
        receipt_number: null,
        suggested_category_name: null,
        line_items: [],
        field_confidence: {},
        unresolved_fields: [],
      })
    ).toThrow();
  });
});

describe("CSV Notion mapping & CSV formula-injection neutralization", () => {
  it("parses Notion CSV, validates errors, and detects duplicates", () => {
    const csv = [
      "Expense Record,Date,Amount,Account,Expense Type,Note",
      "Kopi Tuku,2026-12-01,25000,BCA,Coffee & Drinks,Enak",
      "Bad Row,not-a-date,50000,BCA,Shopping,Err",
    ].join("\n");
    const parsed = parseCsvText(csv);
    const mapping = detectNotionCsvMapping(parsed.headers);
    expect(mapping.title).toBe("Expense Record");
    expect(mapping.account).toBe("Account");

    const preview = previewMappedCsvRows({
      rows: parsed.rows,
      mapping,
      existingTransactions: [
        makeTx({
          id: "existing-1",
          type: "expense",
          amount_minor: 25000,
          local_date: "2026-12-01",
          description: "Kopi Tuku",
        }),
      ],
    });
    expect(preview[0].valid).toBe(true);
    expect(preview[0].duplicate).toBe(true);
    expect(preview[1].valid).toBe(false);
  });

  it("neutralizes spreadsheet formulas on export", () => {
    expect(sanitizeCsvCell("=CMD|'/C calc'!A0")).toBe("'=CMD|'/C calc'!A0");
    expect(sanitizeCsvCell("+1+1")).toBe("'+1+1");
    expect(sanitizeCsvCell("-100")).toBe("'-100");
    expect(sanitizeCsvCell("@SUM(1,2)")).toBe("\"'@SUM(1,2)\"");
    const out = serializeCsv(["desc"], [["=1+1"], ["Kopi Biasa"]]);
    expect(out).toContain("'=1+1");
  });
});
