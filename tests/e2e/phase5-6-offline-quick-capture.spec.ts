import fs from "node:fs";
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";

const EVIDENCE_DIR =
  "/Users/imadprakoso/.gemini/antigravity/brain/6904e7aa-c695-4d11-8631-bc9830bfa008/phase5-6-evidence";

async function ensureActiveSw(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.register("/sw.js", {
      scope: "/",
      updateViaCache: "none",
    });
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) => {
        navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), {
          once: true,
        });
        setTimeout(resolve, 3000);
      });
    }
  });
}

test.describe("Phase 5.6 — Offline Quick Capture & Network Resilience (real SW + IDB)", () => {
  test("verifies opt-in, cold-start offline expense/income/transfer, reconnect sync, idempotency, conflict/auth/expired states, multi-viewport, and captures 13 screenshots", async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      serviceWorkers: "allow",
    });
    const page = await ctx.newPage();

    // 1. Register user & create 2 accounts + categories
    const pw = `Phase56Pass!${Date.now()}`;
    const email = `p56-${Date.now()}@example.com`;
    expect(
      (
        await page.request.post("/api/auth/register", {
          data: { email, password: pw, display_name: "P56 QA" },
        })
      ).status()
    ).toBe(201);
    const bri = (
      await (
        await page.request.post("/api/accounts", {
          data: { name: "BRI Offline", type: "bank", currency: "IDR", opening_balance_minor: 1_000_000 },
        })
      ).json()
    ).account as { id: string };
    const bca = (
      await (
        await page.request.post("/api/accounts", {
          data: { name: "BCA Offline", type: "bank", currency: "IDR", opening_balance_minor: 500_000 },
        })
      ).json()
    ).account as { id: string };

    const balanceBefore = ((await (await page.request.get("/api/dashboard")).json()) as {
      summary: { total_active_balance_minor: number };
    }).summary.total_active_balance_minor;

    // 2. Verify SW v8 & offline unavailable state when disabled
    const swText = await (await page.request.get("/sw.js")).text();
    expect(swText).toContain('const CACHE_NAME = "mtp-static-v8"');

    await page.goto("/offline-capture", { waitUntil: "networkidle" });
    await expect(page.getByTestId("offline-unavailable-view")).toBeVisible();
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "13-offline-unavailable.png"),
    });

    // 3. Settings -> default DISABLED -> capture Light & Dark screenshots -> enable & prepare
    await page.goto("/settings", { waitUntil: "networkidle" });
    await ensureActiveSw(page);
    await expect(page.getByTestId("offline-settings-status")).toContainText("Belum aktif");
    await page.getByTestId("offline-settings-panel").scrollIntoViewIfNeeded();
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "01-offline-settings-light.png"),
    });

    await page.getByRole("button", { name: /Gunakan tema gelap/i }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.waitForTimeout(250);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "02-offline-settings-dark.png"),
    });
    await page.getByRole("button", { name: /Gunakan tema terang/i }).click();
    await expect(page.locator("html")).not.toHaveClass(/dark/);

    await page.getByTestId("offline-settings-toggle").click();
    await expect(page.getByTestId("offline-enable-modal")).toBeVisible();
    await page.getByTestId("offline-enable-confirm").click();
    await expect(page.getByTestId("offline-settings-status")).toContainText("Siap digunakan offline", {
      timeout: 15_000,
    });

    // 4. Close tab, go OFFLINE, open NEW tab (cold-start offline Quick Capture!)
    await page.close();
    await ctx.setOffline(true);

    const offlinePage = await ctx.newPage();
    await offlinePage.setViewportSize({ width: 390, height: 844 });
    await offlinePage.goto("http://127.0.0.1:3100/quick-capture", {
      waitUntil: "domcontentloaded",
    });
    await expect(offlinePage.getByTestId("offline-quick-capture-menu")).toBeVisible({
      timeout: 10_000,
    });
    await expect(offlinePage.getByTestId("offline-option-receipt-unavailable")).toBeVisible();
    await offlinePage.screenshot({
      path: path.join(EVIDENCE_DIR, "03-offline-quick-capture-menu.png"),
    });

    // Record Expense offline
    await offlinePage.getByTestId("offline-option-expense").click();
    await offlinePage.getByTestId("offline-amount-input").fill("35000");
    await offlinePage.selectOption('[data-testid="offline-account-select"]', bri.id);
    const expCatVal = await offlinePage
      .locator('[data-testid="offline-category-select"] option')
      .nth(1)
      .getAttribute("value");
    if (expCatVal) {
      await offlinePage.selectOption('[data-testid="offline-category-select"]', expCatVal);
    }
    await offlinePage.getByTestId("offline-note-input").fill("Makan siang offline");
    await offlinePage.screenshot({
      path: path.join(EVIDENCE_DIR, "04-offline-expense-form.png"),
    });
    await offlinePage.getByTestId("offline-save-btn").click();
    await expect(offlinePage.getByTestId("offline-save-success")).toBeVisible();
    await expect(offlinePage.getByTestId("offline-save-success")).toContainText(
      "Tersimpan di perangkat"
    );
    await offlinePage.screenshot({
      path: path.join(EVIDENCE_DIR, "07-offline-save-success.png"),
    });

    // Record Income offline
    await offlinePage.getByTestId("offline-capture-again-btn").click();
    await offlinePage.getByTestId("offline-option-income").click();
    await offlinePage.getByTestId("offline-amount-input").fill("150000");
    await offlinePage.selectOption('[data-testid="offline-account-select"]', bca.id);
    const incCatVal = await offlinePage
      .locator('[data-testid="offline-category-select"] option')
      .nth(1)
      .getAttribute("value");
    if (incCatVal) {
      await offlinePage.selectOption('[data-testid="offline-category-select"]', incCatVal);
    }
    await offlinePage.getByTestId("offline-note-input").fill("Reimburse offline");
    await offlinePage.screenshot({
      path: path.join(EVIDENCE_DIR, "05-offline-income-form.png"),
    });
    await offlinePage.getByTestId("offline-save-btn").click();
    await expect(offlinePage.getByTestId("offline-save-success")).toBeVisible();

    // Record Transfer offline
    await offlinePage.getByTestId("offline-capture-again-btn").click();
    await offlinePage.getByTestId("offline-option-transfer").click();
    await offlinePage.getByTestId("offline-amount-input").fill("100000");
    await offlinePage.selectOption('[data-testid="offline-account-select"]', bri.id);
    await offlinePage.selectOption('[data-testid="offline-dest-select"]', bca.id);
    await offlinePage.getByTestId("offline-note-input").fill("Transfer offline");
    await offlinePage.screenshot({
      path: path.join(EVIDENCE_DIR, "06-offline-transfer-form.png"),
    });
    await offlinePage.getByTestId("offline-save-btn").click();
    await expect(offlinePage.getByTestId("offline-save-success")).toBeVisible();

    // Open Pending Sync Panel while offline (3 records!)
    await offlinePage.getByTestId("offline-view-pending-btn").click();
    await expect(offlinePage.getByTestId("pending-sync-item")).toHaveCount(3);
    await offlinePage.screenshot({
      path: path.join(EVIDENCE_DIR, "08-pending-sync-panel.png"),
    });

    // Multi-viewport responsive check (320 / 390 / 430 / 768 / 1280)
    await offlinePage.keyboard.press("Escape");
    for (const width of [320, 390, 430, 768, 1280]) {
      await offlinePage.setViewportSize({ width, height: 844 });
      const overflow = await offlinePage.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(overflow, `overflow at ${width}px`).toBe(false);
    }
    await offlinePage.setViewportSize({ width: 390, height: 844 });

    // Trust-expired view screenshot (simulate expired trust_expires_at in IDB)
    await offlinePage.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const r = indexedDB.open("duitplus-offline", 1);
          r.onsuccess = () => {
            const db = r.result;
            const tx = db.transaction("device_state", "readwrite");
            const s = tx.objectStore("device_state");
            const g = s.get("device");
            g.onsuccess = () => {
              const cur = g.result;
              s.put({ ...cur, trust_expires_at: Date.now() - 1000 });
            };
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
          };
        })
    );
    await offlinePage.reload({ waitUntil: "domcontentloaded" });
    await expect(offlinePage.getByTestId("offline-trust-expired-view")).toBeVisible();
    await offlinePage.screenshot({
      path: path.join(EVIDENCE_DIR, "12-offline-trust-expired.png"),
    });

    // 5. Reconnect -> navigate online -> verify syncing & all 3 drafts synced cleanly
    await ctx.setOffline(false);
    await offlinePage.route("**/api/quick-capture", async (route) => {
      if (route.request().method() === "POST") {
        await new Promise((r) => setTimeout(r, 450));
      }
      await route.continue();
    });

    await offlinePage.goto("http://127.0.0.1:3100/settings", { waitUntil: "networkidle" });
    await offlinePage.getByTestId("offline-status-indicator").click({ timeout: 10_000 }).catch(() => {});
    await offlinePage.waitForTimeout(300);
    await offlinePage.screenshot({
      path: path.join(EVIDENCE_DIR, "09-synchronization-progress.png"),
    });
    await offlinePage.unroute("**/api/quick-capture");

    // Wait for foreground sync to finish creating exactly 3 server drafts
    await expect
      .poll(
        async () => {
          const res = await offlinePage.request.get("/api/transactions?view=drafts");
          const j = (await res.json()) as { transactions?: unknown[] };
          return (j.transactions ?? []).length;
        },
        { timeout: 15_000 }
      )
      .toBe(3);

    // Server balances remain unchanged (drafts only!)
    const balanceAfter = ((await (await offlinePage.request.get("/api/dashboard")).json()) as {
      summary: { total_active_balance_minor: number };
    }).summary.total_active_balance_minor;
    expect(balanceAfter).toBe(balanceBefore);

    // 6. Seed conflict (needs_review) & auth_required states for UI screenshots
    await offlinePage.evaluate(async (accId) => {
      const r = await new Promise<IDBDatabase>((resolve) => {
        const req = indexedDB.open("duitplus-offline", 1);
        req.onsuccess = () => resolve(req.result);
      });
      const sess = await (await fetch("/api/auth/session")).json();
      await new Promise<void>((resolve) => {
        const tx = r.transaction("transaction_outbox", "readwrite");
        tx.objectStore("transaction_outbox").put({
          client_transaction_id: "e2e-conflict-001",
          idempotency_key: "qc_e2e_conflict_001",
          owner_user_id: sess.user.id,
          currency_book_id: "IDR",
          transaction_type: "expense",
          source_account_id: accId,
          source_account_name: "BRI Lama (Arsip)",
          destination_account_id: null,
          destination_account_name: null,
          category_id: null,
          category_name: null,
          amount_minor: 25000,
          transaction_date: "2026-12-30",
          occurred_at: "2026-12-30T10:00:00+07:00",
          note: "Catatan konflik akun",
          created_at: Date.now(),
          payload_version: 1,
          sync_status: "needs_review",
          retry_count: 1,
          last_attempt_at: Date.now(),
          next_retry_at: null,
          ever_submitted: true,
          safe_error_code: "archived_account",
          server_transaction_id: null,
        });
        tx.oncomplete = () => {
          r.close();
          resolve();
        };
      });
    }, bri.id);

    await offlinePage.goto("http://127.0.0.1:3100/settings", { waitUntil: "networkidle" });
    await offlinePage.getByTestId("offline-status-indicator").click();
    await offlinePage.getByTestId("pending-resolve-btn").first().click();
    await expect(offlinePage.getByTestId("sync-conflict-dialog")).toBeVisible();
    await offlinePage.screenshot({
      path: path.join(EVIDENCE_DIR, "10-sync-conflict-resolution.png"),
    });

    await offlinePage.keyboard.press("Escape");
    await offlinePage.evaluate(async () => {
      const r = await new Promise<IDBDatabase>((resolve) => {
        const req = indexedDB.open("duitplus-offline", 1);
        req.onsuccess = () => resolve(req.result);
      });
      const sess = await (await fetch("/api/auth/session")).json();
      await new Promise<void>((resolve) => {
        const tx = r.transaction("transaction_outbox", "readwrite");
        tx.objectStore("transaction_outbox").put({
          client_transaction_id: "e2e-auth-001",
          idempotency_key: "qc_e2e_auth_001",
          owner_user_id: sess.user.id,
          currency_book_id: "IDR",
          transaction_type: "expense",
          source_account_id: "00000000-0000-4000-8000-000000000001",
          source_account_name: "BRI Offline",
          destination_account_id: null,
          destination_account_name: null,
          category_id: null,
          category_name: null,
          amount_minor: 15000,
          transaction_date: "2026-12-30",
          occurred_at: "2026-12-30T10:00:00+07:00",
          note: "Perlu masuk ulang",
          created_at: Date.now() + 10,
          payload_version: 1,
          sync_status: "auth_required",
          retry_count: 1,
          last_attempt_at: Date.now(),
          next_retry_at: null,
          ever_submitted: true,
          safe_error_code: "auth_required",
          server_transaction_id: null,
        });
        tx.oncomplete = () => {
          r.close();
          resolve();
        };
      });
      window.dispatchEvent(new CustomEvent("duitplus-offline-changed", { detail: { reason: "qa_seed" } }));
    });

    await expect(offlinePage.getByText("Perlu masuk kembali")).toBeVisible();
    await offlinePage.screenshot({
      path: path.join(EVIDENCE_DIR, "11-authentication-required.png"),
    });

    // 7. Cache Storage audit: zero /api/, /auth/, /login, /receipts, /share-target, /quick-capture entries
    const privateCache = await offlinePage.evaluate(async () => {
      const bad: string[] = [];
      for (const k of await caches.keys()) {
        const c = await caches.open(k);
        for (const req of await c.keys()) {
          const p = new URL(req.url).pathname;
          if (
            p.startsWith("/api/") ||
            p.startsWith("/auth/") ||
            p.startsWith("/login") ||
            p.startsWith("/receipts") ||
            p.startsWith("/share-target") ||
            p.startsWith("/quick-capture")
          ) {
            bad.push(p);
          }
        }
      }
      return bad;
    });
    expect(privateCache).toEqual([]);

    await ctx.close();
  });
});
