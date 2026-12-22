import { expect, test } from "@playwright/test";

test.describe("Account Reconciliation — Desktop & Mobile E2E", () => {
  test("asset & liability preview, stale guard, post confirmation, backdated warning, reversal & P&L isolation", async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const email = `reconcil-e2e-${Date.now()}@example.com`;
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    // Register synthetic user
    const regRes = await page.request.post("/api/auth/register", {
      data: { email, password: "Password123!", display_name: "Reconcil Tester" },
    });
    expect(regRes.status()).toBe(201);

    // Create asset + liability accounts + category + initial expense
    const bankRes = await page.request.post("/api/accounts", {
      data: { name: "BCA Uji", type: "bank", currency: "IDR", opening_balance_minor: 1_000_000 },
    });
    expect(bankRes.status()).toBe(201);
    const bankId = (await bankRes.json()).account.id as string;

    const cardRes = await page.request.post("/api/accounts", {
      data: { name: "Kartu Uji", type: "credit_card", currency: "IDR", opening_balance_minor: -500_000 },
    });
    expect(cardRes.status()).toBe(201);

    const catRes = await page.request.post("/api/categories", {
      data: { name: "Kopi Uji", kind: "expense" },
    });
    expect(catRes.status()).toBe(201);
    const catId = (await catRes.json()).category.id as string;

    const txRes = await page.request.post("/api/transactions", {
      data: {
        account_id: bankId,
        category_id: catId,
        type: "expense",
        status: "posted",
        local_date: "2026-12-20",
        occurred_at: "2026-12-20T09:00:00.000Z",
        amount_minor: 200_000,
        description: "Kopi awal",
      },
    });
    expect(txRes.status()).toBe(201);

    // 1. Navigate to Accounts -> Rekonsiliasi Saldo
    await page.goto("/accounts");
    await page.getByRole("button", { name: "Rekonsiliasi Saldo" }).first().click();

    const panel = page.getByTestId("account-reconciliation-panel");
    await expect(panel).toBeVisible();
    await expect(panel).toContainText("Asia/Jakarta");

    // Post button must be disabled before preview exists
    const postBtn = panel.getByRole("button", { name: "Simpan & Posting Rekonsiliasi" });
    await expect(postBtn).toBeDisabled();

    // 2. Liability sign convention check (explicit warning on positive entry; NO silent conversion)
    await panel.getByLabel("Akun", { exact: true }).selectOption({ label: "Kartu Uji (credit_card)" });
    await expect(panel).toContainText(/semakin negatif/i);
    await panel.getByLabel("Saldo real pada cutoff").fill("750000");
    await expect(panel).toContainText(/positif pada akun kewajiban/i);

    // 3. Asset preview check (BCA Uji ledger 800.000, real 950.000, diff +150.000)
    await panel.getByLabel("Akun", { exact: true }).selectOption({ label: "BCA Uji (bank)" });
    await panel.getByLabel("Waktu cutoff (WIB)").fill("2026-12-22T17:00");
    await panel.getByLabel("Saldo real pada cutoff").fill("950000");
    await panel.getByRole("button", { name: "Hitung Preview" }).click();

    await expect(panel.getByTestId("reconcil-preview-summary")).toContainText("800.000");
    await expect(panel.getByTestId("reconcil-preview-summary")).toContainText("950.000");
    await expect(panel.getByTestId("reconcil-preview-summary")).toContainText("+Rp");
    await expect(panel.getByTestId("reconcil-preview-summary")).toContainText("150.000");

    // Still disabled without reason
    await panel.getByLabel("Alasan").selectOption("statement_sync");
    await expect(postBtn).toBeEnabled();

    // 4. Stale preview detection: add backdated tx BEFORE posting
    const staleTx = await page.request.post("/api/transactions", {
      data: {
        account_id: bankId,
        category_id: catId,
        type: "expense",
        status: "posted",
        local_date: "2026-12-19",
        occurred_at: "2026-12-19T09:00:00.000Z",
        amount_minor: 50_000,
        description: "Backdated sebelum post",
      },
    });
    expect(staleTx.status()).toBe(201);

    await postBtn.click();
    const confirmDialog = page.getByRole("dialog");
    await expect(confirmDialog).toContainText("Konfirmasi Posting Rekonsiliasi");
    await confirmDialog.getByRole("button", { name: "Ya, Posting Rekonsiliasi" }).click();

    // Must fail closed with stale preview warning and force refresh
    await expect(panel).toContainText(/berubah sejak preview|muat ulang preview/i);
    await expect(postBtn).toBeDisabled();

    // Refresh preview -> ledger now 750.000, real 950.000, diff +200.000
    await panel.getByRole("button", { name: "Hitung Preview" }).click();
    await expect(panel.getByTestId("reconcil-preview-summary")).toContainText("750.000");
    await expect(panel.getByTestId("reconcil-preview-summary")).toContainText("200.000");

    // Snapshot P&L before posting
    const dashBefore = await (await page.request.get("/api/dashboard?month=2026-12")).json();

    // Save screenshot (desktop preview)
    await page.screenshot({
      path: "/Users/imadprakoso/.gemini/antigravity/scratch/money-tracker-account-reconciliation-20261222/screenshots/desktop-preview-1440.png",
      fullPage: true,
    });

    // Post with fresh preview
    await postBtn.click();
    await page.getByRole("dialog").getByRole("button", { name: "Ya, Posting Rekonsiliasi" }).click();
    await expect(panel.getByTestId("reconcil-history")).toContainText("Tercatat");
    await expect(panel.getByTestId("reconcil-history")).toContainText("200.000");

    // Verify P&L and transaction count untouched
    const dashAfter = await (await page.request.get("/api/dashboard?month=2026-12")).json();
    expect(dashAfter.summary.expense_minor).toBe(dashBefore.summary.expense_minor);
    expect(dashAfter.summary.income_minor).toBe(dashBefore.summary.income_minor);
    expect(dashAfter.transactions.length).toBe(dashBefore.transactions.length);

    // 5. Backdated transaction AFTER posting triggers live warning
    await page.request.post("/api/transactions", {
      data: {
        account_id: bankId,
        category_id: catId,
        type: "expense",
        status: "posted",
        local_date: "2026-12-18",
        occurred_at: "2026-12-18T09:00:00.000Z",
        amount_minor: 25_000,
        description: "Backdated setelah post",
      },
    });
    await page.reload();
    await page.getByRole("button", { name: "Rekonsiliasi Saldo" }).first().click();
    await expect(panel.getByTestId("reconcil-history")).toContainText(/berubah|backdated|tidak lagi cocok/i);

    await page.screenshot({
      path: "/Users/imadprakoso/.gemini/antigravity/scratch/money-tracker-account-reconciliation-20261222/screenshots/desktop-history-warning-1440.png",
      fullPage: true,
    });

    // 6. Reverse via separate confirmation modal
    await panel.getByRole("button", { name: "Balik Rekonsiliasi" }).first().click();
    const revDialog = page.getByRole("dialog");
    await revDialog.getByLabel("Alasan pembalikan").fill("Ada transaksi telat catat");
    await revDialog.getByRole("button", { name: "Ya, Balik Rekonsiliasi" }).click();
    await expect(panel.getByTestId("reconcil-history")).toContainText("Dibalik");

    // 7. Mobile viewport overflow check & screenshot (390x844 and 375x812)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => window.scrollTo(0, 0));
    const overflow390 = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflow390).toBe(false);
    await page.screenshot({
      path: "/Users/imadprakoso/.gemini/antigravity/scratch/money-tracker-account-reconciliation-20261222/screenshots/mobile-reconciliation-390.png",
      fullPage: true,
    });

    await page.setViewportSize({ width: 375, height: 812 });
    const overflow375 = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflow375).toBe(false);

    // 8. Verify reconciliation never appears in /transactions
    await page.goto("/transactions");
    await expect(page.locator("body")).not.toContainText("statement_sync");

    // Allow only the single intentional 409 Conflict emitted by the stale-preview rejection test above.
    const unexpectedErrors = consoleErrors.filter(
      (msg) => !msg.includes("409 (Conflict)")
    );
    expect(unexpectedErrors).toEqual([]);
    expect(consoleErrors.some((msg) => msg.includes("409 (Conflict)"))).toBe(true);
    await page.close();
    await context.close();
  });

  test("shows controlled not-ready state when reconciliation endpoints return 503 RECONCILIATION_SCHEMA_NOT_READY", async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const email = `reconcil-notready-${Date.now()}@example.com`;
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    const regRes = await page.request.post("/api/auth/register", {
      data: { email, password: "Password123!", display_name: "Schema Guard Tester" },
    });
    expect(regRes.status()).toBe(201);

    const bankRes = await page.request.post("/api/accounts", {
      data: { name: "BCA Preview", type: "bank", currency: "IDR", opening_balance_minor: 500_000 },
    });
    expect(bankRes.status()).toBe(201);

    let reconciliationRequests = 0;
    await page.route("**/api/reconciliations**", async (route) => {
      reconciliationRequests += 1;
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        headers: { "Cache-Control": "private, no-store, max-age=0" },
        body: JSON.stringify({
          error: "Fitur rekonsiliasi belum siap pada database ini.",
          code: "RECONCILIATION_SCHEMA_NOT_READY",
        }),
      });
    });

    // 1. Dashboard (Ringkasan) remains healthy and does NOT show error banner
    await page.goto("/");
    await expect(page.locator("body")).not.toContainText("Data belum dapat ditampilkan");
    await expect(page.locator("body")).toContainText(/Ringkasan|Saldo/i);

    // 2. Accounts page loads normally with balances visible
    await page.goto("/accounts");
    await expect(page.locator("body")).toContainText("BCA Preview");

    // 3. Reconciliation tab shows controlled Indonesian not-ready state with disabled buttons and no leak
    await page.getByRole("button", { name: "Rekonsiliasi Saldo" }).first().click();
    const panel = page.getByTestId("account-reconciliation-panel");
    const banner = panel.getByTestId("reconcil-schema-not-ready");
    await expect(banner).toBeVisible();
    await expect(banner).toContainText("Fitur rekonsiliasi belum siap pada database ini.");
    await expect(panel).not.toContainText(/account_reconciliations|PGRST|42P01|SQL/i);

    await panel.getByLabel("Saldo real pada cutoff").fill("500000");
    await expect(panel.getByRole("button", { name: "Hitung Preview" })).toBeDisabled();
    await expect(panel.getByRole("button", { name: "Simpan & Posting Rekonsiliasi" })).toBeDisabled();

    // Verify no retry loop occurs
    const countAfterRender = reconciliationRequests;
    await page.waitForTimeout(1000);
    expect(reconciliationRequests).toBe(countAfterRender);
    expect(countAfterRender).toBeLessThanOrEqual(2);

    // Allow only the intentional 503 emitted by the mocked reconciliation endpoint
    const unexpectedErrors = consoleErrors.filter(
      (msg) => !msg.includes("503 (Service Unavailable)")
    );
    expect(unexpectedErrors).toEqual([]);
    await page.close();
    await context.close();
  });
});
