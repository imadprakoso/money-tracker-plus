import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";

const EVIDENCE_DIR =
  "/Users/imadprakoso/.gemini/antigravity/brain/6904e7aa-c695-4d11-8631-bc9830bfa008/phase6-3-1-evidence";

test.describe("Phase 6.3.1 — Integrated Admin Panel V1 (Simplified)", () => {
  test("verifies member denial, 2-KPI overview, growth chart, search-only users, actions, password change, ID/EN, light/dark, 5-viewport layout, and captures screenshots", async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

    // --- Part A: Member cannot see Admin nav or access /admin ---
    const memberCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const mPage = await memberCtx.newPage();
    const memberEmail = `p6-member-${Date.now()}@example.com`;
    expect(
      (
        await mPage.request.post("/api/auth/register", {
          data: { email: memberEmail, password: "MemberPass123!", display_name: "Regular Member" },
        })
      ).status()
    ).toBe(201);

    await mPage.goto("/settings", { waitUntil: "networkidle" });
    await expect(mPage.getByTestId("desktop-nav-admin")).toHaveCount(0);
    await expect(mPage.getByTestId("settings-admin-entry")).toHaveCount(0);

    await mPage.goto("/admin", { waitUntil: "networkidle" });
    await expect(mPage.getByTestId("admin-access-denied")).toBeVisible();
    await expect(mPage.getByTestId("admin-kpi-total")).toHaveCount(0);
    expect((await mPage.request.get("/api/admin/overview")).status()).toBe(403);
    await memberCtx.close();

    // --- Part B: Owner Admin flow ---
    const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await adminCtx.newPage();
    await page.goto("/login", { waitUntil: "networkidle" });
    expect(
      (
        await page.request.post("/api/auth/login", {
          data: { email: "demo@moneytracker.local", password: "DemoPass123!" },
        })
      ).status()
    ).toBe(200);

    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.getByTestId("desktop-nav-admin")).toBeVisible();
    await page.getByTestId("desktop-nav-admin").click();
    await page.waitForURL("**/admin");

    // Verify exact 2 KPI cards + removed legacy KPIs/panels + User Growth preserved
    await expect(page.getByTestId("admin-kpi-total")).toBeVisible();
    await expect(page.getByTestId("admin-kpi-ai")).toBeVisible();
    await expect(page.getByTestId("admin-kpi-ai")).toContainText("/");
    await expect(page.getByTestId("admin-kpi-7d")).toHaveCount(0);
    await expect(page.getByTestId("admin-kpi-30d")).toHaveCount(0);
    await expect(page.getByTestId("admin-kpi-new-30d")).toHaveCount(0);
    const overviewText = await page.locator("main").innerText();
    expect(overviewText).not.toContain("Akun Aktif");
    expect(overviewText).not.toContain("Pengguna Terbaru");
    await expect(page.getByTestId("admin-user-growth")).toBeVisible();

    // Period selector switches cleanly
    await page.getByRole("button", { name: "90 Hari" }).click();
    await expect(page.getByRole("button", { name: "90 Hari" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await page.getByRole("button", { name: "30 Hari" }).click();
    await page.waitForTimeout(250);

    // AFTER: Admin Summary Desktop Light
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "after-admin-summary-desktop.png"),
      fullPage: true,
    });

    // AFTER: Admin Summary Desktop Dark
    await page.getByRole("button", { name: /Gunakan tema gelap/i }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.waitForTimeout(250);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "after-admin-summary-desktop-dark.png"),
      fullPage: true,
    });
    await page.getByRole("button", { name: /Gunakan tema terang/i }).click();

    // AFTER: Admin Summary Mobile 390px + confirm 5-tab mobile nav preserved
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.waitForTimeout(250);
    await expect(
      page.getByRole("navigation", { name: "Navigasi ponsel" }).getByRole("link")
    ).toHaveCount(4);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "after-admin-summary-mobile.png"),
    });

    // --- User Management: confirm removed filters + standalone search + newest-first default ---
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/users", { waitUntil: "networkidle" });
    await expect(page.getByTestId("admin-user-row").first()).toBeVisible();
    await expect(page.getByTestId("admin-users-status-filter")).toHaveCount(0);
    await expect(page.getByTestId("admin-users-ai-filter")).toHaveCount(0);
    await expect(page.getByTestId("admin-users-sort")).toHaveCount(0);
    await expect(page.getByTestId("admin-users-search")).toBeVisible();

    // Create new user and verify it appears FIRST by default (newest first)
    await page.getByTestId("admin-add-user-btn").click();
    await expect(page.getByTestId("create-user-modal")).toBeVisible();
    const createdEmail = `p6-created-${Date.now()}@example.com`;
    await page.getByTestId("create-user-name").fill("Budi Santoso");
    await page.getByTestId("create-user-email").fill(createdEmail);
    await page.getByTestId("create-user-generate-pw").click();
    await page.getByTestId("create-user-submit").click();
    await expect(page.getByTestId("create-user-success")).toBeVisible();
    const initialPassword = (
      await page.getByTestId("create-user-onetime-password").innerText()
    ).trim();
    await page.getByRole("button", { name: "Selesai" }).click();
    await page.waitForTimeout(300);

    // Default newest-first check BEFORE typing search
    const firstRowText = await page.getByTestId("admin-user-row").first().innerText();
    expect(firstRowText).toContain(createdEmail);

    // AFTER: User Management Desktop (full list with newest first & compact search)
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "after-user-management-desktop.png"),
      fullPage: true,
    });

    // AFTER: User Management Mobile (verify first user card visible early in viewport)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.waitForTimeout(250);
    const firstCardBox = await page.getByTestId("admin-user-card").first().boundingBox();
    expect(firstCardBox).not.toBeNull();
    expect(firstCardBox!.y).toBeLessThan(380);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "after-user-management-mobile.png"),
    });

    // Search works
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByTestId("admin-users-search").fill(createdEmail);
    await page.waitForTimeout(350);
    await expect(page.getByTestId("admin-user-row")).toHaveCount(1);

    // User Detail Modal -> grant AI, send reset, suspend & reactivate
    await page.getByTestId("admin-user-row").first().click();
    await expect(page.getByTestId("admin-user-detail-modal")).toBeVisible();
    await page.getByTestId("detail-ai-toggle").click();
    await expect(page.getByTestId("detail-ai-toggle")).toHaveAttribute(
      "aria-checked",
      "true"
    );
    await page.getByTestId("detail-reset-password-btn").click();
    await page.getByTestId("detail-suspend-btn").click();
    await page.getByTestId("detail-suspend-confirm-btn").click();
    await expect(page.getByTestId("detail-user-status")).toContainText("Dinonaktifkan");
    await page.getByTestId("detail-reactivate-btn").click();
    await expect(page.getByTestId("detail-user-status")).toContainText("Aktif");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);

    // Admin Activity Log intact
    await page.goto("/admin/activity", { waitUntil: "networkidle" });
    await expect(page.getByTestId("admin-activity-row").first()).toBeVisible();
    const actText = await page.getByTestId("admin-activity-list").innerText();
    expect(actText).toContain("USER_CREATED");
    expect(actText).toContain("FEATURE_ACCESS_GRANTED");
    expect(actText).toContain("USER_SUSPENDED");
    expect(actText).toContain("USER_REACTIVATED");
    expect(actText).not.toContain(initialPassword);

    // Verify EN localization on /admin and /admin/users, then restore ID
    await page.evaluate(() => localStorage.setItem("mtp-language", "en"));
    await page.goto("/admin", { waitUntil: "networkidle" });
    await expect(page.getByTestId("admin-page-title")).toContainText("Administration");
    await expect(page.getByTestId("admin-kpi-total")).toContainText("Registered Users");
    await expect(page.getByTestId("admin-kpi-ai")).toContainText("AI Receipt Access");
    await expect(page.getByTestId("admin-user-growth")).toContainText("User Growth");
    await expect(page.getByTestId("admin-back-workspace")).toContainText("Back to DuitPlus");
    await page.goto("/admin/users", { waitUntil: "networkidle" });
    await expect(page.getByTestId("admin-users-search")).toHaveAttribute(
      "placeholder",
      "Search name or email"
    );
    await page.evaluate(() => localStorage.setItem("mtp-language", "id"));

    // Responsive overflow, sticky header overlap, and >=44px touch-target sweep at all 5 viewports
    for (const width of [320, 390, 430, 768, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      for (const route of ["/admin", "/admin/users", "/admin/activity"]) {
        await page.goto(route, { waitUntil: "networkidle" });
        const metrics = await page.evaluate(() => {
          const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
          const header = document.querySelector("header");
          const title = document.querySelector('[data-testid="admin-page-title"]');
          const headerRect = header?.getBoundingClientRect();
          const titleRect = title?.getBoundingClientRect();
          const titleObscured = Boolean(
            headerRect && titleRect && titleRect.top < headerRect.bottom - 1
          );
          const backLink = document.querySelector('[data-testid="admin-back-workspace"]');
          const backH = backLink?.getBoundingClientRect().height ?? 0;
          const navLinks = Array.from(
            document.querySelectorAll('nav[aria-label="Navigasi admin"] a')
          );
          const minTabH = Math.min(...navLinks.map((el) => el.getBoundingClientRect().height));
          return { overflow, titleObscured, backH, minTabH };
        });
        expect(metrics.overflow, `${route} overflow at ${width}px`).toBe(false);
        expect(metrics.titleObscured, `${route} header obscures title at ${width}px`).toBe(false);
        expect(metrics.backH, `${route} back link height at ${width}px`).toBeGreaterThanOrEqual(44);
        expect(metrics.minTabH, `${route} admin tab height at ${width}px`).toBeGreaterThanOrEqual(44);
      }
      await page.goto("/admin/users", { waitUntil: "networkidle" });
      const searchH = await page.getByTestId("admin-users-search").evaluate((el) => el.getBoundingClientRect().height);
      expect(searchH, `search height at ${width}px`).toBeGreaterThanOrEqual(44);
    }

    // Mobile Admin entry in Settings visible to owner
    await page.goto("/settings", { waitUntil: "networkidle" });
    await expect(page.getByTestId("settings-admin-entry")).toBeVisible();
    await adminCtx.close();

    // --- Part C: Newly created user can sign in and change own password ---
    const newCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const nPage = await newCtx.newPage();
    expect(
      (
        await nPage.request.post("/api/auth/login", {
          data: { email: createdEmail, password: initialPassword },
        })
      ).status()
    ).toBe(200);
    await nPage.goto("/settings", { waitUntil: "networkidle" });
    await expect(nPage.getByTestId("must-change-password-banner")).toBeVisible();
    expect(
      (
        await nPage.request.post("/api/auth/change-password", {
          data: {
            new_password: "NewSecurePass!99",
            confirm_password: "NewSecurePass!99",
          },
        })
      ).status()
    ).toBe(200);
    await nPage.reload({ waitUntil: "networkidle" });
    await expect(nPage.getByTestId("must-change-password-banner")).toHaveCount(0);
    await newCtx.close();
  });
});
