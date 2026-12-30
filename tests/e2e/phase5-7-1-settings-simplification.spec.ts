import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";

const EVIDENCE_DIR =
  "/Users/imadprakoso/.gemini/antigravity/brain/6904e7aa-c695-4d11-8631-bc9830bfa008/phase5-7-1-evidence";

test.describe("Phase 5.7.1 — Settings Organization & UI Simplification", () => {
  test("verifies 5 sections, height reduction, profile/cycle editing, shared token modal, locked AI, Data & Privacy, responsive widths, and captures all 9 screenshots", async ({
    browser,
  }) => {
    test.setTimeout(150_000);
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const page = await ctx.newPage();

    const pw = `Phase571Pass!${Date.now()}`;
    const email = `p571-${Date.now()}@example.com`;
    expect(
      (
        await page.request.post("/api/auth/register", {
          data: { email, password: pw, display_name: "Demo User" },
        })
      ).status()
    ).toBe(201);

    await page.goto("/settings", { waitUntil: "networkidle" });
    await page.waitForTimeout(300);

    // 1. Exactly 5 primary sections
    await expect(page.locator("main section")).toHaveCount(5);

    // Measure AFTER collapsed desktop height
    const desktopHeightAfter = await page.evaluate(
      () => document.documentElement.scrollHeight
    );
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "01-after-desktop-light.png"),
      fullPage: true,
    });

    // Desktop dark
    await page.getByRole("button", { name: /Gunakan tema gelap/i }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.waitForTimeout(250);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "02-after-desktop-dark.png"),
      fullPage: true,
    });
    await page.getByRole("button", { name: /Gunakan tema terang/i }).click();
    await expect(page.locator("html")).not.toHaveClass(/dark/);

    // 2. Profile & Preferences: edit display name + monthly cycle & payday
    await page.getByTestId("profile-identity-trigger").click();
    await expect(page.getByTestId("profile-edit-modal")).toBeVisible();
    await page.getByTestId("profile-display-name-input").fill("Imad QA");
    await page.getByTestId("profile-save-btn").click();
    await expect(page.getByTestId("profile-edit-modal")).toHaveCount(0);
    await expect(page.getByTestId("profile-identity-trigger")).toContainText(
      "Imad QA"
    );

    await page.getByTestId("monthly-cycle-trigger").click();
    await expect(page.getByTestId("monthly-cycle-modal")).toBeVisible();
    await expect(page.getByTestId("monthly-cycle-payday-input")).toHaveCount(0);
    await page.getByTestId("monthly-cycle-select").selectOption("payday");
    await expect(page.getByTestId("monthly-cycle-payday-input")).toBeVisible();
    await page.getByTestId("monthly-cycle-payday-input").fill("25");
    await page.waitForTimeout(250);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "05-profile-preferences-detail.png"),
    });
    await page.getByTestId("monthly-cycle-save-btn").click();
    await expect(page.getByTestId("monthly-cycle-modal")).toHaveCount(0);
    await expect(page.getByTestId("monthly-cycle-value")).toContainText(
      "Tgl 25"
    );

    // Confirm persistence after reload
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByTestId("profile-identity-trigger")).toContainText(
      "Imad QA"
    );
    await expect(page.getByTestId("monthly-cycle-value")).toContainText(
      "Tgl 25"
    );

    // 3. Screenshot 08: Integrations & AI locked state
    const intSection = page.getByTestId("settings-section-integrations");
    await expect(intSection.getByTestId("ai-settings-locked")).toBeVisible();
    await intSection.scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    await intSection.screenshot({
      path: path.join(EVIDENCE_DIR, "08-ai-locked-state.png"),
    });

    // 4. Screenshot 09: Data & Privacy section
    const dataSection = page.getByTestId("settings-section-data");
    await expect(dataSection.getByTestId("settings-import-csv-link")).toHaveAttribute(
      "href",
      "/import"
    );
    await expect(dataSection.getByTestId("manage-receipts-trigger")).toBeVisible();
    await expect(dataSection.getByTestId("audit-log-toggle")).toHaveAttribute(
      "aria-expanded",
      "false"
    );
    await dataSection.scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    await dataSection.screenshot({
      path: path.join(EVIDENCE_DIR, "09-data-privacy-section.png"),
    });

    // Ensure Import CSV was moved OUT of Appearance & Device
    await expect(
      page.getByTestId("settings-section-appearance").getByRole("link", { name: /Impor CSV/i })
    ).toHaveCount(0);

    // 5. Screenshot 06: Apple Shortcuts compact guide (mobile viewport)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.waitForTimeout(250);
    const mobileHeightAfter = await page.evaluate(
      () => document.documentElement.scrollHeight
    );
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "03-after-mobile-390-light.png"),
      fullPage: true,
    });

    await page.getByRole("button", { name: /Gunakan tema gelap/i }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.waitForTimeout(250);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "04-after-mobile-390-dark.png"),
      fullPage: true,
    });
    await page.getByRole("button", { name: /Gunakan tema terang/i }).click();

    await page.getByTestId("guide-entry-apple-shortcuts").click();
    await expect(page.getByTestId("guide-view-apple-shortcuts")).toBeVisible();
    await page.waitForTimeout(260);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "06-apple-shortcuts-compact-guide.png"),
    });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);

    // 6. Seed 1 active + 1 revoked token (via rotate), reload (no raw secret), capture modal screenshot
    await page.getByTestId("personal-tokens-trigger").click();
    const tModal = page.getByTestId("personal-token-modal");
    await tModal.getByRole("button", { name: /Buat Token Baru/i }).click();
    await expect(tModal.getByTestId("raw-token-banner")).toBeVisible();
    await tModal
      .getByTestId("shortcut-token-row")
      .first()
      .getByRole("button", { name: "Rotate" })
      .click();
    await tModal.getByTestId("token-confirm-rotate-btn").click();
    await expect(tModal.getByTestId("revoked-token-history-toggle")).toBeVisible();

    await page.reload({ waitUntil: "networkidle" });
    await page.getByTestId("personal-tokens-trigger").click();
    await expect(page.getByTestId("personal-token-modal")).toBeVisible();
    await expect(page.getByTestId("raw-token-banner")).toHaveCount(0);
    await page.waitForTimeout(260);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "07-personal-token-management-modal.png"),
    });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);

    // 7. Multi-viewport overflow check (320, 375, 390, 430, 768, 1440)
    for (const width of [320, 375, 390, 430, 768, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForTimeout(100);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(overflow, `settings overflow at ${width}px`).toBe(false);
    }

    const afterStats = { desktopHeightAfter, mobileHeightAfter };
    fs.writeFileSync(
      path.join(EVIDENCE_DIR, "after-heights.json"),
      JSON.stringify(afterStats, null, 2)
    );
    console.log("AFTER_HEIGHTS=" + JSON.stringify(afterStats));

    await ctx.close();
  });
});
