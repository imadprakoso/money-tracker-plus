import { describe, expect, it } from "vitest";
import {
  deriveOfflineReadiness,
  getInstallGuideSteps,
  getInstallGuideTabFromPlatform,
  getVisibleGuideEntries,
} from "@/lib/onboarding/guide-config";
import { FAQ_ITEMS } from "@/lib/landing/demo-data";
import {
  OFFICIAL_APPLE_SHORTCUT_URL,
  OFFICIAL_APPLE_SHORTCUT_VERSION,
} from "@/lib/shortcuts/official-shortcut";

describe("Phase 5.7 — Onboarding & Offline Readiness helpers", () => {
  it("derives exact Section 8 offline readiness states and never reports ready solely from enabled=true", () => {
    expect(
      deriveOfflineReadiness({
        deviceState: null,
        trustStatus: "disabled",
        onlineHint: true,
        busy: true,
      })
    ).toEqual({
      state: "preparing",
      label: "Menyiapkan",
      tone: "muted",
    });

    expect(
      deriveOfflineReadiness({
        deviceState: { enabled: true },
        trustStatus: "allowed",
        onlineHint: true,
      })
    ).toEqual({
      state: "ready",
      label: "Siap digunakan offline",
      tone: "ready",
    });

    for (const nonAllowed of [
      "unprepared",
      "locked",
      "trust_expired",
      "unavailable",
    ] as const) {
      expect(
        deriveOfflineReadiness({
          deviceState: { enabled: true },
          trustStatus: nonAllowed,
          onlineHint: true,
        })
      ).toEqual({
        state: "connection_required",
        label: "Perlu koneksi internet",
        tone: "warning",
      });
    }

    expect(
      deriveOfflineReadiness({
        deviceState: null,
        trustStatus: "disabled",
        onlineHint: false,
      })
    ).toEqual({
      state: "connection_required",
      label: "Perlu koneksi internet",
      tone: "warning",
    });

    expect(
      deriveOfflineReadiness({
        deviceState: { enabled: false },
        trustStatus: "disabled",
        onlineHint: true,
      })
    ).toEqual({
      state: "not_enabled",
      label: "Belum aktif",
      tone: "muted",
    });
  });

  it("adapts visible guide entries by platform and installed/standalone state", () => {
    const androidChrome = getVisibleGuideEntries({
      platform: "android-chrome",
      isStandalone: false,
      isInstalled: false,
    }).map((e) => e.id);
    expect(androidChrome).toEqual([
      "install",
      "quick-capture",
      "share-target",
      "offline",
    ]);

    const androidSamsung = getVisibleGuideEntries({
      platform: "android-samsung",
      isStandalone: true,
      isInstalled: true,
    }).map((e) => e.id);
    expect(androidSamsung).toEqual(["quick-capture", "share-target", "offline"]);

    const ios = getVisibleGuideEntries({
      platform: "ios-safari",
      isStandalone: false,
      isInstalled: false,
    }).map((e) => e.id);
    expect(ios).toEqual([
      "install",
      "quick-capture",
      "offline",
      "apple-shortcuts",
    ]);

    const desktop = getVisibleGuideEntries({
      platform: "desktop",
      isStandalone: false,
      isInstalled: false,
    }).map((e) => e.id);
    expect(desktop).toEqual([
      "install",
      "quick-capture",
      "share-target",
      "offline",
      "apple-shortcuts",
    ]);

    const desktopInstalled = getVisibleGuideEntries({
      platform: "desktop",
      isStandalone: true,
      isInstalled: false,
    }).map((e) => e.id);
    expect(desktopInstalled).not.toContain("install");
  });

  it("returns strictly 3 short steps for every supported install platform", () => {
    for (const platform of [
      "android-chrome",
      "android-samsung",
      "ios-safari",
      "desktop",
      "other",
    ] as const) {
      const steps = getInstallGuideSteps(platform);
      expect(steps).toHaveLength(3);
      for (const s of steps) {
        expect(s.length).toBeGreaterThan(5);
        expect(s.length).toBeLessThanOrEqual(65);
      }
    }
    expect(getInstallGuideTabFromPlatform("ios-safari")).toBe("iphone");
    expect(getInstallGuideTabFromPlatform("android-chrome")).toBe("android");
    expect(getInstallGuideTabFromPlatform("android-samsung")).toBe("android");
    expect(getInstallGuideTabFromPlatform("desktop")).toBe("desktop");
  });

  it("keeps 8 concise FAQ items covering Android/iPhone, Install, Offline, Screenshots, and Drafts", () => {
    expect(FAQ_ITEMS).toHaveLength(8);
    const ids = FAQ_ITEMS.map((item) => item.id);
    expect(ids).toContain("android-iphone-support");
    expect(ids).toContain("how-to-install");
    expect(ids).toContain("offline-usage");
    expect(ids).toContain("payment-screenshot");
    expect(ids).toContain("drafts-affect-balance");

    for (const item of FAQ_ITEMS) {
      expect(item.answer.id.length).toBeLessThanOrEqual(220);
      expect(item.answer.en.length).toBeLessThanOrEqual(220);
    }

    expect(OFFICIAL_APPLE_SHORTCUT_URL).toBe(
      "https://www.icloud.com/shortcuts/a031c20724fd4cf0bb012589a4d44d19"
    );
    expect(OFFICIAL_APPLE_SHORTCUT_VERSION).toBe("v1.1");
  });
});
