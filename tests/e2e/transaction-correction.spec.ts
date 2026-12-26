import { test, expect } from "@playwright/test";

async function setTheme(page: import("@playwright/test").Page, theme: "light" | "dark") {
  await page.evaluate((t) => {
    document.documentElement.classList.toggle("dark", t === "dark");
    document.documentElement.dataset.theme = t;
    localStorage.setItem("theme", t);
    localStorage.setItem("mtp-theme", t);
    localStorage.setItem("mtp_theme", t);
  }, theme);
  await page.waitForTimeout(200);
}

test.describe("Transaction Correction Engine UI", () => {
  test("edits posted expense with financial impact preview, credit card semantics, unsaved guard, edit history, and transfer editing across desktop/mobile light/dark", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    const consoleErrors: string[] = [];
    const failedResponses: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("response", (res) => {
      if (res.status() >= 500) failedResponses.push(`${res.status()} ${res.url()}`);
    });

    // Register isolated test user
    const email = `edit-tx-${Date.now()}@example.com`;
    const regRes = await page.request.post("/api/auth/register", {
      data: { email, password: "EditPass123!", display_name: "Edit Tx Tester" },
    });
    expect(regRes.status()).toBe(201);

    // Create Tokopedia Card (credit_card) and BRI (bank)
    const cardRes = await page.request.post("/api/accounts", {
      data: {
        name: "Tokopedia Card",
        type: "credit_card",
        currency: "IDR",
        opening_balance_minor: 0,
      },
    });
    const briRes = await page.request.post("/api/accounts", {
      data: {
        name: "BRI",
        type: "bank",
        currency: "IDR",
        opening_balance_minor: 500_000,
      },
    });
    const cardAcc = (await cardRes.json()).account;
    const briAcc = (await briRes.json()).account;

    // Create posted expense on Tokopedia Card (IDR 27,000) and posted transfer BRI -> Tokopedia Card (IDR 100,000)
    const expRes = await page.request.post("/api/transactions", {
      data: {
        local_date: "2026-12-20",
        occurred_at: "2026-12-20T09:30:00+07:00",
        type: "expense",
        status: "posted",
        account_id: cardAcc.id,
        amount_minor: 27_000,
        description: "Kopi salah akun",
      },
    });
    expect(expRes.status()).toBe(201);

    const tfRes = await page.request.post("/api/transactions", {
      data: {
        local_date: "2026-12-21",
        occurred_at: "2026-12-21T10:00:00+07:00",
        type: "transfer",
        status: "posted",
        account_id: briAcc.id,
        destination_account_id: cardAcc.id,
        amount_minor: 100_000,
        description: "Bayar tagihan",
      },
    });
    expect(tfRes.status()).toBe(201);

    // Navigate to History and open expense detail modal
    await page.goto("/transactions");
    await setTheme(page, "light");
    await page.getByRole("button", { name: /Kopi salah akun/i }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    // Edit transaksi MUST appear above Batalkan transaksi
    const buttons = dialog.locator("button");
    const editBtn = dialog.getByRole("button", { name: "Edit transaksi" });
    const voidBtn = dialog.getByRole("button", { name: "Batalkan transaksi" });
    await expect(editBtn).toBeVisible();
    await expect(voidBtn).toBeVisible();
    const editBox = await editBtn.boundingBox();
    const voidBox = await voidBtn.boundingBox();
    expect(editBox!.y).toBeLessThan(voidBox!.y);
    void buttons;

    // Enter Edit mode -> Save changes disabled before any edits
    await editBtn.click();
    await expect(dialog.getByRole("heading", { name: "Edit Transaksi" })).toBeVisible();
    const saveBtn = dialog.getByRole("button", { name: "Simpan Perubahan" });
    await expect(saveBtn).toBeDisabled();

    // Swap account Tokopedia Card -> BRI and update description
    await dialog.getByLabel("Akun").selectOption(briAcc.id);
    await dialog.getByLabel(/Deskripsi/i).fill("Kopi pakai BRI");

    // Verify Financial Impact Preview displays BOTH accounts and Credit Card badge
    const preview = dialog.getByTestId("correction-impact-preview");
    await expect(preview).toBeVisible();
    await expect(preview).toContainText("Tokopedia Card");
    await expect(preview).toContainText("Kartu Kredit");
    await expect(preview).toContainText("BRI");
    await expect(preview).toContainText("27.000");

    // Unsaved changes guard on Cancel
    await dialog.getByRole("button", { name: "Batal" }).click();
    await expect(dialog.getByTestId("unsaved-changes-banner")).toBeVisible();
    await dialog.getByRole("button", { name: "Tetap edit" }).click();
    await expect(dialog.getByTestId("unsaved-changes-banner")).toHaveCount(0);

    // Save changes
    await expect(saveBtn).toBeEnabled();
    await saveBtn.click();
    await expect(page.getByText("Transaksi berhasil diperbarui.")).toBeVisible();

    // Row reflects updated description AND subtle Diedit chip
    const editedRow = page.getByRole("button", { name: /Kopi pakai BRI/i });
    await expect(editedRow).toBeVisible();
    await expect(editedRow).toContainText("Diedit");

    // Re-open updated transaction -> verify Edit history disclosure
    await editedRow.click();
    await expect(dialog).toContainText("Diedit");
    const historyBtn = dialog.getByRole("button", { name: /Riwayat perubahan \(1\)/i });
    await expect(historyBtn).toBeVisible();
    await historyBtn.click();
    const historyPanel = dialog.getByTestId("transaction-edit-history");
    await expect(historyPanel).toContainText("Koreksi saldo");
    await expect(historyPanel).toContainText("Tokopedia Card");
    await expect(historyPanel).toContainText("BRI");
    await expect(historyPanel).toContainText("Kopi salah akun");
    await expect(historyPanel).toContainText("Kopi pakai BRI");
    await dialog.getByRole("button", { name: "Tutup" }).click();

    // Verify Transfer edit form (no category selector, mobile 390px + dark mode zero overflow)
    await page.setViewportSize({ width: 390, height: 844 });
    await setTheme(page, "dark");
    await page.getByRole("button", { name: /Bayar tagihan/i }).click();
    await dialog.getByRole("button", { name: "Edit transaksi" }).click();
    await expect(dialog.getByLabel("Akun asal")).toBeVisible();
    await expect(dialog.getByLabel("Akun tujuan")).toBeVisible();
    await expect(dialog.getByLabel("Kategori")).toHaveCount(0);
    await dialog.getByLabel(/Nominal/i).fill("120000");
    await expect(dialog.getByTestId("correction-impact-preview")).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(overflow).toBe(false);
    await dialog.getByRole("button", { name: "Simpan Perubahan" }).click();
    await expect(page.getByText("Transaksi berhasil diperbarui.")).toBeVisible();

    expect(consoleErrors).toEqual([]);
    expect(failedResponses).toEqual([]);
    await context.close();
  });
});
