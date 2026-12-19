import { test, expect, type Page } from "@playwright/test";

async function registerIsolatedUser(page: Page) {
  const email = `budget-qa-${Date.now()}@example.com`;
  await page.goto("/login");
  await page.getByRole("button", { name: "Daftar", exact: true }).first().click();
  await page.locator("#login-display-name").fill("Budget QA");
  await page.getByLabel(/Email/i).fill(email);
  await page.locator("#login-password").fill("BudgetPass123!");
  await page.locator('button[type="submit"]').click();
  await page.waitForURL("**/");
  await expect(page.getByTestId("kpi-total-balance")).toBeVisible();
}

async function resolveCssColorToRgb(page: Page, varName: string): Promise<string> {
  return page.evaluate((v) => {
    const el = document.createElement("span");
    el.style.color = `var(${v})`;
    el.style.display = "none";
    document.body.appendChild(el);
    const rgb = window.getComputedStyle(el).color;
    el.remove();
    return rgb;
  }, varName);
}

test.describe("Budget UI Visual Consistency E2E", () => {
  test("Budget inherits linked Category visual across create preview, edit identity, cards, Dashboard, Reports, Category updates, over-budget danger state, responsive & dark mode", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const serverErrors: Array<{ url: string; status: number }> = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });
    page.on("response", (res) => {
      if (res.status() >= 500) {
        serverErrors.push({ url: res.url(), status: res.status() });
      }
    });

    await registerIsolatedUser(page);

    // Ensure isolated user has one bank account for over-budget expense check
    const createAccRes = await page.request.post("/api/accounts", {
      data: {
        name: "Bank QA Budget",
        type: "bank",
        currency: "IDR",
        opening_balance_minor: 5_000_000,
      },
    });
    expect(createAccRes.status()).toBe(201);

    // Seed two dedicated active expense categories via authenticated API so test stays isolated & deterministic
    const catARes = await page.request.post("/api/categories", {
      data: {
        name: "Ngopi QA Budget",
        kind: "expense",
        icon: "Kopi",
        color: "pine",
      },
    });
    expect(catARes.status()).toBe(201);
    const catA = (await catARes.json()).category as { id: string; name: string };

    const catBRes = await page.request.post("/api/categories", {
      data: {
        name: "Transport QA Budget",
        kind: "expense",
        icon: "Bus",
        color: "azure",
      },
    });
    expect(catBRes.status()).toBe(201);
    const catB = (await catBRes.json()).category as { id: string; name: string };

    // 1. Open Budget tab & Create modal
    await page.goto("/accounts?tab=budgets");
    await page.getByRole("button", { name: /Tambah Anggaran/i }).click();
    const createModal = page.locator("dialog[open]");
    await expect(createModal).toBeVisible();

    // No independent icon/color picker swatches inside Budget modal
    await expect(createModal.locator("[data-color-swatch]")).toHaveCount(0);

    // 2. Preview shows selected Category visual & helper text
    const preview = createModal.getByTestId("budget-category-preview");
    await expect(preview).toBeVisible();
    await expect(createModal).toContainText("Ikon & warna mengikuti kategori");

    // 3. Changing <select> updates preview immediately
    const catSelect = createModal.locator("select");
    await catSelect.selectOption(catA.id);
    await expect(preview).toHaveAttribute("data-budget-category-id", catA.id);
    await expect(preview).toHaveAttribute("data-color", "pine");
    await expect(preview).toHaveAttribute("data-icon", "Kopi");
    await expect(preview).toContainText(catA.name);

    await catSelect.selectOption(catB.id);
    await expect(preview).toHaveAttribute("data-budget-category-id", catB.id);
    await expect(preview).toHaveAttribute("data-color", "azure");
    await expect(preview).toHaveAttribute("data-icon", "Bus");

    // Select Cat A back and submit
    await catSelect.selectOption(catA.id);
    await createModal.getByPlaceholder("Contoh: 1500000").fill("500000");

    // Test validation failure keeps modal open? First do valid save & verify response contains NO visual fields
    const postPromise = page.waitForResponse(
      (r) => r.url().includes("/api/budgets") && r.request().method() === "POST"
    );
    await createModal.getByRole("button", { name: "Simpan Anggaran" }).click();
    const postRes = await postPromise;
    expect(postRes.status()).toBe(201);
    const createdBudget = (await postRes.json()).budget as {
      id: string;
      category_id: string;
      amount_minor: number;
      month_key: string;
      icon?: unknown;
      color?: unknown;
    };
    expect(createdBudget.icon).toBeUndefined();
    expect(createdBudget.color).toBeUndefined();
    await expect(createModal).toHaveCount(0);

    // 4. Card renders inherited Category visual + 5. survives reload
    const budgetCard = page.locator(`[data-budget-id="${createdBudget.id}"]`);
    await expect(budgetCard).toHaveAttribute("data-budget-category-id", catA.id);
    await expect(budgetCard).toHaveAttribute("data-color", "pine");
    await expect(budgetCard).toHaveAttribute("data-icon", "Kopi");

    await page.reload();
    await expect(page.locator(`[data-budget-id="${createdBudget.id}"]`)).toHaveAttribute(
      "data-color",
      "pine"
    );

    // Touch targets >= 44x44 on Budget card edit/delete buttons
    for (const label of [
      `Edit anggaran ${catA.name}`,
      `Hapus anggaran ${catA.name}`,
    ]) {
      const box = await page.getByLabel(label).boundingBox();
      expect(box, `Touch target for ${label}`).not.toBeNull();
      expect(box!.width).toBeGreaterThanOrEqual(43.9);
      expect(box!.height).toBeGreaterThanOrEqual(43.9);
    }

    // 6. Edit modal shows read-only Category identity (no <select>, no color picker) & preserves visual on amount edit
    await page.getByLabel(`Edit anggaran ${catA.name}`).click();
    const editModal = page.locator("dialog[open]");
    const editIdentity = editModal.getByTestId("budget-edit-category-identity");
    await expect(editIdentity).toBeVisible();
    await expect(editIdentity).toHaveAttribute("data-budget-category-id", catA.id);
    await expect(editIdentity).toHaveAttribute("data-color", "pine");
    await expect(editIdentity).toHaveAttribute("data-icon", "Kopi");
    await expect(editIdentity).toContainText(catA.name);
    await expect(editModal.locator("select")).toHaveCount(0);
    await expect(editModal.locator("[data-color-swatch]")).toHaveCount(0);

    await editModal.locator('input[inputmode="decimal"]').fill("400000");
    await editModal.getByRole("button", { name: "Simpan", exact: true }).click();
    await expect(editModal).toHaveCount(0);
    await expect(budgetCard).toHaveAttribute("data-color", "pine");

    // 7. Category visual update propagates automatically to Budget card, Dashboard, and Reports
    await page.getByRole("button", { name: "Kategori" }).click();
    await page.getByLabel(`Edit kategori ${catA.name}`).click();
    const catEditModal = page.locator("dialog[open]");
    await catEditModal.getByLabel("Mawar").click();
    await catEditModal.getByLabel("Cari ikon").fill("Pesawat");
    await catEditModal.getByRole("button", { name: "Pesawat", exact: true }).click();
    await catEditModal.getByRole("button", { name: "Simpan Kategori" }).click();
    await expect(catEditModal).toHaveCount(0);

    // Budget card automatically updates without touching Budget
    await page.goto("/accounts?tab=budgets");
    await expect(page.locator(`[data-budget-id="${createdBudget.id}"]`)).toHaveAttribute(
      "data-color",
      "berry"
    );
    await expect(page.locator(`[data-budget-id="${createdBudget.id}"]`)).toHaveAttribute(
      "data-icon",
      "Pesawat"
    );

    // 8. Dashboard renders the same Category visual
    await page.goto("/");
    const dashBudget = page.locator(`#anggaran [data-budget-id="${createdBudget.id}"]`);
    await expect(dashBudget).toBeVisible();
    await expect(dashBudget.locator("[data-color]")).toHaveAttribute("data-color", "berry");
    await expect(dashBudget.locator("[data-icon]")).toHaveAttribute("data-icon", "Pesawat");

    // 9. Reports renders the same Category visual & drill-down works
    await page.goto("/reports");
    const reportBudget = page.locator(`[data-budget-id="${createdBudget.id}"]`);
    await expect(reportBudget).toBeVisible();
    await expect(reportBudget.locator("[data-color]")).toHaveAttribute("data-color", "berry");
    await expect(reportBudget.locator("[data-icon]")).toHaveAttribute("data-icon", "Pesawat");
    await reportBudget.click();
    await expect(
      page.locator("#sources").getByRole("button", { name: catA.name })
    ).toBeVisible();

    // 10. Over-budget state: add one posted expense exceeding 400,000 monthly (and 1,200,000 3-month default Reports) limit
    const accRes = await page.request.get("/api/accounts");
    const accounts = ((await accRes.json()).accounts ?? []) as Array<{ id: string }>;
    expect(accounts.length).toBeGreaterThan(0);

    const txRes = await page.request.post("/api/transactions", {
      data: {
        type: "expense",
        status: "posted",
        account_id: accounts[0].id,
        category_id: catA.id,
        amount_minor: 1_500_000,
        description: "QA Over Budget Coffee",
      },
    });
    expect(txRes.status()).toBe(201);
    const createdTx = (await txRes.json()).transaction as { id: string };

    // Accounts Budget card over-budget keeps Category visual + explicit danger text
    await page.goto("/accounts?tab=budgets");
    const overCard = page.locator(`[data-budget-id="${createdBudget.id}"]`);
    await expect(overCard).toHaveAttribute("data-budget-status", "over");
    await expect(overCard).toHaveAttribute("data-color", "berry");
    await expect(overCard).toContainText("Melebihi anggaran");

    // Dashboard over-budget
    await page.goto("/");
    const dashOver = page.locator(`#anggaran [data-budget-id="${createdBudget.id}"]`);
    await expect(dashOver).toHaveAttribute("data-budget-status", "over");
    await expect(dashOver).toContainText("Melebihi anggaran");

    // Reports over-budget
    await page.goto("/reports");
    const repOver = page.locator(`[data-budget-id="${createdBudget.id}"]`);
    await expect(repOver).toHaveAttribute("data-budget-status", "over");
    await expect(repOver).toContainText("Melebihi anggaran");

    // 11. Responsive zero horizontal overflow at 1280x800, 375x812, 320x640 + Escape closes modal
    for (const vp of [
      { width: 1280, height: 800 },
      { width: 375, height: 812 },
      { width: 320, height: 640 },
    ]) {
      await page.setViewportSize(vp);
      for (const route of ["/", "/reports", "/accounts?tab=budgets"]) {
        await page.goto(route);
        await expect(page.locator("main")).toBeVisible();
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth
        );
        expect(overflow, `Overflow on ${route} at ${vp.width}x${vp.height}`).toBe(false);
      }
      await page.getByRole("button", { name: /Tambah Anggaran/i }).click();
      await expect(page.locator("dialog[open]")).toBeVisible();
      const modalOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(modalOverflow, `Create modal overflow at ${vp.width}x${vp.height}`).toBe(false);
      await page.keyboard.press("Escape");
      await expect(page.locator("dialog[open]")).toHaveCount(0);
    }

    // 12. Dark mode maintains canonical --berry color token
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/settings");
    await page.getByRole("button", { name: "Gelap", exact: true }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    const expectedBerryRgb = await resolveCssColorToRgb(page, "--berry");

    await page.goto("/accounts?tab=budgets");
    const darkRgb = await page
      .locator(`[data-budget-id="${createdBudget.id}"] [data-color="berry"]`)
      .evaluate((el) => window.getComputedStyle(el).color);
    expect(darkRgb).toBe(expectedBerryRgb);

    // 13. Clean up test-created Budget, void/clean test tx & categories
    expect((await page.request.delete(`/api/budgets/${createdBudget.id}`)).status()).toBe(200);
    await page.request.post(`/api/transactions/${createdTx.id}/void`, {
      data: { reason: "QA cleanup" },
    });
    await page.request.delete(`/api/categories/${catB.id}`);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(serverErrors).toEqual([]);
  });
});
