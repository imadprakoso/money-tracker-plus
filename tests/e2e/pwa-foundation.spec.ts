import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";

const EVIDENCE_DIR =
  "/Users/imadprakoso/.gemini/antigravity/brain/6904e7aa-c695-4d11-8631-bc9830bfa008/phase5-1-evidence";

test.describe("Phase 5.1 — First-Party PWA Foundation", () => {
  test("serves valid manifest/icons/sw headers, caches zero private/API/HTML data, handles install entry & standalone mode across light/dark & ID/EN", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    // 1. Manifest & headers check
    const manifestRes = await page.request.get("/manifest.webmanifest");
    expect(manifestRes.status()).toBe(200);
    expect(manifestRes.headers()["content-type"] ?? "").toContain("application/manifest+json");
    const manifest = (await manifestRes.json()) as {
      id: string;
      name: string;
      short_name: string;
      start_url: string;
      scope: string;
      display: string;
      icons: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
    };
    expect(manifest.id).toBe("/");
    expect(manifest.name).toBe("DuitPlus");
    expect(manifest.short_name).toBe("DuitPlus");
    expect(manifest.start_url).toBe("/launch");
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("standalone");

    // 2. All icon assets resolve HTTP 200
    const iconCheckResults: Array<{ src: string; status: number; type: string; sizes: string; purpose?: string }> = [];
    for (const icon of manifest.icons) {
      const r = await page.request.get(icon.src);
      expect(r.status(), `icon ${icon.src} should return 200`).toBe(200);
      iconCheckResults.push({
        src: icon.src,
        status: r.status(),
        type: icon.type,
        sizes: icon.sizes,
        purpose: icon.purpose,
      });
    }
    const appleRes = await page.request.get("/icons/apple-touch-icon.png");
    expect(appleRes.status()).toBe(200);

    // 3. Service Worker headers check
    const swRes = await page.request.get("/sw.js");
    expect(swRes.status()).toBe(200);
    expect(swRes.headers()["cache-control"] ?? "").toContain("no-store");
    const swText = await swRes.text();
    expect(swText).toContain('const CACHE_NAME = "mtp-static-v8"');

    // 4. Register user, log in, visit Summary/Transactions/Settings to populate SW caches
    const email = `pwa-p51-${Date.now()}@example.com`;
    const pw = `PwaPass!${Date.now()}`;
    const regRes = await page.request.post("/api/auth/register", {
      data: { email, password: pw, display_name: "PWA QA" },
    });
    expect(regRes.status()).toBe(201);

    await page.goto("/", { waitUntil: "networkidle" });
    await page.evaluate(async () => {
      if ("serviceWorker" in navigator) {
        await navigator.serviceWorker.ready;
      }
    });
    await page.goto("/transactions", { waitUntil: "networkidle" });
    await page.goto("/settings", { waitUntil: "networkidle" });

    // Confirm Phase 4.5 skip link is NOT auto-focused
    const skipIsHidden = await page.evaluate(() => {
      const el = document.querySelector('a[href="#main-content"]');
      if (!el) return true;
      const r = el.getBoundingClientRect();
      return document.activeElement !== el && r.width <= 1 && r.height <= 1;
    });
    expect(skipIsHidden).toBe(true);

    // 5. Audit Cache Storage: ZERO /api/*, /auth/*, /login, HTML, or RSC entries cached!
    const cacheAudit = await page.evaluate(async () => {
      const keys = await caches.keys();
      const entries: string[] = [];
      for (const k of keys) {
        const c = await caches.open(k);
        const reqs = await c.keys();
        for (const r of reqs) {
          entries.push(r.url);
        }
      }
      return { keys, entries };
    });
    for (const url of cacheAudit.entries) {
      const p = new URL(url).pathname;
      expect(p.startsWith("/api/"), `must never cache API: ${url}`).toBe(false);
      expect(p.startsWith("/auth/"), `must never cache auth: ${url}`).toBe(false);
      expect(p.startsWith("/login"), `must never cache login: ${url}`).toBe(false);
      expect(
        p.startsWith("/_next/static/") ||
          p === "/manifest.webmanifest" ||
          p === "/offline-capture" ||
          p === "/icon.svg" ||
          p.startsWith("/icons/"),
        `only allowlisted static assets may be cached: ${url}`
      ).toBe(true);
    }

    // 6. Settings install entry (canonical via Guide Hub; manual fallback when beforeinstallprompt is absent)
    await page.getByTestId("guide-entry-install").click();
    const installView = page.getByTestId("guide-view-install");
    await expect(installView).toBeVisible();
    await expect(installView).toContainText(/Buka menu browser|Klik ikon instal/);
    await page.waitForTimeout(240);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "01-pwa-install-entry-light.png"),
    });

    // Dark mode Settings screenshot
    await page.keyboard.press("Escape");
    await expect(installView).toHaveCount(0);
    await page.getByRole("button", { name: /Gunakan tema gelap/i }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.waitForTimeout(200);
    await page.getByTestId("guide-entry-install").click();
    await page.waitForTimeout(240);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "02-pwa-install-entry-dark.png"),
    });
    await page.keyboard.press("Escape");
    await expect(installView).toHaveCount(0);

    // Synthetic beforeinstallprompt flow: no unsolicited prompt, user click triggers prompt()
    await page.evaluate(() => {
      (window as unknown as { __pwaPromptCalls: number }).__pwaPromptCalls = 0;
      const evt = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
        platforms: ["web"],
        userChoice: Promise.resolve({ outcome: "dismissed", platform: "web" }),
        prompt: async () => {
          (window as unknown as { __pwaPromptCalls: number }).__pwaPromptCalls += 1;
        },
      });
      window.dispatchEvent(evt);
    });
    await page.getByTestId("guide-entry-install").click();
    const installBtn = page.getByTestId("guide-install-native-btn");
    await expect(installBtn).toBeVisible();
    expect(
      await page.evaluate(() => (window as unknown as { __pwaPromptCalls: number }).__pwaPromptCalls)
    ).toBe(0);
    await installBtn.click();
    await expect(page.getByTestId("guide-view-install")).toContainText(/Pemasangan dibatalkan/i);
    expect(
      await page.evaluate(() => (window as unknown as { __pwaPromptCalls: number }).__pwaPromptCalls)
    ).toBe(1);

    // EN localization check
    await page.evaluate(() => window.localStorage.setItem("mtp-language", "en"));
    await page.reload({ waitUntil: "networkidle" });
    await page.getByTestId("guide-entry-install").click();
    await expect(page.getByTestId("guide-view-install")).toContainText("Select Install DuitPlus.");
    await page.evaluate(() => window.localStorage.setItem("mtp-language", "id"));
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /Use light theme|Gunakan tema terang/i }).click();

    // 7. Standalone display mode emulation: hides install CTA & preserves responsive mobile UI
    const standaloneCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      reducedMotion: "no-preference",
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
    await standalonePage.goto("/", { waitUntil: "networkidle" });
    await expect(standalonePage.getByTestId("kpi-total-balance")).toBeVisible();
    await standalonePage.screenshot({
      path: path.join(EVIDENCE_DIR, "03-pwa-standalone-mobile-light.png"),
    });

    // Dark mode standalone mobile screenshot
    await standalonePage.getByRole("button", { name: /Gunakan tema gelap/i }).click();
    await expect(standalonePage.locator("html")).toHaveClass(/dark/);
    await standalonePage.waitForTimeout(200);
    await standalonePage.screenshot({
      path: path.join(EVIDENCE_DIR, "04-pwa-standalone-mobile-dark.png"),
    });

    // Settings inside standalone MUST hide the install entry
    await standalonePage.goto("/settings", { waitUntil: "networkidle" });
    await expect(standalonePage.getByTestId("guide-entry-install")).toHaveCount(0);

    // Responsive overflow sweep on standalone authenticated Summary
    for (const width of [320, 375, 390, 430, 768, 1440]) {
      await standalonePage.setViewportSize({ width, height: 844 });
      await standalonePage.goto("/", { waitUntil: "domcontentloaded" });
      await standalonePage.waitForTimeout(150);
      const overflow = await standalonePage.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1
      );
      expect(overflow, `standalone Summary overflow at ${width}px`).toBe(false);
    }

    // Logout removes access to private routes (fail-closed)
    await standalonePage.request.post("/api/auth/logout");
    await standalonePage.goto("/transactions");
    await standalonePage.waitForURL("**/login");
    await standalonePage.goto("/settings");
    await standalonePage.waitForURL("**/login");
    await standaloneCtx.close();

    // 8. Capture 06-pwa-manifest-verification.png summary sheet
    const summaryPage = await browser.newPage({ viewport: { width: 1080, height: 640 } });
    await summaryPage.setContent(`<!doctype html>
<html>
<head>
<style>
  body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, Inter, sans-serif; background: #f6f6f7; color: #212121; padding: 28px; }
  h1 { margin: 0 0 6px; font-size: 20px; font-weight: 600; letter-spacing: -0.02em; }
  p { margin: 0 0 18px; font-size: 13px; color: #595959; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
  .card { background: #fff; border: 1px solid #e2e2e4; border-radius: 18px; padding: 18px; }
  h2 { margin: 0 0 10px; font-size: 13px; text-transform: uppercase; letter-spacing: 0.04em; color: #595959; }
  pre { margin: 0; font-size: 12px; line-height: 1.5; white-space: pre-wrap; word-break: break-word; font-family: ui-monospace, SFMono-Regular, monospace; }
  .ok { color: #166534; font-weight: 600; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  td, th { text-align: left; padding: 6px 4px; border-bottom: 1px solid #ececef; }
</style>
</head>
<body>
  <h1>DuitPlus Phase 5.1 — Manifest & Cache Safety Verification (Local Build)</h1>
  <p>Note: Browser emulation verification (not physical Android hardware installation).</p>
  <div class="grid">
    <div class="card">
      <h2>manifest.webmanifest (HTTP 200)</h2>
      <pre>${JSON.stringify(manifest, null, 2)}</pre>
    </div>
    <div class="card">
      <h2>Asset & Service Worker Checks</h2>
      <table>
        <tr><th>Asset</th><th>Status</th><th>Detail</th></tr>
        ${iconCheckResults
          .map(
            (i) =>
              `<tr><td>${i.src}</td><td class="ok">${i.status}</td><td>${i.sizes} (${i.purpose ?? "any"})</td></tr>`
          )
          .join("")}
        <tr><td>/icons/apple-touch-icon.png</td><td class="ok">${appleRes.status()}</td><td>180x180 (apple)</td></tr>
        <tr><td>/sw.js</td><td class="ok">${swRes.status()}</td><td>no-cache, no-store</td></tr>
      </table>
      <h2 style="margin-top:16px;">Cache Storage Audit</h2>
      <pre>Caches: ${JSON.stringify(cacheAudit.keys)}
Cached entries: ${cacheAudit.entries.length}
API/Auth/Login/HTML entries: 0 (PASS)</pre>
    </div>
  </div>
</body>
</html>`);
    await summaryPage.screenshot({
      path: path.join(EVIDENCE_DIR, "06-pwa-manifest-verification.png"),
    });
    await summaryPage.close();

    expect(consoleErrors).toEqual([]);
    await context.close();
  });
});
