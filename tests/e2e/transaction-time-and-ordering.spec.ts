import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const SHOT_DIR =
  "/Users/imadprakoso/.gemini/antigravity/brain/6904e7aa-c695-4d11-8631-bc9830bfa008/scratch/tx-time-screenshots";

test.describe("Transaction time & deterministic newest-first ordering", () => {
  test.beforeAll(() => {
    fs.mkdirSync(SHOT_DIR, { recursive: true });
  });

  test("same-day newest-first order, detail WIB time, manual add time, draft edit preservation & mobile layout", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    const consoleErrors: string[] = [];
    const hydrationWarnings: string[] = [];
    page.on("console", (msg) => {
      const txt = msg.text();
      if (msg.type() === "error") consoleErrors.push(txt);
      if (/hydrat/i.test(txt)) hydrationWarnings.push(txt);
    });

    const email = `tx-time-e2e-${Date.now()}@example.com`;
    const regRes = await page.request.post("/api/auth/register", {
      data: { email, password: "Password123!", display_name: "Time Tester" },
    });
    expect(regRes.status()).toBe(201);

    const accRes = await page.request.post("/api/accounts", {
      data: {
        name: "BCA Time Test",
        type: "bank",
        currency: "IDR",
        opening_balance_minor: 5_000_000,
      },
    });
    expect(accRes.status()).toBe(201);
    const accountId = (await accRes.json()).account.id as string;

    const catRes = await page.request.post("/api/categories", {
      data: { name: "Makan Time", kind: "expense" },
    });
    expect(catRes.status()).toBe(201);
    const categoryId = (await catRes.json()).category.id as string;

    // Seed 3 same-day transactions with distinct instants + 1 extra tied instant for deterministic id DESC
    const seeded = [
      { desc: "Pagi 08.15", occurred_at: "2026-12-24T01:15:00.000Z", amount: 11_000 },
      { desc: "Siang 12.00", occurred_at: "2026-12-24T05:00:00.000Z", amount: 22_000 },
      { desc: "Sore 17.45 A", occurred_at: "2026-12-24T10:45:00.000Z", amount: 33_000 },
      { desc: "Sore 17.45 B", occurred_at: "2026-12-24T10:45:00.000Z", amount: 34_000 },
    ];
    const seededRows: Array<{ id: string; desc: string }> = [];
    for (const row of seeded) {
      const r = await page.request.post("/api/transactions", {
        data: {
          account_id: accountId,
          category_id: categoryId,
          type: "expense",
          status: "posted",
          local_date: "2026-12-24",
          occurred_at: row.occurred_at,
          amount_minor: row.amount,
          currency: "IDR",
          description: row.desc,
        },
      });
      expect(r.status()).toBe(201);
      const tx = (await r.json()).transaction;
      seededRows.push({ id: tx.id, desc: row.desc });
    }

    // Verify canonical API order (17:45 tie-broken by id DESC, then 12:00, then 08:15)
    const tiedSorted = seededRows
      .filter((r) => r.desc.startsWith("Sore 17.45"))
      .sort((a, b) => (b.id > a.id ? 1 : -1));
    const expectedOrder = [
      tiedSorted[0].desc,
      tiedSorted[1].desc,
      "Siang 12.00",
      "Pagi 08.15",
    ];

    await page.goto("/transactions");
    const rows = page.locator("main button").filter({ hasText: /Pagi 08\.15|Siang 12\.00|Sore 17\.45/ });
    await expect(rows).toHaveCount(4);
    const renderedTexts = await rows.allTextContents();
    expectedOrder.forEach((label, idx) => {
      expect(renderedTexts[idx]).toContain(label);
    });
    await page.waitForTimeout(450);
    await page.screenshot({
      path: path.join(SHOT_DIR, "04-same-day-newest-first.png"),
      animations: "disabled",
    });

    // Open desktop transaction detail -> verify Tanggal + Waktu in WIB
    await rows.nth(0).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Tanggal");
    await expect(dialog).toContainText("24 Des 2026");
    await expect(dialog).toContainText("Waktu");
    await expect(dialog).toContainText("17.45 WIB");
    await page.waitForTimeout(350);
    await page.screenshot({
      path: path.join(SHOT_DIR, "01-detail-desktop-1440.png"),
      animations: "disabled",
    });

    // Mobile 390x844 detail check
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(dialog).toContainText("17.45 WIB");
    const overflow390 = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflow390).toBe(false);
    await page.screenshot({ path: path.join(SHOT_DIR, "02-detail-mobile-390.png") });

    // Compact mobile 320x568 detail check
    await page.setViewportSize({ width: 320, height: 568 });
    const overflow320 = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflow320).toBe(false);
    await page.screenshot({ path: path.join(SHOT_DIR, "05-detail-mobile-320.png") });
    await page.keyboard.press("Escape");

    // Manual Add on 390x844 with explicit chosen time 19:08
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/add");
    const dateInput = page.locator("#manual-date");
    const timeInput = page.locator("#manual-time");
    await expect(dateInput).toBeVisible();
    await expect(timeInput).toBeVisible();
    // Default time must be populated as HH:mm
    await expect(timeInput).toHaveValue(/^\d{2}:\d{2}$/);
    const fontSize = await timeInput.evaluate((el) =>
      parseFloat(window.getComputedStyle(el).fontSize)
    );
    expect(fontSize).toBeGreaterThanOrEqual(16);

    const overflowAdd = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflowAdd).toBe(false);

    await page.locator("#manual-amount").fill("45000");
    await dateInput.fill("2026-12-24");
    await timeInput.fill("19:08");
    await page.locator("#manual-desc").fill("Makan Malam 19.08");
    await dateInput.scrollIntoViewIfNeeded();
    await page.waitForTimeout(450);
    await page.screenshot({
      path: path.join(SHOT_DIR, "03-manual-add-mobile-390.png"),
      animations: "disabled",
    });

    await page.getByRole("button", { name: "Simpan Transaksi" }).click();
    await expect(page.getByText(/berhasil diposting/i)).toBeVisible();
    // Time field should stay a valid current Jakarta HH:mm after reset
    await expect(timeInput).toHaveValue(/^\d{2}:\d{2}$/);

    // Verify new manual transaction sits at the top of /transactions and shows 19.08 WIB
    await page.goto("/transactions");
    const firstRow = page.locator("main button").filter({ hasText: "Makan Malam 19.08" });
    await expect(firstRow).toBeVisible();
    const allRows = await page
      .locator("main button")
      .filter({ hasText: /Makan Malam 19\.08|Sore 17\.45|Siang 12\.00|Pagi 08\.15/ })
      .allTextContents();
    expect(allRows[0]).toContain("Makan Malam 19.08");
    await firstRow.click();
    await expect(page.getByRole("dialog")).toContainText("19.08 WIB");
    await page.keyboard.press("Escape");

    // Draft edit: create draft at 10:25 WIB, change date only -> preserves 10.25 WIB; change time only -> 16.40 WIB
    const draftRes = await page.request.post("/api/transactions", {
      data: {
        account_id: accountId,
        category_id: categoryId,
        type: "expense",
        status: "draft",
        local_date: "2026-12-24",
        occurred_at: "2026-12-24T03:25:00.000Z",
        amount_minor: 19_000,
        currency: "IDR",
        description: "Draft Waktu Uji",
      },
    });
    expect(draftRes.status()).toBe(201);
    const draftId = (await draftRes.json()).transaction.id as string;

    await page.goto(`/transactions?inspect=${draftId}`);
    const draftDialog = page.getByRole("dialog");
    await expect(draftDialog).toContainText("10.25 WIB");
    await draftDialog.getByRole("button", { name: "Edit" }).click();
    await draftDialog.locator('input[type="date"]').fill("2026-12-23");
    await draftDialog.getByRole("button", { name: "Simpan Draf" }).click();
    await expect(draftDialog).not.toBeVisible();

    await page.goto(`/transactions?inspect=${draftId}`);
    await expect(page.getByRole("dialog")).toContainText("23 Des 2026");
    await expect(page.getByRole("dialog")).toContainText("10.25 WIB");

    await page.getByRole("dialog").getByRole("button", { name: "Edit" }).click();
    await page.getByRole("dialog").locator('input[type="time"]').fill("16:40");
    await page.getByRole("dialog").getByRole("button", { name: "Simpan Draf" }).click();
    await expect(page.getByRole("dialog")).not.toBeVisible();

    await page.goto(`/transactions?inspect=${draftId}`);
    await expect(page.getByRole("dialog")).toContainText("23 Des 2026");
    await expect(page.getByRole("dialog")).toContainText("16.40 WIB");

    expect(hydrationWarnings).toEqual([]);
    expect(consoleErrors).toEqual([]);
    await page.close();
    await context.close();
  });
});
