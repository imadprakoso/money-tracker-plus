export type DemoTransactionType = "expense" | "income";

export interface BilingualText {
  id: string;
  en: string;
}

export interface DemoTransaction {
  id: string;
  type: DemoTransactionType;
  description: string;
  amountMinor: number;
  accountName: string;
  createdAtLabel: string;
}

export interface DemoState {
  balanceMinor: number;
  incomeMinor: number;
  expenseMinor: number;
  accountName: string;
  transactions: DemoTransaction[];
}

export type DemoValidationErrorCode =
  | "empty_description"
  | "invalid_amount"
  | "non_positive_amount"
  | "amount_too_large";

export type DemoValidationResult =
  | {
      ok: true;
      amountMinor: number;
      description: string;
    }
  | {
      ok: false;
      code: DemoValidationErrorCode;
    };

export type ReceiptDemoAccount = "BCA Demo" | "BRI Demo" | "Dompet Tunai Demo";

export type ShortcutStageId = 0 | 1 | 2 | 3 | 4;

export interface FAQItem {
  id: string;
  question: BilingualText;
  answer: BilingualText;
}
