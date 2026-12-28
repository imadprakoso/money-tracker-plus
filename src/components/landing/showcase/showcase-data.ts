import type { BilingualText } from "@/lib/landing/demo-types";

export type ShowcaseTone = "azure" | "pine" | "iris" | "ochre";

export interface ShowcaseAccount {
  id: string;
  name: BilingualText;
  type: BilingualText;
  institution: string;
  status: BilingualText;
  balanceMinor: number;
  tone: ShowcaseTone;
  iconKey: "bank" | "savings" | "card";
}

export interface ShowcaseTransaction {
  id: string;
  title: BilingualText;
  category: BilingualText;
  account: BilingualText;
  time: BilingualText;
  type: "expense" | "income" | "transfer";
  amountMinor: number;
  iconKey: "coffee" | "groceries" | "transfer";
}

export interface ShowcaseDraft {
  id: string;
  title: BilingualText;
  source: BilingualText;
  account: string;
  amountMinor: number;
  dateLabel: BilingualText;
}

export interface ShowcaseMonthlyPoint {
  month: BilingualText;
  incomeMinor: number;
  expenseMinor: number;
}

export interface ShowcaseCategoryShare {
  id: string;
  name: BilingualText;
  amountMinor: number;
  share: number;
  color: string;
}

export const SHOWCASE_PERIOD: BilingualText = {
  id: "Desember 2026",
  en: "December 2026",
};

export const SHOWCASE_PERIOD_SHORT: BilingualText = {
  id: "Des 2026",
  en: "Dec 2026",
};

export const SHOWCASE_TOTAL_BALANCE_MINOR = 18_450_000;
export const SHOWCASE_MONTHLY_INCOME_MINOR = 9_500_000;
export const SHOWCASE_MONTHLY_EXPENSE_MINOR = 5_150_000;
export const SHOWCASE_NET_CASHFLOW_MINOR = 4_350_000;

export const SHOWCASE_ACCOUNTS: readonly ShowcaseAccount[] = [
  {
    id: "bca-demo",
    name: { id: "BCA Demo", en: "BCA Demo" },
    type: { id: "Bank", en: "Bank" },
    institution: "BCA",
    status: { id: "Aktif", en: "Active" },
    balanceMinor: 12_850_000,
    tone: "azure",
    iconKey: "bank",
  },
  {
    id: "tabungan-demo",
    name: { id: "Tabungan Demo", en: "Savings Demo" },
    type: { id: "Tabungan", en: "Savings" },
    institution: "Mandiri",
    status: { id: "Aktif", en: "Active" },
    balanceMinor: 7_400_000,
    tone: "pine",
    iconKey: "savings",
  },
  {
    id: "cc-demo",
    name: { id: "Kartu Kredit Demo", en: "Credit Card Demo" },
    type: { id: "Kartu Kredit", en: "Credit Card" },
    institution: "Limit Demo",
    status: { id: "Aktif", en: "Active" },
    balanceMinor: -1_800_000,
    tone: "iris",
    iconKey: "card",
  },
] as const;

export const SHOWCASE_RECENT_TRANSACTIONS: readonly ShowcaseTransaction[] = [
  {
    id: "tx-coffee",
    title: { id: "Kopi pagi", en: "Morning coffee" },
    category: { id: "Makan & Kopi", en: "Food & Coffee" },
    account: { id: "BCA Demo", en: "BCA Demo" },
    time: { id: "08.15 WIB", en: "08:15 WIB" },
    type: "expense",
    amountMinor: 28_000,
    iconKey: "coffee",
  },
  {
    id: "tx-groceries",
    title: { id: "Belanja bulanan", en: "Monthly groceries" },
    category: { id: "Kebutuhan", en: "Groceries" },
    account: { id: "Kartu Kredit Demo", en: "Credit Card Demo" },
    time: { id: "Kemarin", en: "Yesterday" },
    type: "expense",
    amountMinor: 425_000,
    iconKey: "groceries",
  },
  {
    id: "tx-transfer",
    title: { id: "Transfer tabungan", en: "Savings transfer" },
    category: { id: "Transfer", en: "Transfer" },
    account: { id: "BCA Demo → Tabungan Demo", en: "BCA Demo → Savings Demo" },
    time: { id: "25 Des", en: "Dec 25" },
    type: "transfer",
    amountMinor: 1_500_000,
    iconKey: "transfer",
  },
] as const;

