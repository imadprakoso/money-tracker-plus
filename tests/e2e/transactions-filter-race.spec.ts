import { test, expect, type Page, type Route } from "@playwright/test";

async function loginDemo(page: Page) {
  await page.goto("/login");
  await page.getByRole("button", { name: /Isi Akun Demo Lokal/i }).click();
  await page.getByRole("button", { name: "Masuk ke DuitPlus" }).click();
  await page.waitForURL("**/");
  await expect(page.getByTestId("kpi-total-balance")).toBeVisible();
}

test.describe("Blocker 3: Riwayat Transaksi Filter Race Condition Prevention", () => {
  test("ignores stale out-of-order filter responses and stale late errors during rapid filter changes and Reset", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await loginDemo(page);

    await page.goto("/transactions");
    await expect(page.getByText("Gaji Bulanan").first()).toBeVisible();

    const filterGrid = page.locator(".filter-grid");
    const catSelect = filterGrid.getByLabel("Kategori");
    const options = await catSelect.locator("option").evaluateAll((els) =>
      els.map((el) => (el as HTMLOptionElement).value).filter(Boolean)
    );
    expect(options.length).toBeGreaterThanOrEqual(2);
    const catA = options[0];
    const catB = options[1];

    let releaseStaleA!: () => void;
    let routeMode: "deferA" | "pass" | "abortA" = "pass";

    await page.route("**/api/transactions*", async (route: Route) => {
      const url = new URL(route.request().url());
      const catParam = url.searchParams.get("categoryId");

      if (catParam === catA && (routeMode === "deferA" || routeMode === "abortA")) {
        await new Promise<void>((resolve) => {
          releaseStaleA = resolve;
        });
        if (routeMode === "abortA") {
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ error: "Simulated late failure A" }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            response_version: 2,
            page: { limit: 20, total_count: 1, next_cursor: null, has_more: false },
            transactions: [
              {
                id: "11111111-1111-4111-8111-111111111111",
                owner_id: "owner",
                local_date: "2026-12-15",
                occurred_at: "2026-12-15T12:00:00.000Z",
                type: "expense",
                status: "posted",
                is_expected: false,
                is_refund: false,
                adjustment_direction: null,
                account_id: "acc-1",
                destination_account_id: null,
                amount_minor: 99_000,
                currency: "IDR",
                category_id: catA,
                category_name_snapshot: "Kopi",
                merchant: null,
                description: "STALE_RESULT_FROM_A",
                notes: "",
                input_source: "manual",
                ai_confidence: null,
                ai_field_confidence: null,
                receipt_id: null,
                external_id: null,
                idempotency_key: null,
                transfer_group_id: null,
                voided_at: null,
                voided_by: null,
                void_reason: null,
                reversal_transaction_id: null,
                reverses_transaction_id: null,
                deleted_at: null,
                tags: [],
                splits: [],
                created_at: "2026-12-15T12:00:00.000Z",
                updated_at: "2026-12-15T12:00:00.000Z",
              },
            ],
          }),
        });
        return;
      }

      if (catParam === catB) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            response_version: 2,
            page: { limit: 20, total_count: 1, next_cursor: null, has_more: false },
            transactions: [
              {
                id: "22222222-2222-4222-8222-222222222222",
                owner_id: "owner",
                local_date: "2026-12-16",
                occurred_at: "2026-12-16T12:00:00.000Z",
                type: "expense",
                status: "posted",
                is_expected: false,
                is_refund: false,
                adjustment_direction: null,
                account_id: "acc-1",
                destination_account_id: null,
                amount_minor: 42_000,
                currency: "IDR",
                category_id: catB,
                category_name_snapshot: "Makanan",
                merchant: null,
                description: "FRESH_RESULT_FROM_B",
                notes: "",
                input_source: "manual",
                ai_confidence: null,
                ai_field_confidence: null,
                receipt_id: null,
                external_id: null,
                idempotency_key: null,
                transfer_group_id: null,
                voided_at: null,
                voided_by: null,
                void_reason: null,
                reversal_transaction_id: null,
                reverses_transaction_id: null,
                deleted_at: null,
                tags: [],
                splits: [],
                created_at: "2026-12-16T12:00:00.000Z",
                updated_at: "2026-12-16T12:00:00.000Z",
              },
            ],
          }),
        });
        return;
      }

      await route.continue();
    });

    // Case 1: Select A (slow) -> quickly select B (fast resolves first) -> release A last
    routeMode = "deferA";
    await catSelect.selectOption(catA);
    await catSelect.selectOption(catB);

    await expect(page.getByText("FRESH_RESULT_FROM_B")).toBeVisible();
    await expect(page.getByTestId("transaction-count")).toContainText("1 transaksi");

    const exportHref = await page.getByRole("link", { name: "Ekspor CSV" }).getAttribute("href");
    expect(exportHref).toContain(`categoryId=${catB}`);
    expect(exportHref).not.toContain("status=");
    expect(exportHref).not.toContain("type=");

    // Now resolve stale A out-of-order AFTER B already finished
    releaseStaleA();
    await page.waitForTimeout(200);

    // Must still show B, NEVER stale A
    await expect(page.getByText("FRESH_RESULT_FROM_B")).toBeVisible();
    await expect(page.getByText("STALE_RESULT_FROM_A")).toHaveCount(0);
    await expect(page.getByTestId("transaction-count")).toContainText("1 transaksi");

    // Case 2: Select A (slow, will fail 500 later) -> quickly Reset (fast resolves first) -> release A failure
    routeMode = "abortA";
    await catSelect.selectOption(catA);
    await page.getByRole("button", { name: "Reset filter" }).click();

    await expect(page.getByText("Gaji Bulanan").first()).toBeVisible();
    await expect(page.getByTestId("active-filter-count")).toHaveCount(0);

    releaseStaleA();
    await page.waitForTimeout(200);

    // Stale aborted/failed A must NOT overwrite reset results or show an error banner
    await expect(page.getByText("Gaji Bulanan").first()).toBeVisible();
    await expect(page.getByText("Gagal memuat daftar transaksi.")).toHaveCount(0);
  });
});
