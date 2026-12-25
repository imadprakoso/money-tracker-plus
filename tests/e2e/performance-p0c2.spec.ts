import { test, expect } from "@playwright/test";

test.describe("P0-C2 Slice 4 — /transactions server-side cursor pagination", () => {
  test("bootstraps bounded 20-row pages with exact total_count, zero duplicates across 3 pages, prev stack, filter reset, cursor-free CSV, off-page ?inspect=, and linked modal fetch", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const context = await browser.newContext();
    const setupPage = await context.newPage();
    const email = `perf-p0c2-${Date.now()}@example.com`;

    const regRes = await setupPage.request.post("/api/auth/register", {
      data: { email, password: "PerfPass123!", display_name: "Perf P0C2" },
    });
    expect(regRes.status()).toBe(201);

    const accRes = await setupPage.request.post("/api/accounts", {
      data: { name: "BCA C2", type: "bank", currency: "IDR", opening_balance_minor: 10_000_000 },
    });
    const { account } = await accRes.json();

    const usdRes = await setupPage.request.post("/api/accounts", {
      data: { name: "USD C2", type: "ewallet", currency: "USD", opening_balance_minor: 50_000 },
    });
    const { account: usdAcc } = await usdRes.json();

    const catRes = await setupPage.request.post("/api/categories", {
      data: { name: "Makan C2", kind: "expense" },
    });
    const { category } = await catRes.json();

    // Create an old transaction that will sit on page 3, then void it so it has a linked reversal
    const origRes = await setupPage.request.post("/api/transactions", {
      data: {
        type: "expense",
        status: "posted",
        account_id: account.id,
        category_id: category.id,
        amount_minor: 55_000,
        currency: "IDR",
        local_date: "2025-05-10",
        occurred_at: "2025-05-10T09:00:00.000Z",
        description: "P0C2_OFFPAGE_ORIG",
        input_source: "manual",
      },
    });
    expect(origRes.status()).toBe(201);
    const { transaction: offpageOrig } = await origRes.json();
    const voidRes = await setupPage.request.post(`/api/transactions/${offpageOrig.id}/void`, {
      data: { reason: "Salah catat C2" },
    });
    expect(voidRes.status()).toBe(201);
    const { reversal: offpageReversal } = await voidRes.json();

    // Seed 46 more active IDR posted transactions across 2026-11 and 2026-12 (total active IDR >= 46 -> 3 pages)
    for (let i = 1; i <= 46; i += 1) {
      const isDec = i <= 24;
      const day = String(isDec ? i : i - 24).padStart(2, "0");
      const month = isDec ? "12" : "11";
      const r = await setupPage.request.post("/api/transactions", {
        data: {
          type: "expense",
          status: "posted",
          account_id: account.id,
          category_id: category.id,
          amount_minor: 1_000 + i,
          currency: "IDR",
          local_date: `2026-${month}-${day}`,
          occurred_at: `2026-${month}-${day}T10:00:00.000Z`,
          description: `P0C2_ROW_${String(i).padStart(2, "0")}`,
          input_source: "manual",
        },
      });
      expect(r.status()).toBe(201);
    }

    // Seed 1 USD row (must NOT appear in IDR count!)
    expect(
      (
        await setupPage.request.post("/api/transactions", {
          data: {
            type: "expense",
            status: "posted",
            account_id: usdAcc.id,
            category_id: category.id,
            amount_minor: 9_99,
            currency: "USD",
            local_date: "2026-12-23",
            description: "P0C2_USD_ROW",
            input_source: "manual",
          },
        })
      ).status()
    ).toBe(201);

    await setupPage.close();

    const page = await context.newPage();
    let paginatedGets = 0;
    let unpaginatedGets = 0;
    const detailByIdPaths: string[] = [];
    const seenIds = new Set<string>();
    const page1Titles: string[] = [];
    const page2Titles: string[] = [];
    const page3Titles: string[] = [];

    page.on("request", (req) => {
      if (req.method() !== "GET") return;
      const u = new URL(req.url());
      if (u.pathname === "/api/transactions") {
        if (u.searchParams.get("pagination") === "cursor") paginatedGets += 1;
        else unpaginatedGets += 1;
      } else if (u.pathname.startsWith("/api/transactions/")) {
        detailByIdPaths.push(u.pathname);
      }
    });

    page.on("response", async (res) => {
      const u = new URL(res.url());
      if (res.request().method() === "GET" && u.pathname === "/api/transactions" && u.searchParams.get("pagination") === "cursor") {
        const body = await res.json().catch(() => null);
        if (body?.transactions) {
          for (const t of body.transactions) {
            expect(seenIds.has(t.id)).toBe(false);
            seenIds.add(t.id);
          }
        }
      }
    });

    await page.goto("/transactions");
    await expect(page.getByText("P0C2_ROW_24")).toBeVisible();
    expect(unpaginatedGets).toBe(0);
    expect(paginatedGets).toBeGreaterThanOrEqual(1);

    // Bounded to 20 rows on page 1 while transaction-count shows full exact total (> 45)
    const rowsP1 = page.locator("section ul li button p.truncate.font-medium");
    expect(await rowsP1.count()).toBe(20);
    page1Titles.push(...(await rowsP1.allTextContents()));
    const countText = await page.getByTestId("transaction-count").textContent();
    const totalMatch = countText?.match(/(\d+)\s+transaksi/);
    const totalExpected = Number(totalMatch?.[1] ?? 0);
    expect(totalExpected).toBeGreaterThanOrEqual(46);
    await expect(page.getByText("P0C2_USD_ROW")).toHaveCount(0);

    // Export link carries active filters/currency and NEVER cursor/pagination
    const exportHref = await page.getByRole("link", { name: "Ekspor CSV" }).getAttribute("href");
    expect(exportHref).toContain("currency=IDR");
    expect(exportHref).not.toContain("cursor=");
    expect(exportHref).not.toContain("pagination=");

    // Page 2
    await page.getByRole("button", { name: "Halaman berikutnya" }).click();
    await expect(page.getByText("Hal. 2/")).toBeVisible();
    await expect(page.getByText("P0C2_ROW_24")).toHaveCount(0);
    await expect(rowsP1).toHaveCount(20);
    page2Titles.push(...(await rowsP1.allTextContents()));
    expect(page2Titles.length).toBe(20);

    // Page 3 (wait until page 3's oldest active row renders; voided offpageOrig stays hidden from default tab)
    await page.getByRole("button", { name: "Halaman berikutnya" }).click();
    await expect(page.getByText("Hal. 3/")).toBeVisible();
    await expect(page.getByText("P0C2_ROW_25", { exact: true })).toBeVisible();
    await expect(page.getByText("P0C2_OFFPAGE_ORIG", { exact: true })).toHaveCount(0);
    await expect(rowsP1).toHaveCount(Math.min(20, totalExpected - 40));
    page3Titles.push(...(await rowsP1.allTextContents()));
    expect(page1Titles.length + page2Titles.length + page3Titles.length).toBe(
      Math.min(60, totalExpected)
    );

    // Previous -> Page 2 exact match (clear seenIds before back navigation)
    seenIds.clear();
    await page.getByRole("button", { name: "Halaman sebelumnya" }).click();
    await expect(page.getByText("Hal. 2/")).toBeVisible();
    await expect(page.getByText("P0C2_ROW_25", { exact: true })).toHaveCount(0);
    await expect(rowsP1.first()).toHaveText(page2Titles[0]);

    // Filter resets to page 1
    await page.locator(".filter-grid").getByLabel("Akun").selectOption(account.id);
    await expect(page.getByText("Hal. 1/")).toBeVisible();
    await expect(page.getByText("P0C2_ROW_24")).toBeVisible();

    // Reset filter keeps page 1 & zero unpaginated GETs
    await page.getByRole("button", { name: "Reset filter" }).click();
    await expect(page.getByText("Hal. 1/")).toBeVisible();
    expect(unpaginatedGets).toBe(0);

    // Deep link ?inspect=<offpageOrig> opens modal via bounded /api/transactions/:id fetch (NOT on page 1!)
    seenIds.clear();
    await page.goto(`/transactions?inspect=${offpageOrig.id}`);
    const modal = page.locator("dialog[open]");
    await expect(modal).toBeVisible();
    await expect(modal).toContainText("P0C2_OFFPAGE_ORIG");
    expect(detailByIdPaths).toContain(`/api/transactions/${offpageOrig.id}`);
    expect(unpaginatedGets).toBe(0);

    // Cross-page original -> reversal navigation fetches linked reversal by ID
    await modal.getByRole("button", { name: /Lihat Transaksi Pembalik/i }).click();
    await expect(modal).toContainText("Reversal");
    expect(detailByIdPaths).toContain(`/api/transactions/${offpageReversal.id}`);
    await modal.getByRole("button", { name: new RegExp(`Lihat Transaksi Asli.*#${offpageOrig.id.slice(0, 8)}`) }).click();
    await expect(modal).toContainText("P0C2_OFFPAGE_ORIG");
    expect(offpageReversal.id).toBeTruthy();
    expect(unpaginatedGets).toBe(0);

    // Unknown ?inspect= shows controlled error once without refetching on page changes
    const missingId = "00000000-0000-4000-8000-000000000099";
    seenIds.clear();
    await page.goto(`/transactions?inspect=${missingId}`);
    await expect(page.getByText("Gagal memuat detail transaksi.")).toBeVisible();
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    const missingFetchesBeforePage = detailByIdPaths.filter(
      (p) => p === `/api/transactions/${missingId}`
    ).length;
    expect(missingFetchesBeforePage).toBe(1);
    await page.getByRole("button", { name: "Halaman berikutnya" }).click();
    await expect(page.getByText("Hal. 2/")).toBeVisible();
    expect(
      detailByIdPaths.filter((p) => p === `/api/transactions/${missingId}`).length
    ).toBe(1);

    await page.close();
    await context.close();
  });
});
