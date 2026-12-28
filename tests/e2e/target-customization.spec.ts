import fs from "node:fs";
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";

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

async function loginDemo(page: Page) {
  await page.goto("/login");
  await page.getByRole("button", { name: /Isi Akun Demo Lokal/i }).click();
  await page.getByRole("button", { name: "Masuk ke DuitPlus" }).click();
  await page.waitForURL("**/");
  await expect(page.getByTestId("kpi-total-balance")).toBeVisible();
}

test.describe("Slice 4+: Target Icon & Color Customization E2E", () => {
  test("Slice 4: Tambah & Edit Target modals provide searchable icon picker, six color swatches, live preview, preloaded persisted values, and 44x44 targets", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await loginDemo(page);

    await page.goto("/accounts");
    await page.getByRole("button", { name: "Target" }).click();
    await page.getByRole("button", { name: /Tambah Target/i }).click();

    const createModal = page.locator("dialog[open]");
    await expect(createModal).toBeVisible();

    // Preview defaults to ochre + PiggyBank (Tabungan), 6 color swatches visible & accessible
    const previewTile = createModal.getByTestId("target-preview-tile");
    await expect(previewTile).toHaveAttribute("data-color", "ochre");
    await expect(createModal.locator("[data-color-swatch]")).toHaveCount(6);

    // Touch targets >= 44x44 once modal entrance scale(0.985 -> 1) finishes
    await expect(async () => {
      const swatchBoxes = await createModal
        .locator("[data-color-swatch]")
        .evaluateAll((els) =>
          els.map((el) => {
            const r = el.getBoundingClientRect();
            return { w: r.width, h: r.height };
          })
        );
      for (const box of swatchBoxes) {
        expect(box.w).toBeGreaterThanOrEqual(44);
        expect(box.h).toBeGreaterThanOrEqual(44);
      }
    }).toPass();

    // Search icon & pick Pesawat + Biru (azure) -> live preview updates
    await createModal.locator('input[name="goal_name"]').fill("Liburan Tokyo");
    await createModal.getByLabel("Biru").click();
    await createModal.getByLabel("Cari ikon").fill("Pesawat");
    const pesawatBtn = createModal.getByRole("button", { name: "Pesawat", exact: true });
    await pesawatBtn.click();
    await expect(previewTile).toHaveAttribute("data-color", "azure");
    await expect(pesawatBtn).toHaveAttribute("aria-pressed", "true");
    await expect(createModal.locator('[data-color-swatch="azure"]')).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    await createModal.getByPlaceholder("Contoh: 15000000").fill("25000000");

    const postPromise = page.waitForRequest(
      (req) => req.url().includes("/api/savings-goals") && req.method() === "POST"
    );
    await createModal.getByRole("button", { name: "Simpan Target" }).click();
    const postReq = await postPromise;
    expect(postReq.postDataJSON()).toMatchObject({
      name: "Liburan Tokyo",
      icon: "Pesawat",
      color: "azure",
    });
    await expect(createModal).toHaveCount(0);

    // Open Edit Target -> preloads persisted azure & Pesawat, allow independent color change -> PATCH includes changed value
    await page.getByLabel("Edit target Liburan Tokyo").click();
    const editModal = page.locator("dialog[open]");
    await expect(editModal.getByTestId("target-preview-tile")).toHaveAttribute(
      "data-color",
      "azure"
    );
    await expect(editModal.locator('[data-color-swatch="azure"]')).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await expect(
      editModal.getByRole("button", { name: "Pesawat", exact: true })
    ).toHaveAttribute("aria-pressed", "true");

    await editModal.getByLabel("Hijau").click();
    await expect(editModal.getByTestId("target-preview-tile")).toHaveAttribute(
      "data-color",
      "pine"
    );

    const patchPromise = page.waitForRequest(
      (req) => req.url().includes("/api/savings-goals/") && req.method() === "PATCH"
    );
    await editModal.getByRole("button", { name: "Simpan Target" }).click();
    const patchReq = await patchPromise;
    expect(patchReq.postDataJSON()).toMatchObject({
      icon: "Pesawat",
      color: "pine",
    });
    await expect(editModal).toHaveCount(0);
  });

  test("Slice 5: Two Targets render distinct persisted visuals, survive reload & archive, and legacy rows render deterministic fallback without write side-effects", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await loginDemo(page);

    await page.goto("/accounts");
    await page.getByRole("button", { name: "Target" }).click();

    // Create Target A: Mobil (Transportasi + azure)
    await page.getByRole("button", { name: /Tambah Target/i }).click();
    let modal = page.locator("dialog[open]");
    await modal.locator('input[name="goal_name"]').fill("Mobil");
    await modal.getByLabel("Biru").click();
    await modal.getByLabel("Cari ikon").fill("Transportasi");
    await modal.getByRole("button", { name: "Transportasi", exact: true }).click();
    await modal.getByPlaceholder("Contoh: 15000000").fill("50000000");
    const postAPromise = page.waitForResponse(
      (r) => r.url().includes("/api/savings-goals") && r.request().method() === "POST"
    );
    await modal.getByRole("button", { name: "Simpan Target" }).click();
    const goalA = (await (await postAPromise).json()).goal as { id: string };

    // Create Target B: Dana Darurat (Asuransi + pine)
    await page.getByRole("button", { name: /Tambah Target/i }).click();
    modal = page.locator("dialog[open]");
    await modal.locator('input[name="goal_name"]').fill("Dana Darurat");
    await modal.getByLabel("Hijau").click();
    await modal.getByLabel("Cari ikon").fill("Asuransi");
    await modal.getByRole("button", { name: "Asuransi", exact: true }).click();
    await modal.getByPlaceholder("Contoh: 15000000").fill("30000000");
    const postBPromise = page.waitForResponse(
      (r) => r.url().includes("/api/savings-goals") && r.request().method() === "POST"
    );
    await modal.getByRole("button", { name: "Simpan Target" }).click();
    const goalB = (await (await postBPromise).json()).goal as { id: string };

    const azureRgb = await resolveCssColorToRgb(page, "--azure");
    const pineRgb = await resolveCssColorToRgb(page, "--pine");

    const cardATile = page.locator(`[data-goal-id="${goalA.id}"] [data-color]`);
    const cardBTile = page.locator(`[data-goal-id="${goalB.id}"] [data-color]`);
    await expect(cardATile).toHaveAttribute("data-color", "azure");
    await expect(cardBTile).toHaveAttribute("data-color", "pine");
    expect(await cardATile.evaluate((el) => window.getComputedStyle(el).color)).toBe(azureRgb);
    expect(await cardBTile.evaluate((el) => window.getComputedStyle(el).color)).toBe(pineRgb);

    // Reload -> persisted colors remain distinct
    await page.reload();
    await page.getByRole("button", { name: "Target" }).click();
    await expect(page.locator(`[data-goal-id="${goalA.id}"] [data-color]`)).toHaveAttribute(
      "data-color",
      "azure"
    );
    await expect(page.locator(`[data-goal-id="${goalB.id}"] [data-color]`)).toHaveAttribute(
      "data-color",
      "pine"
    );

    // Inject legacy row without icon/color into isolated E2E store -> renders Tabungan + ochre cleanly with zero disk backfill
    const storePath = path.resolve(process.cwd(), ".local-data-e2e/store.json");
    const rawStore = JSON.parse(fs.readFileSync(storePath, "utf8"));
    const legacyId = "77777777-7777-4777-8777-777777777777";
    const ownerId = rawStore.savings_goals.find((g: { id: string }) => g.id === goalA.id).owner_id;
    rawStore.savings_goals.push({
      id: legacyId,
      owner_id: ownerId,
      name: "Target Lama",
      linked_account_id: null,
      target_amount_minor: 5_000_000,
      current_saved_minor: 1_000_000,
      target_date: null,
      currency: "IDR",
      status: "active",
      completed_at: null,
      cancelled_at: null,
      is_archived: false,
      created_at: "2025-01-01T00:00:00.000Z",
      updated_at: "2025-01-01T00:00:00.000Z",
    });
    fs.writeFileSync(storePath, JSON.stringify(rawStore, null, 2));

    await page.reload();
    await page.getByRole("button", { name: "Target" }).click();
    await expect(page.locator(`[data-goal-id="${legacyId}"] [data-color]`)).toHaveAttribute(
      "data-color",
      "ochre"
    );
    // Viewing legacy goal must NOT backfill store.json
    const afterViewStore = JSON.parse(fs.readFileSync(storePath, "utf8"));
    const diskLegacy = afterViewStore.savings_goals.find((g: { id: string }) => g.id === legacyId);
    expect(diskLegacy.icon).toBeUndefined();
    expect(diskLegacy.color).toBeUndefined();

    // Edit legacy goal preloads fallback Tabungan + ochre
    await page.getByLabel("Edit target Target Lama").click();
    const legacyEdit = page.locator("dialog[open]");
    await expect(legacyEdit.getByTestId("target-preview-tile")).toHaveAttribute(
      "data-color",
      "ochre"
    );
    await expect(legacyEdit.getByRole("button", { name: "Tabungan", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await page.keyboard.press("Escape");

    // Archive Target A -> status-only update must NOT reset icon/color
    await page.getByLabel("Arsipkan target Mobil").click();
    await page.locator("dialog[open]").getByRole("button", { name: "Arsipkan" }).click();
    const archivedGoals = (
      await (await page.request.get("/api/savings-goals?includeArchived=true")).json()
    ).goals as Array<{ id: string; icon: string | null; color: string | null; is_archived: boolean }>;
    const archivedA = archivedGoals.find((g) => g.id === goalA.id);
    expect(archivedA?.is_archived).toBe(true);
    expect(archivedA?.icon).toBe("Transportasi");
    expect(archivedA?.color).toBe("azure");
  });

  test("Slice 7: Summary renderers on Ringkasan & Laporan, full edit lifecycle, responsive 1280/390/320 zero overflow, Escape, and zero console/5xx errors", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const consoleErrors: string[] = [];
    const serverErrors: Array<{ url: string; status: number }> = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("response", (res) => {
      if (res.status() >= 500) serverErrors.push({ url: res.url(), status: res.status() });
    });

    await loginDemo(page);
    await page.setViewportSize({ width: 1280, height: 800 });

    await page.goto("/accounts");
    await page.getByRole("button", { name: "Target" }).click();

    // 1. Create Target A: Dana Pendidikan (Pendidikan + iris)
    await page.getByRole("button", { name: /Tambah Target/i }).click();
    let modal = page.locator("dialog[open]");
    await modal.locator('input[name="goal_name"]').fill("Dana Pendidikan");
    await modal.getByLabel("Ungu").click();
    await modal.getByLabel("Cari ikon").fill("Pendidikan");
    await modal.getByRole("button", { name: "Pendidikan", exact: true }).click();
    await modal.getByPlaceholder("Contoh: 15000000").fill("20000000");
    const postARes = page.waitForResponse(
      (r) => r.url().includes("/api/savings-goals") && r.request().method() === "POST"
    );
    await modal.getByRole("button", { name: "Simpan Target" }).click();
    const goalA = (await (await postARes).json()).goal as { id: string };

    // 2. Create Target B: Rumah Impian (Rumah + berry)
    await page.getByRole("button", { name: /Tambah Target/i }).click();
    modal = page.locator("dialog[open]");
    await modal.locator('input[name="goal_name"]').fill("Rumah Impian");
    await modal.getByLabel("Mawar").click();
    await modal.getByLabel("Cari ikon").fill("Rumah");
    await modal.getByRole("button", { name: "Rumah", exact: true }).click();
    await modal.getByPlaceholder("Contoh: 15000000").fill("100000000");
    const postBRes = page.waitForResponse(
      (r) => r.url().includes("/api/savings-goals") && r.request().method() === "POST"
    );
    await modal.getByRole("button", { name: "Simpan Target" }).click();
    const goalB = (await (await postBRes).json()).goal as { id: string };

    // 3. Reload & verify distinct visuals
    await page.reload();
    await page.getByRole("button", { name: "Target" }).click();
    await expect(page.locator(`[data-goal-id="${goalA.id}"] [data-color]`)).toHaveAttribute(
      "data-color",
      "iris"
    );
    await expect(page.locator(`[data-goal-id="${goalB.id}"] [data-color]`)).toHaveAttribute(
      "data-color",
      "berry"
    );

    // 4. Edit Target A icon -> Buku & color -> azure; reload & verify
    await page.getByLabel("Edit target Dana Pendidikan").click();
    modal = page.locator("dialog[open]");
    await modal.getByLabel("Biru").click();
    await modal.getByLabel("Cari ikon").fill("Buku");
    await modal.getByRole("button", { name: "Buku", exact: true }).click();
    const patchVisRes = page.waitForResponse(
      (r) => r.url().includes(`/api/savings-goals/${goalA.id}`) && r.request().method() === "PATCH"
    );
    await modal.getByRole("button", { name: "Simpan Target" }).click();
    expect((await patchVisRes).status()).toBe(200);

    await page.reload();
    await page.getByRole("button", { name: "Target" }).click();
    await expect(page.locator(`[data-goal-id="${goalA.id}"] [data-color]`)).toHaveAttribute(
      "data-color",
      "azure"
    );

    // 5. Partial edit on Target A (only name & target amount); reload & verify icon & color unchanged
    await page.getByLabel("Edit target Dana Pendidikan").click();
    modal = page.locator("dialog[open]");
    await modal.locator('input[name="goal_name"]').fill("Dana Kuliah");
    await modal.getByLabel(/Target Tabungan/i).fill("25000000");
    const patchPartialRes = page.waitForResponse(
      (r) => r.url().includes(`/api/savings-goals/${goalA.id}`) && r.request().method() === "PATCH"
    );
    await modal.getByRole("button", { name: "Simpan Target" }).click();
    const updatedPartial = (await (await patchPartialRes).json()).goal as {
      icon: string;
      color: string;
      name: string;
    };
    expect(updatedPartial.name).toBe("Dana Kuliah");
    expect(updatedPartial.icon).toBe("Buku");
    expect(updatedPartial.color).toBe("azure");

    await page.reload();
    await page.getByRole("button", { name: "Target" }).click();
    await expect(page.locator(`[data-goal-id="${goalA.id}"]`)).toContainText("Dana Kuliah");
    await expect(page.locator(`[data-goal-id="${goalA.id}"] [data-color]`)).toHaveAttribute(
      "data-color",
      "azure"
    );

    // 6. Check modal keyboard Escape & 44x44 touch targets
    await page.getByLabel("Edit target Dana Kuliah").click();
    modal = page.locator("dialog[open]");
    await expect(modal).toBeVisible();
    await expect(async () => {
      const box = await modal.getByLabel("Ungu").boundingBox();
      expect(box).not.toBeNull();
      expect(box!.width).toBeGreaterThanOrEqual(44);
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }).toPass();
    await modal.getByLabel("Tutup").focus();
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog[open]")).toHaveCount(0);

    // 7. Verify Ringkasan (/) summary renderer
    await page.goto("/");
    const azureRgb = await resolveCssColorToRgb(page, "--azure");
    const berryRgb = await resolveCssColorToRgb(page, "--berry");
    const homeGoalA = page.locator(`#target [data-goal-id="${goalA.id}"] [data-color]`);
    const homeGoalB = page.locator(`#target [data-goal-id="${goalB.id}"] [data-color]`);
    await expect(homeGoalA).toHaveAttribute("data-color", "azure");
    await expect(homeGoalB).toHaveAttribute("data-color", "berry");
    expect(await homeGoalA.evaluate((el) => window.getComputedStyle(el).color)).toBe(azureRgb);
    expect(await homeGoalB.evaluate((el) => window.getComputedStyle(el).color)).toBe(berryRgb);

    // 8. Verify Laporan (/reports) summary renderer
    await page.goto("/reports");
    const reportGoalA = page.locator(`[data-goal-id="${goalA.id}"] [data-color]`);
    const reportGoalB = page.locator(`[data-goal-id="${goalB.id}"] [data-color]`);
    await expect(reportGoalA).toHaveAttribute("data-color", "azure");
    await expect(reportGoalB).toHaveAttribute("data-color", "berry");

    // 9. Zero horizontal overflow across 1280x800, 390x844, 320x640
    for (const vp of [
      { width: 1280, height: 800 },
      { width: 390, height: 844 },
      { width: 320, height: 640 },
    ]) {
      await page.setViewportSize(vp);
      for (const route of ["/", "/reports", "/accounts"]) {
        await page.goto(route);
        if (route === "/accounts") {
          await page.getByRole("button", { name: "Target" }).click();
        }
        await expect(page.locator("main")).toBeVisible();
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth
        );
        expect(overflow, `Overflow at ${route} ${vp.width}x${vp.height}`).toBe(false);
      }
      // Verify Edit modal on compact mobile has no overflow
      await page.getByLabel("Edit target Dana Kuliah").click();
      const modalOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(modalOverflow, `Modal overflow at ${vp.width}x${vp.height}`).toBe(false);
      await page.keyboard.press("Escape");
    }

    expect(consoleErrors).toEqual([]);
    expect(serverErrors).toEqual([]);
  });
});
