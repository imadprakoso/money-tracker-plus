import { afterEach, describe, expect, it, vi } from "vitest";
import {
  copyTextToClipboard,
  DEFAULT_SHORTCUT_TOKEN_LABEL,
  OFFICIAL_APPLE_SHORTCUT_NAME,
  OFFICIAL_APPLE_SHORTCUT_URL,
  OFFICIAL_APPLE_SHORTCUT_VERSION,
  OFFICIAL_SHORTCUT_CAPABILITIES,
  OFFICIAL_SHORTCUT_INSTALL_STEPS,
  OFFICIAL_SHORTCUT_RELEASE_NOTES,
} from "@/lib/shortcuts/official-shortcut";
import { translate } from "@/components/i18n/translations";

describe("official Apple Shortcuts integration constants & helpers (v1.1)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uses the exact approved public v1.1 iCloud Shortcut URL with no credentials or query params", () => {
    expect(OFFICIAL_APPLE_SHORTCUT_URL).toBe(
      "https://www.icloud.com/shortcuts/c492ec6c5026449b941ffbdbab3e2852"
    );
    const parsed = new URL(OFFICIAL_APPLE_SHORTCUT_URL);
    expect(parsed.protocol).toBe("https:");
    expect(parsed.hostname).toBe("www.icloud.com");
    expect(parsed.search).toBe("");
    expect(parsed.hash).toBe("");
    expect(OFFICIAL_APPLE_SHORTCUT_VERSION).toBe("v1.1");
    expect(OFFICIAL_APPLE_SHORTCUT_NAME).toBe("Money Tracker+ Public v1.1");
    expect(DEFAULT_SHORTCUT_TOKEN_LABEL).toBe("iPhone Shortcut");
  });

  it("defines all 11 v1.1 capabilities, 8 installation steps, and 7 release note items with EN translations", () => {
    expect(OFFICIAL_SHORTCUT_CAPABILITIES).toHaveLength(11);
    expect(OFFICIAL_SHORTCUT_INSTALL_STEPS).toHaveLength(8);
    expect(OFFICIAL_SHORTCUT_RELEASE_NOTES.version).toBe("v1.1");
    expect(OFFICIAL_SHORTCUT_RELEASE_NOTES.changes).toHaveLength(7);

    for (const cap of OFFICIAL_SHORTCUT_CAPABILITIES) {
      expect(translate(cap, "en")).not.toBe(cap);
    }
    for (const step of OFFICIAL_SHORTCUT_INSTALL_STEPS) {
      expect(translate(step, "en")).not.toBe(step);
    }
    for (const change of OFFICIAL_SHORTCUT_RELEASE_NOTES.changes) {
      expect(translate(change, "en")).not.toBe(change);
    }
    expect(translate(OFFICIAL_SHORTCUT_RELEASE_NOTES.releaseDate, "en")).toBe(
      "December 25, 2026"
    );
    expect(translate(OFFICIAL_SHORTCUT_RELEASE_NOTES.title, "en")).toBe(
      "Dynamic Accounts, Categories & Transfers"
    );
    expect(translate("Catatan Rilis", "en")).toBe("Release Notes");
    expect(translate("Dapatkan Apple Shortcut", "en")).toBe("Get Apple Shortcut");
    expect(translate("Panduan Pemasangan", "en")).toBe("Installation guide");
    expect(translate("Detail Teknis / Pengembang", "en")).toBe(
      "Advanced / Developer Details"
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
