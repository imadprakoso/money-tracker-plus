import type { Language } from "@/components/i18n/translations";
import type {
  BilingualText,
  DemoState,
  DemoTransactionType,
  DemoValidationResult,
  FAQItem,
  ReceiptDemoAccount,
} from "./demo-types";

export const INITIAL_DEMO_BALANCE_MINOR = 5_000_000;
export const MAX_DEMO_AMOUNT_MINOR = 1_000_000_000_000;
export const DEMO_ACCOUNT_NAME = "Dompet Demo";

export const DEMO_PRESETS: Record<
  DemoTransactionType,
  { description: BilingualText; amountMinor: number }
> = {
  expense: {
    description: { id: "Kopi pagi", en: "Morning coffee" },
    amountMinor: 28_000,
  },
  income: {
    description: { id: "Gaji bulanan", en: "Monthly salary" },
    amountMinor: 5_000_000,
  },
};

export const RECEIPT_DEMO_DATA = {
  merchant: "Coffee House",
  date: { id: "28 Des 2026 · 09:15 WIB", en: "Dec 28, 2026 · 09:15 WIB" },
  items: [
    { name: "Matcha Latte", amountMinor: 35_000 },
    { name: "Croissant", amountMinor: 25_000 },
  ],
  totalMinor: 60_000,
  suggestedCategory: { id: "Makanan & Minuman", en: "Food & Drinks" },
} as const;

export const RECEIPT_DEMO_ACCOUNTS: ReceiptDemoAccount[] = [
  "BCA Demo",
  "BRI Demo",
  "Dompet Tunai Demo",
];

export const HERO_PREVIEW_ACCOUNTS = [
  {
    name: "BCA Demo",
    type: { id: "Bank", en: "Bank" },
    balanceMinor: 12_850_000,
    tone: "azure" as const,
  },
  {
    name: { id: "Tabungan Demo", en: "Savings Demo" },
    type: { id: "Tabungan", en: "Savings" },
    balanceMinor: 7_400_000,
    tone: "pine" as const,
  },
  {
    name: { id: "Kartu Kredit Demo", en: "Credit Card Demo" },
    type: { id: "Kartu Kredit", en: "Credit Card" },
    balanceMinor: -1_800_000,
    tone: "iris" as const,
  },
] as const;

export const HERO_PREVIEW_TRANSACTIONS = [
  {
    id: "preview-1",
    title: { id: "Kopi pagi", en: "Morning coffee" },
    meta: { id: "28 Des · BCA Demo", en: "Dec 28 · BCA Demo" },
    category: { id: "Makanan", en: "Food" },
    type: "expense" as const,
    amountMinor: 28_000,
  },
  {
    id: "preview-2",
    title: { id: "Belanja bulanan", en: "Monthly groceries" },
    meta: { id: "27 Des · Kartu Kredit Demo", en: "Dec 27 · Credit Card Demo" },
    category: { id: "Kebutuhan", en: "Groceries" },
    type: "expense" as const,
    amountMinor: 425_000,
  },
  {
    id: "preview-3",
    title: { id: "Transfer tabungan", en: "Savings transfer" },
    meta: { id: "25 Des · BCA Demo → Tabungan Demo", en: "Dec 25 · BCA Demo → Savings Demo" },
    category: { id: "Transfer", en: "Transfer" },
    type: "transfer" as const,
    amountMinor: 1_500_000,
  },
] as const;

export const INSIGHTS_MONTHLY_SERIES = [
  { month: { id: "Jul", en: "Jul" }, incomeMinor: 8_500_000, expenseMinor: 5_200_000 },
  { month: { id: "Agu", en: "Aug" }, incomeMinor: 8_500_000, expenseMinor: 6_100_000 },
  { month: { id: "Sep", en: "Sep" }, incomeMinor: 9_200_000, expenseMinor: 5_450_000 },
  { month: { id: "Okt", en: "Oct" }, incomeMinor: 8_500_000, expenseMinor: 4_900_000 },
  { month: { id: "Nov", en: "Nov" }, incomeMinor: 9_800_000, expenseMinor: 6_250_000 },
  { month: { id: "Des", en: "Dec" }, incomeMinor: 9_500_000, expenseMinor: 5_150_000 },
] as const;

