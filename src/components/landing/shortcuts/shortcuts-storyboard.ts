import type { BilingualText, ShortcutStageId } from "@/lib/landing/demo-types";

export const SHORTCUT_DEMO_TRANSACTION = {
  type: { id: "Pengeluaran", en: "Expense" },
  account: "BRI Demo",
  category: { id: "Makanan & Minuman", en: "Food & Beverages" },
  amountMinor: 35_000,
  amountFormatted: "Rp35.000",
  amountNegativeFormatted: "-Rp35.000",
  description: { id: "Kopi sore", en: "Afternoon coffee" },
  status: { id: "Draf", en: "Draft" },
  source: "Apple Shortcut",
} as const;

export const SHORTCUT_DEMO_ACCOUNTS = [
  "BCA Demo",
  "BRI Demo",
  "Dompet Tunai Demo",
] as const;

export const SHORTCUT_DEMO_CATEGORIES: ReadonlyArray<{
  id: string;
  label: BilingualText;
}> = [
  { id: "food", label: { id: "Makanan & Minuman", en: "Food & Beverages" } },
  { id: "transport", label: { id: "Transportasi", en: "Transportation" } },
  { id: "shopping", label: { id: "Belanja", en: "Shopping" } },
];

export const SHORTCUT_MENU_OPTIONS: ReadonlyArray<{
  id: "expense" | "income" | "transfer" | "scan";
  label: BilingualText;
}> = [
  { id: "expense", label: { id: "Pengeluaran", en: "Expense" } },
  { id: "income", label: { id: "Pemasukan", en: "Income" } },
  { id: "transfer", label: { id: "Transfer", en: "Transfer" } },
  { id: "scan", label: { id: "Scan Struk", en: "Scan Receipt" } },
];

export interface ShortcutWalkthroughStage {
  id: ShortcutStageId;
  durationMs: number;
  beatThresholdsMs: readonly number[];
  shortLabel: BilingualText;
  title: BilingualText;
  description: BilingualText;
}

export const SHORTCUT_WALKTHROUGH_STAGES: readonly ShortcutWalkthroughStage[] = [
  {
    id: 0,
    durationMs: 3800,
    beatThresholdsMs: [0, 950, 2300],
    shortLabel: { id: "Menu", en: "Menu" },
    title: { id: "Buka Shortcut", en: "Open Shortcut" },
    description: {
      id: "Jalankan tile DuitPlus langsung dari layar utama atau Action Button lalu pilih Pengeluaran.",
      en: "Trigger the DuitPlus Shortcut from your Home Screen or Action Button, then pick Expense.",
    },
  },
  {
    id: 1,
    durationMs: 4200,
    beatThresholdsMs: [0, 1250, 2550],
    shortLabel: { id: "Akun", en: "Account" },
    title: { id: "Pilih Akun & Kategori", en: "Select Account & Category" },
    description: {
      id: "Akun dan kategori aktif tampil dinamis — contoh: BRI Demo dan Makanan & Minuman.",
      en: "Active accounts and categories appear dynamically — e.g., BRI Demo and Food & Beverages.",
    },
  },
  {
    id: 2,
    durationMs: 4400,
    beatThresholdsMs: [0, 1650, 3150],
    shortLabel: { id: "Input", en: "Input" },
    title: { id: "Masukkan Detail Transaksi", en: "Enter Transaction Details" },
    description: {
      id: "Ketik nominal Rp35.000 dan deskripsi singkat Kopi sore untuk menyelesaikan pencatatan.",
      en: "Enter Rp35.000 and the short description Afternoon coffee to finish logging.",
    },
  },
  {
    id: 3,
    durationMs: 3400,
    beatThresholdsMs: [0, 1100],
    shortLabel: { id: "Draf", en: "Draft" },
    title: { id: "Draf Berhasil Dibuat", en: "Draft Created" },
    description: {
      id: "Transaksi tersimpan sebagai draf siap ditinjau — saldo akun Anda belum berubah.",
      en: "The entry is saved as a reviewable draft — your account balance has not changed yet.",
    },
  },
  {
    id: 4,
    durationMs: 3600,
    beatThresholdsMs: [0, 1000],
    shortLabel: { id: "Tinjau", en: "Review" },
    title: { id: "Tinjau di DuitPlus", en: "Review in DuitPlus" },
    description: {
      id: "Buka tab Draf di DuitPlus web untuk memeriksa detail sebelum memposting ke buku kas.",
      en: "Open the Drafts tab in DuitPlus web to verify every detail before posting to your ledger.",
    },
  },
] as const;

export const TOTAL_WALKTHROUGH_DURATION_MS = SHORTCUT_WALKTHROUGH_STAGES.reduce(
  (sum, s) => sum + s.durationMs,
  0
);

