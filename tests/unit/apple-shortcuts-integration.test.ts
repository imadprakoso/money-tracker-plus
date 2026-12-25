import { afterEach, describe, expect, it, vi } from "vitest";
import {
  copyTextToClipboard,
  DEFAULT_SHORTCUT_TOKEN_LABEL,
  OFFICIAL_SHORTCUT_CAPABILITIES,
  OFFICIAL_SHORTCUT_INSTALL_STEPS,
  OFFICIAL_APPLE_SHORTCUT_URL,
  OFFICIAL_APPLE_SHORTCUT_VERSION,
} from "@/lib/shortcuts/official-shortcut";
import { translate } from "@/components/i18n/translations";

describe("official Apple Shortcuts integration constants & helpers", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uses the exact approved public iCloud Shortcut URL with no credentials or query params", () => {
    expect(OFFICIAL_APPLE_SHORTCUT_URL).toBe(
      "https://www.icloud.com/shortcuts/a17ae10469c44a82b90c68514d33ab81"
    );
    const parsed = new URL(OFFICIAL_APPLE_SHORTCUT_URL);
    expect(parsed.protocol).toBe("https:");
    expect(parsed.hostname).toBe("www.icloud.com");
    expect(parsed.search).toBe("");
    expect(parsed.hash).toBe("");
    expect(OFFICIAL_APPLE_SHORTCUT_VERSION).toBe("v1.0.0");
    expect(DEFAULT_SHORTCUT_TOKEN_LABEL).toBe("iPhone Shortcut");
  });

  it("defines all 5 supported capabilities and 7 onboarding installation steps with EN translations", () => {
    expect(OFFICIAL_SHORTCUT_CAPABILITIES).toHaveLength(5);
    expect(OFFICIAL_SHORTCUT_INSTALL_STEPS).toHaveLength(7);

    for (const cap of OFFICIAL_SHORTCUT_CAPABILITIES) {
      expect(translate(cap, "en")).not.toBe(cap);
    }
    for (const step of OFFICIAL_SHORTCUT_INSTALL_STEPS) {
      expect(translate(step, "en")).not.toBe(step);
    }
    expect(translate("Dapatkan Apple Shortcut", "en")).toBe("Get Apple Shortcut");
    expect(translate("Panduan Pemasangan", "en")).toBe("Installation guide");
    expect(translate("Detail Teknis / Pengembang", "en")).toBe(
      "Advanced / Developer Details"
    );
    expect(translate("Langkah 1 — Buat token personal", "en")).toBe(
      "Step 1 — Generate personal token"
    );
    expect(translate("Langkah 2 — Pasang Apple Shortcut", "en")).toBe(
      "Step 2 — Install Apple Shortcut"
    );
  });

  it("copyTextToClipboard returns true ONLY when clipboard.writeText resolves", async () => {
    const writeTextOk = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText: writeTextOk } });
    await expect(copyTextToClipboard("synthetic-test-value")).resolves.toBe(true);
    expect(writeTextOk).toHaveBeenCalledWith("synthetic-test-value");

    const writeTextFail = vi.fn().mockRejectedValue(new Error("denied"));
    vi.stubGlobal("navigator", { clipboard: { writeText: writeTextFail } });
    await expect(copyTextToClipboard("synthetic-test-value")).resolves.toBe(false);

    vi.stubGlobal("navigator", {});
    await expect(copyTextToClipboard("synthetic-test-value")).resolves.toBe(false);
  });
});