export const INSIGHTS_CATEGORIES = [
  { name: { id: "Makanan & Minuman", en: "Food & Drinks" }, amountMinor: 1_950_000, share: 38, color: "var(--ochre)" },
  { name: { id: "Tagihan & Utilitas", en: "Bills & Utilities" }, amountMinor: 1_290_000, share: 25, color: "var(--azure)" },
  { name: { id: "Transportasi", en: "Transportation" }, amountMinor: 875_000, share: 17, color: "var(--pine)" },
  { name: { id: "Kebutuhan Rumah", en: "Household" }, amountMinor: 620_000, share: 12, color: "var(--iris)" },
  { name: { id: "Lainnya", en: "Others" }, amountMinor: 415_000, share: 8, color: "var(--muted-foreground)" },
] as const;

export const FAQ_ITEMS: FAQItem[] = [
  {
    id: "what-is-duitplus",
    question: {
      id: "Apa itu DuitPlus?",
      en: "What is DuitPlus?",
    },
    answer: {
      id: "DuitPlus adalah aplikasi web pencatatan keuangan pribadi yang rapi untuk mengelola banyak akun, draf transaksi, dan laporan bulanan.",
      en: "DuitPlus is a clean personal finance web app for managing multiple accounts, draft transactions, and monthly reports.",
    },
  },
  {
    id: "android-iphone-support",
    question: {
      id: "Apakah DuitPlus tersedia untuk Android dan iPhone?",
      en: "Is DuitPlus available on Android and iPhone?",
    },
    answer: {
      id: "Ya. Keduanya memakai aplikasi web DuitPlus dengan dukungan pintasan berbeda sesuai kemampuan perangkat: pintasan layar utama di Android dan Apple Shortcuts di iPhone.",
      en: "Yes. Both run the DuitPlus web app with device-appropriate shortcuts: Home Screen Shortcuts on Android and Apple Shortcuts on iPhone.",
    },
  },
  {
    id: "how-to-install",
    question: {
      id: "Bagaimana cara menginstal DuitPlus?",
      en: "How do I install DuitPlus?",
    },
    answer: {
      id: "Buka menu browser lalu pilih Instal aplikasi di Android, atau ketuk Bagikan → Tambah ke Layar Utama di Safari iPhone. Pilihan menu dapat berbeda sesuai browser.",
      en: "Open your browser menu and choose Install app on Android, or tap Share → Add to Home Screen in Safari on iPhone. Menu labels may vary by browser.",
    },
  },
  {
    id: "offline-usage",
    question: {
      id: "Apakah DuitPlus bisa digunakan tanpa internet?",
      en: "Can I use DuitPlus without internet?",
    },
    answer: {
      id: "Ya, setelah Anda mengaktifkan Pencatatan Offline di Pengaturan, transaksi manual tersimpan di perangkat dan tersinkronisasi sebagai draf saat online. Pindai Struk AI tetap memerlukan internet.",
      en: "Yes. After enabling Offline Capture in Settings, manual entries save locally and sync as drafts when online. AI Receipt Scan always requires internet.",
    },
  },
  {
    id: "payment-screenshot",
    question: {
      id: "Bagaimana cara mencatat dari screenshot pembayaran?",
      en: "How do I log from a payment screenshot?",
    },
    answer: {
      id: "Bagikan gambar ke DuitPlus melalui menu Bagikan Android atau Apple Shortcuts, lalu pilih akun sebelum memindai. Fitur Pindai Struk AI memerlukan internet dan aktif per akun.",
      en: "Share the image to DuitPlus via Android Share or Apple Shortcuts, then choose your account to scan. AI Receipt Scan requires internet and account access.",
    },
  },
  {
    id: "drafts-affect-balance",
    question: {
      id: "Apakah draf transaksi langsung memengaruhi saldo?",
      en: "Do draft transactions immediately affect balances?",
    },
    answer: {
      id: "Tidak. Semua draf terpisah dari catatan aktif dan baru memengaruhi saldo setelah Anda meninjau serta mempostingnya.",
      en: "No. Pending drafts stay separated from active records and only affect balances once you review and post them.",
    },
  },
  {
    id: "how-shortcuts",
    question: {
      id: "Bagaimana cara menggunakan Apple Shortcuts?",
      en: "How do I use Apple Shortcuts?",
    },
    answer: {
      id: "Buka Pengaturan → Integrasi & AI → Token Personal, buat token personal, lalu pasang shortcut resmi v1.1 dari Panduan DuitPlus dan tempel token tersebut.",
      en: "Open Settings → Integrations & AI → Personal Tokens, generate a personal token, then install the official v1.1 Shortcut from DuitPlus Guide and paste the token.",
    },
  },
  {
    id: "get-started",
    question: {
      id: "Bagaimana cara mulai menggunakan DuitPlus?",
      en: "How do I get started with DuitPlus?",
    },
    answer: {
      id: "Klik Mulai Sekarang untuk masuk atau mengikuti panduan akses akun yang tersedia di halaman login.",
      en: "Click Get Started to sign in or follow the account access options on the login page.",
    },
  },
];

