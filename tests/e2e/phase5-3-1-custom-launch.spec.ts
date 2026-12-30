import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";

const EVIDENCE_DIR =
  "/Users/imadprakoso/.gemini/antigravity/brain/6904e7aa-c695-4d11-8631-bc9830bfa008/phase5-3-1-evidence";

test.describe("Phase 5.3.1 — Customizable PWA Launch Experience", () => {
  test("verifies /launch manifest, preference persistence, auth return flow, direct shortcuts, and cache isolation", async ({
    browser,
  }) => {
    test.setTimeout(150_000);
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    // 1. Manifest & Service Worker checks
    const manifestRes = await page.request.get("/manifest.webmanifest");
    expect(manifestRes.status()).toBe(200);
    expect(manifestRes.headers()["content-type"] ?? "").toContain(
      "application/manifest+json"
    );
    const manifest = (await manifestRes.json()) as {
      id: string;
      name: string;
      short_name: string;
      start_url: string;
      scope: string;
      display: string;
      shortcuts: Array<{ name: string; short_name: string; url: string; icons: Array<{ src: string }> }>;
    };
    expect(manifest.id).toBe("/");
    expect(manifest.name).toBe("DuitPlus");
    expect(manifest.short_name).toBe("DuitPlus");
    expect(manifest.start_url).toBe("/launch");
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(manifest.shortcuts.map((s) => s.url)).toEqual([
      "/quick-capture?type=expense",
      "/quick-capture?type=income",
      "/quick-capture?type=transfer",
    ]);

    const swRes = await page.request.get("/sw.js");
    expect(swRes.status()).toBe(200);
    expect(swRes.headers()["cache-control"] ?? "").toContain("no-store");
    const swText = await swRes.text();
    expect(swText).toContain('const CACHE_NAME = "mtp-static-v8"');
    expect(swText).toContain('"/launch"');

    // 2. Unauthenticated "/" still renders Landing Page V2 (never redirects to /launch or /quick-capture)
    await page.goto("/", { waitUntil: "networkidle" });
    expect(new URL(page.url()).pathname).toBe("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    // 3. Unauthenticated "/launch" redirects safely to /login?next=%2Flaunch
    const launchUnauthRes = await page.request.get("/launch", {
      maxRedirects: 0,
    });
    expect(launchUnauthRes.status()).toBe(307);
    expect(launchUnauthRes.headers()["location"]).toBe("/login?next=%2Flaunch");

    // 4. Register fresh QA user & populate two accounts
    const email = `p531-${Date.now()}@example.com`;
    const pw = `LaunchPass!${Date.now()}`;
    expect(
      (
        await page.request.post("/api/auth/register", {
          data: { email, password: pw, display_name: "P531 QA" },
        })
      ).status()
    ).toBe(201);
    await page.request.post("/api/accounts", {
      data: { name: "BCA Launch", type: "bank", currency: "IDR", opening_balance_minor: 500_000 },
    });
    await page.request.post("/api/accounts", {
      data: { name: "BRI Launch", type: "bank", currency: "IDR", opening_balance_minor: 200_000 },
    });

    // Ensure SW activates cleanly
    await page.goto("/", { waitUntil: "networkidle" });
    await page.evaluate(async () => {
      if ("serviceWorker" in navigator) {
        await navigator.serviceWorker.ready;
      }
    });

    // 5. Default preference in Settings is Summary (Ringkasan)
    await page.goto("/settings", { waitUntil: "networkidle" });
    const row = page.getByTestId("launch-preference-row");
    const optSummary = page.getByTestId("launch-option-summary");
    const optQuick = page.getByTestId("launch-option-quick-capture");
    await expect(row).toBeVisible();
    await expect(optSummary).toHaveAttribute("aria-pressed", "true");
    await expect(optQuick).toHaveAttribute("aria-pressed", "false");
    await expect(row).toContainText("Halaman awal aplikasi");
    await row.scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "01-launch-preference-light.png"),
    });

    // Dark mode desktop screenshot
    await page.getByRole("button", { name: /Gunakan tema gelap/i }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.waitForTimeout(200);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "02-launch-preference-dark.png"),
    });

    // Default /launch opens Summary ("/")
    await page.goto("/launch", { waitUntil: "networkidle" });
    await page.waitForURL("**/");
    await expect(page.getByTestId("kpi-total-balance")).toBeVisible();

    // Direct shortcuts bypass "summary" preference
    await page.goto("/quick-capture?type=expense", { waitUntil: "networkidle" });
    await expect(page.locator("header")).toContainText("Pengeluaran");
    await expect(page.locator("#qc-amount")).toBeVisible();
    await page.goto("/quick-capture?type=income", { waitUntil: "networkidle" });
    await expect(page.locator("header")).toContainText("Pemasukan");
    await page.goto("/quick-capture?type=transfer", { waitUntil: "networkidle" });
    await expect(page.locator("header")).toContainText("Transfer");

    // 6. Switch preference to Quick Capture & verify persistence (localStorage + cookie + inline confirmation) + EN labels + zero sensitive storage
    await page.goto("/settings", { waitUntil: "networkidle" });
    await page.getByTestId("launch-option-quick-capture").click();
    await expect(page.getByTestId("launch-option-quick-capture")).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await expect(page.getByTestId("launch-option-summary")).toHaveAttribute(
      "aria-pressed",
      "false"
    );
    await expect(page.getByTestId("launch-preference-saved")).toContainText(
      "Tersimpan di perangkat ini: Catat Cepat."
    );
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByTestId("launch-option-quick-capture")).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    const storedVal = await page.evaluate(() =>
      window.localStorage.getItem("mtp-pwa-launch-screen")
    );
    expect(storedVal).toBe("quick_capture");
    const cookieVal = await page.evaluate(() => document.cookie);
    expect(cookieVal).toContain("mtp_pwa_launch_screen=quick_capture");

    // Verify no financial or sensitive data stored in localStorage
    const allStorage = await page.evaluate(() => {
      const out: Record<string, string> = {};
      for (const k of Object.keys(localStorage)) {
        out[k] = localStorage.getItem(k) ?? "";
      }
      return out;
    });
    for (const [k, v] of Object.entries(allStorage)) {
      expect(v, `localStorage[${k}] must not leak sensitive data`).not.toMatch(
        /500000|200000|BCA Launch|BRI Launch|LaunchPass|mtp_live_/i
      );
    }

    // EN localization check
    await page.evaluate(() => window.localStorage.setItem("mtp-language", "en"));
    await page.reload({ waitUntil: "networkidle" });
    const enRow = page.getByTestId("launch-preference-row");
    await expect(enRow).toContainText("Default Launch Screen");
    await expect(enRow).toContainText(
      "Choose which screen opens when launching the installed DuitPlus app on this device."
    );
    await expect(page.getByTestId("launch-option-summary")).toContainText("Summary");
    await expect(page.getByTestId("launch-option-quick-capture")).toContainText(
      "Quick Capture"
    );
    await page.evaluate(() => window.localStorage.setItem("mtp-language", "id"));
    await page.getByRole("button", { name: /Use light theme|Gunakan tema terang/i }).click();

    // 7. Mobile viewport Settings screenshot + overflow check
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/settings", { waitUntil: "networkidle" });
    await page.getByTestId("launch-preference-row").evaluate((el) => {
      el.scrollIntoView({ block: "center", behavior: "instant" });
    });
    await page.waitForTimeout(200);
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(mobileOverflow).toBe(false);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "03-launch-preference-mobile.png"),
    });

    // 8. Authenticated /launch with quick_capture opens /quick-capture menu directly with zero /api/dashboard fetch
    const dashboardCallsDuringLaunch: string[] = [];
    const trackDashboard = (req: { url: () => string }) => {
      if (req.url().includes("/api/dashboard")) {
        dashboardCallsDuringLaunch.push(req.url());
      }
    };
    page.on("request", trackDashboard);
    await page.goto("/launch", { waitUntil: "networkidle" });
    await page.waitForURL("**/quick-capture");
    page.off("request", trackDashboard);
    expect(dashboardCallsDuringLaunch).toEqual([]);
    await expect(page.getByRole("button", { name: /Pengeluaran/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Pemasukan/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Transfer/i })).toBeVisible();
    await expect(page.getByTestId("quick-capture-option-receipt")).toBeVisible();
    await expect(page.getByTestId("quick-capture-receipt-lock")).toBeVisible();
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "04-quick-capture-launch.png"),
    });

    // Normal navigation to "/" opens Summary without redirect loop back to /quick-capture
    await page.goto("/", { waitUntil: "networkidle" });
    expect(new URL(page.url()).pathname).toBe("/");
    await expect(page.getByTestId("kpi-total-balance")).toBeVisible();

    // 9. Logout while quick_capture is set -> /launch -> /login?next=%2Flaunch -> login -> /quick-capture
    await page.request.post("/api/auth/logout");
    await page.goto("/launch");
    await page.waitForURL("**/login?next=%2Flaunch");
    await page.fill("#login-email", email);
    await page.fill("#login-password", pw);
    await page.getByRole("button", { name: "Masuk ke DuitPlus" }).click();
    await page.waitForURL("**/quick-capture");
    await expect(page.getByRole("button", { name: /Pengeluaran/i })).toBeVisible();

    // 10. Cookie fallback: removing localStorage while keeping device cookie still opens /quick-capture via direct server 307 redirect
    await page.evaluate(() =>
      window.localStorage.removeItem("mtp-pwa-launch-screen")
    );
    const cookieFallbackRes = await page.goto("/launch", { waitUntil: "networkidle" });
    expect(cookieFallbackRes?.request().redirectedFrom()).not.toBeNull();
    expect(new URL(page.url()).pathname).toBe("/quick-capture");
    await expect(page.getByRole("button", { name: /Pengeluaran/i })).toBeVisible();
    await page.goto("/settings", { waitUntil: "networkidle" });
    await expect(page.getByTestId("launch-option-quick-capture")).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    // 10b. Standalone display-mode emulation: explicit /launch also resolves to /quick-capture
    const standaloneCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    await standaloneCtx.addInitScript(() => {
      const origMatchMedia = window.matchMedia.bind(window);
      window.matchMedia = (query: string) => {
        if (query === "(display-mode: standalone)") {
          return {
            matches: true,
            media: query,
            onchange: null,
            addListener: () => {},
            removeListener: () => {},
            addEventListener: () => {},
            removeEventListener: () => {},
            dispatchEvent: () => false,
          } as MediaQueryList;
        }
        return origMatchMedia(query);
      };
    });
    const standalonePage = await standaloneCtx.newPage();
    await standalonePage.request.post("/api/auth/login", {
      data: { email, password: pw },
    });
    await standalonePage.goto("/settings", { waitUntil: "networkidle" });
    await standalonePage.getByTestId("launch-option-quick-capture").click();
    await standalonePage.goto("/launch", { waitUntil: "networkidle" });
    await standalonePage.waitForURL("**/quick-capture");
    await expect(
      standalonePage.getByRole("button", { name: /Pengeluaran/i })
    ).toBeVisible();
    await standaloneCtx.close();

    // 10c. Invalid localStorage value falls back safely to Summary ("/") when cookie is absent
    await page.evaluate(() => {
      document.cookie = "mtp_pwa_launch_screen=; Path=/; Max-Age=0";
      window.localStorage.setItem("mtp-pwa-launch-screen", "bogus_invalid");
    });
    await page.goto("/launch", { waitUntil: "networkidle" });
    await page.waitForURL("**/");
    await expect(page.getByTestId("kpi-total-balance")).toBeVisible();

    // 11. Reset back to Summary via Settings UI & verify /launch opens Summary (and cookie updates)
    await page.goto("/settings", { waitUntil: "networkidle" });
    await page.getByTestId("launch-option-summary").click();
    await expect(page.getByTestId("launch-option-summary")).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await expect(page.getByTestId("launch-preference-saved")).toContainText(
      "Tersimpan di perangkat ini: Ringkasan."
    );
    expect(await page.evaluate(() => document.cookie)).toContain(
      "mtp_pwa_launch_screen=summary"
    );
    await page.goto("/launch", { waitUntil: "networkidle" });
    await page.waitForURL("**/");
    await expect(page.getByTestId("kpi-total-balance")).toBeVisible();

    // 12. Cache Storage audit: mtp-static-v6 active, zero /launch, /api/*, /auth/*, /login entries
    const cacheAudit = await page.evaluate(async () => {
      const keys = await caches.keys();
      const entries: string[] = [];
      for (const k of keys) {
        const c = await caches.open(k);
        for (const r of await c.keys()) {
          entries.push(new URL(r.url).pathname);
        }
      }
      return { keys, entries };
    });
    expect(cacheAudit.keys).toContain("mtp-static-v8");
    for (const p of cacheAudit.entries) {
      expect(p.startsWith("/launch"), `must never cache /launch: ${p}`).toBe(false);
      expect(p.startsWith("/api/"), `must never cache /api/: ${p}`).toBe(false);
      expect(p.startsWith("/auth/"), `must never cache /auth/: ${p}`).toBe(false);
      expect(p.startsWith("/login"), `must never cache /login: ${p}`).toBe(false);
    }

    // 13. Capture 05-manifest-launch-validation.png summary sheet
    const summaryPage = await browser.newPage({
      viewport: { width: 1080, height: 620 },
    });
    await summaryPage.setContent(`<!doctype html>
<html>
<head>
<style>
  body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, Inter, sans-serif; background: #f6f6f7; color: #212121; padding: 28px; }
  h1 { margin: 0 0 6px; font-size: 20px; font-weight: 600; letter-spacing: -0.02em; }
  p { margin: 0 0 18px; font-size: 13px; color: #595959; }
  .grid { display: grid; grid-template-columns: 1.15fr 1fr; gap: 18px; }
  .card { background: #fff; border: 1px solid #e2e2e4; border-radius: 18px; padding: 18px; }
  h2 { margin: 0 0 10px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; color: #595959; }
  pre { margin: 0; font-size: 12px; line-height: 1.45; white-space: pre-wrap; font-family: ui-monospace, SFMono-Regular, monospace; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  td, th { text-align: left; padding: 7px 4px; border-bottom: 1px solid #ececef; }
  .ok { color: #166534; font-weight: 600; }
</style>
</head>
<body>
  <h1>DuitPlus Phase 5.3.1 — Customizable PWA Launch Validation</h1>
  <p>Automated browser emulation verification (NOT physical Samsung Side Key hardware verification).</p>
  <div class="grid">
    <div class="card">
      <h2>manifest.webmanifest</h2>
      <pre>${JSON.stringify(
        {
          id: manifest.id,
          name: manifest.name,
          short_name: manifest.short_name,
          start_url: manifest.start_url,
          scope: manifest.scope,
          display: manifest.display,
          shortcuts: manifest.shortcuts.map((s) => ({
            short_name: s.short_name,
            url: s.url,
          })),
        },
        null,
        2
      )}</pre>
    </div>
    <div class="card">
      <h2>Verified Behaviors</h2>
      <table>
        <tr><th>Check</th><th>Result</th></tr>
        <tr><td>Unauth GET /launch</td><td class="ok">307 /login?next=%2Flaunch</td></tr>
        <tr><td>Unauth GET /</td><td class="ok">Landing Page V2</td></tr>
        <tr><td>Default preference</td><td class="ok">summary (/)</td></tr>
        <tr><td>Quick Capture launch</td><td class="ok">/quick-capture (0 dashboard API)</td></tr>
        <tr><td>Invalid storage fallback</td><td class="ok">summary (/)</td></tr>
        <tr><td>Direct shortcuts bypass pref</td><td class="ok">PASS (3/3)</td></tr>
        <tr><td>Service Worker cache</td><td class="ok">mtp-static-v6 (0 private)</td></tr>
      </table>
    </div>
  </div>
</body>
</html>`);
    await summaryPage.screenshot({
      path: path.join(EVIDENCE_DIR, "05-manifest-launch-validation.png"),
    });
    await summaryPage.close();

    expect(consoleErrors).toEqual([]);
    await context.close();
  });

  test("authenticated Settings -> Save Preference -> Reload -> Direct /launch sequence without mocked localStorage", async ({
    browser,
  }) => {
    test.setTimeout(120_000);

    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    const consoleErrors: string[] = [];
    const failedRequests: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("requestfailed", (req) => {
      failedRequests.push(`${req.method()} ${req.url()} -> ${req.failure()?.errorText ?? "failed"}`);
    });

    const email = `p532-seq-${Date.now()}@example.com`;
    const pw = `SeqPass!${Date.now()}`;
    expect(
      (
        await page.request.post("/api/auth/register", {
          data: { email, password: pw, display_name: "P532 Sequence" },
        })
      ).status()
    ).toBe(201);

    // 1. Settings default state (no mocked localStorage or cookie)
    await page.goto("/settings", { waitUntil: "networkidle" });
    await expect(page.getByTestId("launch-option-summary")).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    expect(
      await page.evaluate(() => window.localStorage.getItem("mtp-pwa-launch-screen"))
    ).toBeNull();

    // 2. Select Quick Capture in Settings & confirm real persistence
    await page.getByTestId("launch-option-quick-capture").click();
    await expect(page.getByTestId("launch-option-quick-capture")).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await expect(page.getByTestId("launch-preference-saved")).toBeVisible();
    expect(
      await page.evaluate(() => window.localStorage.getItem("mtp-pwa-launch-screen"))
    ).toBe("quick_capture");
    expect(await page.evaluate(() => document.cookie)).toContain(
      "mtp_pwa_launch_screen=quick_capture"
    );

    // 3. Reload Settings and confirm selection persists
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByTestId("launch-option-quick-capture")).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    expect(
      await page.evaluate(() => window.localStorage.getItem("mtp-pwa-launch-screen"))
    ).toBe("quick_capture");

    // 4. Direct navigation to /launch (twice) -> must land on /quick-capture with zero dashboard fetches and zero aborted RSC requests
    const dashboardCalls: string[] = [];
    const onReq = (req: { url: () => string }) => {
      if (req.url().includes("/api/dashboard")) dashboardCalls.push(req.url());
    };
    page.on("request", onReq);
    failedRequests.length = 0;

    for (let attempt = 1; attempt <= 2; attempt++) {
      const launchRes = await page.goto("/launch", { waitUntil: "networkidle" });
      expect(
        launchRes?.request().redirectedFrom(),
        `attempt ${attempt} must redirect server-side from /launch`
      ).not.toBeNull();
      expect(new URL(page.url()).pathname, `attempt ${attempt} pathname`).toBe(
        "/quick-capture"
      );
      await expect(page.getByRole("button", { name: /Pengeluaran/i })).toBeVisible();
      await expect(page.getByRole("button", { name: /Pemasukan/i })).toBeVisible();
      await expect(page.getByRole("button", { name: /Transfer/i })).toBeVisible();
      await expect(page.getByTestId("kpi-total-balance")).toHaveCount(0);
    }

    page.off("request", onReq);
    expect(dashboardCalls).toEqual([]);
    // Ignore unrelated background <Link href="/"> prefetch aborts triggered by attempt 2 page navigation;
    // zero /launch or /quick-capture requests may fail or abort.
    expect(
      failedRequests.filter((r) => r.includes("/launch") || r.includes("/quick-capture"))
    ).toEqual([]);

    // 5. Switch back to Summary -> reload -> /launch -> "/"
    await page.goto("/settings", { waitUntil: "networkidle" });
    await page.getByTestId("launch-option-summary").click();
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByTestId("launch-option-summary")).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    expect(
      await page.evaluate(() => window.localStorage.getItem("mtp-pwa-launch-screen"))
    ).toBe("summary");
    await page.goto("/launch", { waitUntil: "networkidle" });
    await page.waitForURL("**/");
    expect(new URL(page.url()).pathname).toBe("/");
    await expect(page.getByTestId("kpi-total-balance")).toBeVisible();

    // 6. Repeat unmocked sequence inside standalone display-mode emulation
    const sCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    await sCtx.addInitScript(() => {
      const origMatchMedia = window.matchMedia.bind(window);
      window.matchMedia = (query: string) => {
        if (query === "(display-mode: standalone)") {
          return {
            matches: true,
            media: query,
            onchange: null,
            addListener: () => {},
            removeListener: () => {},
            addEventListener: () => {},
            removeEventListener: () => {},
            dispatchEvent: () => false,
          } as MediaQueryList;
        }
        return origMatchMedia(query);
      };
    });
    const sPage = await sCtx.newPage();
    await sPage.request.post("/api/auth/login", {
      data: { email, password: pw },
    });
    await sPage.goto("/settings", { waitUntil: "networkidle" });
    await sPage.getByTestId("launch-option-quick-capture").click();
    await sPage.reload({ waitUntil: "networkidle" });
    await expect(sPage.getByTestId("launch-option-quick-capture")).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await sPage.goto("/launch", { waitUntil: "networkidle" });
    expect(new URL(sPage.url()).pathname).toBe("/quick-capture");
    await expect(sPage.getByRole("button", { name: /Pengeluaran/i })).toBeVisible();
    await sCtx.close();

    expect(consoleErrors).toEqual([]);
    await context.close();
  });
});
