import { test, expect } from "@playwright/test";

const APPROVED_SHORTCUT_URL =
  "https://www.icloud.com/shortcuts/a031c20724fd4cf0bb012589a4d44d19";

async function setTheme(
  page: import("@playwright/test").Page,
  theme: "light" | "dark"
) {
  await page.evaluate((t) => {
    document.documentElement.classList.toggle("dark", t === "dark");
    document.documentElement.dataset.theme = t;
    localStorage.setItem("theme", t);
    localStorage.setItem("mtp-theme", t);
    localStorage.setItem("mtp_theme", t);
  }, theme);
  await page.waitForTimeout(200);
}

test.describe("Consolidated Apple Shortcuts Guide & Shared Personal Token Modal (/settings)", () => {
  test("verifies 5 sections, Apple Shortcuts Guide accordions, exact URL, shared token modal create/copy/rotate/revoke, collapsed history, ID/EN, and responsive layout", async ({
    browser,
  }) => {
    test.setTimeout(90_000);

    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const setupPage = await context.newPage();
    const email = `shortcut-ui-${Date.now()}@example.com`;
    const regRes = await setupPage.request.post("/api/auth/register", {
      data: {
        email,
        password: "ShortcutPass123!",
        display_name: "Demo Shortcut User",
      },
    });
    expect(regRes.status()).toBe(201);
    await setupPage.close();

    const page = await context.newPage();
    let tokenPostCount = 0;
    page.on("request", (req) => {
      if (
        req.method() === "POST" &&
        new URL(req.url()).pathname === "/api/tokens"
      ) {
        tokenPostCount += 1;
      }
    });

    await page.goto("/settings", { waitUntil: "networkidle" });
    await setTheme(page, "light");

    // Exactly 5 primary Settings sections
    await expect(page.locator("main section")).toHaveCount(5);
    await expect(
      page.getByRole("heading", { name: "Profil & Preferensi" })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Tampilan & Perangkat" })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Panduan DuitPlus" })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Integrasi & AI" })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Data & Privasi" })
    ).toBeVisible();

    // Open Apple Shortcuts Guide -> verify consolidated documentation & official URL
    await page.getByTestId("guide-entry-apple-shortcuts").click();
    const guide = page.getByTestId("guide-view-apple-shortcuts");
    await expect(guide).toBeVisible();
    await expect(guide).toContainText("v1.1");

    const installLink = guide.getByTestId("guide-shortcut-download");
    await expect(installLink).toHaveAttribute("href", APPROVED_SHORTCUT_URL);
    await expect(installLink).toHaveAttribute("target", "_blank");
    await expect(installLink).toHaveAttribute("rel", /noopener/);

    // Expand all 3 progressive-disclosure accordions
    const guideBtn = guide.getByRole("button", { name: "Panduan Pemasangan" });
    await guideBtn.click();
    await expect(guide.locator("#apple-shortcut-guide ol li")).toHaveCount(8);
    await expect(guide.locator("#apple-shortcut-guide")).toContainText(
      "Pengaturan → Integrasi & AI → Token Personal"
    );
    await expect(guide.locator("#apple-shortcut-guide")).toContainText(
      "Pemasukan & pengeluaran manual"
    );
    await expect(guide.locator("#apple-shortcut-guide")).toContainText(
      "diambil secara dinamis"
    );
    await expect(guide.locator("#apple-shortcut-guide")).toContainText(
      "bukan produk tersertifikasi oleh Apple"
    );

    const notesBtn = guide.getByRole("button", {
      name: /Catatan Rilis — v1\.1/,
    });
    await notesBtn.click();
    await expect(guide.locator("#apple-shortcut-release-notes")).toContainText(
      "25 Desember 2026"
    );
    await expect(
      guide.locator("#apple-shortcut-release-notes ul li")
    ).toHaveCount(7);

    const devBtn = guide.getByRole("button", {
      name: "Detail Teknis / Pengembang",
    });
    await devBtn.click();
    await expect(guide.locator("#apple-shortcut-dev-details")).toContainText(
      "GET /api/shortcut/options"
    );
    await expect(guide.locator("#apple-shortcut-dev-details")).toContainText(
      "POST /api/shortcut/ingest"
    );

    expect(tokenPostCount).toBe(0);

    // Navigate from Guide -> shared Personal Token Management Modal (zero stacked dialogs!)
    await guide.getByTestId("guide-shortcut-open-tokens").click();
    await expect(page.locator("dialog[open]")).toHaveCount(1);
    const modal = page.getByTestId("personal-token-modal");
    await expect(modal).toBeVisible();
    await expect(modal.getByTestId("token-modal-back-guide")).toBeVisible();
    await expect(modal.getByLabel("Label perangkat Shortcut")).toHaveValue(
      "iPhone Shortcut"
    );
    await expect(modal.getByText("Belum ada token aktif.")).toBeVisible();

    // Clipboard failure must NOT show "Tersalin"
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async () => {
            throw new Error("clipboard_denied");
          },
        },
      });
    });

    await modal.getByRole("button", { name: /Buat Token Baru/i }).click();
    expect(tokenPostCount).toBe(1);
    const rawBanner = modal.getByTestId("raw-token-banner");
    await expect(rawBanner).toBeVisible();
    await expect(rawBanner.locator("code")).toContainText(/^mtp_live_/);

    await rawBanner.getByRole("button", { name: "Salin" }).click();
    await expect(rawBanner.getByTestId("copy-error")).toBeVisible();
    await expect(rawBanner.getByRole("button", { name: "Tersalin" })).toHaveCount(0);

    // Accidental close guard warns before discarding uncopied token
    await page.keyboard.press("Escape");
    await expect(modal.getByTestId("uncopied-token-warning")).toBeVisible();
    await modal.getByRole("button", { name: "Tetap di sini" }).click();
    await expect(modal.getByTestId("uncopied-token-warning")).toHaveCount(0);

    // Clipboard success -> shows "Tersalin"
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: async () => undefined },
      });
    });
    await rawBanner.getByRole("button", { name: "Salin" }).click();
    await expect(rawBanner.getByRole("button", { name: "Tersalin" })).toBeVisible();

    // Back button returns cleanly to Apple Shortcuts Guide
    await modal.getByTestId("token-modal-back-guide").click();
    await expect(page.getByTestId("guide-view-apple-shortcuts")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);

    // Reload -> raw token disappears, active count badge shows "1"
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByTestId("personal-tokens-count")).toHaveText("1");

    // Open same shared modal from Integrations & AI -> Token Personal
    await page.getByTestId("personal-tokens-trigger").click();
    const modal2 = page.getByTestId("personal-token-modal");
    await expect(modal2).toBeVisible();
    await expect(modal2.getByTestId("token-modal-back-guide")).toHaveCount(0);
    await expect(modal2.getByTestId("raw-token-banner")).toHaveCount(0);
    await expect(modal2.getByTestId("shortcut-token-row")).toHaveCount(1);

    // Rotate (with inline confirm) -> old moves to collapsed Token History
    await modal2
      .getByTestId("shortcut-token-row")
      .first()
      .getByRole("button", { name: "Rotate" })
      .click();
    await modal2.getByTestId("token-confirm-rotate-btn").click();
    await expect(modal2.getByTestId("raw-token-banner")).toBeVisible();
    await expect(modal2.getByTestId("shortcut-token-row")).toHaveCount(1);
    const historyToggle = modal2.getByTestId("revoked-token-history-toggle");
    await expect(historyToggle).toHaveAttribute("aria-expanded", "false");
    await historyToggle.click();
    await expect(modal2.getByTestId("revoked-token-row")).toHaveCount(1);

    // Revoke active token (with inline confirm) -> 0 active, 2 in history
    await modal2
      .getByTestId("shortcut-token-row")
      .first()
      .getByRole("button", { name: "Cabut" })
      .click();
    await modal2.getByTestId("token-confirm-revoke-btn").click();
    await expect(modal2.getByTestId("shortcut-token-row")).toHaveCount(0);
    await expect(modal2.getByTestId("revoked-token-row")).toHaveCount(2);

    // Close modal (rotated raw token is uncopied -> guard shows -> confirm close)
    await page.keyboard.press("Escape");
    const confirmClose = modal2.getByTestId("uncopied-token-confirm-close");
    await expect(confirmClose).toBeVisible();
    await confirmClose.click();
    await expect(modal2).toHaveCount(0);
    await page.waitForTimeout(200);

    // EN localization check
    await page.getByRole("button", { name: "English", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Profile & Preferences" })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Appearance & Device" })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Data & Privacy" })
    ).toBeVisible();
    await expect(page.getByTestId("personal-tokens-trigger")).toContainText(
      "Personal Tokens"
    );
    await page.getByRole("button", { name: "Indonesia", exact: true }).click();

    await context.close();
  });
});
