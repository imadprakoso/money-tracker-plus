import { test, expect } from "@playwright/test";
import { setLocalE2eEntitlement } from "./helpers/entitlements";

test.describe("Money Tracker+ MVP Vertical Slice & Responsive Layout", () => {
  test("full end-to-end flow: login, account/category, manual draft->post, transfer, NLP, receipt, Shortcut idempotency, CSV import/export, and zero overflow/console errors", async ({
    page,
    request,
  }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => consoleErrors.push(err.message));

    // 1. Login via UI (click dev/test demo filler button explicitly)
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "DuitPlus" })).toBeVisible();
    await page.getByRole("button", { name: /Isi Akun Demo Lokal/i }).click();
    await page.getByRole("button", { name: "Masuk ke DuitPlus" }).click();
    await page.waitForURL("**/");
    setLocalE2eEntitlement("demo@moneytracker.local", "ai_receipt_scan", true);
    await page.request.delete("/api/ai/config");
    await expect(page.getByTestId("kpi-total-balance")).toBeVisible();

    // Verify seeded starting total balance = 10,000,000 (BCA opening) + 8,000,000 (salary) + 500,000 (GoPay) - 32,000 (kopi) + 350,000 (Cash) = 18,818,000
    await expect(page.getByTestId("kpi-total-balance")).toContainText("18.818.000");

    // 2. Create a new Account (Seabank 1,000,000) & Category (Gadget E2E) via modals
    await page.goto("/accounts");
    await page.getByRole("button", { name: /Tambah Akun/i }).click();
    const accModal = page.locator("dialog[open]");
    await accModal.getByPlaceholder(/Nama akun/i).fill("Seabank E2E");
    await accModal.getByPlaceholder(/Saldo awal/i).fill("1000000");
    await accModal.getByRole("button", { name: "Simpan Akun" }).click();
    await expect(page.getByText("Seabank E2E")).toBeVisible();

    await page.getByRole("button", { name: "Kategori", exact: true }).click();
    await page.getByRole("button", { name: /Tambah Kategori/i }).click();
    const catModal = page.locator("dialog[open]");
    await catModal.getByPlaceholder(/Nama kategori/i).fill("Gadget E2E");
    await catModal.getByRole("button", { name: "Simpan Kategori" }).click();
    await expect(page.getByText("Gadget E2E")).toBeVisible();

    // 3. Create Manual Expense as DRAFT -> verify excluded from balance
    await page.goto("/add");
    await page.locator("#manual-amount").fill("250 ribu");
    await page.locator("#manual-desc").fill("Draft Makan Malam");
    await page.getByRole("button", { name: "Simpan Draft" }).click();
    await expect(page.getByText(/Draft Rp 250\.000 disimpan/i)).toBeVisible();

    await page.goto("/");
    // Balance increased only by Seabank opening 1,000,000 -> 19,818,000 (draft 250k excluded!)
    await expect(page.getByTestId("kpi-total-balance")).toContainText("19.818.000");
    await expect(page.getByText("Draft Makan Malam")).toBeVisible();

    // 4. Confirm Draft -> verify balance updates to 19,568,000 & monthly expense updates
    await page.getByRole("button", { name: "Posting" }).first().click();
    await expect(page.getByTestId("kpi-total-balance")).toContainText("19.568.000");
    await expect(page.getByTestId("kpi-expense")).toContainText("282.000"); // 32,000 + 250,000

    // 4b. Create Transfer -> verify total balance & expense remain unchanged
    await page.goto("/add");
    await page.getByRole("button", { name: "Transfer" }).click();
    await page.locator("#manual-amount").fill("200000");
    await page.locator("#manual-desc").fill("Transfer Uji E2E");
    await page.getByRole("button", { name: "Simpan Transaksi" }).click();
    await expect(page.getByText(/Transaksi Rp 200\.000 berhasil diposting/i)).toBeVisible();
    await page.goto("/");
    await expect(page.getByTestId("kpi-total-balance")).toContainText("19.568.000");
    await expect(page.getByTestId("kpi-expense")).toContainText("282.000");

    // 5. Verify /add has ONLY 2 tabs (Catat Manual & Upload Struk) and zero standalone Teks AI
    await page.goto("/add?tab=nlp");
    await expect(page.getByRole("button", { name: "Catat Manual" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Upload Struk" })).toBeVisible();
    await expect(page.getByText("Teks AI")).toHaveCount(0);
    await expect(page.locator("#nlp-input")).toHaveCount(0);

    // 6. Receipt Upload -> extract into draft -> confirm & post
    await page.goto("/add?tab=receipt");
    const png1x1 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x01]);
    await page.locator("#receipt-file").setInputFiles({
      name: "kopi-tuku-40000.png",
      mimeType: "image/png",
      buffer: png1x1,
    });
    await page.locator("#receipt-hint").fill("Kopi Tuku 40 ribu BCA");
    await page.getByRole("button", { name: /Ekstrak ke Draft/i }).click();
    await expect(page.getByText("Review Hasil Ekstraksi Struk")).toBeVisible();
    await page.getByRole("button", { name: /Konfirmasi & Posting Struk/i }).click();
    await expect(page.getByText(/Struk dikonfirmasi & diposting/i)).toBeVisible();

    const txListRes = await page.request.get("/api/transactions");
    expect(txListRes.status()).toBe(200);
    const { transactions: afterReceiptTxs } = (await txListRes.json()) as {
      transactions: Array<{
        merchant: string | null;
        description: string;
        status: string;
        input_source: string;
        amount_minor: number;
      }>;
    };
    const confirmedReceipt = afterReceiptTxs.find(
      (item) =>
        item.input_source === "receipt" &&
        item.amount_minor === 40_000 &&
        item.status === "posted"
    );
    expect(confirmedReceipt).toBeDefined();
    expect(confirmedReceipt!.merchant).toBe("Toko Kopi Tuku");
    expect(confirmedReceipt!.description).toBe("");
    expect(confirmedReceipt!.description).not.toMatch(/^Struk[: (]/i);

    await page.goto("/transactions");
    const tukuRow = page
      .getByRole("button")
      .filter({ hasText: "Toko Kopi Tuku" })
      .first();
    await expect(tukuRow).toBeVisible();
    await expect(tukuRow).not.toContainText("Struk:");

    // 7. Apple Shortcut Personal Token creation + /api/shortcut/ingest + Idempotency retry
    await page.goto("/settings");
    await page.getByTestId("personal-tokens-trigger").click();
    await page.getByRole("button", { name: /Buat Token Baru/i }).click();
    const tokenCode = page.locator("code").filter({ hasText: /^mtp_live_/ }).first();
    await expect(tokenCode).toBeVisible();
    const rawToken = (await tokenCode.innerText()).trim();

    const sc1 = await request.post("/api/shortcut/ingest", {
      headers: {
        Authorization: `Bearer ${rawToken}`,
        "Idempotency-Key": "ios-e2e-idem-1",
      },
      data: {
        mode: "shortcut_voice",
        text: "Beli bensin 150k cash hari ini",
      },
    });
    expect(sc1.status()).toBe(201);
    const sc1Json = await sc1.json();
    expect(sc1Json.status).toBe("draft");
    expect(sc1Json.amount_minor).toBe(150000);

    // Retry with same idempotency key -> must deduplicate!
    const scRetry = await request.post("/api/shortcut/ingest", {
      headers: {
        Authorization: `Bearer ${rawToken}`,
        "Idempotency-Key": "ios-e2e-idem-1",
      },
      data: {
        mode: "shortcut_voice",
        text: "Beli bensin 150k cash hari ini",
      },
    });
    expect(scRetry.status()).toBe(200);
    const scRetryJson = await scRetry.json();
    expect(scRetryJson.duplicate_retry).toBe(true);
    expect(scRetryJson.transaction_id).toBe(sc1Json.transaction_id);

    // 8. CSV Import Dry-Run & Confirm
    await page.goto("/import");
    await page.getByRole("button", { name: /Muat Contoh CSV Notion/i }).click();
    await page.getByRole("button", { name: /Preview & Dry-Run/i }).click();
    await expect(page.getByText(/Valid:\s*2/i)).toBeVisible();
    await page.getByRole("button", { name: /Konfirmasi Import/i }).click();
    await expect(page.getByText(/Berhasil diimport:\s*2/i)).toBeVisible();

    // 9. Export CSV Check
    const exportRes = await page.request.get("/api/export/csv");
    expect(exportRes.status()).toBe(200);
    const exportCsv = await exportRes.text();
    expect(exportCsv).toContain("Kopi Kenangan Mantan");

    // 10. Responsive layout check across 320px, 390px, 768px, 1280px viewports
    for (const vp of [
      { width: 320, height: 640 },
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1280, height: 800 },
    ]) {
      await page.setViewportSize(vp);
      for (const route of ["/", "/add", "/transactions", "/accounts"]) {
        await page.goto(route);
        await page.waitForLoadState("networkidle");
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 1
        );
        expect(overflow, `Overflow on ${route} at ${vp.width}px`).toBe(false);
      }
    }

    expect(consoleErrors, `Browser console errors: ${consoleErrors.join("; ")}`).toEqual([]);
  });

  test("renders legacy receipt title without redundant Struk prefix while preserving manual notes and Upload Struk metadata", async ({
    page,
  }) => {
    const email = `receipt-title-${Date.now()}@example.com`;
    await page.setViewportSize({ width: 1280, height: 800 });

    const patchRequests: string[] = [];
    page.on("request", (req) => {
      if (req.method() === "PATCH" && req.url().includes("/api/transactions/")) {
        patchRequests.push(req.url());
      }
    });

    await page.goto("/login");
    await page.getByRole("button", { name: "Daftar", exact: true }).first().click();
    await page.locator("#login-display-name").fill("Receipt Title QA");
    await page.getByLabel(/Email/i).fill(email);
    await page.locator("#login-password").fill("TitlePass123!");
    await page.locator('button[type="submit"]').click();
    await page.waitForURL("**/");

    const accRes = await page.request.post("/api/accounts", {
      data: {
        name: "Bank Receipt QA",
        type: "bank",
        currency: "IDR",
        opening_balance_minor: 500_000,
      },
    });
    expect(accRes.status()).toBe(201);
    const { account } = await accRes.json();

    const catRes = await page.request.post("/api/categories", {
      data: {
        name: "Kopi QA",
        kind: "expense",
      },
    });
    expect(catRes.status()).toBe(201);
    const { category } = await catRes.json();

    const legacyRes = await page.request.post("/api/transactions", {
      data: {
        type: "expense",
        status: "draft",
        account_id: account.id,
        category_id: category.id,
        amount_minor: 45_000,
        currency: "IDR",
        local_date: "2026-12-20",
        merchant: "KA Coffeeshop & Roastery",
        description: "Struk: KA Coffeeshop & Roastery",
        input_source: "receipt",
      },
    });
    expect(legacyRes.status()).toBe(201);
    const { transaction: legacyDraft } = await legacyRes.json();

    const postedLegacyRes = await page.request.post("/api/transactions", {
      data: {
        type: "expense",
        status: "posted",
        account_id: account.id,
        category_id: category.id,
        amount_minor: 35_000,
        currency: "IDR",
        local_date: "2026-12-20",
        merchant: "Kopi Posted Legacy",
        description: "Struk: Kopi Posted Legacy",
        input_source: "receipt",
      },
    });
    expect(postedLegacyRes.status()).toBe(201);

    const manualRes = await page.request.post("/api/transactions", {
      data: {
        type: "expense",
        status: "posted",
        account_id: account.id,
        category_id: category.id,
        amount_minor: 25_000,
        currency: "IDR",
        local_date: "2026-12-20",
        description: "Struk: beli map kantor",
        input_source: "manual",
      },
    });
    expect(manualRes.status()).toBe(201);

    await page.goto("/transactions");

    // Draft receipt is excluded from the default Transaksi tab; posted legacy receipt stays visible without Struk:
    await expect(page.getByText("KA Coffeeshop & Roastery")).toHaveCount(0);

    const postedRow = page
      .getByRole("button")
      .filter({ hasText: "Kopi Posted Legacy" })
      .first();
    await expect(postedRow).toBeVisible();
    await expect(postedRow).not.toContainText("Struk:");
    await expect(postedRow).toContainText("Upload Struk");
    await expect(postedRow).toContainText("35.000");

    const manualRow = page
      .getByRole("button")
      .filter({ hasText: "Struk: beli map kantor" })
      .first();
    await expect(manualRow).toBeVisible();
    await expect(manualRow).toContainText("25.000");

    // Open legacy draft receipt detail modal via ?inspect= deep link — verify clean title, metadata, and no mutation on open
    await page.goto(`/transactions?inspect=${legacyDraft.id}`);
    const modal = page.locator("dialog[open]");
    await expect(modal).toBeVisible();
    await expect(modal).toContainText("KA Coffeeshop & Roastery");
    await expect(modal).not.toContainText("Struk:");
    await expect(modal).toContainText("Upload Struk");
    await expect(modal).toContainText("45.000");
    await expect(modal).toContainText("Bank Receipt QA");
    await expect(modal).toContainText("Kopi QA");
    await expect(modal).toContainText("20 Des 2026");

    // Open edit mode — legacy boilerplate note should present as empty string
    await modal.getByRole("button", { name: /^Edit$/i }).click();
    const noteInput = modal.getByLabel(/Catatan/i);
    await expect(noteInput).toHaveValue("");
    expect(patchRequests).toEqual([]);

    // Cross-surface checks (Slice C): Dashboard Draft Review strip & Recent Transactions
    await page.goto("/");
    const draftStrip = page.locator("section", { hasText: /KA Coffeeshop & Roastery/i }).first();
    await expect(draftStrip).toBeVisible();
    await expect(draftStrip).not.toContainText("Struk: KA Coffeeshop");

    const recentRow = page
      .getByRole("button")
      .filter({ hasText: "Kopi Posted Legacy" })
      .first();
    await expect(recentRow).toBeVisible();
    await expect(recentRow).not.toContainText("Struk:");

    const dashManualRow = page
      .getByRole("button")
      .filter({ hasText: "Struk: beli map kantor" })
      .first();
    await expect(dashManualRow).toBeVisible();

    // Reports transaction list
    await page.goto("/reports");
    const reportLegacyRow = page
      .getByRole("button")
      .filter({ hasText: "Kopi Posted Legacy" })
      .first();
    await expect(reportLegacyRow).toBeVisible();
    await expect(reportLegacyRow).not.toContainText("Struk:");

    const reportManualRow = page
      .getByRole("button")
      .filter({ hasText: "Struk: beli map kantor" })
      .first();
    await expect(reportManualRow).toBeVisible();
  });

  test("persists clean receipt titles for confirmation fallback POST and manual receipt fallback", async ({
    page,
  }) => {
    const email = `receipt-fallback-${Date.now()}@example.com`;
    await page.goto("/login");
    await page.getByRole("button", { name: "Daftar", exact: true }).first().click();
    await page.locator("#login-display-name").fill("Fallback QA");
    await page.getByLabel(/Email/i).fill(email);
    await page.locator("#login-password").fill("FallbackPass123!");
    await page.locator('button[type="submit"]').click();
    await page.waitForURL("**/");

    const accRes = await page.request.post("/api/accounts", {
      data: {
        name: "Bank Fallback QA",
        type: "bank",
        currency: "IDR",
        opening_balance_minor: 500_000,
      },
    });
    expect(accRes.status()).toBe(201);
    setLocalE2eEntitlement(email, "ai_receipt_scan", true);

    // B1: confirmReceiptDraft() fallback POST when draftTxId === null (blur filename -> total_minor null)
    await page.goto("/add?tab=receipt");
    const png1x1 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x01]);
    await page.locator("#receipt-file").setInputFiles({
      name: "blur-fallback.png",
      mimeType: "image/png",
      buffer: png1x1,
    });
    await page.getByRole("button", { name: /Ekstrak ke Draft/i }).click();
    await expect(page.getByText("Review Hasil Ekstraksi Struk")).toBeVisible();
    await page.getByLabel(/Merchant/i).fill("  Kedai Fallback Post  ");
    await page.getByLabel(/Total/i).fill("55000");
    await page.getByRole("button", { name: /Konfirmasi & Posting Struk/i }).click();
    await expect(page.getByText(/Struk dikonfirmasi & diposting/i)).toBeVisible();

    const b1Res = await page.request.get("/api/transactions");
    const b1Json = (await b1Res.json()) as {
      transactions: Array<{
        merchant: string | null;
        description: string;
        status: string;
        input_source: string;
        amount_minor: number;
      }>;
    };
    const b1Tx = b1Json.transactions.find((t) => t.amount_minor === 55_000);
    expect(b1Tx).toBeDefined();
    expect(b1Tx!.input_source).toBe("receipt");
    expect(b1Tx!.status).toBe("posted");
    expect(b1Tx!.merchant).toBe("Kedai Fallback Post");
    expect(b1Tx!.description).toBe("");
    expect(b1Tx!.description).not.toMatch(/^Struk[: (]/i);

    // B2: submitManualReceiptFallback() with merchant AND without merchant
    await page.route("**/api/ai/config", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          config: {
            configured: false,
            available: false,
            source: "none",
            provider: "disabled",
            provider_label: "Belum dikonfigurasi",
            model: null,
            key_hint: null,
            status: "unconfigured",
            capabilities: { text: false, receipt_vision: false },
            last_tested_at: null,
            last_error_code: null,
            encryption_ready: true,
          },
          providers: [],
        }),
      });
    });

    await page.goto("/add?tab=receipt");
    await expect(page.getByText(/OCR \/ AI belum tersedia/i)).toBeVisible();

    await page.getByLabel(/Merchant/i).fill("  Kedai Manual Struk  ");
    await page.getByLabel(/Nominal/i).fill("33000");
    await page.getByRole("button", { name: "Simpan Transaksi" }).click();
    await expect(page.getByText(/berhasil diposting/i)).toBeVisible();

    await page.getByLabel(/Merchant/i).fill("");
    await page.getByLabel(/Nominal/i).fill("22000");
    await page.getByRole("button", { name: "Simpan Transaksi" }).click();
    await expect(page.getByText(/22\.000/i)).toBeVisible();

    await page.unroute("**/api/ai/config");

    const b2Res = await page.request.get("/api/transactions");
    const b2Json = (await b2Res.json()) as {
      transactions: Array<{
        merchant: string | null;
        description: string;
        status: string;
        input_source: string;
        amount_minor: number;
      }>;
    };
    const b2WithMerchant = b2Json.transactions.find((t) => t.amount_minor === 33_000);
    expect(b2WithMerchant).toBeDefined();
    expect(b2WithMerchant!.input_source).toBe("manual");
    expect(b2WithMerchant!.merchant).toBe("Kedai Manual Struk");
    expect(b2WithMerchant!.description).toBe("");
    expect(b2WithMerchant!.description).not.toMatch(/^Struk[: (]/i);

    const b2NoMerchant = b2Json.transactions.find((t) => t.amount_minor === 22_000);
    expect(b2NoMerchant).toBeDefined();
    expect(b2NoMerchant!.input_source).toBe("manual");
    expect(b2NoMerchant!.merchant).toBeNull();
    expect(b2NoMerchant!.description).toBe("Transaksi dari struk");
    expect(b2NoMerchant!.description).not.toMatch(/^Struk[: (]/i);
  });
});
