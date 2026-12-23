import { test, expect } from "@playwright/test";

function getJakartaTodayParts(): { dateKey: string; monthKey: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "12";
  const d = parts.find((p) => p.type === "day")?.value ?? "23";
  return { dateKey: `${y}-${m}-${d}`, monthKey: `${y}-${m}` };
}

test.describe("P0-B Read Amplification — Accounts page bootstrap", () => {
  test("bootstraps /accounts with one /api/dashboard GET and zero redundant collection GETs", async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const setupPage = await context.newPage();
    const email = `perf-p0b-${Date.now()}@example.com`;
    const { dateKey, monthKey } = getJakartaTodayParts();

    const regRes = await setupPage.request.post("/api/auth/register", {
      data: { email, password: "PerfPass123!", display_name: "Perf P0B" },
    });
    expect(regRes.status()).toBe(201);

    const accRes = await setupPage.request.post("/api/accounts", {
      data: {
        name: "BCA P0B",
        type: "bank",
        currency: "IDR",
        opening_balance_minor: 1_500_000,
      },
    });
    expect(accRes.status()).toBe(201);
    const { account } = await accRes.json();

    const catRes = await setupPage.request.post("/api/categories", {
      data: { name: "Makan P0B", kind: "expense" },
    });
    expect(catRes.status()).toBe(201);
    const { category } = await catRes.json();

    const txRes = await setupPage.request.post("/api/transactions", {
      data: {
        type: "expense",
        status: "posted",
        account_id: account.id,
        category_id: category.id,
        amount_minor: 250_000,
        currency: "IDR",
        local_date: dateKey,
        description: "Makan Siang P0B",
        input_source: "manual",
      },
    });
    expect(txRes.status()).toBe(201);

    const budRes = await setupPage.request.post("/api/budgets", {
      data: {
        category_id: category.id,
        month_key: monthKey,
        amount_minor: 500_000,
      },
    });
    expect(budRes.status()).toBe(201);

    const goalRes = await setupPage.request.post("/api/savings-goals", {
      data: {
        name: "Dana Darurat P0B",
        target_amount_minor: 5_000_000,
        current_saved_minor: 1_000_000,
        linked_account_id: account.id,
      },
    });
    expect(goalRes.status()).toBe(201);

    await setupPage.close();

    const page = await context.newPage();
    const consoleErrors: string[] = [];
    page.on("pageerror", (err) => consoleErrors.push(err.message));

    const counts = {
      dashboard: 0,
      accounts: 0,
      categories: 0,
      budgets: 0,
      savingsGoals: 0,
      transactions: 0,
    };

    page.on("request", (req) => {
      if (req.method() !== "GET") return;
      const pathname = new URL(req.url()).pathname;
      if (pathname === "/api/dashboard") counts.dashboard += 1;
      if (pathname === "/api/accounts") counts.accounts += 1;
      if (pathname === "/api/categories") counts.categories += 1;
      if (pathname === "/api/budgets") counts.budgets += 1;
      if (pathname === "/api/savings-goals") counts.savingsGoals += 1;
      if (pathname === "/api/transactions") counts.transactions += 1;
    });

    await page.goto("/accounts");
    await expect(page.getByText("BCA P0B")).toBeVisible();
    await expect(page.getByText(/1\.250\.000/)).toBeVisible();

    console.log("ACCOUNTS_INITIAL_REQUEST_COUNTS", JSON.stringify(counts));

    expect(counts).toEqual({
      dashboard: 1,
      accounts: 0,
      categories: 0,
      budgets: 0,
      savingsGoals: 0,
      transactions: 0,
    });

    // Verify rendered data across all management tabs using the aggregate payload
    await page.getByRole("button", { name: "Kategori", exact: true }).click();
    await expect(page.getByText("Makan P0B")).toBeVisible();

    await page.getByRole("button", { name: "Anggaran", exact: true }).click();
    await expect(page.getByText("Makan P0B")).toBeVisible();
    await expect(page.getByText(/500\.000/)).toBeVisible();
    await expect(page.getByText(/250\.000/).first()).toBeVisible();

    await page.getByRole("button", { name: "Target", exact: true }).click();
    await expect(page.getByText("Dana Darurat P0B")).toBeVisible();
    await expect(page.getByText(/5\.000\.000/)).toBeVisible();

    // Switching tabs must not trigger additional data GETs
    expect(counts).toEqual({
      dashboard: 1,
      accounts: 0,
      categories: 0,
      budgets: 0,
      savingsGoals: 0,
      transactions: 0,
    });
    expect(consoleErrors).toEqual([]);

    await page.close();
    await context.close();
  });
});
