import { RECEIPT_DEMO_ACCOUNTS, RECEIPT_DEMO_DATA } from "@/lib/landing/demo-data";
import type { BilingualText, ReceiptDemoAccount } from "@/lib/landing/demo-types";

export type ReceiptScanStage =
  | "ready"
  | "scanning"
  | "extracting"
  | "account_confirm"
  | "draft_ready";

export const RECEIPT_SCAN_ACCOUNTS: readonly ReceiptDemoAccount[] = RECEIPT_DEMO_ACCOUNTS;

export const RECEIPT_ACCOUNT_LABELS: Record<ReceiptDemoAccount, BilingualText> = {
  "BCA Demo": { id: "BCA Demo", en: "BCA Demo" },
  "BRI Demo": { id: "BRI Demo", en: "BRI Demo" },
  "Dompet Tunai Demo": { id: "Dompet Tunai Demo", en: "Cash Wallet Demo" },
};

export const RECEIPT_SCAN_CONTENT = {
  merchantUpper: "COFFEE HOUSE",
  merchantTitle: RECEIPT_DEMO_DATA.merchant,
  date: RECEIPT_DEMO_DATA.date,
  receiptNo: "#0428",
  items: RECEIPT_DEMO_DATA.items,
  totalMinor: RECEIPT_DEMO_DATA.totalMinor,
  totalFormatted: "Rp60.000",
  totalNegativeFormatted: "-Rp60.000",
  suggestedCategory: {
    id: "Makanan & Minuman",
    en: "Food & Beverages",
  } satisfies BilingualText,
  txType: {
    id: "Pengeluaran",
    en: "Expense",
  } satisfies BilingualText,
  status: {
    id: "Draf",
    en: "Draft",
  } satisfies BilingualText,
} as const;

export const RECEIPT_STAGE_DURATIONS_MS: Record<
  Exclude<ReceiptScanStage, "ready">,
  number
> = {
  scanning: 1600,
  extracting: 3800,
  account_confirm: 2000,
  draft_ready: 2000,
};

export const TOTAL_RECEIPT_SEQUENCE_MS =
  RECEIPT_STAGE_DURATIONS_MS.scanning +
  RECEIPT_STAGE_DURATIONS_MS.extracting +
  RECEIPT_STAGE_DURATIONS_MS.account_confirm +
  RECEIPT_STAGE_DURATIONS_MS.draft_ready;

/** Ordered field-detection thresholds inside the extracting stage (steps 1..5). */
export const EXTRACT_STEP_THRESHOLDS_MS = [0, 750, 1450, 2150, 2950] as const;

export function getExtractStepForElapsed(elapsedMs: number): number {
  let step = 1;
  for (let i = 0; i < EXTRACT_STEP_THRESHOLDS_MS.length; i += 1) {
    if (elapsedMs >= EXTRACT_STEP_THRESHOLDS_MS[i]) {
      step = i + 1;
    }
  }
  return step;
}

export interface ReceiptScanState {
  stage: ReceiptScanStage;
  stageElapsedMs: number;
  extractStep: number; // 0 before extracting, 1..5 during/after extracting
  selectedAccount: ReceiptDemoAccount;
  playing: boolean;
  inViewport: boolean;
  completed: boolean;
  userPaused: boolean;
  prefersReduced: boolean;
}

export type ReceiptScanAction =
  | { type: "SELECT_ACCOUNT"; account: ReceiptDemoAccount }
  | { type: "START_SCAN" }
  | { type: "TOGGLE_PAUSE" }
  | { type: "REPLAY" }
  | { type: "RESET" }
  | { type: "SET_IN_VIEWPORT"; inViewport: boolean }
  | { type: "SET_REDUCED_MOTION"; reduced: boolean }
  | { type: "TICK"; deltaMs: number };

export function createInitialReceiptScanState(
  prefersReduced = false
): ReceiptScanState {
  return {
    stage: "ready",
    stageElapsedMs: 0,
    extractStep: 0,
    selectedAccount: "BCA Demo",
    playing: false,
    inViewport: false,
    completed: false,
    userPaused: false,
    prefersReduced,
  };
}

function settledDraftState(state: ReceiptScanState): ReceiptScanState {
  return {
    ...state,
    stage: "draft_ready",
    stageElapsedMs: RECEIPT_STAGE_DURATIONS_MS.draft_ready,
    extractStep: 5,
    playing: false,
    completed: true,
    userPaused: false,
  };
}

