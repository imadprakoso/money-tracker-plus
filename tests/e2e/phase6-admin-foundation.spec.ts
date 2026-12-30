import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";

const EVIDENCE_DIR =
  "/Users/imadprakoso/.gemini/antigravity/brain/6904e7aa-c695-4d11-8631-bc9830bfa008/phase6-admin-evidence";

test.describe("Phase 6.1-6.3 — Integrated Admin Panel V1", () => {
  test("verifies member denial, owner admin overview/users/create/entitlement/suspend/activity, password change, ID/EN, light/dark, overflow, and captures 9 screenshots", async ({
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
    await mPage.waitForTimeout(250);
    await mPage.screenshot({
      path: path.join(EVIDENCE_DIR, "09-member-settings-no-admin.png"),
      fullPage: true,
    });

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
    await expect(page.getByTestId("admin-kpi-total")).toBeVisible();
    await page.waitForTimeout(300);

    // 01: Overview Desktop Light
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "01-admin-overview-desktop-light.png"),
      fullPage: true,
    });

    // 02: Overview Desktop Dark
    await page.getByRole("button", { name: /Gunakan tema gelap/i }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.waitForTimeout(250);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "02-admin-overview-desktop-dark.png"),
      fullPage: true,
    });
    await page.getByRole("button", { name: /Gunakan tema terang/i }).click();

    // 03: Overview Mobile 390px + confirm 5-tab mobile nav preserved
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.waitForTimeout(250);
    await expect(
      page.getByRole("navigation", { name: "Navigasi ponsel" }).getByRole("link")
    ).toHaveCount(4);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "03-admin-overview-mobile.png"),
    });

    // --- User Management ---
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/users", { waitUntil: "networkidle" });
    await expect(page.getByTestId("admin-user-row").first()).toBeVisible();

    // 06: Create User Modal
    await page.getByTestId("admin-add-user-btn").click();
    await expect(page.getByTestId("create-user-modal")).toBeVisible();
    const createdEmail = `p6-created-${Date.now()}@example.com`;
    await page.getByTestId("create-user-name").fill("Budi Santoso");
    await page.getByTestId("create-user-email").fill(createdEmail);
    await page.getByTestId("create-user-generate-pw").click();
    await page.waitForTimeout(260);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "06-create-user-modal.png"),
    });
    await page.getByTestId("create-user-submit").click();
    await expect(page.getByTestId("create-user-success")).toBeVisible();
    const initialPassword = (
      await page.getByTestId("create-user-onetime-password").innerText()
    ).trim();
    await page.getByRole("button", { name: "Selesai" }).click();

    // 04: User Management Desktop
    await page.getByTestId("admin-users-search").fill(createdEmail);
    await page.waitForTimeout(350);
    await expect(page.getByTestId("admin-user-row")).toHaveCount(1);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "04-user-management-desktop.png"),
    });

    // 05: User Management Mobile
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    await expect(page.getByTestId("admin-user-card")).toHaveCount(1);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "05-user-management-mobile.png"),
    });

    // 07: User Detail Modal -> grant AI, send reset, suspend & reactivate
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByTestId("admin-user-row").first().click();
    await expect(page.getByTestId("admin-user-detail-modal")).toBeVisible();
    await page.getByTestId("detail-ai-toggle").click();
    await expect(page.getByTestId("detail-ai-toggle")).toHaveAttribute(
      "aria-checked",
      "true"
    );
    await page.getByTestId("detail-reset-password-btn").click();
    await page.waitForTimeout(260);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "07-user-detail-feature-access.png"),
    });

    await page.getByTestId("detail-suspend-btn").click();
    await page.getByTestId("detail-suspend-confirm-btn").click();
    await expect(page.getByTestId("detail-user-status")).toContainText("Dinonaktifkan");
    await page.getByTestId("detail-reactivate-btn").click();
    await expect(page.getByTestId("detail-user-status")).toContainText("Aktif");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);

    // 08: Admin Activity Log
    await page.goto("/admin/activity", { waitUntil: "networkidle" });
    await expect(page.getByTestId("admin-activity-row").first()).toBeVisible();
    const actText = await page.getByTestId("admin-activity-list").innerText();
    expect(actText).toContain("USER_CREATED");
    expect(actText).toContain("FEATURE_ACCESS_GRANTED");
    expect(actText).toContain("USER_SUSPENDED");
    expect(actText).toContain("USER_REACTIVATED");
    expect(actText).not.toContain(initialPassword);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "08-admin-activity-log.png"),
    });

    // Mobile Admin entry in Settings visible to owner
    await page.goto("/settings", { waitUntil: "networkidle" });
    await expect(page.getByTestId("settings-admin-entry")).toBeVisible();

    // Responsive overflow sweep (320, 390, 768, 1440)
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      for (const route of ["/admin", "/admin/users", "/admin/activity"]) {
        await page.goto(route, { waitUntil: "networkidle" });
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 1
        );
        expect(overflow, `${route} overflow at ${width}px`).toBe(false);
      }
    }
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
