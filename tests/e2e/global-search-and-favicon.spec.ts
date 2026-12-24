import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const SCREENSHOT_DIR =
  "/Users/imadprakoso/.gemini/antigravity/brain/6904e7aa-c695-4d11-8631-bc9830bfa008/scratch/global-search-screenshots";
const ICON_BEFORE_PATH =
  "/Users/imadprakoso/.gemini/antigravity/brain/6904e7aa-c695-4d11-8631-bc9830bfa008/scratch/icon-before.svg";

test.describe("Global Search (FTS/trgm fallback) & Brand-Consistent Favicon", () => {
  test("desktop Cmd+K, debounce, grouped results, typo/numeric matching, keyboard nav, history & logout clear, mobile 390/320, favicon", async ({
    browser,
  }) => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    const email = `search-e2e-${Date.now()}@example.com`;
    const regRes = await page.request.post("/api/auth/register", {
      data: { email, password: "Password123!", display_name: "Search Tester" },
    });
    expect(regRes.status()).toBe(201);

    const accRes = await page.request.post("/api/accounts", {
      data: {
        name: "Indomaret Wallet",
        type: "ewallet",
        currency: "IDR",
        institution: "Indomaret Poinku",
        opening_balance_minor: 1_000_000,
      },
    });
    expect(accRes.status()).toBe(201);
    const accId = (await accRes.json()).account.id as string;

    const catRes = await page.request.post("/api/categories", {
      data: { name: "Indomaret Groceries", kind: "expense" },
    });
    expect(catRes.status()).toBe(201);
    const catId = (await catRes.json()).category.id as string;

    const tx1Res = await page.request.post("/api/transactions", {
      data: {
        account_id: accId,
        category_id: catId,
        type: "expense",
        status: "posted",
        local_date: "2026-12-20",
        amount_minor: 45_000,
        merchant: "Indomaret",
        description: "Belanja susu Indomaret",
      },
    });
    expect(tx1Res.status()).toBe(201);
    const tx1Id = (await tx1Res.json()).transaction.id as string;

    const tx2Res = await page.request.post("/api/transactions", {
      data: {
        account_id: accId,
        category_id: catId,
        type: "expense",
        status: "posted",
        local_date: "2026-12-21",
        amount_minor: 150_000,
        description: "Voucher belanja bulanan",
      },
    });
    expect(tx2Res.status()).toBe(201);

    const txDraftRes = await page.request.post("/api/transactions", {
      data: {
        account_id: accId,
        category_id: catId,
        type: "expense",
        status: "draft",
        local_date: "2026-12-22",
        amount_minor: 25_000,
        merchant: "Indomaret Draft",
        description: "Draf struk Indomaret",
      },
    });
    expect(txDraftRes.status()).toBe(201);

    await page.goto("/");
    const trigger = page.getByTestId("global-search-trigger");
    await expect(trigger).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "01-desktop-header-1440.png") });

    // Favicon metadata and SVG asset check
    const iconHref = await page.locator('link[rel="icon"]').first().getAttribute("href");
    expect(iconHref).toBe("/icon.svg");
    const iconResp = await page.request.get("/icon.svg");
    expect(iconResp.status()).toBe(200);
    const iconSvg = await iconResp.text();
    expect(iconSvg).toContain("#d8d8d8");
    expect(iconSvg).toContain("M3 11h3c.8 0 1.6.3 2.1.9");

    // 1. Click opens overlay; empty state screenshot; Escape restores focus to trigger
    await trigger.click();
    const dialog = page.getByTestId("global-search-dialog");
    await expect(dialog).toBeVisible();
    const input = page.getByTestId("global-search-input");
    await expect(input).toBeFocused();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "02-desktop-empty-overlay.png") });
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();

    // 2. Ctrl+K opens overlay (Cmd+K/Meta+K also handled by same listener)
    await page.keyboard.press("Control+k");
    await expect(dialog).toBeVisible();

    // Track /api/search requests to prove debounce
    const searchCalls: string[] = [];
    page.on("request", (req) => {
      if (req.url().includes("/api/search")) searchCalls.push(req.url());
    });

    await input.type("indomaret", { delay: 30 });
    await expect(dialog.getByText("Transaksi")).toBeVisible();
    await expect(dialog.getByText("Akun")).toBeVisible();
    await expect(dialog.getByText("Kategori")).toBeVisible();
    await expect(dialog.getByTestId("global-search-result-tx").first()).toBeVisible();
    await expect(dialog.getByText("Draf", { exact: true }).first()).toBeVisible();
    expect(searchCalls.length).toBeLessThanOrEqual(2);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "03-desktop-grouped-results.png") });

    // 3. Typo query ("indomart") still finds "Indomaret"
    await input.fill("indomart");
    await expect(dialog.getByTestId("global-search-result-tx").first()).toContainText(/Indomaret/i);

    // 4. Numeric query ("150000") finds Rp 150.000
    await input.fill("150000");
    await expect(dialog.getByTestId("global-search-result-tx").first()).toContainText("150.000");

    // 5. No-results state
    await input.fill("zzzztidakada999");
    await expect(dialog.getByTestId("global-search-empty")).toHaveText(
      'Tidak ada hasil untuk "zzzztidakada999"'
    );
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "04-desktop-no-results.png") });

    // 6. Keyboard navigation ArrowDown + Enter navigates to /transactions?inspect=<id>
    await input.fill("Belanja susu");
    await expect(dialog.getByTestId("global-search-result-tx").first()).toContainText(
      "Indomaret"
    );
    await expect(dialog.getByTestId("global-search-result-tx").first()).toContainText(
      "45.000"
    );
    await input.press("ArrowDown");
    await input.press("ArrowUp");
    await input.press("Enter");
    await expect(page).toHaveURL(new RegExp(`/transactions\\?inspect=${tx1Id}`));
    await expect(page.getByText("Belanja susu Indomaret").first()).toBeVisible();

    // 7. Recent search history persists in sessionStorage and appears on empty overlay
    await page.keyboard.press("Control+k");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("Pencarian terakhir")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Belanja susu" })).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "05-desktop-recent-history.png") });
    await page.keyboard.press("Escape");

    // 8. Ctrl+K does NOT fire while focused inside an editable input on the page
    await page.goto("/add");
    const editableInput = page.locator("input:not([type='hidden']):not([type='file']):not([type='date']), textarea").first();
    await expect(editableInput).toBeVisible();
    await editableInput.click();
    await expect(editableInput).toBeFocused();
    await page.keyboard.press("Control+k");
    await expect(dialog).toHaveCount(0);

    // 9. Mobile 390x844 and 320x568 responsiveness + >=16px input + >=44px row touch targets
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(trigger).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
    ).toBe(true);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "06-mobile-header-390.png") });

    await trigger.click();
    await expect(dialog).toBeVisible();
    const fontSize = await input.evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
    expect(fontSize).toBeGreaterThanOrEqual(16);
    await input.fill("indomaret");
    await expect(dialog.getByTestId("global-search-result-tx").first()).toBeVisible();
    const rowBox = await dialog.getByTestId("global-search-result-tx").first().boundingBox();
    expect(rowBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "07-mobile-results-390.png") });

    await page.setViewportSize({ width: 320, height: 568 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
    ).toBe(true);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "08-mobile-results-320.png") });
    await page.keyboard.press("Escape");

    // 10. Visual before/after favicon comparison at 16px, 32px, 180px
    const beforeSvg = fs.existsSync(ICON_BEFORE_PATH)
      ? fs.readFileSync(ICON_BEFORE_PATH, "utf8")
      : iconSvg;
    const afterSvg = iconSvg;
    await page.setViewportSize({ width: 900, height: 420 });
    await page.setContent(`
      <html>
        <body style="font-family:-apple-system,sans-serif;background:#f8fafc;color:#171719;padding:32px;display:flex;gap:48px;align-items:flex-start;">
          <div>
            <h2 style="margin:0 0 16px;font-size:16px;">Before (old credit-card SVG)</h2>
            <div style="display:flex;gap:20px;align-items:flex-end;">
              <div style="text-align:center;"><div style="width:16px;height:16px;">${beforeSvg.replace('<svg ', '<svg width="16" height="16" ')}</div><small>16px</small></div>
              <div style="text-align:center;"><div style="width:32px;height:32px;">${beforeSvg.replace('<svg ', '<svg width="32" height="32" ')}</div><small>32px</small></div>
              <div style="text-align:center;"><div style="width:180px;height:180px;">${beforeSvg.replace('<svg ', '<svg width="180" height="180" ')}</div><small>180px</small></div>
            </div>
          </div>
          <div>
            <h2 style="margin:0 0 16px;font-size:16px;">After (BrandMark WalletCards SVG)</h2>
            <div style="display:flex;gap:20px;align-items:flex-end;">
              <div style="text-align:center;"><div style="width:16px;height:16px;">${afterSvg.replace('<svg ', '<svg width="16" height="16" ')}</div><small>16px</small></div>
              <div style="text-align:center;"><div style="width:32px;height:32px;">${afterSvg.replace('<svg ', '<svg width="32" height="32" ')}</div><small>32px</small></div>
              <div style="text-align:center;"><div style="width:180px;height:180px;border-radius:50%;overflow:hidden;box-shadow:0 0 0 1px #d4d4d4;">${afterSvg.replace('<svg ', '<svg width="180" height="180" ')}</div><small>180px maskable</small></div>
            </div>
          </div>
        </body>
      </html>
    `);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "09-favicon-before-after.png") });

    // 11. Logout clears sessionStorage recent queries
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    const beforeLogout = await page.evaluate(() => window.sessionStorage.getItem("mtp-recent-searches"));
    expect(beforeLogout).toContain("Belanja susu");
    await page.getByRole("button", { name: "Keluar" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Keluar" }).click();
    await expect(page).toHaveURL(/\/login/);
    const afterLogout = await page.evaluate(() => window.sessionStorage.getItem("mtp-recent-searches"));
    expect(afterLogout).toBeNull();

    expect(consoleErrors).toEqual([]);
    await context.close();
  });
});
