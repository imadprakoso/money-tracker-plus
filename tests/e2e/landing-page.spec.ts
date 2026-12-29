import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { OFFICIAL_APPLE_SHORTCUT_URL } from "@/lib/shortcuts/official-shortcut";

const EVIDENCE_DIR =
  "/Users/imadprakoso/.gemini/antigravity/brain/6904e7aa-c695-4d11-8631-bc9830bfa008/landing-v1-evidence";

test.describe("DuitPlus Public Landing Page V1", () => {
  test("renders public landing without financial/AI API calls, supports interactive demos, i18n, theme, responsive widths, and auth regression", async ({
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
        url.pathname.startsWith("/api/ai/") ||
        url.pathname.startsWith("/api/shortcut/")
      ) {
        forbiddenApiCalls.push(`${req.method()} ${url.pathname}`);
      }
    });

    // 1. Unauthenticated root shows DuitPlus landing page (no redirect to /login)
    await page.goto("/");
    expect(new URL(page.url()).pathname).toBe("/");
    await expect(
      page.getByRole("heading", { level: 1, name: /Keuangan lebih teratur/i })
    ).toBeVisible();
    await expect(page).toHaveTitle(/DuitPlus/i);

    // Screenshot desktop light
    await page.waitForTimeout(300);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "01-landing-desktop-1440-light.png"),
    });

    // 2. Interactive Transaction Demo: expense, income, validation, reset
    const demo = page.locator("#demo");
    await demo.scrollIntoViewIfNeeded();
    await expect(demo.getByTestId("demo-balance")).toContainText("Rp5.000.000");

    // Reject invalid zero amount
    await demo.locator("#demo-amount").fill("0");
    await demo.getByRole("button", { name: "Catat Pengeluaran" }).click();
    await expect(demo.getByRole("alert")).toBeVisible();

    // Reject negative amount
    await demo.locator("#demo-amount").fill("-5000");
    await demo.getByRole("button", { name: "Catat Pengeluaran" }).click();
    await expect(demo.getByRole("alert")).toBeVisible();

    // Valid expense Rp28.000
    await demo.locator("#demo-description").fill("Kopi pagi");
    await demo.locator("#demo-amount").fill("28000");
    await demo.getByRole("button", { name: "Catat Pengeluaran" }).click();
    await expect(demo.getByTestId("demo-balance")).toContainText("Rp4.972.000");
    await expect(demo.getByTestId("demo-expense")).toContainText("Rp28.000");
    await expect(demo.getByTestId("demo-history")).toContainText("Kopi pagi");

    // Valid income Rp5.000.000
    await demo.getByRole("button", { name: "Pemasukan", exact: true }).click();
    await demo.getByRole("button", { name: "Catat Pemasukan" }).click();
    await expect(demo.getByTestId("demo-balance")).toContainText("Rp9.972.000");
    await expect(demo.getByTestId("demo-income")).toContainText("Rp5.000.000");

    // Reset Demo restores initial state
    await demo.getByRole("button", { name: "Reset Demo" }).click();
    await expect(demo.getByTestId("demo-balance")).toContainText("Rp5.000.000");
    await expect(demo.getByTestId("demo-income")).toContainText("Rp0");
    await expect(demo.getByTestId("demo-expense")).toContainText("Rp0");
    await expect(demo.getByTestId("demo-empty")).toBeVisible();
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "05-landing-demo-light.png"),
    });

    // 3. Apple Shortcuts experience V2: stages, replay & official Shortcut link
    const sc = page.locator("#cara-kerja");
    await sc.scrollIntoViewIfNeeded();
    await sc.getByTestId("shortcut-stage-2").click();
    await expect(sc.getByTestId("shortcut-stage-2")).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await sc.getByTestId("shortcuts-replay").click();
    await expect(sc.getByTestId("shortcut-stage-0")).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    const officialLink = sc.getByRole("link", { name: /Unduh Apple Shortcut/i });
    await expect(officialLink).toHaveAttribute("href", OFFICIAL_APPLE_SHORTCUT_URL);

    // 4. AI Receipt Scan V2 simulation: user selects BRI Demo -> simulates -> verifies draft
    const receipt = page.locator("#scan-struk");
    await receipt.scrollIntoViewIfNeeded();
    await receipt.getByTestId("receipt-account-option-BRI Demo").click();
    await receipt.getByTestId("receipt-scan-start").click();
    await expect(receipt.getByTestId("receipt-draft-preview")).toBeVisible({
      timeout: 15_000,
    });
    await expect(receipt.getByTestId("receipt-merchant")).toContainText("Coffee House");
    await expect(receipt.getByTestId("receipt-amount")).toContainText("Rp60.000");
    await expect(receipt.getByTestId("receipt-account")).toContainText("BRI Demo");
    await receipt.getByTestId("receipt-reset").click();
    await expect(receipt.getByTestId("receipt-scan-start")).toBeVisible();

    // Capture Financial Insights screenshot (verify bar chart fills render crisply)
    const insights = page.locator("#wawasan");
    await insights.scrollIntoViewIfNeeded();
    await page.waitForTimeout(750);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "06-landing-insights-light.png"),
    });

    // 5. FAQ accordion toggle
    const faq = page.locator("#faq");
    await faq.scrollIntoViewIfNeeded();
    const faqBtn = faq.getByRole("button", { name: /Apakah draf transaksi langsung memengaruhi saldo/i });
    await faqBtn.click();
    await expect(faqBtn).toHaveAttribute("aria-expanded", "true");
    await faqBtn.click();
    await expect(faqBtn).toHaveAttribute("aria-expanded", "false");

    // 6. Theme switching (Dark mode) + screenshot
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole("button", { name: /Gunakan tema gelap/i }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.waitForTimeout(250);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "02-landing-desktop-1440-dark.png"),
    });

    // 7. Language switching (EN -> ID)
    await page.getByRole("button", { name: "EN", exact: true }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: /Less effort/i })
    ).toBeVisible();
    await expect(page.getByRole("link", { name: /Get Started/i }).first()).toBeVisible();
    await page.getByRole("button", { name: "ID", exact: true }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: /Keuangan lebih teratur/i })
    ).toBeVisible();

    // Switch back to light for responsive checks
    await page.getByRole("button", { name: /Gunakan tema terang/i }).click();

    // 8. Responsive overflow sweep across all 8 required viewports
    const widths = [320, 375, 390, 430, 768, 1024, 1440, 1920];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForTimeout(120);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(overflow, `landing overflow at ${width}px`).toBe(false);
    }

    // 9. Mobile menu + screenshots (390px light & dark)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(200);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "03-landing-mobile-390-light.png"),
    });
    await page.getByRole("button", { name: /Buka menu navigasi/i }).click();
    await expect(page.locator("#landing-mobile-menu")).toBeVisible();
    await page.getByRole("button", { name: /Tema Gelap/i }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.getByRole("button", { name: /Tutup menu navigasi/i }).click();
    await page.waitForTimeout(200);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "04-landing-mobile-390-dark.png"),
    });

    // 10. Simplified primary CTA links to /login (defaults to Masuk), and Register tab remains accessible
    await page.locator("header").getByRole("link", { name: "Mulai Sekarang", exact: true }).click();
    await page.waitForURL("**/login");
    await expect(page.getByRole("button", { name: "Masuk", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await page.goto("/login?mode=register");
    await expect(page.getByRole("button", { name: "Daftar", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    // 11. Reduced motion completes receipt simulation instantly
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const reducedReceipt = page.locator("#scan-struk");
    await reducedReceipt.scrollIntoViewIfNeeded();
    await reducedReceipt.getByRole("button", { name: "Simulasikan Scan" }).click();
    await expect(reducedReceipt.getByTestId("receipt-draft-preview")).toBeVisible();

    // 12. Zero forbidden API calls, console errors, page errors, or 4xx/5xx responses across ALL public landing flows
    expect(forbiddenApiCalls).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(failedResponses).toEqual([]);

    // 13. Protected route still redirects unauthenticated users fail-closed
    await page.goto("/transactions");
    await page.waitForURL("**/login");

    // 14. Authenticated user visiting / still lands on Summary dashboard
    const email = `landing-auth-${Date.now()}@example.com`;
    const regRes = await page.request.post("/api/auth/register", {
      data: { email, password: "LandingPass123!", display_name: "Landing Auth" },
    });
    expect(regRes.status()).toBe(201);
    await page.goto("/");
    await expect(page.getByTestId("kpi-total-balance")).toBeVisible();

    await context.close();
  });
});
