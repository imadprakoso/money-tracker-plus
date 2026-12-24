import { test, expect } from "@playwright/test";

test.describe("P0-C3 Slice 4 — /reports single read-model request & race protection", () => {
  test("bootstraps with exactly 1 GET /api/reports, zero 6-API fan-out, renders all sections + read-only reversal modal, and guards stale filter responses/errors", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const context = await browser.newContext();
    const setupPage = await context.newPage();
    const email = `perf-p0c3-${Date.now()}@example.com`;

    const regRes = await setupPage.request.post("/api/auth/register", {
      data: { email, password: "PerfPass123!", display_name: "Perf P0C3" },
    });
    expect(regRes.status()).toBe(201);

    const accRes = await setupPage.request.post("/api/accounts", {
      data: { name: "BCA C3", type: "bank", currency: "IDR", opening_balance_minor: 5_000_000 },
    });
    const { account } = await accRes.json();

    const catRes = await setupPage.request.post("/api/categories", {
      data: { name: "Makan C3", kind: "expense" },
    });
    const { category } = await catRes.json();

    const incCatRes = await setupPage.request.post("/api/categories", {
      data: { name: "Gaji C3", kind: "income" },
    });
    const { category: incCat } = await incCatRes.json();

    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

    // Posted expense voided in current report window (reversal link exercised in modal)
    const origRes = await setupPage.request.post("/api/transactions", {
      data: {
        type: "expense",
        status: "posted",
        account_id: account.id,
        category_id: category.id,
        amount_minor: 77_000,
        currency: "IDR",
        local_date: todayStr,
        description: "P0C3_HIST_ORIG",
        input_source: "manual",
      },
    });
    expect(origRes.status()).toBe(201);
    const { transaction: histOrig } = await origRes.json();

    const voidRes = await setupPage.request.post(`/api/transactions/${histOrig.id}/void`, {
      data: { reason: "Salah catat C3" },
    });
    expect(voidRes.status()).toBe(201);

    // Current-period income & expense so KPIs, charts, drilldown & table populate
    expect(
      (
        await setupPage.request.post("/api/transactions", {
          data: {
            type: "income",
            status: "posted",
            account_id: account.id,
            category_id: incCat.id,
            amount_minor: 6_500_000,
            currency: "IDR",
            local_date: todayStr,
            description: "P0C3_CURR_INC",
            input_source: "manual",
          },
        })
      ).status()
    ).toBe(201);

    expect(
      (
        await setupPage.request.post("/api/transactions", {
          data: {
            type: "expense",
            status: "posted",
            account_id: account.id,
            category_id: category.id,
            amount_minor: 125_000,
            currency: "IDR",
            local_date: todayStr,
            description: "P0C3_CURR_EXP",
            input_source: "manual",
          },
        })
      ).status()
    ).toBe(201);

    await setupPage.close();

    const page = await context.newPage();
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedGets: Array<{ path: string; status: number }> = [];
    let reportsGets = 0;
    const legacyCounts = {
      accounts: 0,
      categories: 0,
      transactions: 0,
      budgets: 0,
      savingsGoals: 0,
      reconciliations: 0,
    };

    page.on("console", (m) => {
      if (m.type() === "error") consoleErrors.push(m.text());
    });
    page.on("pageerror", (e) => pageErrors.push(e.message));
    page.on("request", (req) => {
      if (req.method() !== "GET") return;
      const p = new URL(req.url()).pathname;
      if (p === "/api/reports") reportsGets += 1;
      if (p === "/api/accounts") legacyCounts.accounts += 1;
      if (p === "/api/categories") legacyCounts.categories += 1;
      if (p === "/api/transactions") legacyCounts.transactions += 1;
      if (p === "/api/budgets") legacyCounts.budgets += 1;
      if (p === "/api/savings-goals") legacyCounts.savingsGoals += 1;
      if (p === "/api/reconciliations") legacyCounts.reconciliations += 1;
    });
    page.on("response", (res) => {
      if (res.request().method() === "GET" && res.status() >= 400) {
        failedGets.push({ path: new URL(res.url()).pathname, status: res.status() });
      }
    });

    await page.goto("/reports?compare=1");
    await expect(page.getByTestId("reports-kpi-grid")).toBeVisible();
    await expect(page.getByText("P0C3_CURR_EXP")).toBeVisible();
    await expect(page.getByRole("button", { name: "BCA C3", exact: true })).toBeVisible();

    expect(reportsGets).toBe(1);
    expect(legacyCounts).toEqual({
      accounts: 0,
      categories: 0,
      transactions: 0,
      budgets: 0,
      savingsGoals: 0,
      reconciliations: 0,
    });
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(failedGets).toEqual([]);

    // Detail modal renders and cross-period original link works cleanly without unpaginated /api/transactions
    await page.getByRole("button", { name: /P0C3_CURR_EXP/ }).click();
    const modal = page.locator("dialog[open]");
    await expect(modal).toBeVisible();
    await expect(modal).toContainText("P0C3_CURR_EXP");
    await page.keyboard.press("Escape");
    await expect(modal).toHaveCount(0);

    await page.getByRole("button", { name: /Reversal: P0C3_HIST_ORIG/ }).click();
    await expect(modal).toBeVisible();
    await expect(modal).toContainText("Pembalik pengeluaran");
    await expect(modal.getByRole("button", { name: "Tutup" }).first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(modal).toHaveCount(0);

    // Export modal opens & shows both summary and detail options
    await page.getByRole("button", { name: "Ekspor" }).click();
    const exportModal = page.locator("dialog[open]");
    await expect(exportModal.getByRole("button", { name: "Ringkasan laporan" })).toBeVisible();
    await expect(exportModal.getByRole("button", { name: /Rincian transaksi/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(exportModal).toHaveCount(0);

    // Race test: slow stale failing response for account filter must NOT overwrite newer Reset filter result
    let releaseStale!: () => void;
    let staleIntercepted!: () => void;
    const staleHold = new Promise<void>((r) => {
      releaseStale = r;
    });
    const staleSeen = new Promise<void>((r) => {
      staleIntercepted = r;
    });

    await page.route("**/api/reports*", async (route) => {
      const u = new URL(route.request().url());
      if (u.searchParams.get("accountId") === account.id) {
        staleIntercepted();
        await staleHold;
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: "Stale boom" }),
        });
        return;
      }
      await route.continue();
    });

    await page.getByLabel("Akun", { exact: true }).selectOption(account.id);
    await staleSeen;
    await page.getByRole("button", { name: "Reset filter" }).click();
    await expect(page.getByTestId("reports-kpi-grid")).toBeVisible();
    releaseStale();
    // Wait a tick and ensure stale 500 never replaced the healthy report with an error banner
    await page.waitForTimeout(150);
    await expect(page.getByText("Laporan gagal dimuat")).toHaveCount(0);
    await expect(page.getByText("P0C3_CURR_EXP")).toBeVisible();
    expect(legacyCounts.transactions).toBe(0);

    await page.close();
    await context.close();
  });
});
