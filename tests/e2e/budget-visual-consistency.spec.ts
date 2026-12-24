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
    let createdBudgetId: string | null = null;
    let createdTxId: string | null = null;

    try {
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
    createdBudgetId = createdBudget.id;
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
    await page.getByRole("button", { name: "Kategori", exact: true }).click();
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

    // 9. Reports renders the same Category visual, avoids nested progressbar inside button, & drill-down works
    await page.goto("/reports");
    const reportBudget = page.locator(`[data-budget-id="${createdBudget.id}"]`);
    await expect(reportBudget).toBeVisible();
    await expect(reportBudget.locator("[data-color]")).toHaveAttribute("data-color", "berry");
    await expect(reportBudget.locator("[data-icon]")).toHaveAttribute("data-icon", "Pesawat");
    await expect(reportBudget.locator('[role="progressbar"]')).toHaveCount(0);
    await expect(
      reportBudget.locator('[aria-hidden="true"].rounded-full.bg-muted')
    ).toHaveCount(1);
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
    createdTxId = createdTx.id;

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

    // 10b. Hidden-money mode masks amounts, visible percentages, and progressbar aria-valuenow across all 3 surfaces
    await page.goto("/accounts?tab=budgets");
    await page.getByRole("button", { name: "Sembunyikan saldo" }).click();
    const hiddenCard = page.locator(`[data-budget-id="${createdBudget.id}"]`);
    await expect(hiddenCard).not.toContainText("1.500.000");
    await expect(hiddenCard).not.toContainText("400.000");
    await expect(hiddenCard).not.toContainText("%");
    await expect(hiddenCard).toContainText("—");
    await expect(hiddenCard).toContainText("••••••");
    await expect(hiddenCard.locator('[role="progressbar"]')).toHaveAttribute(
      "aria-valuenow",
      "0"
    );

    await page.goto("/");
    const dashHidden = page.locator(`#anggaran [data-budget-id="${createdBudget.id}"]`);
    await expect(dashHidden).not.toContainText("1.500.000");
    await expect(dashHidden).not.toContainText("%");
    await expect(dashHidden).toContainText("—");
    await expect(dashHidden.locator('[role="progressbar"]')).toHaveAttribute(
      "aria-valuenow",
      "0"
    );

    await page.goto("/reports");
    const repHidden = page.locator(`[data-budget-id="${createdBudget.id}"]`);
    await expect(repHidden).not.toContainText("1.500.000");
    await expect(repHidden).not.toContainText("%");
    await expect(repHidden).toContainText("—");
    await expect(repHidden).toContainText("••••••");

    await page.getByRole("button", { name: "Tampilkan saldo" }).click();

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
    await expect(page.locator("html")).toHaveClass(/dark/);
    const darkRgb = await page
      .locator(`[data-budget-id="${createdBudget.id}"] [data-color="berry"]`)
      .evaluate((el) => window.getComputedStyle(el).color);
    expect(darkRgb).toBe(expectedBerryRgb);

      // 13. Clean up test-created Budget, void/clean test tx & categories
      expect((await page.request.delete(`/api/budgets/${createdBudget.id}`)).status()).toBe(200);
      createdBudgetId = null;
      await page.request.post(`/api/transactions/${createdTx.id}/void`, {
        data: { reason: "QA cleanup" },
      });
      createdTxId = null;
      await page.request.delete(`/api/categories/${catB.id}`);

      expect(consoleErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
      expect(serverErrors).toEqual([]);
    } finally {
      if (createdBudgetId) {
        await page.request.delete(`/api/budgets/${createdBudgetId}`).catch(() => {});
      }
      if (createdTxId) {
        await page.request
          .post(`/api/transactions/${createdTxId}/void`, {
            data: { reason: "QA cleanup" },
          })
          .catch(() => {});
      }
      await page.request.delete(`/api/categories/${catB.id}`).catch(() => {});
    }
  });

  test("Pending Budget create and edit modals reject Escape/X/backdrop dismiss without locking, recover after error, and allow retry", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const serverErrors: Array<{ url: string; status: number }> = [];
    let expectingIntentional400 = false;

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        const text = msg.text();
        if (expectingIntentional400 && /status of 400/i.test(text)) {
          return;
        }
        consoleErrors.push(text);
      }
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

    const catRes = await page.request.post("/api/categories", {
      data: {
        name: "Pending QA Budget",
        kind: "expense",
        icon: "Kopi",
        color: "pine",
      },
    });
    expect(catRes.status()).toBe(201);
    const cat = (await catRes.json()).category as { id: string; name: string };
    let createdBudgetId: string | null = null;

    try {
      await page.goto("/accounts?tab=budgets");

      // Non-busy backdrop click closes a non-busy modal cleanly
      await page.getByRole("button", { name: /Tambah Anggaran/i }).click();
      const nonBusyModal = page.locator("dialog[open]");
      await expect(nonBusyModal).toBeVisible();
      await page.mouse.click(5, 5);
      await expect(nonBusyModal).toHaveCount(0);

      // A. Create Budget pending dismissal + error recovery + retry
      await page.getByRole("button", { name: /Tambah Anggaran/i }).click();
      const createModal = page.locator("dialog[open]");
      await expect(createModal).toBeVisible();
      await createModal.locator("select").selectOption(cat.id);
      await createModal.getByPlaceholder("Contoh: 1500000").fill("500000");

      let releaseCreate!: () => void;
      let createCaptured!: () => void;
      const createHold = new Promise<void>((resolve) => {
        releaseCreate = resolve;
      });
      const createStarted = new Promise<void>((resolve) => {
        createCaptured = resolve;
      });

      const createRouteHandler = async (
        route: Parameters<Parameters<Page["route"]>[1]>[0]
      ) => {
        if (route.request().method() === "POST") {
          createCaptured();
          await createHold;
          expectingIntentional400 = true;
          await route.fulfill({
            status: 400,
            contentType: "application/json",
            body: JSON.stringify({ error: "Nominal ditolak server" }),
          });
          return;
        }
        await route.continue();
      };

      await page.route("**/api/budgets", createRouteHandler);
      await createModal.getByRole("button", { name: "Simpan Anggaran" }).click();
      await createStarted;

      const createSubmit = createModal.locator('button[type="submit"]');
      const createCloseBtn = createModal.getByRole("button", { name: "Tutup" });
      await expect(createSubmit).toHaveText("Menyimpan…");
      await expect(createSubmit).toHaveAttribute("aria-busy", "true");
      await expect(createSubmit).toBeDisabled();

      await page.keyboard.press("Escape");
      await expect(createModal).toBeVisible();
      await expect(createModal).not.toHaveClass(/modal-exit/);
      await page.mouse.click(5, 5);
      await expect(createModal).toBeVisible();
      await expect(createModal).not.toHaveClass(/modal-exit/);
      const createOpacity = await createModal.evaluate(
        (el) => window.getComputedStyle(el).opacity
      );
      expect(createOpacity).toBe("1");
      await expect(createCloseBtn).toBeDisabled();

      releaseCreate();
      await expect(createModal).toContainText("Nominal ditolak server");
      await page.unroute("**/api/budgets", createRouteHandler);
      expectingIntentional400 = false;

      await expect(createSubmit).toHaveText("Simpan Anggaran");
      await expect(createSubmit).toHaveAttribute("aria-busy", "false");
      await expect(createSubmit).toBeEnabled();
      await expect(createCloseBtn).toBeEnabled();
      await expect(createModal).toBeVisible();
      await expect(createModal).not.toHaveClass(/modal-exit/);

      await page.keyboard.press("Escape");
      await expect(createModal).toHaveCount(0);

      // Retry Create succeeds
      await page.getByRole("button", { name: /Tambah Anggaran/i }).click();
      const retryCreateModal = page.locator("dialog[open]");
      await retryCreateModal.locator("select").selectOption(cat.id);
      await retryCreateModal.getByPlaceholder("Contoh: 1500000").fill("500000");
      const retryPostPromise = page.waitForResponse(
        (r) => r.url().includes("/api/budgets") && r.request().method() === "POST"
      );
      await retryCreateModal.getByRole("button", { name: "Simpan Anggaran" }).click();
      const retryPostRes = await retryPostPromise;
      expect(retryPostRes.status()).toBe(201);
      createdBudgetId = ((await retryPostRes.json()).budget as { id: string }).id;
      await expect(retryCreateModal).toHaveCount(0);
      await expect(page.locator(`[data-budget-id="${createdBudgetId}"]`)).toBeVisible();

      // B. Edit Budget pending dismissal (normal + reduced motion) + error recovery + retry
      await page.getByLabel(`Edit anggaran ${cat.name}`).click();
      const editModal = page.locator("dialog[open]");
      await expect(editModal).toBeVisible();
      await editModal.locator('input[inputmode="decimal"]').fill("600000");

      let releaseEdit!: () => void;
      let editCaptured!: () => void;
      const editHold = new Promise<void>((resolve) => {
        releaseEdit = resolve;
      });
      const editStarted = new Promise<void>((resolve) => {
        editCaptured = resolve;
      });

      const editRouteHandler = async (
        route: Parameters<Parameters<Page["route"]>[1]>[0]
      ) => {
        if (route.request().method() === "PATCH") {
          editCaptured();
          await editHold;
          expectingIntentional400 = true;
          await route.fulfill({
            status: 400,
            contentType: "application/json",
            body: JSON.stringify({ error: "Batas ditolak server" }),
          });
          return;
        }
        await route.continue();
      };

      await page.route(`**/api/budgets/${createdBudgetId}`, editRouteHandler);
      await editModal.getByRole("button", { name: "Simpan", exact: true }).click();
      await editStarted;

      const editSubmit = editModal.locator('button[type="submit"]');
      const editCloseBtn = editModal.getByRole("button", { name: "Tutup" });
      await expect(editSubmit).toHaveText("Menyimpan…");
      await expect(editSubmit).toHaveAttribute("aria-busy", "true");
      await expect(editSubmit).toBeDisabled();
      await expect(editCloseBtn).toBeDisabled();

      await page.keyboard.press("Escape");
      await page.mouse.click(5, 5);
      await expect(editModal).toBeVisible();
      await expect(editModal).not.toHaveClass(/modal-exit/);

      // Reduced motion must also respect dismissDisabled before calling close()
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.keyboard.press("Escape");
      await expect(editModal).toBeVisible();
      await expect(editModal).not.toHaveClass(/modal-exit/);
      await page.emulateMedia({ reducedMotion: "no-preference" });

      releaseEdit();
      await expect(editModal).toContainText("Batas ditolak server");
      await page.unroute(`**/api/budgets/${createdBudgetId}`, editRouteHandler);
      expectingIntentional400 = false;

      await expect(editSubmit).toHaveText("Simpan");
      await expect(editSubmit).toHaveAttribute("aria-busy", "false");
      await expect(editSubmit).toBeEnabled();
      await expect(editCloseBtn).toBeEnabled();
      await expect(editModal).toBeVisible();

      await editCloseBtn.click();
      await expect(editModal).toHaveCount(0);

      // Retry Edit succeeds
      await page.getByLabel(`Edit anggaran ${cat.name}`).click();
      const retryEditModal = page.locator("dialog[open]");
      await retryEditModal.locator('input[inputmode="decimal"]').fill("600000");
      const retryPatchPromise = page.waitForResponse(
        (r) =>
          r.url().includes(`/api/budgets/${createdBudgetId}`) &&
          r.request().method() === "PATCH"
      );
      await retryEditModal.getByRole("button", { name: "Simpan", exact: true }).click();
      expect((await retryPatchPromise).status()).toBe(200);
      await expect(retryEditModal).toHaveCount(0);
      await expect(page.locator(`[data-budget-id="${createdBudgetId}"]`)).toContainText(
        "600.000"
      );

      expect(consoleErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
      expect(serverErrors).toEqual([]);
    } finally {
      await page.emulateMedia({ reducedMotion: "no-preference" }).catch(() => {});
      if (createdBudgetId) {
        await page.request.delete(`/api/budgets/${createdBudgetId}`).catch(() => {});
      }
      await page.request.delete(`/api/categories/${cat.id}`).catch(() => {});
    }
  });
});
