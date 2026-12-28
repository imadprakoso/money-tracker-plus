import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";

const EVIDENCE_DIR =
  "/Users/imadprakoso/.gemini/antigravity/brain/6904e7aa-c695-4d11-8631-bc9830bfa008/hero-showcase-v2-evidence";

const BEFORE_HERO_PATH = path.join(EVIDENCE_DIR, "before-hero-v1-desktop-1440-light.png");

test.describe("DuitPlus Phase 3 — Hero & Multi-Device Product Showcase V2", () => {
  test("verifies typography, CTAs, above-the-fold layout, non-focusable previews, responsive geometry, themes, i18n, reduced motion, and captures all 11 visual deliverables", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedResponses: string[] = [];
    const forbiddenApiCalls: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("response", (res) => {
      if (res.status() >= 400 && !res.url().includes("favicon")) {
        failedResponses.push(`${res.status()} ${res.url()}`);
      }
    });
    page.on("request", (req) => {
      const url = new URL(req.url());
      if (
        url.pathname === "/api/dashboard" ||
        url.pathname.startsWith("/api/transactions") ||
        url.pathname.startsWith("/api/accounts") ||
        url.pathname.startsWith("/api/reports") ||
        url.pathname.startsWith("/api/ai/") ||
        url.pathname.startsWith("/api/shortcut/")
      ) {
        forbiddenApiCalls.push(`${req.method()} ${url.pathname}`);
      }
    });

    // 1. Load Hero at 1440x900 Light — capture initial motion state immediately
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { level: 1, name: /Keuangan lebih teratur/i })
    ).toBeVisible();
    await page.waitForTimeout(80);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "motion-01-initial.png"),
    });

    // Wait for entrance motion to settle cleanly
    await page.waitForTimeout(800);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "motion-02-settled.png"),
    });

    // Permanent V1 hero badge must be removed
    await expect(page.locator("#top")).not.toContainText(/Sebelumnya Money Tracker\+/i);

    // LCP-safe H1 must be opacity 1
    const h1Opacity = await page
      .locator("#hero-heading")
      .evaluate((el) => Number.parseFloat(getComputedStyle(el).opacity));
    expect(h1Opacity).toBe(1);

    // Primary and Secondary CTAs
    const primaryCta = page.locator("#top").getByRole("link", { name: /Mulai Sekarang/i });
    const secondaryCta = page.locator("#top").getByRole("link", { name: /Coba Demo/i });
    await expect(primaryCta).toHaveAttribute("href", "/login?mode=register");
    await expect(secondaryCta).toHaveAttribute("href", "#demo");

    // Touch targets >= 44px
    const primaryBox = await primaryCta.boundingBox();
    const secondaryBox = await secondaryCta.boundingBox();
    expect(primaryBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(secondaryBox?.height ?? 0).toBeGreaterThanOrEqual(44);

    // Above-the-fold check at 1440x900: H1, CTAs, and desktop Total Balance Rp18.450.000 visible inside 900px
    const desktopShowcase = page.getByTestId("hero-desktop-showcase");
    const mobileShowcase = page.getByTestId("hero-mobile-showcase");
    await expect(desktopShowcase).toBeVisible();
    await expect(mobileShowcase).toBeHidden();

    const balanceBox = await page.getByTestId("hero-showcase-total-balance").boundingBox();
    expect(balanceBox, "Hero showcase total balance should be visible").not.toBeNull();
    expect(
      (balanceBox?.y ?? 9999) + (balanceBox?.height ?? 0),
      "Total Balance should appear above the 900px fold on 1440x900"
    ).toBeLessThanOrEqual(900);

    // Zero fake keyboard-focusable elements inside decorative showcases
    for (const testId of [
      "hero-desktop-showcase",
      "hero-mobile-showcase",
      "multidevice-desktop-stage",
      "multidevice-mobile-stage",
    ]) {
      const focusableCount = await page
        .getByTestId(testId)
        .locator('a, button, input, select, textarea, [tabindex]:not([tabindex="-1"])')
        .count();
      expect(focusableCount, `${testId} must contain zero focusable controls`).toBe(0);
    }

    // 01: Hero Desktop Light 1440x900
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "01-hero-desktop-light-1440.png"),
    });

    // 05: Desktop Showcase Closeup
    await desktopShowcase.scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "motion-03-scrolled.png"),
    });
    await desktopShowcase.screenshot({
      path: path.join(EVIDENCE_DIR, "05-desktop-showcase-closeup.png"),
    });

    // Multi-Device Desktop Light (#perangkat)
    const multiSection = page.locator("#perangkat");
    const multiDesktopStage = page.getByTestId("multidevice-desktop-stage");
    await multiSection.scrollIntoViewIfNeeded();
    await page.waitForTimeout(750);
    await expect(multiDesktopStage).toBeVisible();
    await expect(
      multiSection.getByRole("heading", { name: /Keuanganmu, di mana pun kamu berada/i })
    ).toBeVisible();
    await multiSection.screenshot({
      path: path.join(EVIDENCE_DIR, "07-multidevice-desktop-light.png"),
    });

    // Verify secondary CTA #demo scrolls directly into #demo section
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.waitForTimeout(150);
    await secondaryCta.click();
    await page.waitForTimeout(450);
    const demoTop = await page.locator("#demo").evaluate((el) => el.getBoundingClientRect().top);
    expect(Math.abs(demoTop)).toBeLessThan(220);

    // 02 & 08: Dark Mode Desktop Screenshots
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.getByRole("button", { name: /Gunakan tema gelap/i }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.waitForTimeout(300);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "02-hero-desktop-dark-1440.png"),
    });

    await multiSection.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await multiSection.screenshot({
      path: path.join(EVIDENCE_DIR, "08-multidevice-desktop-dark.png"),
    });

    // EN Localization check
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.getByRole("button", { name: "EN", exact: true }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: /Less effort/i })
    ).toBeVisible();
    await expect(page.locator("#top").getByRole("link", { name: /Get Started/i })).toHaveAttribute(
      "href",
      "/login?mode=register"
    );
    await expect(page.locator("#top").getByRole("link", { name: /Try Demo/i })).toHaveAttribute(
      "href",
      "#demo"
    );
    await expect(multiSection).toContainText(/Your finances, wherever you are/i);
    await page.getByRole("button", { name: "ID", exact: true }).click();
    await page.getByRole("button", { name: /Gunakan tema terang/i }).click();

    // Responsive overflow sweep across all 8 viewports
    const widths = [320, 375, 390, 430, 768, 1024, 1440, 1920];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForTimeout(100);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(overflow, `horizontal overflow at ${width}px`).toBe(false);
    }

    // Mobile 390x844 Light & Dark + Closeup
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.waitForTimeout(300);
    await expect(mobileShowcase).toBeVisible();
    await expect(desktopShowcase).toBeHidden();
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "03-hero-mobile-light-390.png"),
    });
    await mobileShowcase.screenshot({
      path: path.join(EVIDENCE_DIR, "06-mobile-showcase-closeup.png"),
    });

    await page.evaluate(() => {
      const el = document.querySelector("#perangkat");
      if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 64, behavior: "instant" });
    });
    await page.waitForTimeout(600);
    await expect(page.getByTestId("multidevice-mobile-stage")).toBeVisible();
    await multiSection.screenshot({
      path: path.join(EVIDENCE_DIR, "09-multidevice-mobile-light.png"),
    });

    // Switch mobile to dark mode via menu
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.getByRole("button", { name: /Buka menu navigasi/i }).click();
    await page.getByRole("button", { name: /Tema Gelap/i }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.getByRole("button", { name: /Tutup menu navigasi/i }).click();
    await page.waitForTimeout(250);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "04-hero-mobile-dark-390.png"),
    });

    await page.evaluate(() => {
      const el = document.querySelector("#perangkat");
      if (el) {
        const top = el.getBoundingClientRect().top + window.scrollY;
        window.scrollTo({ top: top + 480, behavior: "instant" });
      }
    });
    await page.waitForTimeout(350);
    await page.evaluate(() => {
      const el = document.querySelector("#perangkat");
      if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 64, behavior: "instant" });
    });
    await page.waitForTimeout(450);
    await multiSection.screenshot({
      path: path.join(EVIDENCE_DIR, "10-multidevice-mobile-dark.png"),
    });

    // Reduced motion check
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await expect(page.getByTestId("hero-showcase-total-balance")).toBeVisible();

    // Build 11-hero-before-after-comparison.png using preserved V1 screenshot and new V2 screenshot
    if (fs.existsSync(BEFORE_HERO_PATH)) {
      const beforeData = `data:image/png;base64,${fs.readFileSync(BEFORE_HERO_PATH).toString("base64")}`;
      const afterData = `data:image/png;base64,${fs
        .readFileSync(path.join(EVIDENCE_DIR, "01-hero-desktop-light-1440.png"))
        .toString("base64")}`;
      const compPage = await context.newPage();
      await compPage.setViewportSize({ width: 1600, height: 640 });
      await compPage.setContent(`
        <!doctype html>
        <html>
          <body style="margin:0;padding:24px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,Inter,sans-serif;color:#18181b;">
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:20px;align-items:start;">
              <div style="background:#fff;border:1px solid #d4d4d8;border-radius:16px;padding:14px;box-shadow:0 6px 20px rgba(0,0,0,0.06);">
                <div style="font-size:13px;font-weight:700;margin-bottom:10px;letter-spacing:-0.01em;">BEFORE — Landing Hero V1 (1440×900 Light)</div>
                <img src="${beforeData}" style="width:100%;height:auto;border-radius:10px;border:1px solid #e4e4e7;display:block;" />
              </div>
              <div style="background:#fff;border:1px solid #d4d4d8;border-radius:16px;padding:14px;box-shadow:0 6px 20px rgba(0,0,0,0.06);">
                <div style="font-size:13px;font-weight:700;margin-bottom:10px;letter-spacing:-0.01em;">AFTER — Hero & Product Showcase V2 (1440×900 Light)</div>
                <img src="${afterData}" style="width:100%;height:auto;border-radius:10px;border:1px solid #e4e4e7;display:block;" />
              </div>
            </div>
          </body>
        </html>
      `);
      await compPage.waitForTimeout(200);
      await compPage.screenshot({
        path: path.join(EVIDENCE_DIR, "11-hero-before-after-comparison.png"),
        fullPage: true,
      });
      await compPage.close();
    }

    // Hygiene assertions
    expect(forbiddenApiCalls).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(failedResponses).toEqual([]);

    await context.close();
  });
});
