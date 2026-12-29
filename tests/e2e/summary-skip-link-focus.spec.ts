import fs from "node:fs";
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";

const EVIDENCE_DIR =
  "/Users/imadprakoso/.gemini/antigravity/brain/6904e7aa-c695-4d11-8631-bc9830bfa008/phase4-5-evidence";

async function expectSkipLinkHidden(page: Page, contextLabel: string) {
  const skip = page.locator('a[href="#main-content"]');
  await expect(skip, `${contextLabel}: skip link should exist`).toHaveCount(1);
  const state = await page.evaluate(() => {
    const el = document.querySelector('a[href="#main-content"]');
    const rect = el ? el.getBoundingClientRect() : null;
    const active = document.activeElement;
    return {
      activeIsSkip: Boolean(active && el && active === el),
      width: rect?.width ?? 0,
      height: rect?.height ?? 0,
    };
  });
  expect(state.activeIsSkip, `${contextLabel}: skip link must NOT receive auto-focus`).toBe(
    false
  );
  expect(state.width, `${contextLabel}: skip link must stay visually hidden (width)`).toBeLessThanOrEqual(
    1
  );
  expect(state.height, `${contextLabel}: skip link must stay visually hidden (height)`).toBeLessThanOrEqual(
    1
  );
}

test.describe("Phase 4.5 — Authenticated Summary skip-link focus & placement", () => {
  test("never auto-focuses skip link on login/navigation, preserves keyboard Tab skip-to-content without obstructing DuitPlus logo, and keeps ID/EN & Light/Dark clean", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    const email = `p45-e2e-${Date.now()}@example.com`;
    const pw = `Phase45Pass!${Date.now()}`;
    const regRes = await page.request.post("/api/auth/register", {
      data: { email, password: pw, display_name: "P45 E2E" },
    });
    expect(regRes.status()).toBe(201);
    await page.request.post("/api/auth/logout");

    // 1. Click-submit login in EN -> / (Light mode)
    await page.goto("/login", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "EN", exact: true }).click();
    await page.fill("#login-email", email);
    await page.fill("#login-password", pw);
    await page.getByRole("button", { name: /Sign in to DuitPlus/i }).click();
    await page.waitForURL("**/");
    await page.waitForTimeout(350);
    await expectSkipLinkHidden(page, "after click-submit login (EN light)");
    await expect(page.locator("aside").filter({ hasText: "DuitPlus" }).first()).toBeVisible();
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "after-login-light.png"),
      clip: { x: 0, y: 0, width: 640, height: 300 },
    });

    // 2. Enter-submit login -> / (Light & Dark)
    await page.request.post("/api/auth/logout");
    await page.goto("/login", { waitUntil: "domcontentloaded" });
    await page.fill("#login-email", email);
    await page.fill("#login-password", pw);
    await page.locator("#login-password").press("Enter");
    await page.waitForURL("**/");
    await page.waitForTimeout(350);
    await expectSkipLinkHidden(page, "after Enter-submit login (EN light)");

    await page.getByRole("button", { name: /Use dark theme|Gunakan tema gelap/i }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.request.post("/api/auth/logout");
    await page.goto("/login", { waitUntil: "domcontentloaded" });
    await page.fill("#login-email", email);
    await page.fill("#login-password", pw);
    await page.locator("#login-password").press("Enter");
    await page.waitForURL("**/");
    await page.waitForTimeout(350);
    await expectSkipLinkHidden(page, "after Enter-submit login (dark)");
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "after-login-dark.png"),
      clip: { x: 0, y: 0, width: 640, height: 300 },
    });

    // Switch back to Light mode for tab-focus screenshot
    await page.getByRole("button", { name: /Use light theme|Gunakan tema terang/i }).click();
    await expect(page.locator("html")).not.toHaveClass(/dark/);

    // 3. Reload persistence
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(250);
    await expectSkipLinkHidden(page, "after page reload");

    // 4. Navigation round trips: History -> Summary, Settings -> Summary, Back/Forward
    await page.locator("aside").getByRole("link", { name: /History|Riwayat/i }).click();
    await page.waitForURL("**/transactions");
    await page.waitForTimeout(200);
    await expectSkipLinkHidden(page, "on /transactions");

    await page.locator("aside").getByRole("link", { name: /Summary|Ringkas/i }).first().click();
    await page.waitForURL("**/");
    await page.waitForTimeout(200);
    await expectSkipLinkHidden(page, "returning from History to Summary");

    await page.locator("aside").getByRole("link", { name: /Settings|Pengaturan/i }).click();
    await page.waitForURL("**/settings");
    await page.waitForTimeout(200);
    await expectSkipLinkHidden(page, "on /settings");

    await page.goBack();
    await page.waitForURL("**/");
    await page.waitForTimeout(200);
    await expectSkipLinkHidden(page, "after browser Back to Summary");

    await page.goForward();
    await page.waitForURL("**/settings");
    await page.waitForTimeout(200);
    await expectSkipLinkHidden(page, "after browser Forward to Settings");

    await page.locator("aside").getByRole("link", { name: /Summary|Ringkas/i }).first().click();
    await page.waitForURL("**/");
    await page.waitForTimeout(200);

    // 5. Intentional keyboard Tab reveals localized skip link beside sidebar (never overlapping w-60 brand logo)
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(250);
    await page.keyboard.press("Tab");
    const skip = page.locator('a[href="#main-content"]');
    await expect(skip).toBeFocused();
    await expect(skip).toHaveText("Skip to main content");
    const skipBoxEn = await skip.boundingBox();
    expect(skipBoxEn, "skip link should be visible on keyboard Tab").not.toBeNull();
    expect(skipBoxEn!.width).toBeGreaterThan(40);
    expect(skipBoxEn!.x, "desktop skip link must clear 240px sidebar").toBeGreaterThanOrEqual(240);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "after-tab-focus-light.png"),
      clip: { x: 0, y: 0, width: 640, height: 300 },
    });

    // Activating skip link moves focus to #main-content
    await page.keyboard.press("Enter");
    const mainFocused = await page.evaluate(() => document.activeElement?.id === "main-content");
    expect(mainFocused, "activating skip link must move focus to #main-content").toBe(true);

    // 6. Indonesian localization check on skip link
    await page.evaluate(() => window.localStorage.setItem("mtp-language", "id"));
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(250);
    await expectSkipLinkHidden(page, "after reload in ID");
    await page.keyboard.press("Tab");
    await expect(skip).toHaveText("Lewati ke konten utama");

    // 7. Mobile viewport (390px) navigation intact & skip link hidden
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(250);
    await expectSkipLinkHidden(page, "mobile 390px");
    await expect(page.getByRole("navigation", { name: /Navigasi ponsel/i })).toBeVisible();

    expect(consoleErrors).toEqual([]);
    await context.close();
  });
});
