import { expect, test } from "@playwright/test";

test.describe("Account Reconciliation — Desktop, Tablet, Mobile & Async Race E2E", () => {
  test("ready form, 2-stage preview->post separation, stale guard, backdated warning, reversal, overflow & P&L isolation", async ({
    browser,
  }, testInfo) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const email = `reconcil-e2e-${Date.now()}@example.com`;
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    const regRes = await page.request.post("/api/auth/register", {
      data: { email, password: "Password123!", display_name: "Reconcil Tester" },
    });
    expect(regRes.status()).toBe(201);

    const bankRes = await page.request.post("/api/accounts", {
      data: { name: "BCA Uji", type: "bank", currency: "IDR", opening_balance_minor: 1_000_000 },
    });
    expect(bankRes.status()).toBe(201);
    const bankId = (await bankRes.json()).account.id as string;

    const cardRes = await page.request.post("/api/accounts", {
      data: { name: "Kartu Uji", type: "credit_card", currency: "IDR", opening_balance_minor: -500_000 },
    });
    expect(cardRes.status()).toBe(201);
    const cardId = (await cardRes.json()).account.id as string;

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

    // Query-param navigation opens panel and selects target account directly
    await page.goto(`/accounts?tab=reconciliation&accountId=${cardId}`);
    const panel = page.getByTestId("account-reconciliation-panel");
    await expect(panel).toBeVisible();
    await expect(panel.getByLabel("Akun", { exact: true })).toHaveValue(cardId);
    // Clean account name without raw "(credit_card)" enum appended
    await expect(panel.getByLabel("Akun", { exact: true }).locator("option:checked")).toHaveText("Kartu Uji");
    await expect(panel).toContainText("Asia/Jakarta");

    // 2-stage separation: Posting rekonsiliasi is NOT rendered before preview succeeds
    await expect(panel.getByRole("button", { name: "Posting rekonsiliasi" })).toHaveCount(0);

    // Inline liability guidance on positive outstanding input
    await panel.getByLabel("Saldo real pada cutoff").fill("750000");
    await expect(panel).toContainText(/positif terdeteksi pada akun kewajiban/i);

    // Switch to BCA Uji and capture ready form screenshots (desktop + mobile)
    await panel.getByLabel("Akun", { exact: true }).selectOption(bankId);
    await panel.getByLabel("Waktu cutoff (WIB)").fill("2026-12-22T17:00");
    await panel.getByLabel("Saldo real pada cutoff").fill("950000");
    await panel.screenshot({ path: testInfo.outputPath("desktop-ready-form-1440.png") });

    // Compute preview -> reveals review section with Posting rekonsiliasi
    await panel.getByRole("button", { name: "Hitung preview" }).click();
    const previewBox = panel.getByTestId("reconcil-preview-summary");
    await expect(previewBox).toBeVisible();
    await expect(previewBox).toContainText("800.000");
    await expect(previewBox).toContainText("950.000");
    await expect(previewBox).toContainText("+Rp");
    await expect(previewBox).toContainText("150.000");
    await panel.screenshot({ path: testInfo.outputPath("desktop-preview-1440.png") });

    const postBtn = previewBox.getByRole("button", { name: "Posting rekonsiliasi" });
    await expect(postBtn).toBeDisabled();
    await panel.getByLabel("Alasan").selectOption("statement_sync");
    await expect(postBtn).toBeEnabled();

    // Backdated tx before posting triggers 409 stale guard
    await page.request.post("/api/transactions", {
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

    await postBtn.click();
    await expect(page.getByRole("dialog")).toContainText("Konfirmasi Posting Rekonsiliasi");
    await page.getByRole("dialog").getByRole("button", { name: "Ya, Posting Rekonsiliasi" }).click();
    await expect(panel).toContainText(/berubah sejak preview|muat ulang preview/i);
    await expect(previewBox).toHaveCount(0);

    // Refresh preview -> ledger 750.000, real 950.000, diff +200.000
    await panel.getByRole("button", { name: "Hitung preview" }).click();
    await expect(previewBox).toContainText("750.000");
    await expect(previewBox).toContainText("200.000");

    const dashBefore = await (await page.request.get("/api/dashboard?month=2026-12")).json();
    const txsBefore = await (await page.request.get("/api/transactions")).json();
    expect(dashBefore.response_version).toBe(2);
    expect("transactions" in dashBefore).toBe(false);

    await postBtn.click();
    await page.getByRole("dialog").getByRole("button", { name: "Ya, Posting Rekonsiliasi" }).click();
    await expect(panel.getByTestId("reconcil-history")).toContainText("Tercatat");
    await expect(panel.getByTestId("reconcil-history")).toContainText("200.000");

    // P&L and transaction count remain isolated
    const dashAfter = await (await page.request.get("/api/dashboard?month=2026-12")).json();
    const txsAfter = await (await page.request.get("/api/transactions")).json();
    expect(dashAfter.response_version).toBe(2);
    expect("transactions" in dashAfter).toBe(false);
    expect(dashAfter.summary.expense_minor).toBe(dashBefore.summary.expense_minor);
    expect(dashAfter.summary.income_minor).toBe(dashBefore.summary.income_minor);
    expect(txsAfter.transactions.length).toBe(txsBefore.transactions.length);

    // Selected account MUST remain bankId after onChanged() reload (not snapped back to cardId!)
    await expect(panel.getByLabel("Akun", { exact: true })).toHaveValue(bankId);

    // Backdated tx after posting triggers live warning + reverse flow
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
    await expect(panel).toBeVisible();
    await expect(panel.getByTestId("reconcil-history")).toContainText(/backdated/i);

    await panel.getByTestId("reconcil-history").getByRole("button", { name: /Balik/i }).first().click();
    const revDialog = page.getByRole("dialog");
    await revDialog.getByLabel("Alasan pembalikan").fill("Ada transaksi telat catat");
    await revDialog.getByRole("button", { name: "Ya, Balik Rekonsiliasi" }).click();
    await expect(panel.getByTestId("reconcil-history")).toContainText("Dibalik");

    // Responsive matrix checks: 768x1024, 390x844, 320x568 (zero horizontal overflow & cutoff input containment)
    for (const vp of [
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
      { width: 320, height: 568 },
    ]) {
      await page.setViewportSize(vp);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      );
      expect(overflow, `overflow at ${vp.width}x${vp.height}`).toBe(false);

      const primaryCard = panel.locator(":scope > div").first();
      const cutoffInput = panel.locator("#rec-cutoff");
      const accountSelect = panel.locator("#rec-account");
      const [cardBox, cutoffBox, accountBox] = await Promise.all([
        primaryCard.boundingBox(),
        cutoffInput.boundingBox(),
        accountSelect.boundingBox(),
      ]);
      expect(cardBox, `cardBox at ${vp.width}x${vp.height}`).not.toBeNull();
      expect(cutoffBox, `cutoffBox at ${vp.width}x${vp.height}`).not.toBeNull();
      expect(accountBox, `accountBox at ${vp.width}x${vp.height}`).not.toBeNull();
      expect(
        cutoffBox!.x,
        `cutoff left edge inside card at ${vp.width}x${vp.height}`
      ).toBeGreaterThanOrEqual(cardBox!.x);
      expect(
        cutoffBox!.x + cutoffBox!.width,
        `cutoff right edge inside card at ${vp.width}x${vp.height}`
      ).toBeLessThanOrEqual(cardBox!.x + cardBox!.width + 0.5);
      if (vp.width <= 420) {
        expect(
          Math.abs(cutoffBox!.width - accountBox!.width),
          `cutoff width matches account select at ${vp.width}x${vp.height}`
        ).toBeLessThanOrEqual(2);
      }
      const cutoffStyles = await cutoffInput.evaluate((el) => {
        const cs = window.getComputedStyle(el);
        return {
          boxSizing: cs.boxSizing,
          appearance: cs.appearance,
          display: cs.display,
        };
      });
      expect(cutoffStyles).toEqual({
        boxSizing: "border-box",
        appearance: "none",
        display: "flex",
      });

      if (vp.width === 390) {
        await panel.screenshot({ path: testInfo.outputPath("mobile-ready-form-390.png") });
        await panel.getByTestId("reconcil-history").screenshot({
          path: testInfo.outputPath("mobile-history-390.png"),
        });
      }
    }

    // Never appears in /transactions
    await page.goto("/transactions");
    await expect(page.locator("body")).not.toContainText("statement_sync");

    const unexpectedErrors = consoleErrors.filter((m) => !m.includes("409 (Conflict)"));
    expect(unexpectedErrors).toEqual([]);
    await page.close();
    await context.close();
  });

  test("compact not-ready state hides unusable form/history duplicate and transient 503 stays retryable", async ({
    browser,
  }, testInfo) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const email = `reconcil-notready-${Date.now()}@example.com`;
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await page.request.post("/api/auth/register", {
      data: { email, password: "Password123!", display_name: "Schema Guard Tester" },
    });
    await page.request.post("/api/accounts", {
      data: { name: "BCA Preview", type: "bank", currency: "IDR", opening_balance_minor: 500_000 },
    });

    let calls = 0;
    await page.route("**/api/reconciliations**", async (route) => {
      calls += 1;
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

    await page.goto("/");
    await expect(page.locator("body")).not.toContainText("Data belum dapat ditampilkan");

    await page.goto("/accounts?tab=reconciliation");
    const panel = page.getByTestId("account-reconciliation-panel");
    const banner = panel.getByTestId("reconcil-schema-not-ready");
    await expect(banner).toBeVisible();
    await expect(banner).toContainText("Rekonsiliasi belum tersedia");
    // Unusable form and duplicate History card MUST be hidden
    await expect(panel.getByLabel("Saldo real pada cutoff")).toHaveCount(0);
    await expect(panel.getByTestId("reconcil-history")).toHaveCount(0);
    await expect(panel).not.toContainText(/account_reconciliations|PGRST|42P01|SQL/i);

    await panel.screenshot({ path: testInfo.outputPath("desktop-not-ready-1440.png") });
    await page.setViewportSize({ width: 390, height: 844 });
    await panel.screenshot({ path: testInfo.outputPath("mobile-not-ready-390.png") });

    // No auto-retry loop
    const countAfterRender = calls;
    await page.waitForTimeout(800);
    expect(calls).toBe(countAfterRender);
    expect(countAfterRender).toBeLessThanOrEqual(2);

    const unexpectedErrors = consoleErrors.filter(
      (m) => !m.includes("503 (Service Unavailable)")
    );
    expect(unexpectedErrors).toEqual([]);
    await page.close();
    await context.close();
  });
});
