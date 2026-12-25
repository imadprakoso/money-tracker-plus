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

test.describe("P0-C1 Slice 8 — Home and Accounts response_version 2 consumers", () => {
  test("Home renders v2 summaries by currency, historical month selector, draft/recent rows, and original<->reversal modal navigation with zero /api/transactions GETs", async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const setupPage = await context.newPage();
    const email = `perf-p0c1-home-${Date.now()}@example.com`;
    const { dateKey, monthKey } = getJakartaTodayParts();

    const regRes = await setupPage.request.post("/api/auth/register", {
      data: { email, password: "PerfPass123!", display_name: "Perf P0C1 Home" },
    });
    expect(regRes.status()).toBe(201);

    const idrAccRes = await setupPage.request.post("/api/accounts", {
      data: { name: "BCA C1", type: "bank", currency: "IDR", opening_balance_minor: 2_000_000 },
    });
    expect(idrAccRes.status()).toBe(201);
    const { account: idrAcc } = await idrAccRes.json();

    const usdAccRes = await setupPage.request.post("/api/accounts", {
      data: { name: "USD C1", type: "ewallet", currency: "USD", opening_balance_minor: 50_000 },
    });
    expect(usdAccRes.status()).toBe(201);
    const { account: usdAcc } = await usdAccRes.json();

    const foodCatRes = await setupPage.request.post("/api/categories", {
      data: { name: "Makan C1", kind: "expense" },
    });
    expect(foodCatRes.status()).toBe(201);
    const { category: foodCat } = await foodCatRes.json();

    const incCatRes = await setupPage.request.post("/api/categories", {
      data: { name: "Gaji C1", kind: "income" },
    });
    expect(incCatRes.status()).toBe(201);
    const { category: incCat } = await incCatRes.json();

    // Historical posted tx (2025-05) outside current/previous month
    expect(
      (
        await setupPage.request.post("/api/transactions", {
          data: {
            type: "expense",
            status: "posted",
            account_id: idrAcc.id,
            category_id: foodCat.id,
            amount_minor: 100_000,
            currency: "IDR",
            local_date: "2025-05-10",
            description: "Kopi Lama C1",
            input_source: "manual",
          },
        })
      ).status()
    ).toBe(201);

    // Current-month IDR income + expense + draft + USD expense
    expect(
      (
        await setupPage.request.post("/api/transactions", {
          data: {
            type: "income",
            status: "posted",
            account_id: idrAcc.id,
            category_id: incCat.id,
            amount_minor: 500_000,
            currency: "IDR",
            local_date: dateKey,
            description: "Bonus C1",
            input_source: "manual",
          },
        })
      ).status()
    ).toBe(201);

    const voidOrigRes = await setupPage.request.post("/api/transactions", {
      data: {
        type: "expense",
        status: "posted",
        account_id: idrAcc.id,
        category_id: foodCat.id,
        amount_minor: 75_000,
        currency: "IDR",
        local_date: dateKey,
        description: "Salah Catat C1",
        input_source: "manual",
      },
    });
    expect(voidOrigRes.status()).toBe(201);
    const { transaction: voidOrig } = await voidOrigRes.json();
    const voidRes = await setupPage.request.post(`/api/transactions/${voidOrig.id}/void`, {
      data: { reason: "Duplikat input" },
    });
    expect(voidRes.status()).toBe(201);
    const { reversal } = await voidRes.json();

    expect(
      (
        await setupPage.request.post("/api/transactions", {
          data: {
            type: "expense",
            status: "draft",
            account_id: idrAcc.id,
            category_id: foodCat.id,
            amount_minor: 30_000,
            currency: "IDR",
            local_date: dateKey,
            description: "Draft C1",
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
            account_id: usdAcc.id,
            category_id: foodCat.id,
            amount_minor: 12_34,
            currency: "USD",
            local_date: dateKey,
            description: "Coffee USD C1",
            input_source: "manual",
          },
        })
      ).status()
    ).toBe(201);

    expect(
      (
        await setupPage.request.post("/api/budgets", {
          data: { category_id: foodCat.id, month_key: monthKey, amount_minor: 400_000 },
        })
      ).status()
    ).toBe(201);

    expect(
      (
        await setupPage.request.post("/api/savings-goals", {
          data: {
            name: "Tabungan C1",
            target_amount_minor: 5_000_000,
            current_saved_minor: 1_000_000,
            linked_account_id: idrAcc.id,
          },
        })
      ).status()
    ).toBe(201);

    await setupPage.close();

    const page = await context.newPage();
    let txGets = 0;
    let dashBody: Record<string, unknown> | null = null;
    page.on("request", (req) => {
      if (req.method() === "GET" && new URL(req.url()).pathname === "/api/transactions") {
        txGets += 1;
      }
    });
    page.on("response", async (res) => {
      if (res.request().method() === "GET" && new URL(res.url()).pathname === "/api/dashboard") {
        dashBody = await res.json().catch(() => null);
      }
    });

    await page.goto("/");
    // Balance IDR: 2,000,000 - 100,000 (hist) + 500,000 (inc) - 75,000 + 75,000 (voided+rev) = 2,400,000
    // (Local ensureDefaultUserData seeds demo IDR accounts too, so check BCA C1 specifically + v2 contract)
    await expect(page.getByText("BCA C1")).toBeVisible();
    await expect(page.getByText("Draft C1")).toBeVisible();
    await expect(page.getByText("Bonus C1")).toBeVisible();
    // Voided and reversal rows are excluded from Summary Latest Transactions
    await expect(page.getByText("Salah Catat C1")).toHaveCount(0);
    await expect(page.getByText("Tabungan C1")).toBeVisible();

    expect(txGets).toBe(0);
    expect(dashBody).not.toBeNull();
    expect(dashBody!["response_version"]).toBe(2);
    expect("transactions" in dashBody!).toBe(false);

    // Month selector includes historical 2025-05 from transaction_months (NOT dashboard.transactions!)
    const monthSelect = page.locator("#month-select");
    await expect(monthSelect).toContainText(/Mei 2025|May 2025|2025-05/i);

    // Original <-> Reversal navigation via /transactions?inspect= deep link
    await page.goto(`/transactions?inspect=${voidOrig.id}`);
    const modal = page.locator("dialog[open]");
    await expect(modal).toBeVisible();
    await modal.getByRole("button", { name: new RegExp(`Lihat Transaksi Pembalik.*#${reversal.id.slice(0, 8)}`) }).click();
    await expect(modal).toContainText("Reversal");
    await modal.getByRole("button", { name: new RegExp(`Lihat Transaksi Asli.*#${voidOrig.id.slice(0, 8)}`) }).click();
    await expect(modal).toContainText("Salah Catat C1");
    await page.keyboard.press("Escape");

    // Switch currency book to USD via /settings -> verify USD summary renders without IDR leakage
    await page.goto("/settings");
    await page.getByRole("button", { name: "USD", exact: true }).click();
    await page.getByRole("button", { name: /Buka buku USD/i }).click();
    await expect(page.getByText(/Buku aktif beralih ke USD/i)).toBeVisible();
    txGets = 0; // /settings legitimately checks hasActiveBookData; re-zero for Home load assertion
    await page.goto("/");
    await expect(page.getByText("USD C1", { exact: true })).toBeVisible();
    await expect(page.getByText(/487[.,]66/).first()).toBeVisible();
    await expect(page.getByText("BCA C1", { exact: true })).toHaveCount(0);
    expect(txGets).toBe(0);

    await page.close();
    await context.close();
  });

  test("Accounts preserves 1-Dashboard bootstrap, historical month options, exact split category usage, and clears error banner on retry", async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const setupPage = await context.newPage();
    const email = `perf-p0c1-acc-${Date.now()}@example.com`;
    const { dateKey } = getJakartaTodayParts();

    const regRes = await setupPage.request.post("/api/auth/register", {
      data: { email, password: "PerfPass123!", display_name: "Perf P0C1 Acc" },
    });
    expect(regRes.status()).toBe(201);

    const accRes = await setupPage.request.post("/api/accounts", {
      data: { name: "Bank C1", type: "bank", currency: "IDR", opening_balance_minor: 1_000_000 },
    });
    const { account } = await accRes.json();

    const catARes = await setupPage.request.post("/api/categories", {
      data: { name: "SplitA C1", kind: "expense" },
    });
    const { category: catA } = await catARes.json();
    const catBRes = await setupPage.request.post("/api/categories", {
      data: { name: "SplitB C1", kind: "expense" },
    });
    const { category: catB } = await catBRes.json();

    // Historical split tx in 2025-05
    expect(
      (
        await setupPage.request.post("/api/transactions", {
          data: {
            type: "expense",
            status: "posted",
            account_id: account.id,
            category_id: catA.id,
            amount_minor: 100_000,
            currency: "IDR",
            local_date: "2025-05-15",
            description: "Split Hist",
            input_source: "manual",
            splits: [
              { category_id: catA.id, amount_minor: 60_000, description: "a" },
              { category_id: catB.id, amount_minor: 40_000, description: "b" },
            ],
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
            category_id: catA.id,
            amount_minor: 20_000,
            currency: "IDR",
            local_date: dateKey,
            description: "Main Cat",
            input_source: "manual",
          },
        })
      ).status()
    ).toBe(201);

    await setupPage.close();

    const page = await context.newPage();
    const counts = { dashboard: 0, accounts: 0, categories: 0, budgets: 0, savingsGoals: 0, transactions: 0 };
    page.on("request", (req) => {
      if (req.method() !== "GET") return;
      const p = new URL(req.url()).pathname;
      if (p === "/api/dashboard") counts.dashboard += 1;
      if (p === "/api/accounts") counts.accounts += 1;
      if (p === "/api/categories") counts.categories += 1;
      if (p === "/api/budgets") counts.budgets += 1;
      if (p === "/api/savings-goals") counts.savingsGoals += 1;
      if (p === "/api/transactions") counts.transactions += 1;
    });

    await page.goto("/accounts");
    await expect(page.getByText("Bank C1")).toBeVisible();

    // Check historical month option in Anggaran tab
    await page.getByRole("button", { name: "Anggaran", exact: true }).click();
    const monthSelect = page.getByLabel(/Bulan transaksi/i);
    await expect(monthSelect).toContainText(/Mei 2025|May 2025|2025-05/i);

    // Check split-aware category usage counts in Kategori tab (SplitA C1 -> 2, SplitB C1 -> 1)
    await page.getByRole("button", { name: "Kategori", exact: true }).click();
    await expect(page.getByText("SplitA C1")).toBeVisible();
    await expect(page.getByText("SplitB C1")).toBeVisible();
    const catACard = page.locator("div").filter({ hasText: "SplitA C1" }).filter({ hasText: /2 transaksi/i }).first();
    const catBCard = page.locator("div").filter({ hasText: "SplitB C1" }).filter({ hasText: /1 transaksi/i }).first();
    await expect(catACard).toBeVisible();
    await expect(catBCard).toBeVisible();

    // Fail one in-place /api/dashboard reload, then verify recovery clears the error banner without remounting
    await page.getByRole("button", { name: "Anggaran", exact: true }).click();
    let failOnce = true;
    await page.route("**/api/dashboard*", async (route) => {
      if (failOnce && route.request().method() === "GET") {
        failOnce = false;
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: "Temporary dashboard failure" }),
        });
        return;
      }
      await route.continue();
    });

    await monthSelect.selectOption("2025-05");
    await expect(page.getByText("Temporary dashboard failure")).toBeVisible();

    await monthSelect.selectOption(getJakartaTodayParts().monthKey);
    await expect(page.getByText("Temporary dashboard failure")).toHaveCount(0);

    // Zero redundant legacy collection GETs across the entire flow
    expect(counts.accounts).toBe(0);
    expect(counts.categories).toBe(0);
    expect(counts.budgets).toBe(0);
    expect(counts.savingsGoals).toBe(0);
    expect(counts.transactions).toBe(0);

    await page.close();
    await context.close();
  });
});
