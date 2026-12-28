import { test, expect } from "@playwright/test";

test.describe("DuitPlus Public Brand Metadata & Browser Titles", () => {
  test("renders DuitPlus titles, canonical www URL, Open Graph, manifest, sitemap, robots, and reactive titles across navigation/reload/auth", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const context = await browser.newContext();
    const page = await context.newPage();

    // 1. Public Landing SSR HTML metadata
    const ssrRes = await page.request.get("/");
    expect(ssrRes.status()).toBe(200);
    const html = await ssrRes.text();
    expect(html).toContain("<title>DuitPlus — Catat dan Kelola Keuangan dengan Lebih Mudah</title>");
    expect(html).not.toMatch(/<title>[^<]*Money Tracker\+[^<]*<\/title>/i);
    expect(html).toMatch(/rel="canonical" href="https:\/\/www\.duitplus\.my\.id\/?"/);
    expect(html).toContain('property="og:site_name" content="DuitPlus"');
    expect(html).toMatch(/property="og:url" content="https:\/\/www\.duitplus\.my\.id\/?"/);
    expect(html).toContain('name="apple-mobile-web-app-title" content="DuitPlus"');
    expect(html).toContain('name="application-name" content="DuitPlus"');

    // 2. Manifest, sitemap, robots
    const manifestRes = await page.request.get("/manifest.webmanifest");
    expect(manifestRes.status()).toBe(200);
    const manifest = (await manifestRes.json()) as { name: string; short_name: string };
    expect(manifest.name).toBe("DuitPlus");
    expect(manifest.short_name).toBe("DuitPlus");

    const sitemapText = await (await page.request.get("/sitemap.xml")).text();
    expect(sitemapText).toContain("https://www.duitplus.my.id/");

    const robotsText = await (await page.request.get("/robots.txt")).text();
    expect(robotsText).toContain("https://www.duitplus.my.id/sitemap.xml");

    // 3. Landing browser title + EN switch
    await page.goto("/");
    await expect(page).toHaveTitle("DuitPlus — Catat dan Kelola Keuangan dengan Lebih Mudah");
    await page.getByRole("button", { name: "EN", exact: true }).click();
    await expect(page).toHaveTitle("DuitPlus — Track and Manage Your Finances with Clarity");
    await page.getByRole("button", { name: "ID", exact: true }).click();
    await expect(page).toHaveTitle("DuitPlus — Catat dan Kelola Keuangan dengan Lebih Mudah");

    // 4. Login & Register titles
    await page.goto("/login");
    await expect(page).toHaveTitle("Masuk | DuitPlus");
    await page.getByRole("button", { name: "Daftar", exact: true }).click();
    await expect(page).toHaveTitle("Daftar | DuitPlus");
    await page.getByRole("button", { name: "EN", exact: true }).click();
    await expect(page).toHaveTitle("Sign Up | DuitPlus");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveTitle("Sign In | DuitPlus");
    await page.getByRole("button", { name: "ID", exact: true }).click();

    await page.goto("/login?mode=register");
    await expect(page).toHaveTitle("Daftar | DuitPlus");

    // 5. Authenticated navigation, reload, and logout transition
    const email = `brand-meta-${Date.now()}@example.com`;
    const regRes = await page.request.post("/api/auth/register", {
      data: { email, password: "BrandMetaPass123!", display_name: "Brand Meta" },
    });
    expect(regRes.status()).toBe(201);

    await page.goto("/");
    await expect(page.getByTestId("kpi-total-balance")).toBeVisible();
    await expect(page).toHaveTitle("Ringkasan | DuitPlus");

    await page.goto("/transactions");
    await expect(page).toHaveTitle("Transaksi | DuitPlus");
    await page.reload();
    await expect(page).toHaveTitle("Transaksi | DuitPlus");

    await page.goto("/accounts");
    await expect(page).toHaveTitle("Akun | DuitPlus");

    await page.goto("/reports");
    await expect(page).toHaveTitle("Laporan | DuitPlus");

    await page.goto("/settings");
    await expect(page).toHaveTitle("Pengaturan | DuitPlus");

    // Logout restores public landing title
    const logoutRes = await page.request.post("/api/auth/logout");
    expect(logoutRes.status()).toBe(200);
    await page.goto("/");
    await expect(page).toHaveTitle("DuitPlus — Catat dan Kelola Keuangan dengan Lebih Mudah");

    await context.close();
  });
});
