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

  test("locks smartphone frame geometry across all 5 stages, intermediate frames, viewports, themes, and languages", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const fixDir =
      "/Users/imadprakoso/.gemini/antigravity/brain/6904e7aa-c695-4d11-8631-bc9830bfa008/shortcuts-v2-geometry-fix";
    fs.mkdirSync(fixDir, { recursive: true });

    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();

    const measureSpread = (boxes: Array<{ x: number; y: number; width: number; height: number }>) => ({
      widthDiff: Math.max(...boxes.map((b) => b.width)) - Math.min(...boxes.map((b) => b.width)),
      heightDiff: Math.max(...boxes.map((b) => b.height)) - Math.min(...boxes.map((b) => b.height)),
      xDiff: Math.max(...boxes.map((b) => b.x)) - Math.min(...boxes.map((b) => b.x)),
      yDiff: Math.max(...boxes.map((b) => b.y)) - Math.min(...boxes.map((b) => b.y)),
    });

    await page.goto("/");
    const sc = page.locator("#cara-kerja");
    const frame = sc.getByTestId("shortcuts-phone-frame");
    const screen = sc.getByTestId("shortcuts-phone-screen");

    // 1. Measure all 5 stages across 320, 375, 390, 430, 768, 1024, 1440
    const widths = [320, 375, 390, 430, 768, 1024, 1440];
    for (const vw of widths) {
      await page.setViewportSize({ width: vw, height: vw >= 1024 ? 900 : 844 });
      await page.evaluate(() => {
        const el = document.querySelector("#cara-kerja") as HTMLElement | null;
        if (el) window.scrollTo({ top: Math.max(0, el.offsetTop - 72), behavior: "instant" });
      });
      await sc.getByTestId("shortcut-stage-0").scrollIntoViewIfNeeded();
      await page.waitForTimeout(250);

      const frameBoxes: Array<{ stage: number; x: number; y: number; width: number; height: number }> = [];
      const screenBoxes: Array<{ stage: number; x: number; y: number; width: number; height: number }> = [];

      for (let s = 0; s < 5; s += 1) {
        await sc.getByTestId(`shortcut-stage-${s}`).click();
        await page.waitForTimeout(380);
        const fBox = await frame.boundingBox();
        const sBox = await screen.boundingBox();
        expect(fBox, `frame box at ${vw}px stage ${s + 1}`).not.toBeNull();
        expect(sBox, `screen box at ${vw}px stage ${s + 1}`).not.toBeNull();
        frameBoxes.push({ stage: s + 1, ...fBox! });
        screenBoxes.push({ stage: s + 1, ...sBox! });

        const internalOverflow = await screen.evaluate(
          (el) => el.scrollWidth > el.clientWidth + 1
        );
        expect(internalOverflow, `screen overflow at ${vw}px stage ${s + 1}`).toBe(false);

        const pageOverflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 1
        );
        expect(pageOverflow, `page overflow at ${vw}px stage ${s + 1}`).toBe(false);
      }

      if (vw === 1440 || vw === 390) {
        console.log(`AFTER_${vw}_FRAME`, JSON.stringify(frameBoxes));
        console.log(`AFTER_${vw}_SCREEN`, JSON.stringify(screenBoxes));
      }

      const fSpread = measureSpread(frameBoxes);
      const sSpread = measureSpread(screenBoxes);
      expect(fSpread.widthDiff, `frame width diff at ${vw}px`).toBeLessThanOrEqual(1);
      expect(fSpread.heightDiff, `frame height diff at ${vw}px`).toBeLessThanOrEqual(1);
      expect(fSpread.xDiff, `frame x diff at ${vw}px`).toBeLessThanOrEqual(1);
      expect(fSpread.yDiff, `frame y diff at ${vw}px`).toBeLessThanOrEqual(1);
      expect(sSpread.widthDiff, `screen width diff at ${vw}px`).toBeLessThanOrEqual(1);
      expect(sSpread.heightDiff, `screen height diff at ${vw}px`).toBeLessThanOrEqual(1);
      expect(sSpread.xDiff, `screen x diff at ${vw}px`).toBeLessThanOrEqual(1);
      expect(sSpread.yDiff, `screen y diff at ${vw}px`).toBeLessThanOrEqual(1);
    }

    // 2. Desktop 1440x900: capture Stage 3, 4, 5 phone shots & build side-by-side comparison
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => {
      const el = document.querySelector("#cara-kerja") as HTMLElement | null;
      if (el) window.scrollTo(0, Math.max(0, el.offsetTop - 72));
    });
    await page.waitForTimeout(250);

    const shotPaths: Record<string, string> = {};
    for (const st of [2, 3, 4]) {
      await sc.getByTestId(`shortcut-stage-${st}`).click();
      await page.waitForTimeout(420);
      const p = path.join(fixDir, `stage-${st + 1}.png`);
      await frame.screenshot({ path: p });
      shotPaths[String(st + 1)] = p;
    }

    // Essential info visible & unclipped on Stage 5 (ID)
    await expect(screen).toContainText("Kopi sore");
    await expect(screen).toContainText("BRI Demo");
    await expect(screen).toContainText("Makanan & Minuman");
    await expect(screen).toContainText("-Rp35.000");
    await expect(screen).toContainText("Draf");

    // Dark mode check (Stage 5) & identical geometry
    const lightBox = (await frame.boundingBox())!;
    await page.getByRole("button", { name: /Gunakan tema gelap/i }).click();
    await page.waitForTimeout(200);
    const darkBox = (await frame.boundingBox())!;
    expect(Math.abs(darkBox.width - lightBox.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(darkBox.height - lightBox.height)).toBeLessThanOrEqual(1);
    await sc.screenshot({ path: path.join(fixDir, "desktop-dark-stage-5.png") });

    // EN language check (Stage 5) & identical geometry
    await page.getByRole("button", { name: "EN", exact: true }).click();
    await page.waitForTimeout(200);
    await expect(screen).toContainText("Afternoon coffee");
    await expect(screen).toContainText("Food & Beverages");
    await expect(screen).toContainText("Draft");
    const enBox = (await frame.boundingBox())!;
    expect(Math.abs(enBox.width - lightBox.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(enBox.height - lightBox.height)).toBeLessThanOrEqual(1);
    const enOverflow = await screen.evaluate((el) => el.scrollWidth > el.clientWidth + 1);
    expect(enOverflow, "EN Stage 5 screen overflow").toBe(false);

    // Switch back to ID + Light and verify intermediate autoplay frames
    await page.getByRole("button", { name: "ID", exact: true }).click();
    await page.getByRole("button", { name: /Gunakan tema terang/i }).click();
    await page.evaluate(() => {
      const el = document.querySelector("#cara-kerja") as HTMLElement | null;
      if (el) window.scrollTo(0, Math.max(0, el.offsetTop - 72));
    });
    await sc.getByTestId("shortcuts-replay").click();
    const autoplayBoxes: Array<{ x: number; y: number; width: number; height: number }> = [];
    for (let i = 0; i < 12; i += 1) {
      await page.waitForTimeout(400);
      const b = await frame.boundingBox();
      if (b) autoplayBoxes.push(b);
    }
    const autoSpread = measureSpread(autoplayBoxes);
    expect(autoSpread.widthDiff, "autoplay intermediate width diff").toBeLessThanOrEqual(1);
    expect(autoSpread.heightDiff, "autoplay intermediate height diff").toBeLessThanOrEqual(1);
    expect(autoSpread.xDiff, "autoplay intermediate x diff").toBeLessThanOrEqual(1);
    expect(autoSpread.yDiff, "autoplay intermediate y diff").toBeLessThanOrEqual(1);

    // Mobile 390px Stage 5 screenshot
    await page.setViewportSize({ width: 390, height: 844 });
    await sc.getByTestId("shortcut-stage-4").click();
    await page.evaluate(() => {
      const el = document.querySelector("#cara-kerja") as HTMLElement | null;
      if (el) window.scrollTo(0, Math.max(0, el.offsetTop - 64));
    });
    await page.waitForTimeout(300);
    await sc.screenshot({ path: path.join(fixDir, "mobile-390-stage-5.png") });

    // Reduced-motion check across all 5 stages
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    const rSc = page.locator("#cara-kerja");
    await page.evaluate(() => {
      const el = document.querySelector("#cara-kerja") as HTMLElement | null;
      if (el) window.scrollTo(0, Math.max(0, el.offsetTop - 72));
    });
    const reducedBoxes: Array<{ x: number; y: number; width: number; height: number }> = [];
    for (let s = 0; s < 5; s += 1) {
      await rSc.getByTestId(`shortcut-stage-${s}`).click();
      await page.waitForTimeout(100);
      reducedBoxes.push((await rSc.getByTestId("shortcuts-phone-frame").boundingBox())!);
    }
    const rSpread = measureSpread(reducedBoxes);
    expect(rSpread.widthDiff, "reduced-motion width diff").toBeLessThanOrEqual(1);
    expect(rSpread.heightDiff, "reduced-motion height diff").toBeLessThanOrEqual(1);

    // Build Stage 3 | Stage 4 | Stage 5 side-by-side comparison image
    const compPage = await context.newPage();
    await compPage.setViewportSize({ width: 980, height: 640 });
    const toDataUrl = (filePath: string) =>
      `data:image/png;base64,${fs.readFileSync(filePath).toString("base64")}`;
    await compPage.setContent(`
      <!doctype html>
      <html>
        <body style="margin:0;background:#f5f5f7;font-family:-apple-system,BlinkMacSystemFont,Inter,sans-serif;display:flex;align-items:center;justify-content:center;height:640px;">
          <div style="display:flex;gap:28px;align-items:flex-start;padding:24px;">
            ${[
              ["Stage 3 · Input (272×548)", shotPaths["3"]],
              ["Stage 4 · Notification (272×548)", shotPaths["4"]],
              ["Stage 5 · DuitPlus Drafts (272×548)", shotPaths["5"]],
            ]
              .map(
                ([label, imgPath]) => `
                <div style="display:flex;flex-direction:column;align-items:center;gap:12px;">
                  <span style="font-size:13px;font-weight:600;color:#212121;background:#fff;border:1px solid #d8d8d8;border-radius:999px;padding:6px 14px;">${label}</span>
                  <img src="${toDataUrl(imgPath)}" style="display:block;border-radius:48px;" />
                </div>`
              )
              .join("")}
          </div>
        </body>
      </html>
    `);
    await compPage.screenshot({ path: path.join(fixDir, "stage-3-4-5-comparison.png") });
    await compPage.close();

    await context.close();
  });
});