export function pickLang(language: Language, text: BilingualText): string {
  return language === "en" ? text.en : text.id;
}

export function formatDemoIdr(
  amountMinor: number,
  opts?: { signed?: boolean }
): string {
  const safe = Number.isFinite(amountMinor) ? Math.round(amountMinor) : 0;
  const abs = Math.abs(safe);
  const formatted = abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  if (safe < 0) return `-Rp${formatted}`;
  if (opts?.signed && safe > 0) return `+Rp${formatted}`;
  return `Rp${formatted}`;
}

export function createInitialDemoState(): DemoState {
  return {
    balanceMinor: INITIAL_DEMO_BALANCE_MINOR,
    incomeMinor: 0,
    expenseMinor: 0,
    accountName: DEMO_ACCOUNT_NAME,
    transactions: [],
  };
}

export function validateDemoInput(
  rawAmount: string,
  rawDescription: string
): DemoValidationResult {
  const description = rawDescription.trim();
  if (!description) {
    return { ok: false, code: "empty_description" };
  }

  const trimmed = rawAmount.trim();
  if (!trimmed) {
    return { ok: false, code: "invalid_amount" };
  }

  // Reject negative signs explicitly before stripping formatting separators
  if (trimmed.startsWith("-")) {
    return { ok: false, code: "non_positive_amount" };
  }

  // Accept integer digits with optional Indonesian dot/space/comma thousand separators or "Rp"
  const normalized = trimmed
    .replace(/^(rp|idr)\s*/i, "")
    .replace(/[.\s,]/g, "");

  if (!/^\d+$/.test(normalized)) {
    return { ok: false, code: "invalid_amount" };
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || !Number.isSafeInteger(parsed)) {
    return { ok: false, code: "amount_too_large" };
  }
  if (parsed <= 0) {
    return { ok: false, code: "non_positive_amount" };
  }
  if (parsed > MAX_DEMO_AMOUNT_MINOR) {
    return { ok: false, code: "amount_too_large" };
  }

  return {
    ok: true,
    amountMinor: parsed,
    description: description.slice(0, 80),
  };
}

export function applyDemoTransaction(
  state: DemoState,
  input: {
    id: string;
    type: DemoTransactionType;
    description: string;
    amountMinor: number;
    createdAtLabel?: string;
  }
): DemoState {
  const delta =
    input.type === "income" ? input.amountMinor : -input.amountMinor;
  const tx = {
    id: input.id,
    type: input.type,
    description: input.description,
    amountMinor: input.amountMinor,
    accountName: state.accountName,
    createdAtLabel: input.createdAtLabel ?? "Baru saja",
  };

  return {
    ...state,
    balanceMinor: state.balanceMinor + delta,
    incomeMinor:
      input.type === "income"
        ? state.incomeMinor + input.amountMinor
        : state.incomeMinor,
    expenseMinor:
      input.type === "expense"
        ? state.expenseMinor + input.amountMinor
        : state.expenseMinor,
    transactions: [tx, ...state.transactions],
  };
}