/** Pending drafts are intentionally excluded from posted balances. */
export const SHOWCASE_PENDING_DRAFTS: readonly ShowcaseDraft[] = [
  {
    id: "draft-coffee-house",
    title: { id: "Coffee House", en: "Coffee House" },
    source: { id: "Scan Struk", en: "Receipt Scan" },
    account: "BCA Demo",
    amountMinor: 60_000,
    dateLabel: { id: "28 Des", en: "Dec 28" },
  },
  {
    id: "draft-parking",
    title: { id: "Parkir kantor", en: "Office parking" },
    source: { id: "Apple Shortcut", en: "Apple Shortcut" },
    account: "BCA Demo",
    amountMinor: 15_000,
    dateLabel: { id: "28 Des", en: "Dec 28" },
  },
] as const;

/** 6-month series aligned with December figures above and Financial Insights. */
export const SHOWCASE_REPORT_SERIES: readonly ShowcaseMonthlyPoint[] = [
  { month: { id: "Jul", en: "Jul" }, incomeMinor: 8_500_000, expenseMinor: 5_200_000 },
  { month: { id: "Agu", en: "Aug" }, incomeMinor: 8_500_000, expenseMinor: 6_100_000 },
  { month: { id: "Sep", en: "Sep" }, incomeMinor: 9_200_000, expenseMinor: 5_450_000 },
  { month: { id: "Okt", en: "Oct" }, incomeMinor: 8_500_000, expenseMinor: 4_900_000 },
  { month: { id: "Nov", en: "Nov" }, incomeMinor: 9_800_000, expenseMinor: 6_250_000 },
  { month: { id: "Des", en: "Dec" }, incomeMinor: 9_500_000, expenseMinor: 5_150_000 },
] as const;

export const SHOWCASE_TOP_CATEGORIES: readonly ShowcaseCategoryShare[] = [
  {
    id: "food",
    name: { id: "Makan & Kopi", en: "Food & Coffee" },
    amountMinor: 1_950_000,
    share: 38,
    color: "var(--ochre)",
  },
  {
    id: "bills",
    name: { id: "Tagihan", en: "Bills & Utilities" },
    amountMinor: 1_290_000,
    share: 25,
    color: "var(--azure)",
  },
  {
    id: "transport",
    name: { id: "Transportasi", en: "Transport" },
    amountMinor: 875_000,
    share: 17,
    color: "var(--pine)",
  },
  {
    id: "household",
    name: { id: "Kebutuhan Rumah", en: "Household" },
    amountMinor: 620_000,
    share: 12,
    color: "var(--iris)",
  },
  {
    id: "other",
    name: { id: "Lainnya", en: "Others" },
    amountMinor: 415_000,
    share: 8,
    color: "var(--muted-foreground)",
  },
] as const;

export function getShowcaseAccountSum(): number {
  return SHOWCASE_ACCOUNTS.reduce((sum, acc) => sum + acc.balanceMinor, 0);
}

export function getShowcaseNetCashFlow(): number {
  return SHOWCASE_MONTHLY_INCOME_MINOR - SHOWCASE_MONTHLY_EXPENSE_MINOR;
}

export function getShowcasePendingDraftTotal(): number {
  return SHOWCASE_PENDING_DRAFTS.reduce((sum, draft) => sum + draft.amountMinor, 0);
}

export function getShowcaseCategoryTotal(): number {
  return SHOWCASE_TOP_CATEGORIES.reduce((sum, cat) => sum + cat.amountMinor, 0);
}
