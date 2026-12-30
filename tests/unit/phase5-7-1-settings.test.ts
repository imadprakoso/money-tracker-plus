import { describe, expect, it } from "vitest";
import {
  splitPersonalTokens,
  type ShortcutTokenItem,
} from "@/components/settings/PersonalTokenManagementModal";
import {
  OFFICIAL_APPLE_SHORTCUT_URL,
  OFFICIAL_APPLE_SHORTCUT_VERSION,
  OFFICIAL_SHORTCUT_INSTALL_STEPS,
} from "@/lib/shortcuts/official-shortcut";
import { translate } from "@/components/i18n/translations";

describe("Phase 5.7.1 — Settings Simplification helpers & help navigation", () => {
  it("separates active and revoked personal tokens without deleting history", () => {
    const tokens: ShortcutTokenItem[] = [
      {
        id: "t1",
        label: "iPhone 16",
        token_prefix: "mtp_live_aaa",
        last_used_at: "2026-12-29T10:00:00Z",
        revoked_at: null,
        created_at: "2026-12-20T00:00:00Z",
      },
      {
        id: "t2",
        label: "Old iPhone",
        token_prefix: "mtp_live_bbb",
        last_used_at: null,
        revoked_at: "2026-12-25T08:00:00Z",
        created_at: "2026-12-10T00:00:00Z",
      },
      {
        id: "t3",
        label: "iPad",
        token_prefix: "mtp_live_ccc",
        last_used_at: null,
        revoked_at: null,
        created_at: "2026-12-28T00:00:00Z",
      },
    ];

    const { active, revoked } = splitPersonalTokens(tokens);
    expect(active.map((t) => t.id)).toEqual(["t1", "t3"]);
    expect(revoked.map((t) => t.id)).toEqual(["t2"]);
  });

  it("updates Apple Shortcut step 2 navigation reference cleanly with EN translation", () => {
    expect(OFFICIAL_SHORTCUT_INSTALL_STEPS[1]).toContain(
      "Pengaturan → Integrasi & AI → Token Personal."
    );
    expect(translate(OFFICIAL_SHORTCUT_INSTALL_STEPS[1], "en")).toContain(
      "Settings → Integrations & AI → Personal Tokens."
    );
    expect(OFFICIAL_APPLE_SHORTCUT_URL).toBe(
      "https://www.icloud.com/shortcuts/a031c20724fd4cf0bb012589a4d44d19"
    );
    expect(OFFICIAL_APPLE_SHORTCUT_VERSION).toBe("v1.1");
  });
});
