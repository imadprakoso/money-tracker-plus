import { test, expect } from "@playwright/test";

async function setTheme(page: import("@playwright/test").Page, theme: "light" | "dark") {
  await page.evaluate((t) => {
    document.documentElement.classList.toggle("dark", t === "dark");
    document.documentElement.dataset.theme = t;
    localStorage.setItem("theme", t);
    localStorage.setItem("mtp-theme", t);
    localStorage.setItem("mtp_theme", t);
  }, theme);
  await page.waitForTimeout(200);
}

test.describe("Draft Transaction Management & Bulk Review", () => {
  test("navigates Summary See all -> /transactions?view=drafts, filters independently, edits without posting, bulk posts & deletes, and stays responsive", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    const consoleErrors: string[] = [];
    const serverErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("response", (res) => {
      if (res.status() >= 500) serverErrors.push(`${res.status()} ${res.url()}`);
    });

    // Register isolated test user
    const email = `draft-ui-${Date.now()}@example.com`;
    const regRes = await page.request.post("/api/auth/register", {
      data: { email, password: "DraftPass123!", display_name: "Draft UI Tester" },
    });
    expect(regRes.status()).toBe(201);

    const bcaRes = await page.request.post("/api/accounts", {
      data: { name: "BCA Mobile", type: "bank", currency: "IDR", opening_balance_minor: 1_000_000 },
    });
    const briRes = await page.request.post("/api/accounts", {
      data: { name: "BRI", type: "bank", currency: "IDR", opening_balance_minor: 500_000 },
    });
    const bcaAcc = (await bcaRes.json()).account;
    const briAcc = (await briRes.json()).account;

    // Create Apple Shortcut personal token & submit a Shortcut draft
    const tokRes = await page.request.post("/api/tokens", {
      data: { label: "E2E iPhone" },
    });
    const rawToken = (await tokRes.json()).raw_token as string;
    const scRes = await page.request.post("/api/shortcut/ingest", {
      headers: {
        Authorization: `Bearer ${rawToken}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `sc-draft-${Date.now()}`,
      },
      data: {
        mode: "shortcut_form",
        type: "expense",
        amount_minor: 35_000,
        account_id: bcaAcc.id,
        text: "Kopi Shortcut Draft",
      },
    });
    expect(scRes.status()).toBe(201);

    // Create 4 more drafts + 1 posted tx
    await page.request.post("/api/transactions", {
      data: {
        local_date: "2026-12-20",
        type: "expense",
        status: "posted",
        account_id: bcaAcc.id,
        amount_minor: 100_000,
        description: "Posted Existing",
      },
    });
    for (let i = 1; i <= 2; i += 1) {
      await page.request.post("/api/transactions", {
        data: {
          local_date: "2026-12-22",
          type: "expense",
          status: "draft",
          account_id: briAcc.id,
          amount_minor: 20_000 * i,
          description: `Bulk Post Draft ${i}`,
        },
      });
    }
    for (let i = 1; i <= 2; i += 1) {
      await page.request.post("/api/transactions", {
        data: {
          local_date: "2026-12-23",
          type: "income",
          status: "draft",
          account_id: bcaAcc.id,
          amount_minor: 10_000 * i,
          description: `Bulk Delete Draft ${i}`,
        },
      });
    }

    // 1. Summary shows Review drafts (5), human-readable "Apple Shortcut" (NOT shortcut_form), and 4 preview items
    await page.goto("/");
    await setTheme(page, "light");
    const draftSection = page.locator("#draf");
    await expect(draftSection).toContainText("Tinjau Draf (5)");
    await expect(draftSection).toContainText("Apple Shortcut");
    await expect(draftSection).not.toContainText("shortcut_form");
    expect(await draftSection.locator("ul li").count()).toBe(4);

    // Clicking "Lihat Semua" inside Review drafts navigates directly to /transactions?view=drafts
    await draftSection.getByRole("link", { name: "Lihat Semua" }).click();
    await page.waitForURL("**/transactions?view=drafts");
    await expect(page.getByRole("tab", { name: "Draf (5)" })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    await expect(page.getByTestId("drafts-list")).toBeVisible();
    await expect(
      page.getByText("Draf menunggu tinjauan, belum memengaruhi saldo.")
    ).toBeVisible();
    // CSV export button hidden on Drafts tab
    await expect(page.getByRole("link", { name: "Ekspor CSV" })).toHaveCount(0);

    // 2. Refresh preserves Drafts tab; Back/Forward & invalid ?view= work
    await page.reload();
    await expect(page.getByRole("tab", { name: "Draf (5)" })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    await page.getByRole("tab", { name: "Transaksi" }).click();
    await expect(page.getByRole("tab", { name: "Transaksi" })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    await expect(page.getByText("Posted Existing")).toBeVisible();
    await expect(page.getByText("Kopi Shortcut Draft")).toHaveCount(0);
    await page.goBack();
    await expect(page.getByRole("tab", { name: "Draf (5)" })).toHaveAttribute(
      "aria-selected",
      "true"
    );

    await page.goto("/transactions?view=bogus");
    await expect(page.getByRole("tab", { name: "Transaksi" })).toHaveAttribute(
      "aria-selected",
      "true"
    );

    // 3. Direct Drafts URL + search filter + edit draft without posting (balances unchanged)
    await page.goto("/transactions?view=drafts");
    await page.getByLabel("Cari deskripsi").fill("Kopi Shortcut");
    await expect(page.getByTestId("draft-row")).toHaveCount(1);
    // Draft tab counter STILL shows total unfiltered count (5)
    await expect(page.getByRole("tab", { name: "Draf (5)" })).toBeVisible();

    await page.getByRole("button", { name: /Edit Draf Kopi Shortcut Draft/i }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "Edit Draf" })).toBeVisible();
    await dialog.getByLabel(/Deskripsi/i).fill("Kopi Shortcut Edited");
    await dialog.getByRole("button", { name: "Simpan Draf" }).click();
    await expect(page.getByText("Draf diperbarui.")).toBeVisible();
    await page.getByRole("button", { name: "Reset filter" }).click();
    await expect(page.getByText("Kopi Shortcut Edited")).toBeVisible();
    await expect(page.getByRole("tab", { name: "Draf (5)" })).toBeVisible();

    // Verify balances unaffected (BCA = 900,000, BRI = 500,000)
    const balBefore = (await (await page.request.get("/api/accounts")).json()).accounts as Array<{
      id: string;
      current_balance_minor: number;
    }>;
    expect(balBefore.find((a) => a.id === bcaAcc.id)?.current_balance_minor).toBe(900_000);
    expect(balBefore.find((a) => a.id === briAcc.id)?.current_balance_minor).toBe(500_000);

    // 4. Bulk post 2 selected drafts
    await page.getByLabel(/Pilih draf Bulk Post Draft 1/i).check();
    await page.getByLabel(/Pilih draf Bulk Post Draft 2/i).check();
    await expect(page.getByText("2 dipilih")).toBeVisible();
    await expect(page.getByTestId("bulk-draft-toolbar")).toBeVisible();
    await page.getByRole("button", { name: "Posting Terpilih" }).click();
    await expect(page.getByRole("dialog")).toContainText("Posting Draf Terpilih? (2)");
    await page.getByRole("dialog").getByRole("button", { name: "Posting Terpilih" }).click();
    await expect(page.getByText("2 draf berhasil diposting.")).toBeVisible();
    await expect(page.getByRole("tab", { name: "Draf (3)" })).toBeVisible();

    // 5. Bulk delete 2 selected drafts on mobile 390px + dark mode (zero overflow)
    await page.setViewportSize({ width: 390, height: 844 });
    await setTheme(page, "dark");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(overflow).toBe(false);

    await page.getByLabel(/Pilih draf Bulk Delete Draft 1/i).check();
    await page.getByLabel(/Pilih draf Bulk Delete Draft 2/i).check();
    await page.getByRole("button", { name: "Hapus Terpilih" }).click();
    await expect(page.getByRole("dialog")).toContainText("Hapus Draf Terpilih? (2)");
    await page.getByRole("dialog").getByRole("button", { name: "Hapus Terpilih" }).click();
    await expect(page.getByText("2 draf dihapus.")).toBeVisible();
    await expect(page.getByRole("tab", { name: "Draf (1)" })).toBeVisible();

    // Verify Summary counter synchronized (1) & BRI balance updated (500,000 - 20,000 - 40,000 = 440,000)
    await page.goto("/");
    await expect(page.locator("#draf")).toContainText("Tinjau Draf (1)");
    const balAfter = (await (await page.request.get("/api/accounts")).json()).accounts as Array<{
      id: string;
      current_balance_minor: number;
    }>;
    expect(balAfter.find((a) => a.id === briAcc.id)?.current_balance_minor).toBe(440_000);
    expect(balAfter.find((a) => a.id === bcaAcc.id)?.current_balance_minor).toBe(900_000);

    expect(consoleErrors).toEqual([]);
    expect(serverErrors).toEqual([]);
    await context.close();
  });
});
