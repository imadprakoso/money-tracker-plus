import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";

const EVIDENCE_DIR =
  "/Users/imadprakoso/.gemini/antigravity/brain/6904e7aa-c695-4d11-8631-bc9830bfa008/receipt-scan-v2-evidence";

test.describe("AI Receipt Scan Experience V2", () => {
  test("verifies all 5 stages, 3 accounts, pause/resume, offscreen pause, reduced motion, geometry stability, i18n, theme, zero API calls, and captures 10 QA images", async ({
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
        url.pathname.startsWith("/api/receipts") ||
        url.pathname.startsWith("/api/ai/") ||
        url.pathname.startsWith("/api/shortcut/")
      ) {
        forbiddenApiCalls.push(`${req.method()} ${url.pathname}`);
      }
    });

    await page.goto("/");
    const section = page.locator("#scan-struk");
    const showcase = section.getByTestId("receipt-showcase");
    const receipt = section.getByTestId("physical-receipt");
    const resultPanel = section.getByTestId("receipt-result-panel");

    // 1. Does NOT auto-start when scrolled into viewport
    await page.evaluate(() => {
      const el = document.querySelector("#scan-struk") as HTMLElement | null;
      if (el) window.scrollTo(0, Math.max(0, el.offsetTop - 72));
    });
    await page.waitForTimeout(1200);
    await expect(showcase).toHaveAttribute("data-stage", "ready");
    await expect(receipt).toContainText("COFFEE HOUSE");
    await expect(receipt).toContainText("Rp60.000");

    // Capture 01 (Desktop Light Initial)
    await section.screenshot({ path: path.join(EVIDENCE_DIR, "01-desktop-light-initial.png") });
    const initialShowcaseBox = (await showcase.boundingBox())!;

    // Capture 02 (Desktop Dark Initial)
    await page.getByRole("button", { name: /Gunakan tema gelap/i }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.waitForTimeout(250);
    await section.screenshot({ path: path.join(EVIDENCE_DIR, "02-desktop-dark-initial.png") });
    await page.getByRole("button", { name: /Gunakan tema terang/i }).click();
    await page.waitForTimeout(200);

    // 2. Test switching between all 3 demo accounts in ready state
    await section.getByTestId("receipt-account-option-Dompet Tunai Demo").click();
    await expect(section.getByTestId("receipt-ready-account")).toContainText("Dompet Tunai Demo");
    await section.getByTestId("receipt-account-option-BRI Demo").click();
    await expect(section.getByTestId("receipt-ready-account")).toContainText("BRI Demo");

    // 3. Start simulation -> verify Stage 2 (Scanning beam) & account selector locked
    await section.getByTestId("receipt-scan-start").click();
    await expect(showcase).toHaveAttribute("data-stage", "scanning");
    await expect(section.getByTestId("receipt-account-option-BCA Demo")).toBeDisabled();
    await page.waitForTimeout(550);
    const beamShotPath = path.join(EVIDENCE_DIR, "05-active-scanning-beam.png");
    await section.screenshot({ path: beamShotPath });
    const scanningBox = (await showcase.boundingBox())!;

    // Verify Pause & Resume
    await section.getByTestId("receipt-play-toggle").click();
    await expect(section.getByTestId("receipt-play-toggle")).toHaveAttribute("aria-pressed", "true");
    await page.waitForTimeout(1600);
    await expect(showcase).toHaveAttribute("data-stage", "scanning");
    await section.getByTestId("receipt-play-toggle").click();

    // 4. Wait for Stage 3 (Extracting) & capture field detection + structured extraction
    await expect(showcase).toHaveAttribute("data-stage", "extracting", { timeout: 5000 });
    await page.waitForTimeout(1800);
    const detectShotPath = path.join(EVIDENCE_DIR, "06-receipt-field-detection.png");
    await receipt.screenshot({ path: detectShotPath });
    const extractShotPath = path.join(EVIDENCE_DIR, "07-structured-extraction-results.png");
    await resultPanel.screenshot({ path: extractShotPath });
    await expect(section.getByTestId("receipt-merchant")).toContainText("COFFEE HOUSE");

    // 5. Wait for Stage 4 (User Account Confirmation) & capture
    await expect(showcase).toHaveAttribute("data-stage", "account_confirm", { timeout: 6000 });
    await expect(section.getByTestId("receipt-account-confirm")).toContainText("BRI Demo");
    await expect(section.getByTestId("receipt-account-confirm")).toContainText(
      "AI membaca struk. Kamu menentukan akunnya."
    );
    await page.waitForTimeout(300);
    const confirmShotPath = path.join(EVIDENCE_DIR, "08-selected-account-confirmation.png");
    await section.screenshot({ path: confirmShotPath });

    // 6. Wait for Stage 5 (Final DuitPlus Draft) & capture
    await expect(showcase).toHaveAttribute("data-stage", "draft_ready", { timeout: 5000 });
    await expect(section.getByTestId("receipt-draft-preview")).toContainText("Coffee House");
    await expect(section.getByTestId("receipt-draft-preview")).toContainText("BRI Demo");
    await expect(section.getByTestId("receipt-draft-preview")).toContainText("-Rp60.000");
    await expect(section.getByTestId("receipt-draft-preview")).toContainText("Draf");
    await expect(section).toContainText("Saldo belum berubah.");
    await page.waitForTimeout(350);
    const draftShotPath = path.join(EVIDENCE_DIR, "09-final-duitplus-draft.png");
    await section.screenshot({ path: draftShotPath });
    const doneBox = (await showcase.boundingBox())!;

    // Verify stable showcase width across ready -> scanning -> draft_ready (<= 1px)
    expect(Math.abs(scanningBox.width - initialShowcaseBox.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(doneBox.width - initialShowcaseBox.width)).toBeLessThanOrEqual(1);

    // 7. Switching account after completion cleanly resets to ready with new account
    await section.getByTestId("receipt-account-option-BCA Demo").click();
    await expect(showcase).toHaveAttribute("data-stage", "ready");
    await expect(section.getByTestId("receipt-ready-account")).toContainText("BCA Demo");

    // 8. Offscreen pause check: start scan, scroll away, verify it does not advance past scanning
    await section.getByTestId("receipt-scan-start").click();
    await expect(showcase).toHaveAttribute("data-stage", "scanning");
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(2400);
    await expect(showcase).toHaveAttribute("data-stage", "scanning");
    await page.evaluate(() => {
      const el = document.querySelector("#scan-struk") as HTMLElement | null;
      if (el) window.scrollTo(0, Math.max(0, el.offsetTop - 72));
    });
    await section.getByTestId("receipt-reset").click();
    await expect(showcase).toHaveAttribute("data-stage", "ready");

    // 9. English localization check
    await page.getByRole("button", { name: "EN", exact: true }).click();
    await expect(section).toContainText("From receipt to transaction.");
    await expect(section.getByTestId("receipt-account-option-Dompet Tunai Demo")).toContainText(
      "Cash Wallet Demo"
    );
    await expect(section.getByTestId("receipt-scan-start")).toContainText("Simulate Scan");
    await page.getByRole("button", { name: "ID", exact: true }).click();

    // 10. Responsive check across all 8 required viewports + >= 44px touch targets
    for (const width of [320, 375, 390, 430, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForTimeout(100);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(overflow, `receipt v2 page overflow at ${width}px`).toBe(false);
    }
    const startBtnBox = await section.getByTestId("receipt-scan-start").boundingBox();
    expect(startBtnBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    const accBtnBox = await section.getByTestId("receipt-account-option-BRI Demo").boundingBox();
    expect(accBtnBox?.height ?? 0).toBeGreaterThanOrEqual(44);

    // Capture 03 & 04 (Mobile 390px Light & Dark)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => {
      const el = document.querySelector("#scan-struk") as HTMLElement | null;
      if (el) window.scrollTo(0, Math.max(0, el.offsetTop - 64));
    });
    await page.waitForTimeout(250);
    await section.screenshot({ path: path.join(EVIDENCE_DIR, "03-mobile-390-light.png") });

    await page.getByRole("button", { name: /Buka menu navigasi/i }).click();
    await page.getByRole("button", { name: /Tema Gelap/i }).click();
    await page.getByRole("button", { name: /Tutup menu navigasi/i }).click();
    await page.evaluate(() => {
      const el = document.querySelector("#scan-struk") as HTMLElement | null;
      if (el) window.scrollTo(0, Math.max(0, el.offsetTop - 64));
    });
    await page.waitForTimeout(250);
    await section.screenshot({ path: path.join(EVIDENCE_DIR, "04-mobile-390-dark.png") });

    // 11. Reduced motion completes immediately on click
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    const rSec = page.locator("#scan-struk");
    await page.evaluate(() => {
      const el = document.querySelector("#scan-struk") as HTMLElement | null;
      if (el) window.scrollTo(0, Math.max(0, el.offsetTop - 72));
    });
    await rSec.getByTestId("receipt-account-option-Dompet Tunai Demo").click();
    await rSec.getByTestId("receipt-scan-start").click();
    await expect(rSec.getByTestId("receipt-showcase")).toHaveAttribute("data-stage", "draft_ready");
    await expect(rSec.getByTestId("receipt-draft-preview")).toContainText("Dompet Tunai Demo");

    // 12. Build sequential storyboard comparison (Scan -> Extract -> Account -> Draft)
    const compPage = await context.newPage();
    await compPage.setViewportSize({ width: 1200, height: 520 });
    const toDataUrl = (filePath: string) =>
      `data:image/png;base64,${fs.readFileSync(filePath).toString("base64")}`;
    await compPage.setContent(`
      <!doctype html>
      <html>
        <body style="margin:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,Inter,sans-serif;display:flex;align-items:center;justify-content:center;height:520px;">
          <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:16px;padding:24px;width:100%;box-sizing:border-box;">
            ${[
              ["1 · Scan Beam", beamShotPath],
              ["2 · Field Detection", detectShotPath],
              ["3 · Account Confirm", confirmShotPath],
              ["4 · DuitPlus Draft", draftShotPath],
            ]
              .map(
                ([label, imgPath]) => `
                <div style="display:flex;flex-direction:column;align-items:center;gap:10px;background:#fff;border:1px solid #d8d8d8;border-radius:18px;padding:12px;">
                  <span style="font-size:12px;font-weight:600;color:#212121;">${label}</span>
                  <img src="${toDataUrl(imgPath)}" style="width:100%;max-height:360px;object-fit:contain;border-radius:10px;" />
                </div>`
              )
              .join("")}
          </div>
        </body>
      </html>
    `);
    await compPage.screenshot({ path: path.join(EVIDENCE_DIR, "10-storyboard-comparison.png") });
    await compPage.close();

    expect(forbiddenApiCalls).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);

    await context.close();
  });
});
