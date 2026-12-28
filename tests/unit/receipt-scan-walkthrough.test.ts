import { describe, expect, it } from "vitest";
import {
  RECEIPT_SCAN_ACCOUNTS,
  RECEIPT_SCAN_CONTENT,
  RECEIPT_STAGE_DURATIONS_MS,
  TOTAL_RECEIPT_SEQUENCE_MS,
  createInitialReceiptScanState,
  receiptScanReducer,
} from "@/components/landing/receipt/receipt-storyboard";

describe("AI Receipt Scan Experience V2 state machine", () => {
  it("starts ready, does NOT auto-start on viewport entry, and runs 8–12s total", () => {
    expect(TOTAL_RECEIPT_SEQUENCE_MS).toBeGreaterThanOrEqual(8_000);
    expect(TOTAL_RECEIPT_SEQUENCE_MS).toBeLessThanOrEqual(12_000);
    expect(RECEIPT_STAGE_DURATIONS_MS.scanning).toBeGreaterThanOrEqual(1_200);
    expect(RECEIPT_STAGE_DURATIONS_MS.scanning).toBeLessThanOrEqual(1_800);
    expect(RECEIPT_SCAN_CONTENT.totalMinor).toBe(60_000);
    expect(RECEIPT_SCAN_CONTENT.totalFormatted).toBe("Rp60.000");
    expect(RECEIPT_SCAN_CONTENT.status.en).toBe("Draft");

    let state = createInitialReceiptScanState(false);
    expect(state.stage).toBe("ready");
    expect(state.playing).toBe(false);

    // Entering viewport must NEVER auto-start from ready
    state = receiptScanReducer(state, { type: "SET_IN_VIEWPORT", inViewport: true });
    state = receiptScanReducer(state, { type: "TICK", deltaMs: 5000 });
    expect(state.stage).toBe("ready");
    expect(state.playing).toBe(false);
  });

  it("progresses through all 5 stages and 5 ordered field extractions while preserving selected account", () => {
    let state = createInitialReceiptScanState(false);
    state = receiptScanReducer(state, { type: "SET_IN_VIEWPORT", inViewport: true });
    state = receiptScanReducer(state, { type: "SELECT_ACCOUNT", account: "BRI Demo" });
    state = receiptScanReducer(state, { type: "START_SCAN" });
    expect(state.stage).toBe("scanning");
    expect(state.playing).toBe(true);

    // Attempt to switch account mid-run -> ignored (prevents contradictory state)
    state = receiptScanReducer(state, { type: "SELECT_ACCOUNT", account: "BCA Demo" });
    expect(state.selectedAccount).toBe("BRI Demo");

    // Advance to extracting and verify ordered field steps 1..5
    state = receiptScanReducer(state, { type: "TICK", deltaMs: RECEIPT_STAGE_DURATIONS_MS.scanning });
    expect(state.stage).toBe("extracting");
    expect(state.extractStep).toBe(1);
    state = receiptScanReducer(state, { type: "TICK", deltaMs: 800 });
    expect(state.extractStep).toBe(2);
    state = receiptScanReducer(state, { type: "TICK", deltaMs: 700 });
    expect(state.extractStep).toBe(3);
    state = receiptScanReducer(state, { type: "TICK", deltaMs: 700 });
    expect(state.extractStep).toBe(4);
    state = receiptScanReducer(state, { type: "TICK", deltaMs: 800 });
    expect(state.extractStep).toBe(5);

    // Advance to account confirmation
    state = receiptScanReducer(state, { type: "TICK", deltaMs: 1000 });
    expect(state.stage).toBe("account_confirm");
    expect(state.selectedAccount).toBe("BRI Demo");

    // Advance to draft_ready (holds completed state without looping)
    state = receiptScanReducer(state, { type: "TICK", deltaMs: RECEIPT_STAGE_DURATIONS_MS.account_confirm });
    expect(state.stage).toBe("draft_ready");
    expect(state.completed).toBe(true);
    expect(state.playing).toBe(false);
    expect(state.selectedAccount).toBe("BRI Demo");

    // Switching account after completion cleanly resets to ready
    state = receiptScanReducer(state, { type: "SELECT_ACCOUNT", account: "Dompet Tunai Demo" });
    expect(state.stage).toBe("ready");
    expect(state.selectedAccount).toBe("Dompet Tunai Demo");
    expect(state.completed).toBe(false);
  });

  it("supports pause/resume, offscreen pause, replay, and reset across all 3 accounts", () => {
    expect(RECEIPT_SCAN_ACCOUNTS).toEqual(["BCA Demo", "BRI Demo", "Dompet Tunai Demo"]);

    let state = createInitialReceiptScanState(false);
    state = receiptScanReducer(state, { type: "SET_IN_VIEWPORT", inViewport: true });
    state = receiptScanReducer(state, { type: "SELECT_ACCOUNT", account: "Dompet Tunai Demo" });
    state = receiptScanReducer(state, { type: "START_SCAN" });

    // Manual pause freezes progression even in viewport
    state = receiptScanReducer(state, { type: "TOGGLE_PAUSE" });
    expect(state.playing).toBe(false);
    expect(state.userPaused).toBe(true);
    state = receiptScanReducer(state, { type: "TICK", deltaMs: 2000 });
    expect(state.stage).toBe("scanning");

    // Re-entering viewport respects manual pause
    state = receiptScanReducer(state, { type: "SET_IN_VIEWPORT", inViewport: false });
    state = receiptScanReducer(state, { type: "SET_IN_VIEWPORT", inViewport: true });
    expect(state.playing).toBe(false);

    // Explicit resume continues
    state = receiptScanReducer(state, { type: "TOGGLE_PAUSE" });
    expect(state.playing).toBe(true);

    // Offscreen pauses ticking cleanly
    state = receiptScanReducer(state, { type: "SET_IN_VIEWPORT", inViewport: false });
    state = receiptScanReducer(state, { type: "TICK", deltaMs: 2000 });
    expect(state.stage).toBe("scanning");

    // Replay preserves selected account
    state = receiptScanReducer(state, { type: "REPLAY" });
    expect(state.stage).toBe("scanning");
    expect(state.selectedAccount).toBe("Dompet Tunai Demo");

    // Reset returns to ready keeping selected account
    state = receiptScanReducer(state, { type: "RESET" });
    expect(state.stage).toBe("ready");
    expect(state.selectedAccount).toBe("Dompet Tunai Demo");
  });

  it("completes immediately without motion under prefers-reduced-motion", () => {
    let state = createInitialReceiptScanState(true);
    state = receiptScanReducer(state, { type: "SELECT_ACCOUNT", account: "BRI Demo" });
    state = receiptScanReducer(state, { type: "START_SCAN" });
    expect(state.stage).toBe("draft_ready");
    expect(state.completed).toBe(true);
    expect(state.playing).toBe(false);
    expect(state.selectedAccount).toBe("BRI Demo");
    expect(state.extractStep).toBe(5);
  });
});
