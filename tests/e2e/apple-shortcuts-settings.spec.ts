import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";

const EVIDENCE_DIR = process.env.SHORTCUT_EVIDENCE_DIR || "";
const APPROVED_SHORTCUT_URL =
  "https://www.icloud.com/shortcuts/a031c20724fd4cf0bb012589a4d44d19";

async function setTheme(page: import("@playwright/test").Page, theme: "light" | "dark") {
  await page.evaluate((t) => {
    document.documentElement.classList.toggle("dark", t === "dark");
    document.documentElement.dataset.theme = t;
    localStorage.setItem("theme", t);
    localStorage.setItem("mtp-theme", t);
    localStorage.setItem("mtp_theme", t);
  }, theme);
  await page.waitForTimeout(250);
}

test.describe("Official Apple Shortcuts integration panel (/settings)", () => {
  test("supports onboarding, exact iCloud URL, accurate clipboard feedback, rotate/revoke, guide/dev toggles, ID/EN localization, and responsive light/dark layout", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    if (EVIDENCE_DIR) {
      fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
    }

    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const setupPage = await context.newPage();
    const email = `shortcut-ui-${Date.now()}@example.com`;
    const regRes = await setupPage.request.post("/api/auth/register", {
      data: { email, password: "ShortcutPass123!", display_name: "Demo Shortcut User" },
    });
    expect(regRes.status()).toBe(201);
    await setupPage.close();

    const page = await context.newPage();
    let tokenPostCount = 0;
    page.on("request", (req) => {
      if (req.method() === "POST" && new URL(req.url()).pathname === "/api/tokens") {
        tokenPostCount += 1;
      }
    });

    await page.goto("/settings");
    await setTheme(page, "light");

    // Existing Settings sections remain intact
    await expect(page.getByRole("heading", { name: "Preferensi Regional" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Tema tampilan" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Profil" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Integrasi & AI" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Kelola Struk" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Jejak Audit (Hanya Baca)" })).toBeVisible();

    const panel = page
      .getByRole("region", { name: /Integrasi & AI|Integrations & AI/ })
      .getByTestId("apple-shortcuts-panel");
    await expect(panel).toBeVisible();
    await expect(panel).toContainText("v1.1");
    await expect(panel).toContainText("Pemasukan & pengeluaran manual");
    await expect(panel).toContainText("Transfer dinamis antar akun");
    await expect(panel).toContainText("Sinkronisasi akun otomatis");
    await expect(panel).toContainText("Sinkronisasi kategori otomatis");
    await expect(panel).toContainText("Pindai struk kamera");
    await expect(panel).toContainText("Unggah foto galeri");
    await expect(panel).toContainText("Integrasi Share Sheet");
    await expect(panel).toContainText("Masuk ke Tinjau Draf");
    await expect(panel).toContainText("diambil secara dinamis");

    // Zero automatic token generation on mount
    expect(tokenPostCount).toBe(0);
    await expect(panel.getByLabel("Label perangkat Shortcut")).toHaveValue("iPhone Shortcut");
    await expect(panel.getByText("Belum ada token aktif.")).toBeVisible();

    // Exact static iCloud URL with zero credentials/query params
    const installLink = panel.getByTestId("install-shortcut-link");
    await expect(installLink).toHaveAttribute("href", APPROVED_SHORTCUT_URL);
    await expect(installLink).toHaveAttribute("target", "_blank");
    await expect(installLink).toHaveAttribute("rel", /noopener/);

    // Simulate clipboard failure first -> must NOT display "Tersalin"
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

    await panel.getByRole("button", { name: /Buat Token Baru/i }).click();
    expect(tokenPostCount).toBe(1);
    const rawBanner = panel.getByTestId("raw-token-banner");
    await expect(rawBanner).toBeVisible();
    await expect(rawBanner.locator("code")).toContainText(/^mtp_live_/);

    await rawBanner.getByRole("button", { name: "Salin" }).click();
    await expect(rawBanner.getByTestId("copy-error")).toBeVisible();
    await expect(rawBanner.getByRole("button", { name: "Tersalin" })).toHaveCount(0);

    // Now simulate real clipboard success -> must display "Tersalin"
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async () => undefined,
        },
      });
    });
    await rawBanner.getByRole("button", { name: "Salin" }).click();
    await expect(rawBanner.getByRole("button", { name: "Tersalin" })).toBeVisible();

    // Reload -> raw token MUST disappear, masked prefix + Aktif remain
    await page.reload();
    await expect(panel.getByTestId("raw-token-banner")).toHaveCount(0);
    await expect(panel.getByTestId("shortcut-token-row").first()).toContainText("iPhone Shortcut");
    await expect(panel.getByTestId("shortcut-token-row").first()).toContainText("Aktif");

    // Installation guide expand/collapse
    const guideBtn = panel.getByRole("button", { name: "Panduan Pemasangan" });
    await expect(guideBtn).toHaveAttribute("aria-expanded", "false");
    await guideBtn.click();
    await expect(guideBtn).toHaveAttribute("aria-expanded", "true");
    await expect(panel.locator("#apple-shortcut-guide ol li")).toHaveCount(8);
    await expect(panel.locator("#apple-shortcut-guide")).toContainText("Pengaturan → Integrasi & AI → Apple Shortcuts");
    await expect(panel.locator("#apple-shortcut-guide")).toContainText("tanpa awalan Bearer");
    await expect(panel.locator("#apple-shortcut-guide")).toContainText("Tinjau Draf");
    await expect(panel.locator("#apple-shortcut-guide")).toContainText("perangkat Apple");

    // Release Notes expand/collapse
    const notesBtn = panel.getByRole("button", { name: /Catatan Rilis — v1\.1/ });
    await expect(notesBtn).toHaveAttribute("aria-expanded", "false");
    await notesBtn.click();
    await expect(notesBtn).toHaveAttribute("aria-expanded", "true");
    await expect(panel.locator("#apple-shortcut-release-notes")).toContainText("25 Desember 2026");
    await expect(panel.locator("#apple-shortcut-release-notes")).toContainText("Akun, Kategori & Transfer Dinamis");
    await expect(panel.locator("#apple-shortcut-release-notes ul li")).toHaveCount(7);

    // Screenshot 1: Desktop Light (ID, guide expanded, NO raw token visible!)
    await panel.scrollIntoViewIfNeeded();
    if (EVIDENCE_DIR) {
      await page.waitForTimeout(350);
      await page.screenshot({
        path: path.join(EVIDENCE_DIR, "01-settings-shortcuts-desktop-light.png"),
        animations: "disabled",
        fullPage: false,
      });
    }

    // Advanced / Developer Details expand/collapse
    const devBtn = panel.getByRole("button", { name: "Detail Teknis / Pengembang" });
    await expect(devBtn).toHaveAttribute("aria-expanded", "false");
    await devBtn.click();
    await expect(devBtn).toHaveAttribute("aria-expanded", "true");
    await expect(panel.locator("#apple-shortcut-dev-details")).toContainText(
      "GET /api/shortcut/options"
    );
    await expect(panel.locator("#apple-shortcut-dev-details")).toContainText(
      "POST /api/shortcut/ingest"
    );
    await devBtn.click();
    await expect(devBtn).toHaveAttribute("aria-expanded", "false");

    // English localization check + Screenshot 2: Desktop Dark EN
    await page.getByRole("button", { name: "English", exact: true }).click();
    await expect(panel.getByRole("link", { name: "Get Apple Shortcut" })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Installation guide" })).toBeVisible();
    await expect(panel.getByRole("button", { name: /Release Notes — v1\.1/ })).toBeVisible();
    await expect(panel.locator("#apple-shortcut-release-notes")).toContainText(
      "Dynamic Accounts, Categories & Transfers"
    );
    await expect(panel.locator("#apple-shortcut-release-notes")).toContainText(
      "December 25, 2026"
    );
    await expect(
      panel.getByRole("button", { name: "Advanced / Developer Details" })
    ).toBeVisible();
    await expect(panel.getByText("Step 1 — Generate personal token")).toBeVisible();
    await expect(panel.getByText("Step 2 — Install Apple Shortcut")).toBeVisible();

    await setTheme(page, "dark");
    await panel.scrollIntoViewIfNeeded();
    if (EVIDENCE_DIR) {
      await page.waitForTimeout(350);
      await page.screenshot({
        path: path.join(EVIDENCE_DIR, "02-settings-shortcuts-desktop-dark.png"),
        animations: "disabled",
        fullPage: false,
      });
    }

    // Switch back to ID + Light for mobile checks
    await page.getByRole("button", { name: "Indonesia", exact: true }).click();
    await setTheme(page, "light");
    await guideBtn.click();
    await expect(guideBtn).toHaveAttribute("aria-expanded", "false");

    // Responsive overflow check across 320, 375, 390, 768, 1024, 1440
    for (const width of [320, 375, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForTimeout(150);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(overflow, `horizontal overflow at ${width}px`).toBe(false);
    }

    // Mobile 390 Light (collapsed guide)
    await page.setViewportSize({ width: 390, height: 844 });
    await panel.scrollIntoViewIfNeeded();
    if (EVIDENCE_DIR) {
      await page.waitForTimeout(350);
      await page.screenshot({
        path: path.join(EVIDENCE_DIR, "03-settings-shortcuts-mobile-390-light.png"),
        animations: "disabled",
        fullPage: false,
      });
    }

    // Mobile 390 Dark (expanded guide)
    await setTheme(page, "dark");
    await guideBtn.click();
    await panel.scrollIntoViewIfNeeded();
    if (EVIDENCE_DIR) {
      await page.waitForTimeout(350);
      await page.screenshot({
        path: path.join(EVIDENCE_DIR, "04-settings-shortcuts-mobile-390-dark.png"),
        animations: "disabled",
        fullPage: false,
      });
    }

    // Rotate & Revoke preserve label and state (run AFTER screenshots so no raw token is captured)
    const firstRow = panel.getByTestId("shortcut-token-row").first();
    await firstRow.getByRole("button", { name: "Rotate" }).click();
    await expect(panel.getByTestId("raw-token-banner")).toBeVisible();
    await expect(panel.getByTestId("shortcut-token-row")).toHaveCount(2);
    const activeRow = panel.getByTestId("shortcut-token-row").filter({ hasText: "Aktif" }).first();
    await expect(activeRow).toContainText("iPhone Shortcut");
    await activeRow.getByRole("button", { name: "Cabut" }).click();
    await expect(
      panel.getByTestId("shortcut-token-row").filter({ hasText: "Aktif" })
    ).toHaveCount(0);

    await page.close();
    await context.close();
  });
});