export function getBeatForElapsed(
  stage: ShortcutStageId,
  elapsedMs: number
): number {
  const thresholds = SHORTCUT_WALKTHROUGH_STAGES[stage].beatThresholdsMs;
  let beat = 0;
  for (let i = 0; i < thresholds.length; i += 1) {
    if (elapsedMs >= thresholds[i]) beat = i;
  }
  return beat;
}

export function getSettledBeat(stage: ShortcutStageId): number {
  return SHORTCUT_WALKTHROUGH_STAGES[stage].beatThresholdsMs.length - 1;
}

export interface WalkthroughState {
  stage: ShortcutStageId;
  beat: number;
  stageElapsedMs: number;
  playing: boolean;
  inViewport: boolean;
  completed: boolean;
  prefersReduced: boolean;
  userPaused: boolean;
}

export type WalkthroughAction =
  | { type: "SET_IN_VIEWPORT"; inViewport: boolean }
  | { type: "TICK"; deltaMs: number }
  | { type: "SELECT_STAGE"; stage: ShortcutStageId }
  | { type: "TOGGLE_PLAY" }
  | { type: "REPLAY" }
  | { type: "SET_REDUCED_MOTION"; reduced: boolean };

export function createInitialWalkthroughState(
  prefersReduced = false
): WalkthroughState {
  return {
    stage: 0,
    beat: prefersReduced ? getSettledBeat(0) : 0,
    stageElapsedMs: prefersReduced ? SHORTCUT_WALKTHROUGH_STAGES[0].durationMs : 0,
    playing: !prefersReduced,
    inViewport: false,
    completed: false,
    prefersReduced,
    userPaused: false,
  };
}

export function shortcutsWalkthroughReducer(
  state: WalkthroughState,
  action: WalkthroughAction
): WalkthroughState {
  switch (action.type) {
    case "SET_IN_VIEWPORT": {
      if (state.inViewport === action.inViewport) return state;
      if (!action.inViewport) {
        return { ...state, inViewport: false };
      }
      const shouldResume =
        !state.prefersReduced && !state.userPaused && !state.completed;
      return {
        ...state,
        inViewport: true,
        playing: shouldResume ? true : state.playing,
      };
    }

    case "SET_REDUCED_MOTION": {
      if (state.prefersReduced === action.reduced) return state;
      if (action.reduced) {
        return {
          ...state,
          prefersReduced: true,
          playing: false,
          beat: getSettledBeat(state.stage),
          stageElapsedMs: SHORTCUT_WALKTHROUGH_STAGES[state.stage].durationMs,
        };
      }
      return {
        ...state,
        prefersReduced: false,
      };
    }

    case "TICK": {
      if (
        !state.playing ||
        !state.inViewport ||
        state.prefersReduced ||
        state.completed ||
        action.deltaMs <= 0
      ) {
        return state;
      }

      const stageDef = SHORTCUT_WALKTHROUGH_STAGES[state.stage];
      const nextElapsed = state.stageElapsedMs + action.deltaMs;

      if (nextElapsed < stageDef.durationMs) {
        return {
          ...state,
          stageElapsedMs: nextElapsed,
          beat: getBeatForElapsed(state.stage, nextElapsed),
        };
      }

      // Advance to the next stage, or hold cleanly on final DuitPlus review stage
      if (state.stage >= 4) {
        return {
          ...state,
          stage: 4,
          beat: getSettledBeat(4),
          stageElapsedMs: SHORTCUT_WALKTHROUGH_STAGES[4].durationMs,
          playing: false,
          completed: true,
        };
      }

      const nextStage = (state.stage + 1) as ShortcutStageId;
      return {
        ...state,
        stage: nextStage,
        beat: 0,
        stageElapsedMs: 0,
        completed: false,
      };
    }

    case "SELECT_STAGE": {
      const target = action.stage;
      return {
        ...state,
        stage: target,
        beat: getSettledBeat(target),
        stageElapsedMs: SHORTCUT_WALKTHROUGH_STAGES[target].durationMs,
        playing: false,
        userPaused: true,
        completed: target === 4,
      };
    }

    case "TOGGLE_PLAY": {
      if (state.playing) {
        return { ...state, playing: false, userPaused: true };
      }
      if (state.prefersReduced) {
        return state;
      }
      if (state.completed) {
        return {
          ...state,
          stage: 0,
          beat: 0,
          stageElapsedMs: 0,
          playing: true,
          completed: false,
          userPaused: false,
        };
      }
      return {
        ...state,
        playing: true,
        userPaused: false,
      };
    }

    case "REPLAY": {
      if (state.prefersReduced) {
        return {
          ...state,
          stage: 0,
          beat: getSettledBeat(0),
          stageElapsedMs: SHORTCUT_WALKTHROUGH_STAGES[0].durationMs,
          playing: false,
          completed: false,
          userPaused: true,
        };
      }
      return {
        ...state,
        stage: 0,
        beat: 0,
        stageElapsedMs: 0,
        playing: true,
        completed: false,
        userPaused: false,
      };
    }
  }
}
