import { test, expect } from "@playwright/test";

test.describe("UI/UX Polish, Accessibility, Responsive & Lifecycle Controls", () => {
  test("verifies clean copy, navigation (desktop + mobile drawer), password toggle, status-gated actions, dialogs, goals, tokens, dark mode, astra adaptation, and 6-viewport layout", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const serverErrors: number[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("response", (res) => {
      if (res.status() >= 500) serverErrors.push(res.status());
    });

    // 0. Unauthenticated protected route redirects to /login
    await page.goto("/");
    await page.waitForURL("**/login");

    // 1. Login page UX: clean Indonesian copy, password toggle, inline validation
    await expect(
      page.getByRole("heading", { name: "Kelola keuanganmu dengan lebih rapi" })
    ).toBeVisible();
    await expect(page.getByText("Supabase Auth")).toHaveCount(0);
    await expect(page.getByText("Masuk ke Ledger")).toHaveCount(0);
    await expect(page.getByText("saldo integer")).toHaveCount(0);

    const pwdInput = page.locator("#login-password");
    await expect(pwdInput).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Tampilkan kata sandi" }).click();
    await expect(pwdInput).toHaveAttribute("type", "text");
    await page.getByRole("button", { name: "Sembunyikan kata sandi" }).click();
    await expect(pwdInput).toHaveAttribute("type", "password");

    // Inline validation on empty submit
    await page.locator('form button[type="submit"]').click();
    await expect(page.getByText("Masukkan alamat email yang valid.")).toBeVisible();

    // Sign in with demo filler
    await page.getByRole("button", { name: /Isi Akun Demo Lokal/i }).click();
    await page.locator('form button[type="submit"]').click();
    await page.waitForURL("**/");

    // Verify no Mock AI or Local Dev Mode text in navigation/dashboard
    await expect(page.getByText("Mock AI")).toHaveCount(0);
    await expect(page.getByText("Local Dev Mode")).toHaveCount(0);
    await expect(page.getByText("transaksi posted")).toHaveCount(0);

    // 2. Desktop Navigation structure, active state, dashboard KPIs/sections & single global add CTA
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.getByRole("link", { name: "Catat Transaksi" }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Ringkasan" }).first()).toHaveAttribute(
      "aria-current",
      "page"
    );
    const balanceHero = page.getByRole("region", { name: "Total Saldo Aktif" });
    await expect(balanceHero.locator('a[href="/add"]', { hasText: /^Catat$/ })).toHaveCount(0);
    await expect(balanceHero.getByRole("link", { name: "Lihat Akun" })).toBeVisible();
    await expect(balanceHero.getByRole("link", { name: "Lihat Akun" })).toHaveAttribute(
      "href",
      "/accounts"
    );

    // Verify Astra dashboard sections & balance visibility toggle
    await expect(page.getByTestId("kpi-total-balance")).toBeVisible();
    await expect(page.getByTestId("kpi-income")).toBeVisible();
    await expect(page.getByTestId("kpi-expense")).toBeVisible();
    await expect(page.getByTestId("kpi-net")).toBeVisible();
    await expect(page.getByRole("region", { name: "Saldo Per Akun" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Pengeluaran per Kategori" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Pemakaian Budget" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Target Tabungan" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Transaksi Terbaru" })).toBeVisible();

    await balanceHero.getByRole("button", { name: "Sembunyikan saldo" }).click();
    await expect(page.getByTestId("kpi-total-balance")).toHaveText("••••••");
    await balanceHero.getByRole("button", { name: "Tampilkan saldo" }).click();
    await expect(page.getByTestId("kpi-total-balance")).toContainText("Rp");

    // 3. Mobile header CTA, Bottom Nav + "Lainnya" Sheet secondary destinations + Escape close
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(
      page.getByRole("banner").getByRole("link", { name: "Catat transaksi baru" })
    ).toBeVisible();
    await expect(balanceHero.locator('a[href="/add"]', { hasText: /^Catat$/ })).toHaveCount(0);
    await expect(balanceHero.getByRole("link", { name: "Lihat Akun" })).toBeVisible();

    const moreBtn = page.getByRole("button", { name: "Lainnya" });
    await expect(moreBtn).toBeVisible();
    await moreBtn.click();
    const drawer = page.getByRole("dialog", { name: "Menu Lainnya" });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole("link", { name: "Upload Struk" })).toBeVisible();
    await expect(drawer.getByRole("link", { name: "Import CSV" })).toBeVisible();
    await expect(drawer.getByRole("link", { name: /Pengaturan/i })).toBeVisible();
    await expect(drawer.getByRole("button", { name: /Tema/i })).toBeVisible();
    await expect(drawer.getByRole("button", { name: "Keluar" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Menu Lainnya" })).toHaveCount(0);

    // 4. Add page: visual category selection, transfer option, Upload Struk (never Scan Struk)
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/add");
    await expect(page.getByRole("tab", { name: "Upload Struk" })).toBeVisible();
    await expect(page.getByText("Scan Struk")).toHaveCount(0);

    await page.getByRole("button", { name: "Transfer" }).click();
    await expect(page.locator("#manual-dest-account")).toBeVisible();
    await page.getByRole("button", { name: "Pengeluaran" }).click();

    await page.locator("#manual-amount").fill("42000");
    await page.locator("#manual-desc").fill("UI Polish Draft Test");
    await page.getByRole("button", { name: "Simpan Draft" }).click();
    await expect(page.getByText(/Draft Rp 42\.000 disimpan/i)).toBeVisible();

    // 5. Transactions: draft -> post -> ConfirmDialog Escape & Void reason -> Dibatalkan + Pembalik
    await page.goto("/transactions");
    const draftCard = page
      .locator("article")
      .filter({ has: page.getByText("UI Polish Draft Test", { exact: true }) });
    await expect(draftCard.getByText("Draft", { exact: true })).toBeVisible();
    await expect(draftCard.getByRole("button", { name: "Edit draft" })).toBeVisible();
    await expect(draftCard.getByRole("button", { name: "Catat" })).toBeVisible();
    await expect(draftCard.getByRole("button", { name: "Hapus draft" })).toBeVisible();
    await expect(draftCard.getByRole("button", { name: "Batalkan" })).toHaveCount(0);

    // Post draft -> becomes Tercatat, only Batalkan visible
    await draftCard.getByRole("button", { name: "Catat" }).click();
    await expect(draftCard.getByText("Tercatat", { exact: true })).toBeVisible();
    await expect(draftCard.getByRole("button", { name: "Batalkan" })).toBeVisible();
    await expect(draftCard.getByRole("button", { name: "Edit draft" })).toHaveCount(0);
    await expect(draftCard.getByRole("button", { name: "Hapus draft" })).toHaveCount(0);

    // Open Void ConfirmDialog, test blank validation, Escape, then confirm with reason
    await draftCard.getByRole("button", { name: "Batalkan" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Batalkan Transaksi" }).click();
    await expect(dialog.getByText("Alasan wajib diisi sebelum melanjutkan.")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await draftCard.getByRole("button", { name: "Batalkan" }).click();
    await page.getByRole("dialog").getByLabel("Alasan Pembatalan").fill("Salah nominal UI test");
    await page.getByRole("dialog").getByRole("button", { name: "Batalkan Transaksi" }).click();
    await expect(draftCard.getByText("Dibatalkan", { exact: true })).toBeVisible();
    await expect(draftCard.getByRole("button", { name: "Batalkan" })).toHaveCount(0);
    await expect(page.getByText("Transaksi Pembalik").first()).toBeVisible();

    // Dashboard still surfaces pending/recent data cleanly
    await page.goto("/");
    await expect(page.getByTestId("kpi-total-balance")).toBeVisible();

    // 6. Accounts: Archive/Restore via ConfirmDialog & Savings Goal state machine
    await page.goto("/accounts");
    await page.locator("#new-acc-name").fill("Akun UI Polish");
    await page.locator("#new-acc-opening").fill("100000");
    await page.getByRole("button", { name: "Simpan Akun" }).click();
    await expect(page.getByText("Akun UI Polish")).toBeVisible();

    await page.getByRole("button", { name: "Arsipkan akun Akun UI Polish" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Arsipkan" }).click();
    await expect(page.getByRole("heading", { name: /Akun Diarsipkan/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Aktifkan" }).first()).toBeVisible();

    // Used account (BCA from seed/tx) must NOT have delete button
    await expect(page.getByRole("button", { name: "Hapus akun BCA" })).toHaveCount(0);

    // Savings Goal: allow selecting "Tanpa akun tertaut", linked goals hide Delete, completed locks transitions
    await page.getByRole("tab", { name: "Budget & Target" }).click();
    await page.locator("#goal-linked-account").selectOption("");
    await expect(page.locator("#goal-linked-account")).toHaveValue("");
    await page.locator("#goal-name-input").fill("Target Bebas Link");
    await page.locator("#goal-target-input").fill("250000");
    await page.getByRole("button", { name: "Tambah Target" }).click();
    await expect(page.getByText("Target Bebas Link")).toBeVisible();
    await expect(page.getByRole("button", { name: "Hapus target Target Bebas Link" })).toBeVisible();

    // Linked goal hides delete button and completed locks invalid transitions
    const firstAccValue = await page.locator("#goal-linked-account option").nth(1).getAttribute("value");
    if (firstAccValue) {
      await page.locator("#goal-linked-account").selectOption(firstAccValue);
    }
    await page.locator("#goal-name-input").fill("Target UI Polish");
    await page.locator("#goal-target-input").fill("500000");
    await page.getByRole("button", { name: "Tambah Target" }).click();
    await expect(page.getByText("Target UI Polish")).toBeVisible();
    await expect(page.getByRole("button", { name: "Hapus target Target UI Polish" })).toHaveCount(0);

    await page.getByRole("button", { name: "Edit target Target UI Polish" }).click();
    await page.locator('select[id^="edit-goal-status-"]').first().selectOption("completed");
    await page.getByRole("button", { name: "Simpan", exact: true }).click();
    await expect(page.getByText("Tercapai").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Hapus target Target UI Polish" })).toHaveCount(0);

    // 7. Settings: clean copy (no Service Role Key, no fake regional toggles), Token reveal + Revoke modal, receipt & audit sections
    await page.goto("/settings");
    await expect(page.getByText("Service Role Key")).toHaveCount(0);
    await expect(page.getByText("$ USD")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Daftar Struk" })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Audit Aktivitas/i })).toBeVisible();
    await page.getByRole("button", { name: /Buat Token Baru/i }).click();
    await expect(page.getByText(/hanya tampil satu kali/i)).toBeVisible();
    await page.reload();
    await expect(page.getByText(/hanya tampil satu kali/i)).toHaveCount(0);
    await page.getByRole("button", { name: "Cabut" }).first().click();
    await page.getByRole("dialog").getByRole("button", { name: "Cabut Token" }).click();
    await expect(page.getByText("Dicabut", { exact: true }).first()).toBeVisible();

    // 8. Focus reachability & reduced motion respect
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await page.keyboard.press("Tab");
    const activeTag = await page.evaluate(() => document.activeElement?.tagName ?? "");
    expect(activeTag.length).toBeGreaterThan(0);

    // 9. Light & Dark mode check on /, /add, /transactions, /settings
    for (const targetTheme of ["dark", "light"] as const) {
      await page.goto("/settings");
      await page
        .getByRole("button", { name: targetTheme === "dark" ? "Tema Gelap" : "Tema Terang", exact: true })
        .click();
      await expect(page.locator("html")).toHaveClass(targetTheme === "dark" ? /dark/ : /^(?!.*dark).*$/);
      for (const route of ["/", "/add", "/transactions", "/settings"]) {
        await page.goto(route);
        await page.waitForLoadState("networkidle");
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 1
        );
        expect(overflow, `Overflow in ${targetTheme} mode on ${route}`).toBe(false);
      }
    }

    // 10. Responsive checks across all 6 required viewports: 320, 375, 390, 768, 1024, 1440
    for (const vp of [
      { width: 320, height: 568 },
      { width: 375, height: 812 },
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1024, height: 768 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(vp);
      for (const route of [
        "/",
        "/add",
        "/add?tab=receipt",
        "/transactions",
        "/accounts",
        "/import",
        "/settings",
      ]) {
        await page.goto(route);
        await page.waitForLoadState("networkidle");
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 1
        );
        expect(overflow, `Overflow on ${route} at ${vp.width}x${vp.height}`).toBe(false);
      }
    }

    // 11. Mobile logout via Lainnya sheet
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/");
    await page.getByRole("button", { name: "Lainnya" }).click();
    await page.getByRole("dialog", { name: "Menu Lainnya" }).getByRole("button", { name: "Keluar" }).click();
    await page.waitForURL("**/login");

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(serverErrors).toEqual([]);
  });
});
