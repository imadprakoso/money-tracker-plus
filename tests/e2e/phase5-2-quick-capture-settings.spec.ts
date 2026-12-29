import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { setLocalE2eEntitlement } from "./helpers/entitlements";

const EVIDENCE_DIR =
  "/Users/imadprakoso/.gemini/antigravity/brain/6904e7aa-c695-4d11-8631-bc9830bfa008/phase5-2-evidence";

test.describe("Phase 5.2 — Quick Capture Experience & Settings Simplification", () => {
  test("verifies protected /quick-capture flows, safe login return, draft balance integrity, idempotent retry, Manage Receipts modal, collapsible Audit Log, responsive viewports, and captures 10 screenshots", async ({
    browser,
  }) => {
    test.setTimeout(150_000);
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    // Setup fresh synthetic user with 2 IDR accounts & 2 receipts (1 protected posted, 1 deletable unlinked)
    const email = `p52-${Date.now()}@example.com`;
    const pw = `Phase52Pass!${Date.now()}`;
    expect(
      (
        await page.request.post("/api/auth/register", {
          data: { email, password: pw, display_name: "P52 QA" },
        })
      ).status()
    ).toBe(201);
    setLocalE2eEntitlement(email, "ai_receipt_scan", true);

    const bcaRes = await page.request.post("/api/accounts", {
      data: { name: "BCA Utama", type: "bank", currency: "IDR", opening_balance_minor: 1_500_000 },
    });
    const bca = (await bcaRes.json()).account as { id: string };
    const briRes = await page.request.post("/api/accounts", {
      data: { name: "BRI Tabungan", type: "bank", currency: "IDR", opening_balance_minor: 500_000 },
    });
    const bri = (await briRes.json()).account as { id: string };

    // Upload 2 tiny PNG receipts (1 linked to a posted transaction => protected, 1 unlinked => deletable)
    const tinyPng = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64"
    );
    const up1 = await page.request.post("/api/receipts/upload", {
      multipart: {
        file: {
          name: "struk-belanja-indomaret-bulanan-desember-2026-yang-dilindungi-transaksi-posted.png",
          mimeType: "image/png",
          buffer: tinyPng,
        },
        retention_policy: "keep",
        create_draft: "false",
      },
    });
    expect(up1.status()).toBe(201);
    const recProtectedId = (await up1.json()).receipt.id as string;

    const up2 = await page.request.post("/api/receipts/upload", {
      multipart: {
        file: {
          name: "struk-sementara-bisa-dihapus.png",
          mimeType: "image/png",
          buffer: tinyPng,
        },
        retention_policy: "keep",
        create_draft: "false",
      },
    });
    expect(up2.status()).toBe(201);

    // Link receipt 1 to a posted expense (creates audit log entries & triggers receipt protection)
    const postedTx = await page.request.post("/api/transactions", {
      data: {
        type: "expense",
        status: "posted",
        account_id: bca.id,
        amount_minor: 50_000,
        currency: "IDR",
        local_date: "2026-12-29",
        description: "Belanja Posted",
        receipt_id: recProtectedId,
      },
    });
    expect(postedTx.status()).toBe(201);

    const balanceBefore = ((await (await page.request.get("/api/dashboard")).json()) as {
      summary: { total_active_balance_minor: number };
    }).summary.total_active_balance_minor;

    // 1. Logout -> verify /quick-capture?type=expense redirects to /login?next=... and login returns directly
    await page.request.post("/api/auth/logout");
    await page.goto("/quick-capture?type=expense");
    await page.waitForURL("**/login?next=%2Fquick-capture%3Ftype%3Dexpense");
    await page.fill("#login-email", email);
    await page.fill("#login-password", pw);
    await page.getByRole("button", { name: "Masuk ke DuitPlus" }).click();
    await page.waitForURL("**/quick-capture?type=expense");
    await expect(page.locator("#qc-amount")).toBeVisible();

    // 2. Menu + invalid type fallback
    await page.goto("/quick-capture?type=unsupported");
    await expect(page.getByTestId("quick-capture-option-expense")).toBeVisible();
    await expect(page.getByTestId("quick-capture-option-income")).toBeVisible();
    await expect(page.getByTestId("quick-capture-option-transfer")).toBeVisible();
    await expect(page.getByTestId("quick-capture-option-receipt")).toBeVisible();
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "01-quick-capture-menu-light.png"),
    });

    // 3. Expense form + idempotent retry after simulated network abort (preserves form values)
    await page.getByTestId("quick-capture-option-expense").click();
    await page.waitForURL("**/quick-capture?type=expense");
    await page.fill("#qc-amount", "45000");
    await page.selectOption("#qc-account", bca.id);
    const catSelect = page.locator("#qc-category");
    const firstCatVal = await catSelect.locator("option").nth(1).getAttribute("value");
    await catSelect.selectOption(firstCatVal!);
    await page.fill("#qc-description", "Kopi pagi");
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "02-quick-capture-expense-light.png"),
    });

    const seenKeys: string[] = [];
    await page.route("**/api/quick-capture", async (route) => {
      const body = JSON.parse(route.request().postData() ?? "{}") as {
        idempotency_key?: string;
      };
      if (body.idempotency_key) seenKeys.push(body.idempotency_key);
      if (seenKeys.length === 1) {
        await route.abort("failed");
        return;
      }
      await route.continue();
    });
    await page.getByRole("button", { name: "Simpan Draf" }).click();
    await expect(page.getByText(/Koneksi gagal/i)).toBeVisible();
    await expect(page.locator("#qc-amount")).toHaveValue("45000");
    await expect(page.locator("#qc-description")).toHaveValue("Kopi pagi");
    await page.getByRole("button", { name: "Simpan Draf" }).click();
    await expect(page.getByTestId("quick-capture-success")).toBeVisible();
    expect(seenKeys.length).toBe(2);
    expect(seenKeys[0]).toBe(seenKeys[1]);
    await page.unroute("**/api/quick-capture");
    await expect(page.getByTestId("quick-capture-success")).toContainText("Draf berhasil disimpan.");
    await expect(page.getByTestId("quick-capture-success")).toContainText("Saldo belum berubah.");
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "05-quick-capture-success.png"),
    });

    // 4. Capture Again -> switch to Income (Dark mode)
    await page.getByRole("button", { name: "Catat Lagi" }).click();
    await expect(page.locator("#qc-amount")).toHaveValue("");
    await page.getByRole("button", { name: /Gunakan tema gelap/i }).click();
    await page.goto("/quick-capture?type=income");
    await page.fill("#qc-amount", "250000");
    await page.selectOption("#qc-account", bri.id);
    const incCatVal = await page.locator("#qc-category option").nth(1).getAttribute("value");
    await page.locator("#qc-category").selectOption(incCatVal!);
    await page.fill("#qc-description", "Bonus proyek");
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "03-quick-capture-income-dark.png"),
    });
    await page.getByRole("button", { name: "Simpan Draf" }).click();
    await expect(page.getByTestId("quick-capture-success")).toBeVisible();

    // 5. Transfer (Light mode) — verifies source excluded from destination
    await page.getByRole("button", { name: /Gunakan tema terang/i }).click();
    await page.goto("/quick-capture?type=transfer");
    await page.fill("#qc-amount", "100000");
    await page.selectOption("#qc-account", bca.id);
    const destOptions = await page.locator("#qc-dest-account option").allTextContents();
    expect(destOptions).not.toContain("BCA Utama");
    expect(destOptions).toContain("BRI Tabungan");
    await page.selectOption("#qc-dest-account", bri.id);
    await page.fill("#qc-description", "Pindah dana");
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "04-quick-capture-transfer-light.png"),
    });
    await page.getByRole("button", { name: "Simpan Draf" }).click();
    await expect(page.getByTestId("quick-capture-success")).toBeVisible();

    // 6. Verify Review Drafts navigates to /transactions?view=drafts and balance is unchanged
    await page.getByRole("link", { name: "Tinjau Draf" }).click();
    await page.waitForURL("**/transactions?view=drafts");
    await expect(page.getByText("Kopi pagi")).toBeVisible();
    await expect(page.getByText("Bonus proyek")).toBeVisible();
    await expect(page.getByText("Pindah dana")).toBeVisible();

    const balanceAfter = ((await (await page.request.get("/api/dashboard")).json()) as {
      summary: { total_active_balance_minor: number };
    }).summary.total_active_balance_minor;
    expect(balanceAfter).toBe(balanceBefore);

    // 7. Settings simplification: compact Manage Receipts row + Audit Log collapsed by default
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/settings", { waitUntil: "networkidle" });
    await expect(page.getByTestId("manage-receipts-trigger")).toBeVisible();
    await expect(page.getByTestId("manage-receipts-count")).toHaveText("2");
    await expect(page.getByText("struk-sementara-bisa-dihapus.png")).toHaveCount(0);
    await expect(page.getByTestId("audit-log-toggle")).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId("audit-log-panel")).toHaveCount(0);

    await page.getByTestId("manage-receipts-trigger").scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "06-settings-compact-light.png"),
    });

    await page.getByRole("button", { name: /Gunakan tema gelap/i }).click();
    await page.waitForTimeout(200);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "07-settings-compact-dark.png"),
    });
    await page.getByRole("button", { name: /Gunakan tema terang/i }).click();

    // 8. Manage Receipts Modal (Desktop & Mobile): protected receipt disabled, deletable receipt removed while modal stays open
    await page.getByTestId("manage-receipts-trigger").click();
    const modal = page.getByTestId("manage-receipts-modal");
    await expect(modal).toBeVisible();
    await expect(modal).toContainText("Dilindungi (transaksi posted)");
    await expect(
      modal.getByRole("button", { name: /Struk dilindungi/i })
    ).toBeDisabled();
    await page.waitForTimeout(350);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "08-manage-receipts-modal-desktop.png"),
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "09-manage-receipts-modal-mobile.png"),
    });

    // Delete unlinked receipt inside modal (modal stays open & count updates to 1)
    await modal.getByRole("button", { name: /Hapus struk struk-sementara-bisa-dihapus\.png/i }).click();
    await modal.getByRole("button", { name: "Hapus", exact: true }).click();
    await expect(modal).toContainText("Struk dihapus dengan aman.");
    await expect(modal).toBeVisible();
    await expect(page.getByTestId("manage-receipts-count")).toHaveText("1");

    // Escape closes modal and restores focus to trigger
    await page.keyboard.press("Escape");
    await expect(modal).toHaveCount(0);
    await expect(page.getByTestId("manage-receipts-trigger")).toBeFocused();

    // 9. Audit Log expand/collapse & reload resets to collapsed
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByTestId("audit-log-toggle").click();
    await expect(page.getByTestId("audit-log-toggle")).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByTestId("audit-log-panel")).toBeVisible();
    await page.waitForTimeout(250);
    await page.getByTestId("audit-log-panel").scrollIntoViewIfNeeded();
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "10-audit-log-expanded.png"),
    });
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByTestId("audit-log-toggle")).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId("audit-log-panel")).toHaveCount(0);

    // 10. Overflow sweep on /quick-capture & /settings across 320..1920px
    for (const route of ["/quick-capture", "/quick-capture?type=expense", "/settings"]) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      for (const width of [320, 375, 390, 430, 768, 1440, 1920]) {
        await page.setViewportSize({ width, height: 844 });
        await page.waitForTimeout(80);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 1
        );
        expect(overflow, `${route} overflow at ${width}px`).toBe(false);
      }
    }

    // 11. Cache Storage audit: zero /api/quick-capture or private data cached
    const forbiddenCaches = await page.evaluate(async () => {
      const bad: string[] = [];
      for (const k of await caches.keys()) {
        const c = await caches.open(k);
        for (const r of await c.keys()) {
          const p = new URL(r.url).pathname;
          if (p.startsWith("/api/") || p.startsWith("/quick-capture") || p.startsWith("/login")) {
            bad.push(p);
          }
        }
      }
      return bad;
    });
    expect(forbiddenCaches).toEqual([]);

    // Exclude only the intentional console error emitted by route.abort("failed") during retry test
    expect(consoleErrors.filter((e) => !e.includes("net::ERR_FAILED"))).toEqual([]);
    await context.close();
  });
});
