import fs from "node:fs";
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";

const EVIDENCE_DIR =
  "/Users/imadprakoso/.gemini/antigravity/brain/6904e7aa-c695-4d11-8631-bc9830bfa008/phase4-global-polish-evidence";

async function revealAllSections(page: Page) {
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  const step = Math.max(400, Math.floor(height / 14));
  for (let y = 0; y <= height; y += step) {
    await page.evaluate((pos) => window.scrollTo({ top: pos, behavior: "instant" }), y);
    await page.waitForTimeout(120);
  }
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.waitForTimeout(450);
}

async function scrollSectionClear(page: Page, selector: string, offset = 72) {
  await page.evaluate(
    ({ sel, off }) => {
      const el = document.querySelector(sel);
      if (el) {
        window.scrollTo({
          top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - off),
          behavior: "instant",
        });
      }
    },
    { sel: selector, off: offset }
  );
  await page.waitForTimeout(420);
}

test.describe("DuitPlus Phase 4 — Global Visual Polish & Brand Consistency", () => {
  test("verifies global rhythm, sections, anchor clearance, login brand consistency, responsive viewports, hygiene, and captures all Phase 4 + regression deliverables", async ({
    browser,
  }) => {
    test.setTimeout(150_000);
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
      const p = new URL(req.url()).pathname;
      if (
        p === "/api/dashboard" ||
        p.startsWith("/api/transactions") ||
        p.startsWith("/api/accounts") ||
        p.startsWith("/api/reports") ||
        p.startsWith("/api/ai/") ||
        p.startsWith("/api/shortcut/")
      ) {
        forbiddenApiCalls.push(`${req.method()} ${p}`);
      }
    });

    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { level: 1, name: /Keuangan lebih teratur/i })
    ).toBeVisible();

    // Simplified desktop navbar: single primary CTA -> /login, zero Masuk button
    await expect(
      page.locator("header").getByRole("link", { name: /^Masuk$/i })
    ).toHaveCount(0);
    await expect(
      page.locator("header").getByRole("link", { name: /Mulai Sekarang/i }).first()
    ).toHaveAttribute("href", "/login");

    // Reveal every section so whileInView elements settle cleanly
    await revealAllSections(page);

    // Measure after-polish desktop document height
    const desktop1440Height = await page.evaluate(
      () => document.documentElement.scrollHeight
    );

    // Anchor navigation clearance check (#fitur, #cara-kerja, #faq)
    for (const [label, headingId] of [
      ["Fitur", "#features-heading"],
      ["Cara Kerja", "#cara-kerja"],
      ["FAQ", "#faq-heading"],
    ] as const) {
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      await page.getByRole("navigation", { name: /Navigasi utama/i }).getByRole("link", { name: label, exact: true }).click();
      await page.waitForTimeout(450);
      const top = await page.locator(headingId).evaluate((el) => el.getBoundingClientRect().top);
      expect(top, `Anchor ${label} should clear sticky 64px header`).toBeGreaterThanOrEqual(48);
    }

    // 01: Full landing desktop light
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.waitForTimeout(250);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "01-full-landing-desktop-light.png"),
      fullPage: true,
    });

    // Protected regression: Hero V2
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.waitForTimeout(200);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "reg-hero-v2.png"),
    });

    // 05: Interactive Transaction Demo (with contextual CTA after transaction)
    const demo = page.locator("#demo");
    await scrollSectionClear(page, "#demo");
    await demo.locator("#demo-description").fill("Kopi susu pagi");
    await demo.locator("#demo-amount").fill("28000");
    await demo.getByRole("button", { name: "Catat Pengeluaran" }).click();
    await expect(demo.getByTestId("demo-balance")).toContainText("Rp4.972.000");
    await expect(demo.getByTestId("demo-contextual-cta")).toBeVisible();
    await expect(demo.getByTestId("demo-contextual-cta")).toHaveAttribute(
      "href",
      "/login"
    );
    await page.waitForTimeout(350);
    await demo.screenshot({
      path: path.join(EVIDENCE_DIR, "05-interactive-transaction-demo.png"),
    });
    await demo.getByRole("button", { name: "Reset Demo" }).click();

    // 06: Feature Bento Grid (6 cards visible; compact category overview, zero duplicate 6-month chart)
    const fitur = page.locator("#fitur");
    await scrollSectionClear(page, "#fitur");
    expect(await fitur.locator("article").count()).toBe(6);
    await expect(fitur).toContainText(/Kenali kategori pengeluaran terbesar dalam satu pandangan\./i);
    await expect(fitur).toContainText("Rp5.150.000");
    await expect(fitur).toContainText("Makanan & Minuman");
    await expect(fitur.locator('[role="img"]')).toHaveCount(0);
    await expect(fitur).not.toContainText("+Rp4.350.000");
    await fitur.screenshot({
      path: path.join(EVIDENCE_DIR, "06-feature-bento-grid.png"),
    });

    // Protected regression: Apple Shortcuts Stages 3, 4, 5
    const sc = page.locator("#cara-kerja");
    await scrollSectionClear(page, "#cara-kerja");
    await sc.getByTestId("shortcut-stage-2").click();
    await page.waitForTimeout(300);
    await sc.screenshot({ path: path.join(EVIDENCE_DIR, "reg-shortcuts-stage-3.png") });
    await sc.getByTestId("shortcut-stage-3").click();
    await page.waitForTimeout(300);
    await sc.screenshot({ path: path.join(EVIDENCE_DIR, "reg-shortcuts-stage-4.png") });
    await sc.getByTestId("shortcut-stage-4").click();
    await page.waitForTimeout(300);
    await sc.screenshot({ path: path.join(EVIDENCE_DIR, "reg-shortcuts-stage-5.png") });

    // Protected regression: AI Receipt Scan final draft
    const receipt = page.locator("#scan-struk");
    await scrollSectionClear(page, "#scan-struk", 64);
    await receipt.getByTestId("receipt-account-option-BRI Demo").click();
    await receipt.getByTestId("receipt-scan-start").click();
    await expect(receipt.getByTestId("receipt-draft-preview")).toBeVisible({ timeout: 15_000 });
    await scrollSectionClear(page, "#scan-struk", 64);
    await receipt.screenshot({ path: path.join(EVIDENCE_DIR, "reg-receipt-final-draft.png") });
    await receipt.getByTestId("receipt-reset").click();

    // 07: Financial Insights
    const insights = page.locator("#wawasan");
    await scrollSectionClear(page, "#wawasan");
    await expect(insights).toContainText("+Rp4.350.000");
    await expect(insights).toContainText("46%");
    await page.waitForTimeout(450);
    await insights.screenshot({
      path: path.join(EVIDENCE_DIR, "07-financial-insights.png"),
    });

    // Protected regression: Multi-Device Showcase V2
    const multi = page.locator("#perangkat");
    await scrollSectionClear(page, "#perangkat");
    await multi.screenshot({ path: path.join(EVIDENCE_DIR, "reg-multidevice-v2.png") });

    // 08: Privacy & Control (5 user-friendly items, zero SHA-256)
    const privacy = page.locator("#privasi");
    await scrollSectionClear(page, "#privasi");
    expect(await privacy.locator("article").count()).toBe(5);
    await expect(privacy).not.toContainText(/SHA-256/i);
    await privacy.screenshot({
      path: path.join(EVIDENCE_DIR, "08-privacy-and-control.png"),
    });

    // FAQ assertions (8 questions, no jargon "saldo integer")
    const faq = page.locator("#faq");
    await scrollSectionClear(page, "#faq");
    expect(await faq.locator("h3 button").count()).toBe(8);
    await expect(faq).not.toContainText(/saldo integer/i);

    // 09: Final CTA + Footer
    const finalCta = page.locator("#mulai");
    await scrollSectionClear(page, "#mulai");
    await expect(finalCta).toContainText(/Mulai dari satu transaksi/i);
    await expect(finalCta.getByRole("link", { name: /Mulai Sekarang/i })).toHaveAttribute(
      "href",
      "/login"
    );
    await expect(finalCta.getByRole("link", { name: /^Masuk$/i })).toHaveCount(0);
    await finalCta.screenshot({
      path: path.join(EVIDENCE_DIR, "09-final-cta.png"),
    });

    // Ensure footer contains no fake legal/support links
    const footerHrefs = await page
      .locator("footer a")
      .evaluateAll((els) => els.map((e) => e.getAttribute("href")));
    expect(footerHrefs.every((h) => h && (h.startsWith("#") || h.startsWith("/login")))).toBe(true);

    // 02: Full landing desktop dark
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.getByRole("button", { name: /Gunakan tema gelap/i }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.waitForTimeout(300);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "02-full-landing-desktop-dark.png"),
      fullPage: true,
    });

    // Switch back to light for responsive overflow sweep across all 8 viewports
    await page.getByRole("button", { name: /Gunakan tema terang/i }).click();
    const widths = [320, 375, 390, 430, 768, 1024, 1440, 1920];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForTimeout(100);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(overflow, `landing overflow at ${width}px`).toBe(false);
    }

    // Mobile 390x844 Light & Dark fullPage + height
    await page.setViewportSize({ width: 390, height: 844 });
    await revealAllSections(page);
    const mobile390Height = await page.evaluate(
      () => document.documentElement.scrollHeight
    );
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "03-full-landing-mobile-light.png"),
      fullPage: true,
    });

    await page.getByRole("button", { name: /Buka menu navigasi/i }).click();
    await page.getByRole("button", { name: /Tema Gelap/i }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.getByRole("button", { name: /Tutup menu navigasi/i }).click();
    await page.waitForTimeout(280);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "04-full-landing-mobile-dark.png"),
      fullPage: true,
    });

    // Persist measured heights for before/after comparison
    fs.writeFileSync(
      path.join(EVIDENCE_DIR, "after-heights.json"),
      JSON.stringify({ desktop1440Height, mobile390Height }, null, 2)
    );
    console.log(
      "PHASE4_HEIGHTS:",
      JSON.stringify({ desktop1440Height, mobile390Height })
    );

    // 10 & 11: Login/Register Brand Consistency (Desktop Dark & Light + EN toggle)
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/login", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(250);
    const loginText = await page.locator("body").innerText();
    expect(loginText).not.toMatch(/Money Tracker\+/i);
    expect(loginText).not.toMatch(/Supabase Auth/i);
    expect(loginText).not.toMatch(/Masuk ke Ledger/i);
    await expect(page.getByRole("heading", { level: 1, name: "DuitPlus" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Masuk ke DuitPlus" })).toBeVisible();

    // Ensure dark mode for screenshot 11 (register view)
    if (!(await page.locator("html").evaluate((el) => el.classList.contains("dark")))) {
      await page.getByRole("button", { name: /tema gelap|dark/i }).click();
    }
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.getByRole("button", { name: "Daftar", exact: true }).click();
    await expect(page.getByRole("button", { name: "Buat Akun" })).toBeVisible();
    await page.waitForTimeout(220);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "11-login-register-dark.png"),
    });

    // Switch to light mode for screenshot 10 (login view)
    await page.getByRole("button", { name: /tema terang|light/i }).click();
    await expect(page.locator("html")).not.toHaveClass(/dark/);
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(page.getByRole("button", { name: "Masuk ke DuitPlus" })).toBeVisible();
    await page.waitForTimeout(220);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "10-login-register-light.png"),
    });

    // EN check on login
    await page.getByRole("button", { name: "Daftar", exact: true }).click();
    await page.getByRole("button", { name: "EN", exact: true }).click();
    await expect(page.getByRole("button", { name: "Create Account" })).toBeVisible();
    await page.getByRole("button", { name: "ID", exact: true }).click();

    // Hygiene assertions
    expect(forbiddenApiCalls).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(failedResponses).toEqual([]);

    await context.close();
  });
});
