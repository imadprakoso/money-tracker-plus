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
      id: "DuitPlus adalah aplikasi web pencatatan keuangan pribadi yang rapi dan akurat. Kamu dapat mengelola banyak akun, memindai foto struk berbantuan AI, melihat laporan bulanan, serta menghubungkan Apple Shortcuts.",
      en: "DuitPlus is a clean, accurate personal finance web app. You can manage multiple accounts, scan receipt photos with AI assistance, review monthly reports, and connect Apple Shortcuts.",
    },
  },
  {
    id: "iphone-support",
    question: {
      id: "Apakah DuitPlus bisa digunakan di iPhone?",
      en: "Can I use DuitPlus on iPhone?",
    },
    answer: {
      id: "Ya. DuitPlus adalah aplikasi web responsif yang bisa dibuka langsung melalui Safari atau browser modern di iPhone, dan dapat ditambahkan ke Layar Utama. Untuk pencatatan cepat, kamu juga bisa memasang integrasi Apple Shortcuts terpisah.",
      en: "Yes. DuitPlus is a responsive web app (not a native iOS app) that works directly in Safari and modern mobile browsers on iPhone and can be added to your Home Screen. For quick logging, you can connect the separate Apple Shortcuts integration.",
    },
  },
  {
    id: "how-shortcuts",
    question: {
      id: "Bagaimana cara menggunakan Apple Shortcuts?",
      en: "How do I use Apple Shortcuts?",
    },
    answer: {
      id: "Masuk ke Pengaturan → Integrasi & AI → Apple Shortcuts di dalam DuitPlus, buat Token Personal, lalu pasang shortcut resmi v1.1 dan tempel token tersebut saat diminta. Daftar akun dan kategori akan menyesuaikan otomatis.",
      en: "Open Settings → Integrations & AI → Apple Shortcuts in DuitPlus, generate a Personal API Token, then install the official v1.1 Shortcut and paste the token when prompted. Your accounts and categories sync automatically.",
    },
  },
  {
    id: "receipt-scan",
    question: {
      id: "Apakah DuitPlus bisa mencatat transaksi dari foto struk?",
      en: "Can DuitPlus record transactions from receipt photos?",
    },
    answer: {
      id: "Ya. Kamu dapat memfoto atau mengunggah gambar struk melalui web maupun Apple Shortcuts. Hasil pembacaan AI disimpan sebagai draf agar bisa kamu periksa terlebih dahulu, dan akun yang kamu pilih selalu diprioritaskan.",
      en: "Yes. You can snap or upload receipt photos on the web or via Apple Shortcuts. AI-extracted details are saved as a draft for your review first, and your explicit account selection always takes precedence.",
    },
  },
  {
    id: "drafts-affect-balance",
    question: {
      id: "Apakah draf transaksi langsung memengaruhi saldo?",
      en: "Do draft transactions immediately affect balances?",
    },
    answer: {
      id: "Tidak. Semua draf yang menunggu tinjauan disimpan terpisah dari catatan aktif dan tidak memengaruhi saldo akun maupun laporan keuangan sampai kamu meninjau dan mempostingnya.",
      en: "No. Pending drafts stay separated from active records and do not affect account balances or financial reports until you review and post them.",
    },
  },
  {
    id: "multi-account",
    question: {
      id: "Apakah saya bisa mengelola beberapa akun?",
      en: "Can I manage multiple accounts?",
    },
    answer: {
      id: "Ya. Kamu dapat mengelola akun bank, tabungan, dompet tunai, dompet digital, hingga kartu kredit dalam satu tempat, lengkap dengan transfer antar akun, buku mata uang (IDR & USD), serta pencocokan saldo.",
      en: "Yes. You can manage bank accounts, savings, cash, digital wallets, and credit cards in one place, complete with inter-account transfers, currency books (IDR & USD), and balance reconciliation.",
    },
  },
  {
    id: "desktop-support",
    question: {
      id: "Apakah DuitPlus dapat digunakan melalui komputer?",
      en: "Can I use DuitPlus on a computer?",
    },
    answer: {
      id: "Ya. DuitPlus dapat diakses nyaman melalui desktop, tablet, dan ponsel lewat browser modern. Layar desktop memberi ruang lega untuk meninjau draf sekaligus banyak, melihat laporan, mencocokkan saldo, dan impor CSV.",
      en: "Yes. DuitPlus works comfortably on desktop, tablet, and mobile browsers. Desktop gives you a spacious workspace for bulk draft review, financial reports, balance reconciliation, and CSV import.",
    },
  },
  {
    id: "get-started",
    question: {
      id: "Bagaimana cara mulai menggunakan DuitPlus?",
      en: "How do I get started with DuitPlus?",
    },
    answer: {
      id: "Klik Mulai Sekarang untuk membuat akun dengan emailmu, konfirmasi email, lalu tambahkan akun keuangan pertamamu. Setelah itu kamu bisa langsung mencatat manual, mengunggah struk, atau menghubungkan Apple Shortcuts.",
      en: "Click Get Started to create an account with your email, verify your address, and add your first financial account. From there you can log manual entries, scan receipts, or connect Apple Shortcuts.",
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
