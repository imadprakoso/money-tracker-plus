import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { setLocalE2eEntitlement } from "./helpers/entitlements";

const EVIDENCE_DIR =
  "/Users/imadprakoso/.gemini/antigravity/brain/6904e7aa-c695-4d11-8631-bc9830bfa008/phase5-4-evidence";

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

test.describe("Phase 5.4 — AI Receipt Quick Capture & Feature Entitlements", () => {
  test("verifies default-deny locked UI, zero subscription labels, authorized receipt capture workflow, draft balance integrity, revocation, ID/EN, dark mode, and captures 7 screenshots", async ({
    browser,
  }) => {
    test.setTimeout(150_000);
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

    const ctxUnauth = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const pageLocked = await ctxUnauth.newPage();
    const lockedConsoleErrors: string[] = [];
    const aiRequestsWhileLocked: string[] = [];
    pageLocked.on("console", (msg) => {
      if (msg.type() === "error") lockedConsoleErrors.push(msg.text());
    });
    pageLocked.on("request", (req) => {
      if (
        req.url().includes("/api/quick-capture/receipt") ||
        req.url().includes("/api/receipts/upload")
      ) {
        aiRequestsWhileLocked.push(req.url());
      }
    });

    // 1. Register freshly created (unentitled by default) QA user
    const unentitledEmail = `p54-locked-${Date.now()}@example.com`;
    const pw = `Phase54Pass!${Date.now()}`;
    expect(
      (
        await pageLocked.request.post("/api/auth/register", {
          data: { email: unentitledEmail, password: pw, display_name: "P54 Locked" },
        })
      ).status()
    ).toBe(201);
    await pageLocked.request.post("/api/accounts", {
      data: { name: "BCA Locked", type: "bank", currency: "IDR", opening_balance_minor: 500_000 },
    });

    // Locked Quick Capture menu
    await pageLocked.goto("/quick-capture", { waitUntil: "networkidle" });
    await expect(pageLocked.getByTestId("quick-capture-option-receipt")).toBeVisible();
    await expect(pageLocked.getByTestId("quick-capture-receipt-lock")).toBeVisible();
    await expect(pageLocked.getByText(/\b(Pro|Free|Upgrade|Pricing|Subscribe)\b/i)).toHaveCount(0);
    await expect(pageLocked.getByTestId("quick-capture-option-receipt")).toHaveAttribute(
      "aria-disabled",
      "true"
    );
    await pageLocked.getByTestId("quick-capture-option-receipt").click({ force: true });
    await expect(
      pageLocked.getByTestId("quick-capture-receipt-locked-notice")
    ).toContainText("Fitur ini belum tersedia untuk akun Anda.");
    await pageLocked.screenshot({
      path: path.join(EVIDENCE_DIR, "02-quick-capture-ai-locked.png"),
    });

    // Direct URL bypass blocked cleanly
    await pageLocked.goto("/quick-capture?type=receipt", { waitUntil: "networkidle" });
    await expect(pageLocked.getByTestId("quick-capture-receipt-locked-view")).toBeVisible();
    await expect(pageLocked.getByTestId("qc-receipt-source")).toHaveCount(0);

    // /add?tab=receipt locked, /settings AI Assist locked, Manage Receipts & Change Password accessible
    await pageLocked.goto("/add?tab=receipt", { waitUntil: "networkidle" });
    await expect(pageLocked.getByTestId("add-receipt-locked")).toBeVisible();
    await pageLocked.goto("/settings", { waitUntil: "networkidle" });
    await expect(pageLocked.getByTestId("ai-settings-locked")).toBeVisible();
    await expect(pageLocked.getByTestId("manage-receipts-trigger")).toBeVisible();
    await expect(pageLocked.getByTestId("change-password-trigger")).toBeVisible();

    // EN localization check for locked Quick Capture message
    await pageLocked.evaluate(() => window.localStorage.setItem("mtp-language", "en"));
    await pageLocked.goto("/quick-capture", { waitUntil: "networkidle" });
    await expect(pageLocked.getByTestId("quick-capture-option-receipt")).toContainText(
      "Scan Receipt"
    );
    await expect(pageLocked.getByTestId("quick-capture-option-receipt")).toHaveAttribute(
      "aria-disabled",
      "true"
    );
    await pageLocked.getByTestId("quick-capture-option-receipt").click({ force: true });
    await expect(
      pageLocked.getByTestId("quick-capture-receipt-locked-notice")
    ).toContainText("This feature is not available for your account yet.");

    expect(aiRequestsWhileLocked).toEqual([]);
    expect(lockedConsoleErrors).toEqual([]);
    await ctxUnauth.close();

    // 2. Authorized QA user flow
    const ctxAuth = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctxAuth.newPage();
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    const entitledEmail = `p54-auth-${Date.now()}@example.com`;
    expect(
      (
        await page.request.post("/api/auth/register", {
          data: { email: entitledEmail, password: pw, display_name: "P54 Enabled" },
        })
      ).status()
    ).toBe(201);
    setLocalE2eEntitlement(entitledEmail, "ai_receipt_scan", true);

    const briRes = await page.request.post("/api/accounts", {
      data: { name: "BRI QA", type: "bank", currency: "IDR", opening_balance_minor: 800_000 },
    });
    const bri = (await briRes.json()).account as { id: string };
    await page.request.post("/api/accounts", {
      data: { name: "Tokopedia Card", type: "credit_card", currency: "IDR", opening_balance_minor: 0 },
    });

    const balanceBefore = ((await (await page.request.get("/api/dashboard")).json()) as {
      summary: { total_active_balance_minor: number };
    }).summary.total_active_balance_minor;

    // 01: Quick Capture menu with AI enabled (no lock icon)
    await page.goto("/quick-capture", { waitUntil: "networkidle" });
    await expect(page.getByTestId("quick-capture-option-receipt")).toBeVisible();
    await expect(page.getByTestId("quick-capture-receipt-lock")).toHaveCount(0);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "01-quick-capture-ai-enabled.png"),
    });

    // 03: Receipt source selection (camera & gallery)
    await page.getByTestId("quick-capture-option-receipt").click();
    await page.waitForURL("**/quick-capture?type=receipt");
    await expect(page.getByTestId("qc-receipt-source")).toBeVisible();
    await expect(page.getByTestId("qc-receipt-camera-btn")).toBeVisible();
    await expect(page.getByTestId("qc-receipt-gallery-btn")).toBeVisible();
    await expect(page.getByTestId("qc-receipt-camera-input")).toHaveAttribute(
      "capture",
      "environment"
    );
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "03-receipt-source-selection.png"),
    });

    // 04: Image preview after selecting synthetic PNG from gallery
    await page.getByTestId("qc-receipt-gallery-input").setInputFiles({
      name: "kopi-tuku-40000.png",
      mimeType: "image/png",
      buffer: TINY_PNG,
    });
    await expect(page.getByTestId("qc-receipt-preview")).toBeVisible();
    await expect(page.getByTestId("qc-receipt-submit")).toBeDisabled();
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "04-receipt-image-preview.png"),
    });

    // 05: Explicit account selection (BRI QA) + optional note
    await page.selectOption('[data-testid="qc-receipt-account"]', bri.id);
    await page.fill("#qc-receipt-note", "Kopi pagi");
    await expect(page.getByTestId("qc-receipt-submit")).toBeEnabled();
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "05-receipt-account-selection.png"),
    });

    // 06: Capture restrained scanning state briefly before forwarding to real handler
    await page.route("**/api/quick-capture/receipt", async (route) => {
      await new Promise((r) => setTimeout(r, 700));
      await route.continue();
    });
    await page.getByTestId("qc-receipt-submit").click();
    await expect(page.getByTestId("qc-receipt-scanning")).toBeVisible();
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "06-receipt-scanning.png"),
    });

    // 07: Draft confirmation (explicit BRI QA preserved, balances unchanged)
    await expect(page.getByTestId("qc-receipt-success")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("qc-receipt-success")).toContainText("Draf berhasil dibuat.");
    await expect(page.getByTestId("qc-receipt-success")).toContainText("Saldo belum berubah.");
    await expect(page.getByTestId("qc-receipt-success")).toContainText("BRI QA");
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "07-receipt-draft-success.png"),
    });
    await page.unroute("**/api/quick-capture/receipt");

    const balanceAfter = ((await (await page.request.get("/api/dashboard")).json()) as {
      summary: { total_active_balance_minor: number };
    }).summary.total_active_balance_minor;
    expect(balanceAfter).toBe(balanceBefore);

    // Review Drafts navigation
    await page.getByRole("link", { name: "Tinjau Draf" }).click();
    await page.waitForURL("**/transactions?view=drafts");
    await expect(page.getByText(/Kopi pagi|Toko Kopi Tuku/i).first()).toBeVisible();

    // Check dark mode overflow on receipt source page
    await page.goto("/quick-capture?type=receipt", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /Gunakan tema gelap/i }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(overflow).toBe(false);

    // Mid-workflow revocation transitions UI to locked cleanly
    await page.getByTestId("qc-receipt-gallery-input").setInputFiles({
      name: "revoked-scan.png",
      mimeType: "image/png",
      buffer: TINY_PNG,
    });
    await page.selectOption('[data-testid="qc-receipt-account"]', bri.id);
    setLocalE2eEntitlement(entitledEmail, "ai_receipt_scan", false);
    await page.getByTestId("qc-receipt-submit").click();
    await expect(page.getByTestId("quick-capture-receipt-locked-view")).toBeVisible();

    // Ensure no receipt images or secrets stored in localStorage / Cache Storage
    const cacheAudit = await page.evaluate(async () => {
      const keys = await caches.keys();
      const entries: string[] = [];
      for (const k of keys) {
        const c = await caches.open(k);
        for (const r of await c.keys()) entries.push(new URL(r.url).pathname);
      }
      return entries;
    });
    expect(cacheAudit.filter((p) => p.includes("/receipts") || p.includes("/api/"))).toEqual([]);

    expect(consoleErrors.filter((e) => !e.includes("403"))).toEqual([]);
    await ctxAuth.close();
  });
});
