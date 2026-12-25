import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";

const EVIDENCE_DIR = process.env.AUDIT_EVIDENCE_DIR || "";

async function setTheme(page: import("@playwright/test").Page, theme: "light" | "dark") {
  await page.evaluate((t) => {
    document.documentElement.classList.toggle("dark", t === "dark");
    document.documentElement.dataset.theme = t;
    localStorage.setItem("theme", t);
    localStorage.setItem("mtp-theme", t);
    localStorage.setItem("mtp_theme", t);
  }, theme);
  await page.waitForTimeout(250);
}

test.describe("Transaction History Cleanup & Audit Visibility", () => {
  test("separates active transactions from voided/reversals, filters & exports per tab, updates Summary latest, stays responsive across viewports and themes", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    if (EVIDENCE_DIR) {
      fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
    }

    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const setupPage = await context.newPage();
    const email = `audit-vis-${Date.now()}@example.com`;

    const regRes = await setupPage.request.post("/api/auth/register", {
      data: { email, password: "AuditPass123!", display_name: "Demo Audit User" },
    });
    expect(regRes.status()).toBe(201);

    const bcaRes = await setupPage.request.post("/api/accounts", {
      data: { name: "BCA Utama", type: "bank", currency: "IDR", opening_balance_minor: 12_500_000 },
    });
    const { account: bca } = await bcaRes.json();

    const ovoRes = await setupPage.request.post("/api/accounts", {
      data: { name: "OVO Harian", type: "ewallet", currency: "IDR", opening_balance_minor: 1_200_000 },
    });
    const { account: ovo } = await ovoRes.json();

    const foodRes = await setupPage.request.post("/api/categories", {
      data: { name: "Makan Demo", kind: "expense" },
    });
    const { category: food } = await foodRes.json();

    const incRes = await setupPage.request.post("/api/categories", {
      data: { name: "Gaji Demo", kind: "income" },
    });
    const { category: inc } = await incRes.json();

    // Seed active transactions covering income, expense, refund, transfer, adjustment
    const activeSeed = [
      {
        type: "income",
        account_id: bca.id,
        category_id: inc.id,
        amount_minor: 8_500_000,
        local_date: "2026-12-22",
        occurred_at: "2026-12-22T09:00:00.000Z",
        description: "Gaji Bulanan",
      },
      {
        type: "expense",
        account_id: bca.id,
        category_id: food.id,
        amount_minor: 145_000,
        local_date: "2026-12-23",
        occurred_at: "2026-12-23T12:15:00.000Z",
        description: "Makan Siang Kantor",
      },
      {
        type: "expense",
        is_refund: true,
        account_id: bca.id,
        category_id: food.id,
        amount_minor: 45_000,
        local_date: "2026-12-24",
        occurred_at: "2026-12-24T10:30:00.000Z",
        description: "Refund Pesanan Batal",
      },
      {
        type: "transfer",
        account_id: bca.id,
        destination_account_id: ovo.id,
        amount_minor: 300_000,
        local_date: "2026-12-24",
        occurred_at: "2026-12-24T13:00:00.000Z",
        description: "Top up OVO",
      },
      {
        type: "adjustment",
        adjustment_direction: "credit",
        account_id: ovo.id,
        amount_minor: 15_000,
        local_date: "2026-12-25",
        occurred_at: "2026-12-25T08:00:00.000Z",
        description: "Koreksi Cashback",
      },
      {
        type: "expense",
        account_id: ovo.id,
        category_id: food.id,
        amount_minor: 38_000,
        local_date: "2026-12-25",
        occurred_at: "2026-12-25T09:20:00.000Z",
        description: "Kopi Pagi",
      },
    ];

    for (const row of activeSeed) {
      expect(
        (
          await setupPage.request.post("/api/transactions", {
            data: { ...row, status: "posted", currency: "IDR", input_source: "manual" },
          })
        ).status()
      ).toBe(201);
    }

    // Seed unconfirmed draft (must be excluded from active History & Summary Latest)
    expect(
      (
        await setupPage.request.post("/api/transactions", {
          data: {
            type: "expense",
            status: "draft",
            account_id: bca.id,
            category_id: food.id,
            amount_minor: 25_000,
            currency: "IDR",
            local_date: "2026-12-25",
            occurred_at: "2026-12-25T10:00:00.000Z",
            description: "DRAFT_HIDDEN_DEMO",
            input_source: "manual",
          },
        })
      ).status()
    ).toBe(201);

    // Seed voided expense + linked reversal
    const voidExpRes = await setupPage.request.post("/api/transactions", {
      data: {
        type: "expense",
        status: "posted",
        account_id: bca.id,
        category_id: food.id,
        amount_minor: 120_000,
        currency: "IDR",
        local_date: "2026-12-24",
        occurred_at: "2026-12-24T12:10:00.000Z",
        description: "Belanja Salah Input",
        input_source: "manual",
      },
    });
    expect(voidExpRes.status()).toBe(201);
    const { transaction: voidExp } = await voidExpRes.json();
    expect(
      (
        await setupPage.request.post(`/api/transactions/${voidExp.id}/void`, {
          data: { reason: "Transaksi tercatat dua kali" },
        })
      ).status()
    ).toBe(201);

    // Seed voided transfer + linked reversal
    const voidXferRes = await setupPage.request.post("/api/transactions", {
      data: {
        type: "transfer",
        status: "posted",
        account_id: bca.id,
        destination_account_id: ovo.id,
        amount_minor: 200_000,
        currency: "IDR",
        local_date: "2026-12-23",
        occurred_at: "2026-12-23T09:45:00.000Z",
        description: "Transfer Salah Tujuan",
        input_source: "manual",
      },
    });
    expect(voidXferRes.status()).toBe(201);
    const { transaction: voidXfer } = await voidXferRes.json();
    expect(
      (
        await setupPage.request.post(`/api/transactions/${voidXfer.id}/void`, {
          data: { reason: "Nominal transfer tertukar" },
        })
      ).status()
    ).toBe(201);

    await setupPage.close();

    const page = await context.newPage();

    // 1. Summary Latest Transactions: excludes voided/reversal/draft, fills with active posted rows
    await page.goto("/");
    await setTheme(page, "light");
    const recentSection = page.locator('section[aria-labelledby="recent-heading"]');
    await expect(recentSection.getByText("Kopi Pagi")).toBeVisible();
    await expect(recentSection.getByText("Koreksi Cashback")).toBeVisible();
    await expect(recentSection.getByText("Top up OVO")).toBeVisible();
    await expect(recentSection.getByText("Refund Pesanan Batal")).toBeVisible();
    await expect(recentSection.getByText("Belanja Salah Input")).toHaveCount(0);
    await expect(recentSection.getByText("Transfer Salah Tujuan")).toHaveCount(0);
    await expect(recentSection.getByText("DRAFT_HIDDEN_DEMO")).toHaveCount(0);

    await recentSection.scrollIntoViewIfNeeded();
    if (EVIDENCE_DIR) {
      await page.waitForTimeout(350);
      await page.screenshot({
        path: path.join(EVIDENCE_DIR, "05-summary-latest-desktop-light.png"),
        animations: "disabled",
        fullPage: false,
      });
    }

    // See all opens /transactions on default Transaksi tab
    await recentSection.getByRole("link", { name: /Lihat Semua/i }).click();
    await expect(page).toHaveURL(/\/transactions$/);
    const activeTab = page.getByRole("tab", { name: "Transaksi" });
    const auditTab = page.getByRole("tab", { name: "Dibatalkan & Pembalik" });
    await expect(activeTab).toHaveAttribute("aria-selected", "true");
    await expect(auditTab).toHaveAttribute("aria-selected", "false");

    // 2. Active tab content & CSV link
    await expect(page.getByText("Kopi Pagi")).toBeVisible();
    await expect(page.getByText("Refund Pesanan Batal")).toBeVisible();
    await expect(page.getByText("Koreksi Cashback")).toBeVisible();
    await expect(page.getByText("Top up OVO")).toBeVisible();
    await expect(page.getByText("Belanja Salah Input")).toHaveCount(0);
    await expect(page.getByText("DRAFT_HIDDEN_DEMO")).toHaveCount(0);
    const activeExportHref = await page.getByRole("link", { name: "Ekspor CSV" }).getAttribute("href");
    expect(activeExportHref).toContain("view=active");

    if (EVIDENCE_DIR) {
      await page.waitForTimeout(350);
      await page.screenshot({
        path: path.join(EVIDENCE_DIR, "01-history-transactions-desktop-light.png"),
        animations: "disabled",
        fullPage: false,
      });
    }

    // 3. Switch to Audit tab -> grouped pairs, expanded details, net ledger impact, CSV link
    await auditTab.click();
    await expect(auditTab).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("audit-history-list")).toBeVisible();
    await expect(page.getByTestId("transaction-count")).toContainText("2 grup koreksi");
    await expect(page.getByTestId("transaction-count")).toContainText("4 catatan");
    const auditExportHref = await page.getByRole("link", { name: "Ekspor CSV" }).getAttribute("href");
    expect(auditExportHref).toContain("view=audit");

    // Expand first audit pair
    await page.getByRole("button", { name: /Belanja Salah Input/i }).click();
    await expect(page.getByText("Transaksi tercatat dua kali")).toBeVisible();
    await expect(page.getByText(/Netral/i).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Lihat detail asli" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Lihat detail pembalik" })).toBeVisible();

    if (EVIDENCE_DIR) {
      await page.waitForTimeout(350);
      await page.screenshot({
        path: path.join(EVIDENCE_DIR, "02-history-audit-desktop-light.png"),
        animations: "disabled",
        fullPage: false,
      });
    }

    // 4. Filter persistence across tab switch & Reset filter stays on active tab
    await page.locator(".filter-grid").getByLabel("Kategori").selectOption(food.id);
    await expect(page.getByTestId("transaction-count")).toContainText("1 grup koreksi");
    await expect(page.getByTestId("transaction-count")).toContainText("2 catatan");
    await activeTab.click();
    await expect(page.locator(".filter-grid").getByLabel("Kategori")).toHaveValue(food.id);
    await expect(page.getByText("Kopi Pagi")).toBeVisible();
    await expect(page.getByText("Gaji Bulanan")).toHaveCount(0);

    await auditTab.click();
    await expect(page.locator(".filter-grid").getByLabel("Kategori")).toHaveValue(food.id);
    await page.getByRole("button", { name: "Reset filter" }).click();
    await expect(auditTab).toHaveAttribute("aria-selected", "true");
    await expect(page.locator(".filter-grid").getByLabel("Kategori")).toHaveValue("");
    await expect(page.getByTestId("transaction-count")).toContainText("2 grup koreksi");

    // 5. Responsive overflow check across 320, 375, 390, 768, 1024, 1440
    for (const width of [320, 375, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForTimeout(150);
      const overflowAudit = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(overflowAudit, `audit horizontal overflow at ${width}px`).toBe(false);
    }

    // 6. Mobile screenshots (light active + dark audit expanded + dark summary)
    await page.setViewportSize({ width: 390, height: 844 });
    await activeTab.click();
    await setTheme(page, "light");
    await page.waitForTimeout(350);
    const overflowActive390 = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(overflowActive390).toBe(false);
    if (EVIDENCE_DIR) {
      await page.screenshot({
        path: path.join(EVIDENCE_DIR, "03-history-transactions-mobile-390-light.png"),
        animations: "disabled",
        fullPage: false,
      });
    }

    await auditTab.click();
    await setTheme(page, "dark");
    await page.getByRole("button", { name: /Belanja Salah Input/i }).click();
    if (EVIDENCE_DIR) {
      await page.waitForTimeout(350);
      await page.screenshot({
        path: path.join(EVIDENCE_DIR, "04-history-audit-mobile-390-dark.png"),
        animations: "disabled",
        fullPage: false,
      });
    }

    await page.goto("/");
    await setTheme(page, "dark");
    await page.locator('section[aria-labelledby="recent-heading"]').scrollIntoViewIfNeeded();
    if (EVIDENCE_DIR) {
      await page.waitForTimeout(350);
      await page.screenshot({
        path: path.join(EVIDENCE_DIR, "06-summary-latest-mobile-390-dark.png"),
        animations: "disabled",
        fullPage: false,
      });
    }

    await page.close();
    await context.close();
  });
});
