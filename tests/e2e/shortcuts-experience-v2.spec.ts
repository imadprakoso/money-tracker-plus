import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { OFFICIAL_APPLE_SHORTCUT_URL } from "@/lib/shortcuts/official-shortcut";

const EVIDENCE_DIR =
  "/Users/imadprakoso/.gemini/antigravity/brain/6904e7aa-c695-4d11-8631-bc9830bfa008/shortcuts-v2-evidence";

test.describe("Apple Shortcuts Experience V2", () => {
  test("verifies all 5 stages, consistent BRI Demo draft data, controls, i18n, theme, responsive widths, zero API calls, and captures 8 screenshots", async ({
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
    const forbiddenApiCalls: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));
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

    await page.goto("/");
    const sc = page.locator("#cara-kerja");
    const phone = sc.getByTestId("shortcuts-phone-screen");

    // Official CTA hierarchy & removal of misleading "Atur Token Personal"
    await expect(sc.getByRole("link", { name: /Unduh Apple Shortcut/i })).toHaveAttribute(
      "href",
      OFFICIAL_APPLE_SHORTCUT_URL
    );
    await expect(sc.getByRole("link", { name: /Mulai menggunakan DuitPlus/i })).toHaveAttribute(
      "href",
      "/login?mode=register"
    );
    await expect(sc.getByText(/Atur Token Personal/i)).toHaveCount(0);

    // Stage 1: Open Shortcut menu
    await sc.scrollIntoViewIfNeeded();
    await sc.getByTestId("shortcut-stage-0").click();
    await expect(sc.getByTestId("shortcut-stage-0")).toHaveAttribute("aria-pressed", "true");
    await expect(sc.getByTestId("shortcuts-play-toggle")).toHaveAttribute("aria-pressed", "false");
    await expect(phone).toContainText("Pengeluaran");
    await expect(phone).toContainText("Pemasukan");
    await expect(phone).toContainText("Transfer");
    await expect(phone).toContainText("Scan Struk");
    await page.waitForTimeout(350);
    await sc.screenshot({ path: path.join(EVIDENCE_DIR, "05-stage-1-shortcut-menu.png") });

    // Stage 2: Account & Category (BRI Demo + Makanan & Minuman)
    await sc.getByTestId("shortcut-stage-1").click();
    await expect(phone).toContainText("BRI Demo");
    await expect(phone).toContainText("Makanan & Minuman");

    // Stage 3: Transaction Input (Rp35.000 + Kopi sore)
    await sc.getByTestId("shortcut-stage-2").click();
    await expect(phone).toContainText("Rp35.000");
    await expect(phone).toContainText("Kopi sore");
    await page.waitForTimeout(350);
    await sc.screenshot({ path: path.join(EVIDENCE_DIR, "06-stage-3-transaction-input.png") });

    // Stage 4: Draft Created Notification (NOT posted)
    await sc.getByTestId("shortcut-stage-3").click();
    await expect(phone).toContainText("Transaksi berhasil dicatat");
    await expect(phone).toContainText("Kopi sore");
    await expect(phone).toContainText("Rp35.000");
    await expect(phone).toContainText("Draf siap ditinjau");
    await expect(phone).toContainText("Saldo belum berubah");
    await page.waitForTimeout(450);
    await sc.screenshot({ path: path.join(EVIDENCE_DIR, "07-stage-4-draft-notification.png") });

    // Stage 5: Review in DuitPlus Drafts view
    await sc.getByTestId("shortcut-stage-4").click();
    await expect(phone).toContainText("Draf (1)");
    await expect(phone).toContainText("Kopi sore");
    await expect(phone).toContainText("BRI Demo");
    await expect(phone).toContainText("Makanan & Minuman");
    await expect(phone).toContainText("-Rp35.000");
    await expect(phone).toContainText("Draf");
    await page.waitForTimeout(420);
    await sc.screenshot({ path: path.join(EVIDENCE_DIR, "08-stage-5-duitplus-draft-review.png") });
    await sc.screenshot({ path: path.join(EVIDENCE_DIR, "01-shortcuts-desktop-1440-light.png") });

    // Dark mode preserves Stage 4 cleanly
    await page.getByRole("button", { name: /Gunakan tema gelap/i }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expect(sc.getByTestId("shortcut-stage-4")).toHaveAttribute("aria-pressed", "true");
    await page.waitForTimeout(250);
    await sc.screenshot({ path: path.join(EVIDENCE_DIR, "02-shortcuts-desktop-1440-dark.png") });

    // Language switch EN -> ID preserves Stage 4 & translates cleanly
    await page.getByRole("button", { name: "EN", exact: true }).click();
    await expect(sc.getByTestId("shortcut-stage-4")).toHaveAttribute("aria-pressed", "true");
    await expect(phone).toContainText("Afternoon coffee");
    await expect(phone).toContainText("Food & Beverages");
    await expect(sc.getByRole("link", { name: /Download Apple Shortcut/i })).toHaveAttribute(
      "href",
      OFFICIAL_APPLE_SHORTCUT_URL
    );
    await page.getByRole("button", { name: "ID", exact: true }).click();

    // Offscreen pause check: Replay starts playing, scrolling away pauses progression
    await sc.getByTestId("shortcuts-replay").click();
    await expect(sc.getByTestId("shortcut-stage-0")).toHaveAttribute("aria-pressed", "true");
    await expect(sc.getByTestId("shortcuts-play-toggle")).toHaveAttribute("aria-pressed", "true");
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(4200);
    await expect(sc.getByTestId("shortcut-stage-0")).toHaveAttribute("aria-pressed", "true");

    // Responsive check across all 8 viewports + >= 44px touch targets
    await page.getByRole("button", { name: /Gunakan tema terang/i }).click();
    await sc.scrollIntoViewIfNeeded();
    for (const width of [320, 375, 390, 430, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForTimeout(100);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(overflow, `shortcuts v2 overflow at ${width}px`).toBe(false);
    }

    // Verify interactive buttons have >= 44px height
    const stageBtnBox = await sc.getByTestId("shortcut-stage-0").boundingBox();
    expect(stageBtnBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    const playBtnBox = await sc.getByTestId("shortcuts-play-toggle").boundingBox();
    expect(playBtnBox?.height ?? 0).toBeGreaterThanOrEqual(44);

    // Mobile 390px screenshots (light & dark) — scroll cleanly below sticky header
    await page.setViewportSize({ width: 390, height: 844 });
    await sc.getByTestId("shortcut-stage-4").click();
    await page.evaluate(() => {
      const el = document.querySelector("#cara-kerja") as HTMLElement | null;
      if (el) window.scrollTo(0, el.offsetTop - 64);
    });
    await page.waitForTimeout(300);
    await sc.screenshot({ path: path.join(EVIDENCE_DIR, "03-shortcuts-mobile-390-light.png") });

    await page.getByRole("button", { name: /Buka menu navigasi/i }).click();
    await page.getByRole("button", { name: /Tema Gelap/i }).click();
    await page.getByRole("button", { name: /Tutup menu navigasi/i }).click();
    await page.evaluate(() => {
      const el = document.querySelector("#cara-kerja") as HTMLElement | null;
      if (el) window.scrollTo(0, el.offsetTop - 64);
    });
    await page.waitForTimeout(300);
    await sc.screenshot({ path: path.join(EVIDENCE_DIR, "04-shortcuts-mobile-390-dark.png") });

    // Reduced-motion mode disables autoplay cleanly while manual navigation works
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const reducedSc = page.locator("#cara-kerja");
    await reducedSc.scrollIntoViewIfNeeded();
    await expect(reducedSc.getByTestId("shortcuts-play-toggle")).toBeDisabled();
    await reducedSc.getByTestId("shortcut-stage-3").click();
    await expect(reducedSc.getByTestId("shortcuts-phone-screen")).toContainText("Draf siap ditinjau");

    expect(forbiddenApiCalls).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);

    await context.close();
  });
});
