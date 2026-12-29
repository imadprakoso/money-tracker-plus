import { test, expect } from "@playwright/test";

test.describe("MT-006 auth lifecycle & login UX", () => {
  test("supports registration, profile/default init, logout/re-login, wrong-password rejection, forgot-password UI, cross-user isolation, and responsive light/dark login", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    const userAEmail = `mt006-a-${Date.now()}@example.com`;
    const userBEmail = `mt006-b-${Date.now()}@example.com`;
    const syntheticPw = `SynthPass!${Date.now()}`;

    // Responsive & theme check on /login (320px, 390px, 1440px, light & dark)
    await page.goto("/login");
    await expect(page.getByRole("button", { name: "Lupa kata sandi?" })).toBeVisible();
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForTimeout(100);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(overflow, `login overflow at ${width}px`).toBe(false);
    }
    await page.getByRole("button", { name: /tema gelap/i }).click();
    await page.waitForTimeout(100);
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.getByRole("button", { name: /tema terang/i }).click();

    // Forgot-password view round trip
    await page.getByRole("button", { name: "Lupa kata sandi?" }).click();
    await expect(page.getByRole("heading", { name: "Atur ulang kata sandi" })).toBeVisible();
    await page.locator("#login-email").fill(userAEmail);
    await page.getByRole("button", { name: "Kirim Tautan Reset" }).click();
    await expect(
      page.getByText(/Jika email terdaftar, tautan atur ulang kata sandi telah dikirim/i)
    ).toBeVisible();
    await page.getByRole("button", { name: "Kembali ke Masuk" }).click();

    // Callback query notices render cleanly
    await page.goto("/login?auth_notice=pkce");
    await expect(page.getByText(/browser atau perangkat berbeda/i)).toBeVisible();
    await page.goto("/login?auth_error=link_invalid");
    await expect(page.getByText(/tidak valid atau sudah kedaluwarsa/i)).toBeVisible();

    // Direct /login?mode=register opens Register tab; /login?mode=reset without session shows guard
    await page.goto("/login?mode=register");
    await expect(page.getByRole("button", { name: "Daftar", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await page.goto("/login?mode=reset");
    await expect(page.getByText(/Sesi pemulihan tidak aktif/i)).toBeVisible();

    // Register User A via UI (confirm minLength=8 on registration password field)
    await page.goto("/login");
    await expect(page.getByRole("button", { name: "Masuk", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await page.getByRole("button", { name: "Daftar", exact: true }).click();
    await expect(page.locator("#login-password")).toHaveAttribute("minlength", "8");
    await page.locator("#login-display-name").fill("User A MT006");
    await page.locator("#login-email").fill(userAEmail);
    await page.locator("#login-password").fill(syntheticPw);
    await page.getByRole("button", { name: "Buat Akun" }).click();
    await page.waitForURL("**/");

    // Verify User A profile & default categories initialized
    const sessA = await (await page.request.get("/api/auth/session")).json();
    expect(sessA.authenticated).toBe(true);
    expect(sessA.profile?.display_name).toBe("User A MT006");
    const catsA = await (await page.request.get("/api/categories")).json();
    expect((catsA.categories ?? []).length).toBeGreaterThan(0);

    // Create private account for User A
    const accARes = await page.request.post("/api/accounts", {
      data: {
        name: "PRIVATE_A_ACCOUNT_MT006",
        type: "bank",
        currency: "IDR",
        opening_balance_minor: 500_000,
      },
    });
    expect(accARes.status()).toBe(201);

    // Logout
    const logoutRes = await page.request.post("/api/auth/logout");
    expect(logoutRes.status()).toBe(200);

    // Wrong password rejected & loading resets for safe retry
    await page.goto("/login");
    await page.locator("#login-email").fill(userAEmail);
    await page.locator("#login-password").fill("WrongPassword123!");
    await page.getByRole("button", { name: "Masuk ke DuitPlus" }).click();
    await expect(page.getByText(/Email atau password salah/i)).toBeVisible();
    await expect(page.getByRole("button", { name: "Masuk ke DuitPlus" })).toBeEnabled();

    // Simulated 503 auth service failure resets loading state cleanly
    await page.route("**/api/auth/login", async (route) => {
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          code: "auth_service_unavailable",
          error: "Layanan autentikasi sedang tidak merespons. Silakan coba lagi beberapa saat.",
        }),
      });
    });
    await page.getByRole("button", { name: "Masuk ke DuitPlus" }).click();
    await expect(page.getByText(/Layanan autentikasi sedang tidak merespons/i)).toBeVisible();
    await expect(page.getByRole("button", { name: "Masuk ke DuitPlus" })).toBeEnabled();
    await page.unroute("**/api/auth/login");

    // Simulated network abort resets loading state cleanly
    await page.route("**/api/auth/login", async (route) => {
      await route.abort("failed");
    });
    await page.getByRole("button", { name: "Masuk ke DuitPlus" }).click();
    await expect(page.getByText(/Koneksi gagal/i)).toBeVisible();
    await expect(page.getByRole("button", { name: "Masuk ke DuitPlus" })).toBeEnabled();
    await page.unroute("**/api/auth/login");

    // Simulated slow/hanging request prevents duplicate concurrent submissions & recovers via timeout
    let loginAttempts = 0;
    await page.route("**/api/auth/login", async (route) => {
      loginAttempts += 1;
      await new Promise(() => {
        // Never resolve until client aborts via AbortController timeout
      });
      await route.abort().catch(() => {});
    });
    await page.getByRole("button", { name: "Masuk ke DuitPlus" }).click();
    await expect(page.getByRole("button", { name: /Memeriksa/i })).toBeDisabled();
    // Try firing form submit again while pending (must be ignored by submittingRef)
    await page.locator("form").evaluate((form) => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await page.waitForTimeout(150);
    expect(loginAttempts).toBe(1);
    await expect(page.getByText(/Permintaan masuk terlalu lama/i)).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByRole("button", { name: "Masuk ke DuitPlus" })).toBeEnabled();
    await page.unroute("**/api/auth/login");

    // Subsequent valid login succeeds, persists after reload, and sidebar shows DuitPlus
    await page.locator("#login-password").fill(syntheticPw);
    await page.getByRole("button", { name: "Masuk ke DuitPlus" }).click();
    await page.waitForURL("**/");
    await page.reload();
    await expect(page.locator("aside").filter({ hasText: "DuitPlus" }).first()).toBeVisible();
    await expect(page.locator("aside").filter({ hasText: "Money Tracker+" })).toHaveCount(0);
    const accsA = await (await page.request.get("/api/accounts")).json();
    expect(accsA.accounts.some((a: { name: string }) => a.name === "PRIVATE_A_ACCOUNT_MT006")).toBe(true);

    // Switch to User B and verify cross-user isolation + protected route redirect after logout
    await page.request.post("/api/auth/logout");
    await page.goto("/transactions");
    await page.waitForURL("**/login");
    await page.goto("/settings");
    await page.waitForURL("**/login");
    const regB = await page.request.post("/api/auth/register", {
      data: { email: userBEmail, password: syntheticPw, display_name: "User B MT006" },
    });
    expect(regB.status()).toBe(201);
    const accsB = await (await page.request.get("/api/accounts")).json();
    expect(accsB.accounts.some((a: { name: string }) => a.name === "PRIVATE_A_ACCOUNT_MT006")).toBe(false);

    await page.close();
    await context.close();
  });
});