export function receiptScanReducer(
  state: ReceiptScanState,
  action: ReceiptScanAction
): ReceiptScanState {
  switch (action.type) {
    case "SELECT_ACCOUNT": {
      if (state.selectedAccount === action.account) return state;
      // Lock selector while sequence is actively running to prevent contradictory states
      if (
        state.stage === "scanning" ||
        state.stage === "extracting" ||
        state.stage === "account_confirm"
      ) {
        return state;
      }
      // After completion, switching accounts cleanly resets to ready so no stale draft persists
      if (state.stage === "draft_ready") {
        return {
          ...state,
          selectedAccount: action.account,
          stage: "ready",
          stageElapsedMs: 0,
          extractStep: 0,
          playing: false,
          completed: false,
          userPaused: false,
        };
      }
      return {
        ...state,
        selectedAccount: action.account,
      };
    }

    case "START_SCAN": {
      if (state.prefersReduced) {
        return settledDraftState(state);
      }
      return {
        ...state,
        stage: "scanning",
        stageElapsedMs: 0,
        extractStep: 0,
        playing: true,
        completed: false,
        userPaused: false,
      };
    }

    case "REPLAY": {
      if (state.prefersReduced) {
        return settledDraftState(state);
      }
      return {
        ...state,
        stage: "scanning",
        stageElapsedMs: 0,
        extractStep: 0,
        playing: true,
        completed: false,
        userPaused: false,
      };
    }

    case "RESET": {
      return {
        ...state,
        stage: "ready",
        stageElapsedMs: 0,
        extractStep: 0,
        playing: false,
        completed: false,
        userPaused: false,
      };
    }

    case "TOGGLE_PAUSE": {
      if (
        state.stage === "ready" ||
        state.completed ||
        state.prefersReduced
      ) {
        return state;
      }
      return {
        ...state,
        playing: !state.playing,
        userPaused: state.playing,
      };
    }

    case "SET_IN_VIEWPORT": {
      if (state.inViewport === action.inViewport) return state;
      if (!action.inViewport) {
        return { ...state, inViewport: false };
      }
      // Never auto-start from ready; only resume an in-progress run
      const canResume =
        state.stage !== "ready" &&
        !state.completed &&
        !state.userPaused &&
        !state.prefersReduced;
      return {
        ...state,
        inViewport: true,
        playing: canResume ? true : state.playing,
      };
    }

    case "SET_REDUCED_MOTION": {
      if (state.prefersReduced === action.reduced) return state;
      if (action.reduced && state.stage !== "ready") {
        return {
          ...settledDraftState(state),
          prefersReduced: true,
        };
      }
      return {
        ...state,
        prefersReduced: action.reduced,
      };
    }

    case "TICK": {
      if (
        !state.playing ||
        !state.inViewport ||
        state.prefersReduced ||
        state.completed ||
        state.stage === "ready" ||
        action.deltaMs <= 0
      ) {
        return state;
      }

      const duration = RECEIPT_STAGE_DURATIONS_MS[state.stage];
      const nextElapsed = state.stageElapsedMs + action.deltaMs;

      if (nextElapsed < duration) {
        return {
          ...state,
          stageElapsedMs: nextElapsed,
          extractStep:
            state.stage === "extracting"
              ? getExtractStepForElapsed(nextElapsed)
              : state.extractStep,
        };
      }

      if (state.stage === "scanning") {
        return {
          ...state,
          stage: "extracting",
          stageElapsedMs: 0,
          extractStep: 1,
        };
      }

      if (state.stage === "extracting") {
        return {
          ...state,
          stage: "account_confirm",
          stageElapsedMs: 0,
          extractStep: 5,
        };
      }

      if (state.stage === "account_confirm") {
        return {
          ...state,
          stage: "draft_ready",
          stageElapsedMs: 0,
          extractStep: 5,
          completed: true,
          playing: false,
        };
      }

      return settledDraftState(state);
    }
  }
}

export function isReceiptSequenceRunning(stage: ReceiptScanStage): boolean {
  return (
    stage === "scanning" ||
    stage === "extracting" ||
    stage === "account_confirm"
  );
}
