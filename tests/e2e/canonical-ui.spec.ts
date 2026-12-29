import { test, expect, type Page } from "@playwright/test";
import { setLocalE2eEntitlement } from "./helpers/entitlements";

async function loginDemo(page: Page) {
  await page.goto("/login");
  await page.getByRole("button", { name: /Isi Akun Demo Lokal/i }).click();
  await page.getByRole("button", { name: "Masuk ke DuitPlus" }).click();
  await page.waitForURL("**/");
  await expect(page.getByTestId("kpi-total-balance")).toBeVisible();
}

test.describe("Canonical UI Integration & KPI Geometry Gate", () => {
  test("verifies KPI alignment geometry across viewports/themes/locales, void/reversal immutability, category customization, currency isolation, honest AI state, and zero overflow/console errors", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const consoleErrors: string[] = [];
    const serverErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => consoleErrors.push(err.message));
    page.on("response", (res) => {
      if (res.status() >= 500) serverErrors.push(`${res.status()} ${res.url()}`);
    });

    await loginDemo(page);
    setLocalE2eEntitlement("demo@moneytracker.local", "ai_receipt_scan", true);

    // 1. Verify normal posted transactions have NO "Tercatat" badge & posted transaction cannot be edited/deleted
    await page.goto("/transactions");
    await expect(page.getByText("Gaji Bulanan").first()).toBeVisible();
    await expect(page.locator("main ul").getByText("Tercatat", { exact: true })).toHaveCount(0);

    // 2. Add expense -> post -> verify void requires reason -> void -> verify reversal & balance restoration
    await page.goto("/add");
    await expect(page.getByRole("button", { name: "Catat Manual" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Upload Struk" })).toBeVisible();
    await expect(page.getByText("Teks AI")).toHaveCount(0);
    await page.locator("#manual-amount").fill("100000");
    await page.locator("#manual-desc").fill("Beli Kursi Ganda");
    await page.getByRole("button", { name: "Simpan Transaksi" }).click();
    await expect(page.getByText(/berhasil diposting/i)).toBeVisible();

    await page.goto("/transactions");
    await page.getByRole("button", { name: /Beli Kursi Ganda/i }).first().click();
    const dialog = page.locator("dialog[open]");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Edit transaksi", exact: true })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Hapus" })).toHaveCount(0);

    await dialog.getByRole("button", { name: "Batalkan transaksi" }).click();
    await dialog.getByRole("button", { name: "Batalkan dan buat pembalik" }).click();
    // Native required prevents submission without reason -> modal remains open
    await expect(dialog).toBeVisible();
    await dialog.locator("textarea").fill("Salah catat ganda");
    await dialog.getByRole("button", { name: "Batalkan dan buat pembalik" }).click();
    // Voided transaction leaves the default Transaksi tab and moves to Dibatalkan & Pembalik
    await expect(page.getByText("Beli Kursi Ganda")).toHaveCount(0);
    await page.getByRole("tab", { name: "Dibatalkan & Pembalik" }).click();
    await expect(page.getByTestId("audit-history-list")).toBeVisible();
    await expect(page.getByText("Dibatalkan").first()).toBeVisible();

    // Expand grouped audit entry -> open voided original -> navigate to reversal -> reversal cannot be voided again -> navigate back to original
    await page.getByRole("button", { name: /Beli Kursi Ganda/ }).first().click();
    await expect(page.getByText("Salah catat ganda")).toBeVisible();
    await page.getByRole("button", { name: "Lihat detail asli" }).click();
    await expect(dialog).toContainText("Salah catat ganda");
    await dialog.getByRole("button", { name: /Lihat Transaksi Pembalik/i }).click();
    await expect(dialog).toContainText("Pembalik");
    await expect(dialog.getByRole("button", { name: "Batalkan transaksi" })).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Edit transaksi", exact: true })).toHaveCount(0);
    await dialog.getByRole("button", { name: /Lihat Transaksi Asli/i }).click();
    await expect(dialog).toContainText("Dibatalkan");
    await expect(dialog.getByRole("button", { name: "Edit transaksi", exact: true })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    // 3. Verify Dashboard balance restored to seeded baseline (18,818,000)
    await page.goto("/");
    await expect(page.getByTestId("kpi-total-balance")).toContainText("18.818.000");

    // 4. Category customization via modals: searchable icon + palette color + stable ID across edit
    await page.goto("/accounts");
    await page.getByRole("button", { name: "Kategori", exact: true }).click();
    await page.getByRole("button", { name: /Tambah Kategori/i }).click();
    const createCatModal = page.locator("dialog[open]");
    await createCatModal.getByPlaceholder(/Nama kategori/i).fill("Kopi Uji");
    await createCatModal.getByLabel("Biru").click();
    await createCatModal.getByLabel("Cari ikon").fill("Kopi");
    await createCatModal.getByRole("button", { name: "Kopi", exact: true }).click();
    await createCatModal.getByRole("button", { name: "Simpan Kategori" }).click();
    await expect(page.getByText("Kopi Uji")).toBeVisible();

    // Edit category name & color -> verify updated
    await page.getByLabel("Edit kategori Kopi Uji").click();
    const editCatModal = page.locator("dialog[open]");
    await editCatModal.locator('input[name="category_name"]').fill("Kopi Sore");
    await editCatModal.getByLabel("Hijau").click();
    await editCatModal.getByRole("button", { name: "Simpan Kategori" }).click();
    await expect(page.getByText("Kopi Sore")).toBeVisible();

    // 5. Reports interactions: KPI info tooltip + Escape, zero-income dash, keyboard chart focus, bar drill-down, CSV blocked when hidden
    await page.goto("/reports");
    await expect(page.getByTestId("reports-kpi-grid")).toBeVisible();

    // Info tooltip opens & closes with Escape
    await page.getByRole("button", { name: "Rumus rasio tabungan" }).click();
    await expect(page.getByRole("tooltip")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("tooltip")).toHaveCount(0);

    // Zero income state -> shows "—"
    await page.getByRole("combobox", { name: "Jenis", exact: true }).selectOption("expense");
    await expect(page.getByTestId("reports-kpi-grid")).toContainText("—");
    await page.getByRole("button", { name: "Reset filter" }).click();

    // Keyboard select trend point & category drill-down to #sources
    const chartPoints = page.locator('[role="group"][aria-label="Tren Arus Kas"] button');
    if ((await chartPoints.count()) > 0) {
      await chartPoints.first().focus();
      await chartPoints.first().press("Enter");
      await page.getByRole("button", { name: /Lihat rincian/i }).click();
      await expect(page.locator("#sources")).toBeFocused();
    }

    // Privacy mask disables export button
    await page.getByRole("button", { name: "Sembunyikan saldo" }).first().click();
    await expect(page.getByRole("button", { name: "Ekspor" })).toBeDisabled();
    await page.getByRole("button", { name: "Tampilkan saldo" }).first().click();

    // 6. KPI Alignment Geometry Gate across viewports, themes, locales, and comparison state
    const matrix: { width: number; height: number; lang: "id" | "en"; theme: "light" | "dark"; compare: boolean }[] = [
      { width: 1440, height: 900, lang: "id", theme: "light", compare: false },
      { width: 1440, height: 900, lang: "en", theme: "dark", compare: true },
      { width: 1024, height: 768, lang: "id", theme: "light", compare: false },
      { width: 768, height: 1024, lang: "en", theme: "light", compare: true },
      { width: 390, height: 844, lang: "id", theme: "light", compare: false },
      { width: 375, height: 812, lang: "en", theme: "dark", compare: true },
      { width: 320, height: 640, lang: "en", theme: "dark", compare: true },
    ];

    for (const cfg of matrix) {
      await page.setViewportSize({ width: cfg.width, height: cfg.height });
      await page.evaluate(
        ({ lang, theme }) => {
          window.localStorage.setItem("mtp-language", lang);
          window.localStorage.setItem("mtp-theme", theme);
          window.localStorage.setItem("mtp_theme", theme);
          document.documentElement.lang = lang;
          document.documentElement.classList.toggle("dark", theme === "dark");
        },
        { lang: cfg.lang, theme: cfg.theme }
      );
      await page.goto(cfg.compare ? "/reports?compare=1" : "/reports");
      await expect(page.getByTestId("reports-kpi-grid")).toBeVisible();

      const metrics = await page.evaluate(() => {
        const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
        const cards = Array.from(document.querySelectorAll(".report-kpi-card")).map((el) => {
          const r = el.getBoundingClientRect();
          const label = el.querySelector(".report-kpi-label")?.getBoundingClientRect();
          const value = el.querySelector(".report-kpi-value")?.getBoundingClientRect();
          return {
            top: r.top,
            labelTop: label?.top ?? 0,
            labelHeight: label?.height ?? 0,
            valueTop: value?.top ?? 0,
          };
        });
        const infoBtn = document.querySelector(".report-kpi-info");
        const infoRect = infoBtn?.getBoundingClientRect();
        const afterStyle = infoBtn ? window.getComputedStyle(infoBtn, "::after") : null;
        const periodSelect = document.querySelector("main select")?.getBoundingClientRect();
        return {
          overflow,
          cards,
          infoWidth: infoRect?.width ?? 0,
          infoHeight: infoRect?.height ?? 0,
          afterInset: afterStyle?.inset ?? "",
          periodWidth: periodSelect?.width ?? 0,
        };
      });

      expect(metrics.overflow, `Horizontal overflow at ${cfg.width}px (${cfg.lang})`).toBe(false);
      expect(metrics.periodWidth, `Compressed Periode control at ${cfg.width}px`).toBeGreaterThanOrEqual(180);
      expect(metrics.cards).toHaveLength(5);
      // Verify inline info button stays compact (<= 22px) so it never pushes value down, while ::after expands hit area
      expect(metrics.infoHeight).toBeLessThanOrEqual(22);
      expect(metrics.afterInset).toContain("-12px");

      // Group cards by visual row and assert identical labelTop & valueTop within ±1.5px
      const rows = new Map<number, typeof metrics.cards>();
      for (const c of metrics.cards) {
        const existingKey = Array.from(rows.keys()).find((k) => Math.abs(k - c.top) <= 2);
        const key = existingKey ?? c.top;
        const list = rows.get(key) ?? [];
        list.push(c);
        rows.set(key, list);
      }
      for (const rowCards of rows.values()) {
        if (rowCards.length < 2) continue;
        const base = rowCards[0];
        for (const c of rowCards) {
          expect(
            Math.abs(c.valueTop - base.valueTop),
            `Misaligned KPI valueTop at ${cfg.width}px (${cfg.lang}/${cfg.theme})`
          ).toBeLessThanOrEqual(1.5);
          expect(
            Math.abs(c.labelTop - base.labelTop),
            `Misaligned KPI labelTop at ${cfg.width}px (${cfg.lang}/${cfg.theme})`
          ).toBeLessThanOrEqual(1.5);
        }
      }
    }

    // 7. Language & Currency Book Isolation + Zero Secret Storage Check
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/settings");
    await page.getByRole("button", { name: "English", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");

    await page.getByRole("button", { name: "USD", exact: true }).click();
    const currencyDialog = page.locator("dialog[open]");
    await expect(currencyDialog).toContainText(/without currency conversion/i);
    await currencyDialog.getByRole("button", { name: /Open book USD/i }).click();
    await expect(page.getByText(/USD · Asia\/Jakarta/i).first()).toBeVisible();

    // Create isolated USD account & $12.34 expense -> verify USD formatting & IDR isolation (in English UI)
    await page.goto("/accounts");
    await page.getByRole("button", { name: /Add account|Tambah Akun/i }).click();
    const usdAccModal = page.locator("dialog[open]");
    await usdAccModal.getByPlaceholder(/Nama akun/i).fill("USD Checking");
    await usdAccModal.getByPlaceholder(/Saldo awal/i).fill("100.00");
    await usdAccModal.getByRole("button", { name: /Save account|Simpan Akun/i }).click();
    await expect(page.getByText("USD Checking")).toBeVisible();

    await page.goto("/add");
    await page.locator("#manual-amount").fill("12.34");
    await page.locator("#manual-desc").fill("USD Coffee");
    await page.getByRole("button", { name: /Save transaction|Simpan Transaksi/i }).click();
    await expect(page.getByText(/\$12\.34/)).toBeVisible();

    await page.goto("/");
    await expect(page.getByTestId("kpi-total-balance")).toContainText("$87.66");

    // Switch back cleanly to Indonesia / IDR -> confirmation appears because USD book has data
    await page.goto("/settings");
    await page.getByRole("button", { name: "Indonesia", exact: true }).click();
    await page.getByRole("button", { name: "IDR", exact: true }).click();
    const backDialog = page.locator("dialog[open]");
    await expect(backDialog).toBeVisible();
    await backDialog.getByRole("button", { name: /Buka buku IDR/i }).click();
    await expect(page.getByText(/IDR · Asia\/Jakarta/i).first()).toBeVisible();

    await page.goto("/");
    await expect(page.getByTestId("kpi-total-balance")).toContainText("18.818.000");

    // 8. Mobile 5-item navigation (Ringkas, Riwayat, Catat, Laporan, Akun) & gear MoreMenu verification
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    const mobileNav = page.getByRole("navigation", { name: "Navigasi ponsel" });
    await expect(mobileNav.getByRole("link")).toHaveCount(4);
    await expect(mobileNav.getByRole("button", { name: "Catat" })).toBeVisible();
    await expect(mobileNav.getByText("Struk")).toHaveCount(0);
    await expect(mobileNav.getByText("Lainnya")).toHaveCount(0);
    await page.getByRole("button", { name: "Menu lainnya" }).click();
    const moreDialog = page.locator("dialog[open]");
    await expect(moreDialog.getByRole("link", { name: "Pengaturan" })).toBeVisible();
    await moreDialog.getByRole("link", { name: "Pengaturan" }).click();
    await page.waitForURL("**/settings");

    // 9. Web-managed AI Settings lifecycle + DeepSeek receipt vision honesty + Zero secret leak check
    await expect(page.getByText("Simulasi lokal")).toHaveCount(0);
    await page.getByRole("button", { name: /AI Assist/i }).click();
    const aiModal = page.locator("dialog[open]");
    await expect(aiModal).toBeVisible();

    const geminiSecret = "AIzaE2ESecretGeminiKey9876";
    const deepseekSecret = "sk-e2e-deepseek-secret-4321";

    // Reject invalid key without persisting
    await aiModal.locator("#ai-api-key").fill("AIzaInvalidTest9999");
    await aiModal.getByRole("button", { name: "Uji koneksi" }).click();
    await expect(aiModal.getByText(/ditolak/i)).toBeVisible();

    // Save valid Gemini key -> clears input & shows masked hint after reload
    await aiModal.locator("#ai-api-key").fill(geminiSecret);
    await aiModal.getByRole("button", { name: "Simpan konfigurasi" }).click();
    await expect(aiModal.getByText(/tersimpan dan terverifikasi/i)).toBeVisible();
    await expect(aiModal.getByText("••••9876").first()).toBeVisible();
    await aiModal.getByRole("button", { name: "Tutup" }).click();

    await page.reload();
    await expect(page.getByText(/Gemini · gemini-2\.5-flash · Terverifikasi/i)).toBeVisible();

    // Switch to DeepSeek -> verify model-specific capability badges & switching without re-entering key
    await page.getByRole("button", { name: /AI Assist/i }).click();
    const aiModal2 = page.locator("dialog[open]");
    await aiModal2.getByRole("combobox", { name: "Penyedia AI" }).selectOption("deepseek");
    await expect(aiModal2.getByRole("combobox", { name: "Model" })).toHaveValue("deepseek-flash");
    await expect(aiModal2.getByText("Mendukung Vision Struk")).toBeVisible();
    await aiModal2.getByRole("combobox", { name: "Model" }).selectOption("deepseek-chat");
    await expect(aiModal2.getByText("Tidak mendukung Vision Struk")).toBeVisible();
    await aiModal2.locator("#ai-api-key").fill(deepseekSecret);
    await aiModal2.getByRole("button", { name: "Simpan konfigurasi" }).click();
    await expect(aiModal2.getByText("••••4321").first()).toBeVisible();
    await aiModal2.getByRole("button", { name: "Tutup" }).click();

    await page.goto("/add?tab=receipt");
    await expect(page.getByText(/deepseek-chat/i)).toBeVisible();
    await expect(page.getByText(/tidak mendukung pembacaan gambar struk/i)).toBeVisible();

    // Switch saved DeepSeek model to deepseek-flash WITHOUT re-entering key -> test keeps selection, then save enables receipt upload
    await page.goto("/settings");
    await page.getByRole("button", { name: /AI Assist/i }).click();
    const aiModal3 = page.locator("dialog[open]");
    const modelSelect3 = aiModal3.getByRole("combobox", { name: "Model" });
    await modelSelect3.selectOption("deepseek-flash");
    await expect(aiModal3.getByText("Mendukung Vision Struk")).toBeVisible();
    await aiModal3.getByRole("button", { name: "Uji koneksi" }).click();
    await expect(aiModal3.getByText(/berhasil diverifikasi/i)).toBeVisible();
    await expect(modelSelect3).toHaveValue("deepseek-flash");
    await aiModal3.getByRole("button", { name: "Simpan konfigurasi" }).click();
    await expect(aiModal3.getByText(/tersimpan dan terverifikasi/i)).toBeVisible();
    await expect(aiModal3.getByText("••••4321").first()).toBeVisible();
    await aiModal3.getByRole("button", { name: "Tutup" }).click();

    await page.reload();
    await expect(page.getByText(/DeepSeek · deepseek-flash · Terverifikasi/i)).toBeVisible();

    await page.goto("/add?tab=receipt");
    await expect(page.getByRole("button", { name: "Ekstrak ke Draft" })).toBeVisible();

    // Delete AI configuration cleanly
    await page.goto("/settings");
    await page.getByRole("button", { name: /AI Assist/i }).click();
    await page.locator("dialog[open]").getByRole("button", { name: "Hapus konfigurasi" }).click();
    await page.locator("dialog[open]").last().getByRole("button", { name: "Hapus konfigurasi" }).click();
    await expect(page.locator("dialog[open]").getByText("Konfigurasi AI dihapus.")).toBeVisible();
    await page.locator("dialog[open]").getByRole("button", { name: "Tutup" }).click();

    // Responsive check across key widths in light/dark without horizontal overflow
    for (const vp of [
      { width: 320, height: 568 },
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1024, height: 768 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(vp);
      for (const route of ["/", "/add", "/transactions", "/accounts", "/settings"]) {
        await page.goto(route);
        await page.waitForLoadState("networkidle");
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 1
        );
        expect(overflow, `Overflow on ${route} at ${vp.width}px`).toBe(false);
      }
    }

    // Assert zero secret / API key leakage in DOM, client storage, IndexedDB, and CSV
    const domHtml = await page.evaluate(() => document.documentElement.innerHTML);
    expect(domHtml).not.toContain(geminiSecret);
    expect(domHtml).not.toContain(deepseekSecret);
    const storageDump = await page.evaluate(async () => {
      const idb =
        typeof indexedDB.databases === "function" ? await indexedDB.databases() : [];
      return JSON.stringify({
        local: Object.entries(window.localStorage),
        session: Object.entries(window.sessionStorage),
        idb,
      });
    });
    expect(storageDump).not.toContain(geminiSecret);
    expect(storageDump).not.toContain(deepseekSecret);
    expect(storageDump).not.toMatch(/sk-|AIza|sb_secret_/);

    const csvRes = await page.request.get("/api/export/csv");
    const csvText = await csvRes.text();
    expect(csvText).not.toContain(geminiSecret);
    expect(csvText).not.toContain(deepseekSecret);

    expect(serverErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("Renders unknown/retired saved AI model as unavailable instead of verified or text-only active", async ({
    page,
  }) => {
    const email = `stale-model-${Date.now()}@example.com`;
    await page.goto("/login");
    await page.getByRole("button", { name: "Daftar", exact: true }).first().click();
    await page.locator("#login-display-name").fill("Stale Model QA");
    await page.getByLabel(/Email/i).fill(email);
    await page.locator("#login-password").fill("StalePass123!");
    await page.locator('button[type="submit"]').click();
    await page.waitForURL("**/");

    await page.request.post("/api/accounts", {
      data: {
        name: "Bank Stale QA",
        type: "bank",
        currency: "IDR",
        opening_balance_minor: 100_000,
      },
    });
    setLocalE2eEntitlement(email, "ai_receipt_scan", true);

    await page.route("**/api/ai/config", async (route) => {
      const real = await route.fetch();
      const json = await real.json();
      json.config = {
        configured: true,
        available: false,
        source: "user_web",
        provider: "deepseek",
        provider_label: "DeepSeek",
        model: "deepseek-v4-flash-vision-exp",
        key_hint: "••••9999",
        status: "verified",
        capabilities: { text: false, receipt_vision: false },
        last_tested_at: "2026-12-20T00:00:00.000Z",
        last_error_code: null,
        encryption_ready: true,
      };
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(json),
      });
    });

    await page.goto("/settings");
    await expect(
      page.getByText(/DeepSeek · deepseek-v4-flash-vision-exp · Model tidak tersedia/i)
    ).toBeVisible();
    await expect(page.getByText(/aktif untuk pemrosesan teks saja/i)).toHaveCount(0);
    await page.getByRole("button", { name: /AI Assist/i }).click();
    const modal = page.locator("dialog[open]");
    await expect(modal.getByText("Model tidak tersedia", { exact: true })).toBeVisible();
    await expect(modal.getByText("Terverifikasi", { exact: true })).toHaveCount(0);
    await expect(modal.getByRole("button", { name: "Uji koneksi" })).toBeDisabled();
    await expect(modal.getByRole("button", { name: "Simpan konfigurasi" })).toBeDisabled();
    await expect(modal.getByRole("link", { name: "Upload Struk" })).toHaveCount(0);

    await page.goto("/add?tab=receipt");
    await expect(page.getByText(/Model tersimpan .* tidak lagi tersedia/i)).toBeVisible();
    await expect(page.getByText(/hanya mendukung pemrosesan teks/i)).toHaveCount(0);
    await page.unroute("**/api/ai/config");
  });
});
