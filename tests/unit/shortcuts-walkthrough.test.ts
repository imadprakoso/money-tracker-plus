import { describe, expect, it } from "vitest";
import {
  SHORTCUT_DEMO_TRANSACTION,
  SHORTCUT_WALKTHROUGH_STAGES,
  TOTAL_WALKTHROUGH_DURATION_MS,
  createInitialWalkthroughState,
  shortcutsWalkthroughReducer,
} from "@/components/landing/shortcuts/shortcuts-storyboard";
import {
  OFFICIAL_APPLE_SHORTCUT_URL,
  OFFICIAL_APPLE_SHORTCUT_VERSION,
} from "@/lib/shortcuts/official-shortcut";

describe("Apple Shortcuts Experience V2 state machine", () => {
  it("defines 5 stages totaling 15–22 seconds with consistent fictional draft data", () => {
    expect(SHORTCUT_WALKTHROUGH_STAGES).toHaveLength(5);
    expect(TOTAL_WALKTHROUGH_DURATION_MS).toBeGreaterThanOrEqual(15_000);
    expect(TOTAL_WALKTHROUGH_DURATION_MS).toBeLessThanOrEqual(22_000);

    expect(SHORTCUT_DEMO_TRANSACTION.account).toBe("BRI Demo");
    expect(SHORTCUT_DEMO_TRANSACTION.category.id).toBe("Makanan & Minuman");
    expect(SHORTCUT_DEMO_TRANSACTION.category.en).toBe("Food & Beverages");
    expect(SHORTCUT_DEMO_TRANSACTION.amountMinor).toBe(35_000);
    expect(SHORTCUT_DEMO_TRANSACTION.amountFormatted).toBe("Rp35.000");
    expect(SHORTCUT_DEMO_TRANSACTION.description.id).toBe("Kopi sore");
    expect(SHORTCUT_DEMO_TRANSACTION.status.en).toBe("Draft");
  });

  it("advances only when visible, playing, and not completed; holds on Stage 5", () => {
    let state = createInitialWalkthroughState(false);

    // Offscreen: TICK must not advance
    state = shortcutsWalkthroughReducer(state, { type: "TICK", deltaMs: 5000 });
    expect(state.stage).toBe(0);
    expect(state.stageElapsedMs).toBe(0);

    // Enter viewport and walk through all 5 stages to completion
    state = shortcutsWalkthroughReducer(state, {
      type: "SET_IN_VIEWPORT",
      inViewport: true,
    });
    for (let i = 0; i < 4; i += 1) {
      state = shortcutsWalkthroughReducer(state, {
        type: "TICK",
        deltaMs: SHORTCUT_WALKTHROUGH_STAGES[state.stage].durationMs + 10,
      });
      expect(state.stage).toBe(i + 1);
    }

    // Complete Stage 5 -> holds cleanly on Stage 4 without looping
    state = shortcutsWalkthroughReducer(state, {
      type: "TICK",
      deltaMs: SHORTCUT_WALKTHROUGH_STAGES[4].durationMs + 10,
    });
    expect(state.stage).toBe(4);
    expect(state.completed).toBe(true);
    expect(state.playing).toBe(false);

    // Leaving & re-entering viewport after completion does not restart loop
    state = shortcutsWalkthroughReducer(state, {
      type: "SET_IN_VIEWPORT",
      inViewport: false,
    });
    state = shortcutsWalkthroughReducer(state, {
      type: "SET_IN_VIEWPORT",
      inViewport: true,
    });
    expect(state.stage).toBe(4);
    expect(state.playing).toBe(false);
  });

  it("pauses on manual stage selection and supports resume & replay", () => {
    let state = createInitialWalkthroughState(false);
    state = shortcutsWalkthroughReducer(state, {
      type: "SET_IN_VIEWPORT",
      inViewport: true,
    });
    state = shortcutsWalkthroughReducer(state, {
      type: "SELECT_STAGE",
      stage: 2,
    });
    expect(state.stage).toBe(2);
    expect(state.playing).toBe(false);
    expect(state.userPaused).toBe(true);

    // Re-entering viewport respects manual pause
    state = shortcutsWalkthroughReducer(state, {
      type: "SET_IN_VIEWPORT",
      inViewport: false,
    });
    state = shortcutsWalkthroughReducer(state, {
      type: "SET_IN_VIEWPORT",
      inViewport: true,
    });
    expect(state.playing).toBe(false);

    // Explicit resume plays again
    state = shortcutsWalkthroughReducer(state, { type: "TOGGLE_PLAY" });
    expect(state.playing).toBe(true);
    expect(state.userPaused).toBe(false);

    // Replay resets to Stage 0
    state = shortcutsWalkthroughReducer(state, { type: "REPLAY" });
    expect(state.stage).toBe(0);
    expect(state.beat).toBe(0);
    expect(state.stageElapsedMs).toBe(0);
    expect(state.completed).toBe(false);
    expect(state.playing).toBe(true);
  });

  it("settles immediately and disables autoplay under prefers-reduced-motion", () => {
    let state = createInitialWalkthroughState(true);
    expect(state.playing).toBe(false);
    state = shortcutsWalkthroughReducer(state, {
      type: "SET_IN_VIEWPORT",
      inViewport: true,
    });
    state = shortcutsWalkthroughReducer(state, { type: "TICK", deltaMs: 4000 });
    expect(state.stage).toBe(0);
    expect(state.playing).toBe(false);

    // Manual stage switching still works
    state = shortcutsWalkthroughReducer(state, {
      type: "SELECT_STAGE",
      stage: 3,
    });
    expect(state.stage).toBe(3);

    // Replay under reduced motion returns cleanly to settled Stage 0 without autoplay
    state = shortcutsWalkthroughReducer(state, { type: "REPLAY" });
    expect(state.stage).toBe(0);
    expect(state.playing).toBe(false);
  });

  it("preserves official Apple Shortcut URL and version source of truth", () => {
    expect(OFFICIAL_APPLE_SHORTCUT_URL).toBe(
      "https://www.icloud.com/shortcuts/6caaa0b2d2e64ddf81bbf4c11ac1c93d"
    );
    expect(OFFICIAL_APPLE_SHORTCUT_VERSION).toBe("v1.1");
  });
});
