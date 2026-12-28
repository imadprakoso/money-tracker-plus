import { test, expect } from "@playwright/test";

function createDeferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

test.describe("Performance Hardening Phase 1", () => {
  test("starts protected page data concurrently while direct-load session validation is pending", async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const setupPage = await context.newPage();
    const email = `perf-direct-${Date.now()}@example.com`;
    const password = "PerfPass123!";

    await setupPage.goto("/login");
    await setupPage.getByRole("button", { name: "Daftar", exact: true }).first().click();
    await setupPage.locator("#login-display-name").fill("Perf Direct");
    await setupPage.getByLabel(/Email/i).fill(email);
    await setupPage.locator("#login-password").fill(password);
    await setupPage.locator('button[type="submit"]').click();
    await setupPage.waitForURL("**/");

    const accRes = await setupPage.request.post("/api/accounts", {
      data: {
        name: "Bank Perf Direct",
        type: "bank",
        currency: "IDR",
        opening_balance_minor: 500_000,
      },
    });
    expect(accRes.status()).toBe(201);
    await setupPage.close();

    const page = await context.newPage();
    const sessionGate = createDeferred();
    const sessionStarted = createDeferred();
    const dashboardStarted = createDeferred();
    let sessionReleased = false;
    let dashboardStartedBeforeSessionRelease = false;

    await page.route("**/api/auth/session", async (route) => {
      if (route.request().method() === "GET") {
        sessionStarted.resolve();
        await sessionGate.promise;
      }
      await route.continue();
    });

    page.on("request", (req) => {
      if (req.url().includes("/api/dashboard")) {
        if (!sessionReleased) {
          dashboardStartedBeforeSessionRelease = true;
        }
        dashboardStarted.resolve();
      }
    });

    try {
      await page.goto("/", { waitUntil: "commit" });
      await Promise.race([
        sessionStarted.promise,
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("Timed out waiting for /api/auth/session start")), 5000)
        ),
      ]);

      await Promise.race([
        dashboardStarted.promise,
        new Promise((_, reject) =>
          setTimeout(
            () => reject(new Error("WATERFALL: /api/dashboard did not start while /api/auth/session was held")),
            2500
          )
        ),
      ]);

      expect(dashboardStartedBeforeSessionRelease).toBe(true);
    } finally {
      sessionReleased = true;
      sessionGate.resolve();
    }

    await expect(page.getByTestId("kpi-total-balance")).toContainText("500.000");
    await page.unroute("**/api/auth/session");
    await page.close();
    await context.close();
  });

  test("starts dashboard data concurrently during post-login session refresh without bouncing back to login", async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    const email = `perf-login-${Date.now()}@example.com`;
    const password = "PerfPass123!";

    const regRes = await page.request.post("/api/auth/register", {
      data: {
        email,
        password,
        display_name: "Perf Login",
      },
    });
    expect(regRes.status()).toBe(201);
    await page.request.post("/api/accounts", {
      data: {
        name: "Bank Perf Login",
        type: "bank",
        currency: "IDR",
        opening_balance_minor: 750_000,
      },
    });
    // Logout so the login page starts unauthenticated
    await page.request.post("/api/auth/logout");

    let initialSessionCalls = 0;
    let holdNextSession = false;
    const postLoginSessionGate = createDeferred();
    const postLoginSessionStarted = createDeferred();
    const dashboardStarted = createDeferred();
    let postLoginSessionReleased = false;
    let dashboardStartedBeforeRefreshRelease = false;
    const navigationPaths: string[] = [];
    let postSubmitNavigationStart = 0;

    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) {
        navigationPaths.push(new URL(frame.url()).pathname);
      }
    });

    try {
      await page.route("**/api/auth/session", async (route) => {
        if (route.request().method() === "GET") {
          if (!holdNextSession) {
            initialSessionCalls += 1;
          } else {
            postLoginSessionStarted.resolve();
            await postLoginSessionGate.promise;
          }
        }
        await route.continue();
      });

      page.on("request", (req) => {
        if (holdNextSession && req.url().includes("/api/dashboard")) {
          if (!postLoginSessionReleased) {
            dashboardStartedBeforeRefreshRelease = true;
          }
          dashboardStarted.resolve();
        }
      });

      try {
        await page.goto("/login");
        await page.waitForLoadState("networkidle");
        expect(initialSessionCalls).toBe(1);

        holdNextSession = true;
        await page.getByLabel(/Email/i).fill(email);
        await page.locator("#login-password").fill(password);
        postSubmitNavigationStart = navigationPaths.length;
        await page.locator('button[type="submit"]').click();

        await Promise.race([
          postLoginSessionStarted.promise,
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error("Timed out waiting for post-login /api/auth/session")), 5000)
          ),
        ]);

        await Promise.race([
          dashboardStarted.promise,
          new Promise((_, reject) =>
            setTimeout(
              () => reject(new Error("WATERFALL: post-login /api/dashboard waited for /api/auth/session")),
              2500
            )
          ),
        ]);

        expect(dashboardStartedBeforeRefreshRelease).toBe(true);
        expect(new URL(page.url()).pathname).toBe("/");
        const heldPostSubmitPaths = navigationPaths.slice(postSubmitNavigationStart);
        expect(heldPostSubmitPaths).toContain("/");
        expect(heldPostSubmitPaths).not.toContain("/login");
      } finally {
        postLoginSessionReleased = true;
        postLoginSessionGate.resolve();
      }

      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByTestId("kpi-total-balance")).toContainText("750.000");
      const postSubmitNavigationPaths = navigationPaths.slice(postSubmitNavigationStart);
      expect(postSubmitNavigationPaths).toContain("/");
      expect(postSubmitNavigationPaths).not.toContain("/login");
      expect(postSubmitNavigationPaths[postSubmitNavigationPaths.length - 1]).toBe("/");
    } finally {
      postLoginSessionReleased = true;
      postLoginSessionGate.resolve();
      await page.unroute("**/api/auth/session").catch(() => {});
      await page.close().catch(() => {});
      await context.close().catch(() => {});
    }
  });

  test("ignores an older failed session response whose body resolves after a newer successful refresh", async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    const email = `perf-stale-error-${Date.now()}@example.com`;
    const password = "PerfPass123!";

    const regRes = await page.request.post("/api/auth/register", {
      data: { email, password, display_name: "Perf Stale Error" },
    });
    expect(regRes.status()).toBe(201);
    await page.request.post("/api/auth/logout");

    await page.addInitScript(() => {
      const controls = window as typeof window & {
        __staleSessionJsonStarted?: boolean;
        __releaseStaleSessionJson?: () => void;
      };
      const originalFetch = window.fetch.bind(window);
      let sessionGetCount = 0;
      let releaseJson!: () => void;
      const jsonGate = new Promise<void>((resolve) => {
        releaseJson = resolve;
      });
      controls.__staleSessionJsonStarted = false;
      controls.__releaseStaleSessionJson = () => releaseJson();

      window.fetch = async (...args) => {
        const input = args[0];
        const init = args[1];
        const rawUrl =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        const method = init?.method ?? (input instanceof Request ? input.method : "GET");
        const isSessionGet =
          method.toUpperCase() === "GET" &&
          new URL(rawUrl, window.location.href).pathname === "/api/auth/session";

        if (!isSessionGet || ++sessionGetCount !== 1) {
          return originalFetch(...args);
        }

        const response = new Response(JSON.stringify({ error: "stale session failure" }), {
          status: 503,
          headers: { "Content-Type": "application/json" },
        });
        const originalJson = response.json.bind(response);
        return new Proxy(response, {
          get(target, property) {
            if (property === "json") {
              return async () => {
                controls.__staleSessionJsonStarted = true;
                await jsonGate;
                return originalJson();
              };
            }
            const value = Reflect.get(target, property, target);
            return typeof value === "function" ? value.bind(target) : value;
          },
        });
      };
    });

    try {
      await page.goto("/login");
      await expect
        .poll(() => page.evaluate(() => Boolean((window as typeof window & { __staleSessionJsonStarted?: boolean }).__staleSessionJsonStarted)))
        .toBe(true);

      await page.getByLabel(/Email/i).fill(email);
      await page.locator("#login-password").fill(password);
      await page.locator('button[type="submit"]').click();
      await page.waitForURL("**/");
      await expect(page.getByTestId("kpi-total-balance")).toBeVisible();

      await page.evaluate(() =>
        (window as typeof window & { __releaseStaleSessionJson?: () => void }).__releaseStaleSessionJson?.()
      );
      await page.waitForTimeout(300);
      expect(new URL(page.url()).pathname).toBe("/");
    } finally {
      await page
        .evaluate(() =>
          (window as typeof window & { __releaseStaleSessionJson?: () => void }).__releaseStaleSessionJson?.()
        )
        .catch(() => {});
      await page.close().catch(() => {});
      await context.close().catch(() => {});
    }
  });

  test("logout invalidates an authenticated session response that is still parsing", async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    const email = `perf-logout-race-${Date.now()}@example.com`;

    const regRes = await page.request.post("/api/auth/register", {
      data: { email, password: "PerfPass123!", display_name: "Perf Logout Race" },
    });
    expect(regRes.status()).toBe(201);

    await page.addInitScript(() => {
      const controls = window as typeof window & {
        __logoutSessionJsonStarted?: boolean;
        __releaseLogoutSessionJson?: () => void;
      };
      const originalFetch = window.fetch.bind(window);
      let sessionGetCount = 0;
      let releaseJson!: () => void;
      const jsonGate = new Promise<void>((resolve) => {
        releaseJson = resolve;
      });
      controls.__logoutSessionJsonStarted = false;
      controls.__releaseLogoutSessionJson = () => releaseJson();

      window.fetch = async (...args) => {
        const input = args[0];
        const init = args[1];
        const rawUrl =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        const method = init?.method ?? (input instanceof Request ? input.method : "GET");
        const isSessionGet =
          method.toUpperCase() === "GET" &&
          new URL(rawUrl, window.location.href).pathname === "/api/auth/session";
        const response = await originalFetch(...args);

        if (!isSessionGet || ++sessionGetCount !== 1) {
          return response;
        }

        const originalJson = response.json.bind(response);
        return new Proxy(response, {
          get(target, property) {
            if (property === "json") {
              return async () => {
                controls.__logoutSessionJsonStarted = true;
                await jsonGate;
                return originalJson();
              };
            }
            const value = Reflect.get(target, property, target);
            return typeof value === "function" ? value.bind(target) : value;
          },
        });
      };
    });

    try {
      await page.goto("/");
      await expect
        .poll(() => page.evaluate(() => Boolean((window as typeof window & { __logoutSessionJsonStarted?: boolean }).__logoutSessionJsonStarted)))
        .toBe(true);

      await page.getByRole("button", { name: "Keluar", exact: true }).first().click();
      const logoutDialog = page.getByRole("dialog", { name: "Keluar dari akun?" });
      await expect(logoutDialog).toBeVisible();
      await logoutDialog.getByRole("button", { name: "Keluar", exact: true }).click();
      await page.waitForURL("**/login");

      await page.evaluate(() =>
        (window as typeof window & { __releaseLogoutSessionJson?: () => void }).__releaseLogoutSessionJson?.()
      );
      await page.waitForTimeout(300);
      expect(new URL(page.url()).pathname).toBe("/login");
    } finally {
      await page
        .evaluate(() =>
          (window as typeof window & { __releaseLogoutSessionJson?: () => void }).__releaseLogoutSessionJson?.()
        )
        .catch(() => {});
      await page.close().catch(() => {});
      await context.close().catch(() => {});
    }
  });

  test("keeps unauthenticated direct navigation and APIs fail-closed", async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const page = await context.newPage();

    const apiRes = await page.request.get("/api/dashboard");
    expect(apiRes.status()).toBe(401);
    const apiBody = await apiRes.json();
    expect(apiBody.summary).toBeUndefined();
    expect(apiBody.transactions).toBeUndefined();
    expect(apiBody.accounts).toBeUndefined();

    await page.goto("/");
    expect(new URL(page.url()).pathname).toBe("/");
    await expect(
      page.getByRole("heading", { level: 1, name: /Keuangan lebih teratur/i })
    ).toBeVisible();

    await page.goto("/transactions");
    await page.waitForURL("**/login");
    await expect(page.getByRole("heading", { name: "Money Tracker+" })).toBeVisible();

    await page.close();
    await context.close();
  });

  test("loads dashboard with one /api/dashboard request and zero duplicate /api/transactions or /api/accounts calls", async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const setupPage = await context.newPage();
    const email = `perf-dash-${Date.now()}@example.com`;

    const regRes = await setupPage.request.post("/api/auth/register", {
      data: { email, password: "PerfPass123!", display_name: "Perf Dash" },
    });
    expect(regRes.status()).toBe(201);

    const accRes = await setupPage.request.post("/api/accounts", {
      data: {
        name: "Bank Dedup QA",
        type: "bank",
        currency: "IDR",
        opening_balance_minor: 1_000_000,
      },
    });
    expect(accRes.status()).toBe(201);
    const { account } = await accRes.json();

    const catRes = await setupPage.request.post("/api/categories", {
      data: { name: "Kopi Dedup", kind: "expense" },
    });
    expect(catRes.status()).toBe(201);
    const { category } = await catRes.json();

    // Prior-month posted transaction for month selector check
    const prevRes = await setupPage.request.post("/api/transactions", {
      data: {
        type: "expense",
        status: "posted",
        account_id: account.id,
        category_id: category.id,
        amount_minor: 25_000,
        currency: "IDR",
        local_date: "2026-11-15",
        description: "Kopi Bulan Lalu",
        input_source: "manual",
      },
    });
    expect(prevRes.status()).toBe(201);

    // Current-month draft for post-refresh check
    const draftRes = await setupPage.request.post("/api/transactions", {
      data: {
        type: "expense",
        status: "draft",
        account_id: account.id,
        category_id: category.id,
        amount_minor: 45_000,
        currency: "IDR",
        local_date: "2026-12-20",
        description: "Draft Dedup QA",
        input_source: "manual",
      },
    });
    expect(draftRes.status()).toBe(201);
    await setupPage.close();

    const page = await context.newPage();
    let dashboardGets = 0;
    let transactionsGets = 0;
    let accountsGets = 0;

    page.on("request", (req) => {
      if (req.method() !== "GET") return;
      const url = new URL(req.url());
      if (url.pathname === "/api/dashboard") dashboardGets += 1;
      if (url.pathname === "/api/transactions") transactionsGets += 1;
      if (url.pathname === "/api/accounts") accountsGets += 1;
    });

    await page.goto("/");
    await expect(page.getByTestId("kpi-total-balance")).toContainText("975.000");

    // Capture exact initial dashboard load request counts
    const initialCounts = {
      dashboard: dashboardGets,
      transactions: transactionsGets,
      accounts: accountsGets,
    };
    console.log("DASHBOARD_INITIAL_REQUEST_COUNTS", JSON.stringify(initialCounts));

    expect(initialCounts.dashboard).toBe(1);
    expect(initialCounts.transactions).toBe(0);
    expect(initialCounts.accounts).toBe(0);

    // Month selector still derives keys from returned transactions (includes 2026-11)
    const monthSelect = page.locator("select").filter({ hasText: /Desember 2026|December 2026|2026-12/i }).first();
    await expect(monthSelect).toContainText(/November 2026|2026-11/i);

    // Recent transaction opens detail modal using dashboard payload accounts & categories
    await page.getByRole("button").filter({ hasText: "Kopi Bulan Lalu" }).first().click();
    const modal = page.locator("dialog[open]");
    await expect(modal).toBeVisible();
    await expect(modal).toContainText("Bank Dedup QA");
    await expect(modal).toContainText("Kopi Dedup");
    await page.keyboard.press("Escape");
    await expect(modal).toHaveCount(0);

    // Posting draft refreshes dashboard cleanly with zero duplicate tx/account GETs
    await page.getByRole("button", { name: "Posting" }).first().click();
    await expect(page.getByTestId("kpi-total-balance")).toContainText("930.000");
    expect(dashboardGets).toBe(2);
    expect(transactionsGets).toBe(0);
    expect(accountsGets).toBe(0);

    await page.close();
    await context.close();
  });
});
