import { test, expect, type Page } from "@playwright/test";
import { setLocalE2eEntitlement } from "./helpers/entitlements";

async function loginDemo(page: Page) {
  await page.goto("/login");
  await page.getByRole("button", { name: /Isi Akun Demo Lokal/i }).click();
  await page.getByRole("button", { name: "Masuk ke DuitPlus" }).click();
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

test.describe("Mobile Navbar Action Sheet, Simplified History Filters & Category Color Persistence", () => {
  test("mobile navbar order, Catat compact bottom sheet, touch targets, focus restore, and zero overflow on 320px/390px", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await loginDemo(page);

    for (const vp of [
      { width: 320, height: 568 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto("/");

      const mobileNav = page.getByRole("navigation", { name: "Navigasi ponsel" });
      await expect(mobileNav).toBeVisible();

      const navLabels = await mobileNav.locator("a, button").allInnerTexts();
      expect(navLabels.map((s) => s.trim())).toEqual([
        "Ringkas",
        "Riwayat",
        "Catat",
        "Laporan",
        "Akun",
      ]);

      // Struk must NOT appear as a standalone mobile navbar tab
      await expect(mobileNav.getByText("Struk")).toHaveCount(0);

      // Zero horizontal overflow
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(overflow, `Navbar overflow at ${vp.width}px`).toBe(false);

      // All mobile navbar items meet >= 44x44 touch target
      const navBoxes = await mobileNav.locator("a, button").evaluateAll((els) =>
        els.map((el) => {
          const r = el.getBoundingClientRect();
          return { width: r.width, height: r.height };
        })
      );
      for (const box of navBoxes) {
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
      }

      // Open Catat sheet
      const catatBtn = mobileNav.getByRole("button", { name: "Catat" });
      await catatBtn.click();

      const sheet = page.locator("#mobile-catat-sheet[open]");
      await expect(sheet).toBeVisible();

      const manualBtn = sheet.getByRole("button", { name: /Manual/i });
      const receiptBtn = sheet.getByRole("button", { name: /Struk/i });
      await expect(manualBtn).toBeVisible();
      await expect(receiptBtn).toBeVisible();

      // Sheet touch targets >= 44x44 and zero overflow
      const sheetOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(sheetOverflow, `Sheet overflow at ${vp.width}px`).toBe(false);
      for (const btn of [manualBtn, receiptBtn]) {
        const box = await btn.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.width).toBeGreaterThanOrEqual(44);
        expect(box!.height).toBeGreaterThanOrEqual(44);
      }

      // Close via Escape -> focus returns to Catat button
      await page.keyboard.press("Escape");
      await expect(sheet).toHaveCount(0);
      await expect(catatBtn).toBeFocused();

      // Re-open -> close via backdrop click -> focus returns to Catat button
      await catatBtn.click();
      await expect(sheet).toBeVisible();
      await page.mouse.click(10, 10);
      await expect(sheet).toHaveCount(0);
      await expect(catatBtn).toBeFocused();

      // Choose Manual -> navigates to /add
      await catatBtn.click();
      await sheet.getByRole("button", { name: /Manual/i }).click();
      await page.waitForURL("**/add");
      await expect(page.getByRole("button", { name: "Catat Manual" })).toHaveAttribute(
        "aria-pressed",
        "true"
      );

      // Choose Struk -> navigates to /add?tab=receipt
      await catatBtn.click();
      await page
        .locator("#mobile-catat-sheet[open]")
        .getByRole("button", { name: /Struk/i })
        .click();
      await page.waitForURL("**/add?tab=receipt");
      await expect(page.getByRole("button", { name: "Upload Struk" })).toHaveAttribute(
        "aria-pressed",
        "true"
      );
    }
  });

  test("Riwayat Transaksi filters contain ONLY date range, category, and account identically on desktop and mobile", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await loginDemo(page);

    for (const vp of [
      { width: 1440, height: 900 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto("/transactions");
      await expect(page.getByText("Gaji Bulanan").first()).toBeVisible();

      const filterGrid = page.locator(".filter-grid");
      await expect(filterGrid.getByLabel("Dari tanggal")).toBeVisible();
      await expect(filterGrid.getByLabel("Sampai tanggal")).toBeVisible();
      await expect(filterGrid.getByLabel("Kategori")).toBeVisible();
      await expect(filterGrid.getByLabel("Akun")).toBeVisible();

      // Removed filters must NOT exist in DOM at all
      await expect(page.getByLabel("Status")).toHaveCount(0);
      await expect(page.getByLabel("Jenis")).toHaveCount(0);
      await expect(page.getByLabel("Sumber")).toHaveCount(0);
      await expect(page.getByText("Semua status")).toHaveCount(0);
      await expect(page.getByText("Semua jenis")).toHaveCount(0);
      await expect(page.getByText("Semua sumber")).toHaveCount(0);

      // Apply all 3 filters together -> count = 3 active filters + CSV export carries active params
      await filterGrid.getByLabel("Dari tanggal").fill("2020-01-01");
      await filterGrid.getByLabel("Sampai tanggal").fill("2030-12-31");
      const firstCategoryVal = await filterGrid
        .getByLabel("Kategori")
        .locator("option")
        .nth(1)
        .getAttribute("value");
      const firstAccountVal = await filterGrid
        .getByLabel("Akun")
        .locator("option")
        .nth(1)
        .getAttribute("value");
      await filterGrid.getByLabel("Kategori").selectOption(firstCategoryVal!);
      await filterGrid.getByLabel("Akun").selectOption(firstAccountVal!);

      await expect(page.getByTestId("active-filter-count")).toContainText("3 filter aktif");

      const exportLink = page.getByRole("link", { name: "Ekspor CSV" });
      if ((await exportLink.count()) > 0) {
        const href = await exportLink.getAttribute("href");
        expect(href).toContain("startDate=2020-01-01");
        expect(href).toContain("endDate=2030-12-31");
        expect(href).toContain(`categoryId=${firstCategoryVal}`);
        expect(href).toContain(`accountId=${firstAccountVal}`);
        expect(href).toContain("currency=IDR");
        expect(href).not.toContain("status=");
        expect(href).not.toContain("type=");
      }

      // Reset clears all 3 filters and removes active filter indicator
      await page.getByRole("button", { name: "Reset filter" }).click();
      await expect(page.getByTestId("active-filter-count")).toHaveCount(0);
      await expect(filterGrid.getByLabel("Dari tanggal")).toHaveValue("");
      await expect(filterGrid.getByLabel("Sampai tanggal")).toHaveValue("");
      await expect(filterGrid.getByLabel("Kategori")).toHaveValue("");
      await expect(filterGrid.getByLabel("Akun")).toHaveValue("");
    }
  });

  test("Category icon color persists end-to-end across save, reload, all pages, dark mode, and re-login", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await loginDemo(page);

    // 1. Create a fresh expense category so all pages can reference it deterministically
    await page.goto("/accounts");
    await page.getByRole("button", { name: "Kategori", exact: true }).click();
    await page.getByRole("button", { name: /Tambah Kategori/i }).click();
    const createModal = page.locator("dialog[open]");
    await createModal.getByPlaceholder(/Nama kategori/i).fill("Warna Uji");
    await createModal.getByLabel("Ungu").click();
    await createModal.getByRole("button", { name: "Buku", exact: true }).click();
    await expect(createModal.getByTestId("category-preview-tile")).toHaveAttribute(
      "data-color",
      "iris"
    );

    const createResPromise = page.waitForResponse(
      (r) => r.url().includes("/api/categories") && r.request().method() === "POST"
    );
    await createModal.getByRole("button", { name: "Simpan Kategori" }).click();
    const createRes = await createResPromise;
    expect(createRes.status()).toBe(201);
    const createdCatId = (await createRes.json()).category.id as string;

    // 2. Edit category -> change swatch to Hijau (pine), assert preview & PATCH payload
    await page.getByLabel("Edit kategori Warna Uji").click();
    const editModal = page.locator("dialog[open]");
    await editModal.getByLabel("Hijau").click();
    await expect(editModal.getByTestId("category-preview-tile")).toHaveAttribute(
      "data-color",
      "pine"
    );
    await expect(editModal.locator('[data-color-swatch="pine"]')).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    const expectedPineRgb = await resolveCssColorToRgb(page, "--pine");
    const previewRgb = await editModal
      .getByTestId("category-preview-tile")
      .evaluate((el) => window.getComputedStyle(el).color);
    expect(previewRgb).toBe(expectedPineRgb);

    let capturedPatchBody: Record<string, unknown> | null = null;
    const patchPromise = page.waitForRequest(
      (req) =>
        req.url().includes(`/api/categories/${createdCatId}`) &&
        req.method() === "PATCH"
    );
    await editModal.getByRole("button", { name: "Simpan Kategori" }).click();
    const patchReq = await patchPromise;
    capturedPatchBody = patchReq.postDataJSON();
    expect(capturedPatchBody?.color).toBe("pine");
    await expect(editModal).toHaveCount(0);

    // 3. Reload /accounts and confirm persisted pine color in Kategori list + Edit modal
    await page.reload();
    await page.getByRole("button", { name: "Kategori", exact: true }).click();
    const catRowTile = page.locator(
      `[data-category-id="${createdCatId}"] [data-color]`
    );
    await expect(catRowTile).toHaveAttribute("data-color", "pine");
    expect(await catRowTile.evaluate((el) => window.getComputedStyle(el).color)).toBe(
      expectedPineRgb
    );

    // Re-open Edit Kategori -> rename ONLY, save, verify color STILL pine (not reset)
    await page.getByLabel("Edit kategori Warna Uji").click();
    const editModal2 = page.locator("dialog[open]");
    await expect(editModal2.getByTestId("category-preview-tile")).toHaveAttribute(
      "data-color",
      "pine"
    );
    await editModal2.locator('input[name="category_name"]').fill("Warna Uji Dua");
    await editModal2.getByRole("button", { name: "Simpan Kategori" }).click();
    await expect(editModal2).toHaveCount(0);
    await expect(
      page.locator(`[data-category-id="${createdCatId}"] [data-color]`)
    ).toHaveAttribute("data-color", "pine");

    // 4. Add a budget for this category -> confirm Anggaran tab displays pine color
    await page.getByRole("button", { name: "Anggaran" }).click();
    await page.getByRole("button", { name: /Tambah Anggaran/i }).click();
    const budgetModal = page.locator("dialog[open]");
    await budgetModal.locator("select").selectOption(createdCatId);
    await budgetModal.getByPlaceholder("Contoh: 1500000").fill("500000");
    await budgetModal.getByRole("button", { name: "Simpan Anggaran" }).click();
    await expect(
      page.locator(`[data-budget-category-id="${createdCatId}"] [data-color]`)
    ).toHaveAttribute("data-color", "pine");

    // 5. Form Catat Transaksi (/add) -> even unselected tile uses saved pine color!
    await page.goto("/add");
    const addCatBtn = page.locator(`button[data-category-id="${createdCatId}"]`);
    await expect(addCatBtn).toHaveAttribute("data-category-color", "pine");
    const addIconRgb = await addCatBtn
      .locator("svg")
      .evaluate((el) => window.getComputedStyle(el).color);
    expect(addIconRgb).toBe(expectedPineRgb);

    // Record a posted transaction with this category
    await addCatBtn.click();
    await page.locator("#manual-amount").fill("45000");
    await page.locator("#manual-desc").fill("Transaksi Warna Uji");
    await page.getByRole("button", { name: "Simpan Transaksi" }).click();
    await expect(page.getByText(/berhasil diposting/i)).toBeVisible();

    // 6. Ringkasan (/) -> Transaksi Terakhir shows pine color
    await page.goto("/");
    const dashRowTile = page
      .getByRole("button", { name: /Transaksi Warna Uji/i })
      .first()
      .locator("[data-color]");
    await expect(dashRowTile).toHaveAttribute("data-color", "pine");

    // 7. Riwayat (/transactions) & Detail Modal -> show pine color
    await page.goto("/transactions");
    const txRowBtn = page.getByRole("button", { name: /Transaksi Warna Uji/i }).first();
    await expect(txRowBtn.locator("[data-color]")).toHaveAttribute("data-color", "pine");
    await txRowBtn.click();
    const detailModal = page.locator("dialog[open]");
    await expect(detailModal.locator("[data-color]")).toHaveAttribute("data-color", "pine");
    await page.keyboard.press("Escape");

    // 8. Laporan (/reports) -> category chart & Rincian transaksi show pine color
    await page.goto("/reports");
    await expect(
      page
        .getByRole("button", { name: /Warna Uji Dua/i })
        .first()
        .locator("[data-color]")
    ).toHaveAttribute("data-color", "pine");
    await expect(
      page
        .locator("#sources")
        .getByRole("button", { name: /Transaksi Warna Uji/i })
        .first()
        .locator("[data-color]")
    ).toHaveAttribute("data-color", "pine");

    // 9. Edit ONLY color (pine -> azure): confirm icon ('Buku') & sibling categories stay unchanged
    await page.goto("/accounts");
    await page.getByRole("button", { name: "Kategori", exact: true }).click();
    const siblingColorBefore = await page
      .locator("[data-category-id] [data-color]")
      .first()
      .getAttribute("data-color");
    await page.getByLabel("Edit kategori Warna Uji Dua").click();
    const editModal3 = page.locator("dialog[open]");
    await editModal3.getByLabel("Biru").click();
    await expect(editModal3.getByTestId("category-preview-tile")).toHaveAttribute(
      "data-color",
      "azure"
    );
    await editModal3.getByRole("button", { name: "Simpan Kategori" }).click();
    await expect(editModal3).toHaveCount(0);
    await expect(
      page.locator(`[data-category-id="${createdCatId}"] [data-color]`)
    ).toHaveAttribute("data-color", "azure");
    expect(
      await page
        .locator("[data-category-id] [data-color]")
        .first()
        .getAttribute("data-color")
    ).toBe(siblingColorBefore);
    await page.getByLabel("Edit kategori Warna Uji Dua").click();
    const editModal4 = page.locator("dialog[open]");
    await expect(editModal4.getByRole("button", { name: "Buku", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await page.keyboard.press("Escape");

    // 10. Dark mode keeps contrast and uses dark --azure without reverting to default
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/settings");
    await page.getByRole("button", { name: "Gelap", exact: true }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    const expectedDarkAzureRgb = await resolveCssColorToRgb(page, "--azure");
    expect(expectedDarkAzureRgb).toBe("rgb(155, 192, 226)");

    await page.goto("/accounts");
    await page.getByRole("button", { name: "Kategori", exact: true }).click();
    const darkCatRgb = await page
      .locator(`[data-category-id="${createdCatId}"] [data-color]`)
      .evaluate((el) => window.getComputedStyle(el).color);
    expect(darkCatRgb).toBe(expectedDarkAzureRgb);

    // 11. Logout and login again -> color still persists from fetched data
    await page.getByRole("button", { name: "Keluar" }).click();
    await page
      .locator("dialog[open]")
      .getByRole("button", { name: "Keluar" })
      .click();
    await page.waitForURL("**/login");

    await loginDemo(page);
    await page.goto("/accounts");
    await page.getByRole("button", { name: "Kategori", exact: true }).click();
    await expect(
      page.locator(`[data-category-id="${createdCatId}"] [data-color]`)
    ).toHaveAttribute("data-color", "azure");
  });

  test("mobile Upload Struk file input allows camera or gallery selection without forced capture", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginDemo(page);
    setLocalE2eEntitlement("demo@moneytracker.local", "ai_receipt_scan", true);

    const sessionRes = await page.request.get("/api/auth/session");
    expect(sessionRes.status()).toBe(200);
    const sessionJson = (await sessionRes.json()) as { ai_provider?: string };

    const mobileNav = page.getByRole("navigation", { name: "Navigasi ponsel" });
    await mobileNav.getByRole("button", { name: "Catat" }).click();
    await page
      .locator("#mobile-catat-sheet[open]")
      .getByRole("button", { name: /Struk/i })
      .click();
    await page.waitForURL("**/add?tab=receipt");
    await expect(page.getByRole("button", { name: "Upload Struk" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    const receiptInput = page.locator("#receipt-file");
    await expect(receiptInput).toBeVisible();
    await expect(receiptInput).toHaveAttribute("type", "file");
    expect(await receiptInput.getAttribute("capture")).toBeNull();

    const accept = (await receiptInput.getAttribute("accept")) ?? "";
    expect(accept).toContain("image/jpeg");
    expect(accept).toContain("image/png");
    expect(accept).toContain("image/webp");
    if (sessionJson.ai_provider === "deepseek") {
      expect(accept).not.toContain("application/pdf");
    } else {
      expect(accept).toContain("application/pdf");
    }

    await receiptInput.setInputFiles({
      name: "gallery-receipt.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
    });

    const selected = await receiptInput.evaluate((el) => {
      const input = el as HTMLInputElement;
      return {
        count: input.files?.length ?? 0,
        name: input.files?.[0]?.name ?? "",
      };
    });
    expect(selected).toEqual({ count: 1, name: "gallery-receipt.jpg" });
    await expect(page.locator('form button[type="submit"]')).toBeEnabled();
  });
});
