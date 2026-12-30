import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { OFFICIAL_APPLE_SHORTCUT_URL } from "@/lib/shortcuts/official-shortcut";

const EVIDENCE_DIR =
  "/Users/imadprakoso/.gemini/antigravity/brain/6904e7aa-c695-4d11-8631-bc9830bfa008/phase5-7-evidence";

const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

test.describe("Phase 5.7 — Product Readiness & Minimalist User Onboarding", () => {
  test("verifies Settings Guide Hub, all 5 guides, Samsung optional guide, entitlements, i18n, theme, accessibility, overflow, and captures 10 screenshots", async ({
    browser,
  }) => {
    test.setTimeout(150_000);
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

    // --- Part A: Desktop context to register user & verify all 5 entries + Apple Shortcuts + Landing desktop ---
    const desktopCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const page = await desktopCtx.newPage();

    const pw = `Phase57Pass!${Date.now()}`;
    const email = `p57-${Date.now()}@example.com`;
    expect(
      (
        await page.request.post("/api/auth/register", {
          data: { email, password: pw, display_name: "P57 QA" },
        })
      ).status()
    ).toBe(201);

    const mutationRequests: string[] = [];
    page.on("request", (req) => {
      const p = new URL(req.url()).pathname;
      if (
        ["POST", "PUT", "PATCH", "DELETE"].includes(req.method()) &&
        (p.startsWith("/api/transactions") ||
          p.startsWith("/api/accounts") ||
          p.startsWith("/api/tokens") ||
          p.startsWith("/api/ai/") ||
          p.startsWith("/api/receipts") ||
          p.startsWith("/api/quick-capture"))
      ) {
        mutationRequests.push(`${req.method()} ${p}`);
      }
    });

    await page.goto("/settings", { waitUntil: "networkidle" });
    const hub = page.getByTestId("settings-guide-hub");
    await expect(hub).toBeVisible();
    await expect(hub).toContainText("Panduan DuitPlus");

    // 01: Settings Guide Hub (Light)
    await hub.scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "01-settings-guide-hub-light.png"),
    });

    // 02: Settings Guide Hub (Dark)
    await page.getByRole("button", { name: /Gunakan tema gelap/i }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.waitForTimeout(250);
    await hub.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "02-settings-guide-hub-dark.png"),
    });
    await page.getByRole("button", { name: /Gunakan tema terang/i }).click();
    await expect(page.locator("html")).not.toHaveClass(/dark/);

    // 04: Quick Capture Guide + launch preference sync with LaunchPreferenceRow
    const qcTrigger = page.getByTestId("guide-entry-quick-capture");
    await qcTrigger.click();
    await expect(page.getByTestId("guide-view-quick-capture")).toBeVisible();
    await page.waitForTimeout(260);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "04-quick-capture-guide.png"),
    });

    await page.getByTestId("guide-launch-quick-capture").click();
    expect(
      await page.evaluate(() => window.localStorage.getItem("mtp-pwa-launch-screen"))
    ).toBe("quick_capture");

    // 05: Samsung Optional Guide
    await page.getByTestId("guide-samsung-trigger").click();
    await expect(page.getByTestId("guide-view-samsung")).toBeVisible();
    await page.waitForTimeout(200);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "05-samsung-optional-guide.png"),
    });

    // Escape closes modal & restores focus to triggering button
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("guide-view-samsung")).toHaveCount(0);
    await page.waitForTimeout(220);
    await expect(qcTrigger).toBeFocused();
    await expect(page.getByTestId("launch-option-quick-capture")).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    // 06: Share Target Guide (non-entitled locked state, zero pricing/upgrade)
    await page.getByTestId("guide-entry-share-target").click();
    await expect(page.getByTestId("guide-view-share-target")).toBeVisible();
    await expect(page.getByTestId("guide-share-locked")).toBeVisible();
    const shareText = await page.getByTestId("guide-view-share-target").innerText();
    expect(shareText).not.toMatch(/harga|upgrade|langganan|gemini|api key/i);
    await page.waitForTimeout(260);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "06-share-target-guide.png"),
    });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);

    // 07: Offline Capture Guide (does NOT silently enable offline storage)
    await page.getByTestId("guide-entry-offline").click();
    await expect(page.getByTestId("guide-view-offline")).toBeVisible();
    await expect(page.getByTestId("guide-view-offline")).toContainText("Belum aktif");
    await expect(page.getByTestId("guide-view-offline")).toContainText(
      "Catatan sementara disimpan pada perangkat ini."
    );
    await page.waitForTimeout(260);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "07-offline-capture-guide.png"),
    });
    await page.getByTestId("guide-offline-open-setting").click();
    await page.waitForTimeout(300);
    await expect(page.getByTestId("offline-settings-status")).toContainText("Belum aktif");
    await expect(page.getByTestId("offline-settings-toggle")).toBeFocused();

    // 08: Apple Shortcuts Guide (official URL, zero token exposure)
    await page.getByTestId("guide-entry-apple-shortcuts").click();
    await expect(page.getByTestId("guide-view-apple-shortcuts")).toBeVisible();
    await expect(page.getByTestId("guide-shortcut-download")).toHaveAttribute(
      "href",
      OFFICIAL_APPLE_SHORTCUT_URL
    );
    const scText = await page.getByTestId("guide-view-apple-shortcuts").innerText();
    expect(scText).not.toMatch(/mtp_live_/i);
    await page.waitForTimeout(260);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "08-apple-shortcuts-guide.png"),
    });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);

    // Multi-viewport responsive check on /settings
    for (const width of [320, 390, 430, 768, 1280, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(overflow, `settings overflow at ${width}px`).toBe(false);
    }

    // EN localization spot-check
    await page.setViewportSize({ width: 1280, height: 844 });
    await page.getByRole("button", { name: "English", exact: true }).click();
    await expect(page.getByTestId("settings-guide-hub")).toContainText("DuitPlus Guide");
    await expect(page.getByTestId("offline-settings-status")).toContainText("Not enabled");
    await page.getByRole("button", { name: "Indonesia", exact: true }).click();

    expect(mutationRequests).toEqual([]);

    // Reduced-motion check
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.getByTestId("guide-entry-install").click();
    await expect(page.getByTestId("guide-view-install")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("guide-view-install")).toHaveCount(0);

    // --- Part B: Android Chrome UA context -> screenshot 03-mobile-installation-guide + platform adaptation ---
    const cookies = await desktopCtx.cookies();
    const androidCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      userAgent: ANDROID_UA,
    });
    await androidCtx.addCookies(cookies);
    const aPage = await androidCtx.newPage();
    await aPage.goto("/settings", { waitUntil: "networkidle" });
    await expect(aPage.getByTestId("guide-entry-install")).toBeVisible();
    await expect(aPage.getByTestId("guide-entry-share-target")).toBeVisible();
    await expect(aPage.getByTestId("guide-entry-apple-shortcuts")).toHaveCount(0);

    await aPage.getByTestId("guide-entry-install").click();
    await expect(aPage.getByTestId("guide-view-install")).toBeVisible();
    await expect(aPage.getByTestId("guide-view-install")).toContainText(
      "Buka menu browser"
    );
    await aPage.waitForTimeout(260);
    await aPage.screenshot({
      path: path.join(EVIDENCE_DIR, "03-mobile-installation-guide.png"),
    });
    await androidCtx.close();

    // --- Part C: iPhone Safari UA context -> shows Apple Shortcuts, hides Android Share Target ---
    const iosCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      userAgent: IPHONE_UA,
    });
    await iosCtx.addCookies(cookies);
    const iPage = await iosCtx.newPage();
    await iPage.goto("/settings", { waitUntil: "networkidle" });
    await expect(iPage.getByTestId("guide-entry-apple-shortcuts")).toBeVisible();
    await expect(iPage.getByTestId("guide-entry-share-target")).toHaveCount(0);
    await iPage.getByTestId("guide-entry-install").click();
    await expect(iPage.getByTestId("guide-view-install")).toContainText(
      "Ketuk Bagikan di Safari."
    );
    await iosCtx.close();

    // --- Part D: Standalone PWA hides redundant Install entry ---
    const standaloneCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      userAgent: ANDROID_UA,
    });
    await standaloneCtx.addCookies(cookies);
    await standaloneCtx.addInitScript(() => {
      const orig = window.matchMedia.bind(window);
      window.matchMedia = (q: string) => {
        if (q.includes("display-mode: standalone")) {
          return {
            matches: true,
            media: q,
            onchange: null,
            addEventListener: () => {},
            removeEventListener: () => {},
            addListener: () => {},
            removeListener: () => {},
            dispatchEvent: () => false,
          } as unknown as MediaQueryList;
        }
        return orig(q);
      };
    });
    const sPage = await standaloneCtx.newPage();
    await sPage.goto("/settings", { waitUntil: "networkidle" });
    await expect(sPage.getByTestId("guide-entry-install")).toHaveCount(0);
    await expect(sPage.getByTestId("pwa-install-panel")).toHaveCount(0);
    await standaloneCtx.close();
    await desktopCtx.close();

    // --- Part E: Public Landing Multi-Platform Showcase (Desktop & Mobile) ---
    const pubCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const lPage = await pubCtx.newPage();
    await lPage.goto("/", { waitUntil: "domcontentloaded" });
    const mp = lPage.locator("#platform-mobile");
    await mp.scrollIntoViewIfNeeded();
    await expect(mp.getByTestId("platform-panel-android")).toBeVisible();
    await expect(mp.getByTestId("platform-panel-iphone")).toBeVisible();
    await pageWaitSettle(lPage);
    await mp.screenshot({
      path: path.join(EVIDENCE_DIR, "09-landing-multi-platform-desktop.png"),
    });

    await lPage.setViewportSize({ width: 390, height: 844 });
    await lPage.evaluate(() => {
      const el = document.querySelector("#platform-mobile");
      if (el) {
        window.scrollTo({
          top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - 72),
          behavior: "instant",
        });
      }
    });
    await lPage.waitForTimeout(350);
    const mobileOverflow = await lPage.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(mobileOverflow).toBe(false);
    await mp.screenshot({
      path: path.join(EVIDENCE_DIR, "10-landing-multi-platform-mobile.png"),
    });
    await pubCtx.close();
  });
});

async function pageWaitSettle(page: import("@playwright/test").Page) {
  await page.waitForTimeout(450);
}
