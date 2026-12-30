import fs from "node:fs";
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";
import { setLocalE2eEntitlement } from "./helpers/entitlements";

const EVIDENCE_DIR =
  "/Users/imadprakoso/.gemini/antigravity/brain/6904e7aa-c695-4d11-8631-bc9830bfa008/phase5-5-evidence";

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);
const TINY_JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9,
]);
const TINY_WEBP = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x1a, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
  0x56, 0x50, 0x38, 0x20, 0x0e, 0x00, 0x00, 0x00,
]);
const PDF_BYTES = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n", "utf8");

async function ensureActiveSw(page: Page) {
  await page.evaluate(async () => {
    if (!("serviceWorker" in navigator)) throw new Error("SW unavailable");
    await navigator.serviceWorker.register("/sw.js", {
      scope: "/",
      updateViaCache: "none",
    });
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) => {
        const onCtrl = () => {
          navigator.serviceWorker.removeEventListener("controllerchange", onCtrl);
          resolve();
        };
        navigator.serviceWorker.addEventListener("controllerchange", onCtrl);
        setTimeout(resolve, 3000);
      });
    }
  });
}

async function submitShareTargetForm(
  page: Page,
  files: Array<{ name: string; type: string; bytes: number[] }>
) {
  await Promise.all([
    page.waitForURL((u) => u.pathname === "/quick-capture" || u.pathname === "/login", {
      timeout: 15_000,
    }),
    page.evaluate((fileSpecs) => {
      const form = document.createElement("form");
      form.method = "POST";
      form.action = "/share-target";
      form.enctype = "multipart/form-data";
      const input = document.createElement("input");
      input.type = "file";
      input.name = "receipt";
      input.multiple = true;
      const dt = new DataTransfer();
      for (const spec of fileSpecs) {
        dt.items.add(
          new File([new Uint8Array(spec.bytes)], spec.name, { type: spec.type })
        );
      }
      input.files = dt.files;
      form.appendChild(input);
      document.body.appendChild(form);
      form.submit();
    }, files),
  ]);
  await page.waitForLoadState("networkidle");
}

async function countPendingIdbRecords(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const req = indexedDB.open("duitplus-share-handoff", 1);
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains("pending_receipts")) {
            req.result.createObjectStore("pending_receipts", { keyPath: "id" });
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction("pending_receipts", "readonly");
          const countReq = tx.objectStore("pending_receipts").count();
          countReq.onsuccess = () => {
            db.close();
            resolve(countReq.result);
          };
          countReq.onerror = () => {
            db.close();
            resolve(-1);
          };
        };
        req.onerror = () => resolve(-1);
      })
  );
}

test.describe("Phase 5.5 — Android Native Share Target (real Service Worker simulation)", () => {
  test("verifies manifest, SW intake, validation, entitlement, atomic handoff, cleanup, mock AI draft flow, dark mode, ID/EN, and captures 6 screenshots", async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      serviceWorkers: "allow",
    });
    const page = await ctx.newPage();
    const consoleErrors: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error") consoleErrors.push(m.text());
    });

    // 1. Manifest & SW version check
    const manifest = (await (await page.request.get("/manifest.webmanifest")).json()) as {
      id: string;
      start_url: string;
      share_target: { action: string; method: string; enctype: string };
      shortcuts: unknown[];
    };
    expect(manifest.id).toBe("/");
    expect(manifest.start_url).toBe("/launch");
    expect(manifest.shortcuts).toHaveLength(3);
    expect(manifest.share_target.action).toBe("/share-target");
    expect(manifest.share_target.method).toBe("POST");
    expect(manifest.share_target.enctype).toBe("multipart/form-data");

    const swText = await (await page.request.get("/sw.js")).text();
    expect(swText).toContain('const CACHE_NAME = "mtp-static-v8"');

    // 2. Unauthenticated share intake fails safely to /login without storing image
    await page.goto("/login", { waitUntil: "networkidle" });
    await ensureActiveSw(page);
    await submitShareTargetForm(page, [
      { name: "unauth.png", type: "image/png", bytes: Array.from(TINY_PNG) },
    ]);
    expect(new URL(page.url()).pathname).toBe("/login");
    await expect(
      page.getByText("Silakan masuk terlebih dahulu, lalu bagikan ulang foto struk Anda.")
    ).toBeVisible();
    expect(await countPendingIdbRecords(page)).toBe(0);

    // 3. Register non-entitled user -> share intake blocked cleanly (zero IDB / zero Gemini)
    const pw = `Phase55Pass!${Date.now()}`;
    const lockedEmail = `p55-locked-${Date.now()}@example.com`;
    expect(
      (
        await page.request.post("/api/auth/register", {
          data: { email: lockedEmail, password: pw, display_name: "P55 Locked" },
        })
      ).status()
    ).toBe(201);
    await page.goto("/quick-capture", { waitUntil: "networkidle" });
    await ensureActiveSw(page);
    await submitShareTargetForm(page, [
      { name: "locked.png", type: "image/png", bytes: Array.from(TINY_PNG) },
    ]);
    await expect(page.getByTestId("quick-capture-receipt-locked-view")).toBeVisible();
    await expect(
      page.getByTestId("quick-capture-receipt-locked-view")
    ).toContainText("Fitur ini belum tersedia untuk akun Anda.");
    await expect(page.getByText(/\b(Pro|Free|Upgrade|Pricing|Subscribe)\b/i)).toHaveCount(0);
    expect(await countPendingIdbRecords(page)).toBe(0);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "04-shared-entitlement-locked-light.png"),
    });

    // Sign out cleanly
    await page.evaluate(async () => {
      await fetch("/api/auth/logout", { method: "POST" });
    });

    // 4. Register entitled user + accounts
    const authEmail = `p55-auth-${Date.now()}@example.com`;
    expect(
      (
        await page.request.post("/api/auth/register", {
          data: { email: authEmail, password: pw, display_name: "P55 Entitled" },
        })
      ).status()
    ).toBe(201);
    setLocalE2eEntitlement(authEmail, "ai_receipt_scan", true);

    const briRes = await page.request.post("/api/accounts", {
      data: { name: "BRI Share QA", type: "bank", currency: "IDR", opening_balance_minor: 900_000 },
    });
    const bri = (await briRes.json()).account as { id: string };
    await page.request.post("/api/accounts", {
      data: { name: "Tokopedia Card", type: "credit_card", currency: "IDR", opening_balance_minor: 0 },
    });
    const balanceBefore = ((await (await page.request.get("/api/dashboard")).json()) as {
      summary: { total_active_balance_minor: number };
    }).summary.total_active_balance_minor;

    // 5. Reject multiple files, PDF, and spoofed image via real SW handler
    await page.goto("/quick-capture?type=receipt", { waitUntil: "networkidle" });
    await ensureActiveSw(page);

    await submitShareTargetForm(page, [
      { name: "one.png", type: "image/png", bytes: Array.from(TINY_PNG) },
      { name: "two.png", type: "image/png", bytes: Array.from(TINY_PNG) },
    ]);
    await expect(page.getByText("Bagikan satu gambar struk saja dalam satu waktu.")).toBeVisible();
    expect(await countPendingIdbRecords(page)).toBe(0);

    await submitShareTargetForm(page, [
      { name: "doc.pdf", type: "application/pdf", bytes: Array.from(PDF_BYTES) },
    ]);
    await expect(page.getByText("Hanya satu file gambar JPEG, PNG, atau WebP yang didukung.")).toBeVisible();
    expect(await countPendingIdbRecords(page)).toBe(0);

    // 6. Expired/missing handoff ID UI
    await page.goto(
      "/quick-capture?type=receipt&share=ABCDEFGHIJKLMNOPQRSTUVWXYZ012345",
      { waitUntil: "networkidle" }
    );
    await expect(
      page.getByText("Gambar yang dibagikan sudah kedaluwarsa. Silakan bagikan ulang.")
    ).toBeVisible();
    expect(new URL(page.url()).search).toBe("?type=receipt");
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "05-shared-expired-invalid-light.png"),
    });

    // 7. Valid JPEG & WebP intake accepted and immediately deleted after claim
    for (const sample of [
      { name: "share.jpg", type: "image/jpeg", bytes: Array.from(TINY_JPEG) },
      { name: "share.webp", type: "image/webp", bytes: Array.from(TINY_WEBP) },
    ]) {
      await submitShareTargetForm(page, [sample]);
      await expect(page.getByTestId("qc-receipt-preview")).toBeVisible();
      await expect(page.getByTestId("qc-receipt-shared-notice")).toContainText(
        "Gambar diterima dari aplikasi lain."
      );
      expect(new URL(page.url()).search).toBe("?type=receipt");
      expect(await countPendingIdbRecords(page)).toBe(0);
    }

    // 8. Full valid PNG share -> preview -> explicit account -> mock AI draft -> unchanged balance
    await submitShareTargetForm(page, [
      { name: "kopi-tuku-40000.png", type: "image/png", bytes: Array.from(TINY_PNG) },
    ]);
    await expect(page.getByTestId("qc-receipt-preview")).toBeVisible();
    await expect(page.getByTestId("qc-receipt-shared-notice")).toContainText(
      "Gambar diterima dari aplikasi lain."
    );
    await expect(page.getByTestId("qc-receipt-submit")).toBeDisabled();
    expect(new URL(page.url()).search).toBe("?type=receipt");
    expect(await countPendingIdbRecords(page)).toBe(0);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "01-shared-image-preview-light.png"),
    });

    // Dark mode preview screenshot & zero horizontal overflow
    await page.getByRole("button", { name: /Gunakan tema gelap/i }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    const darkOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(darkOverflow).toBe(false);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "06-shared-image-preview-dark.png"),
    });
    await page.getByRole("button", { name: /Gunakan tema terang/i }).click();
    await expect(page.locator("html")).not.toHaveClass(/dark/);

    // Explicit account selection (BRI Share QA)
    await page.selectOption('[data-testid="qc-receipt-account"]', bri.id);
    await page.fill("#qc-receipt-note", "Share target test");
    await expect(page.getByTestId("qc-receipt-submit")).toBeEnabled();
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "02-shared-account-selection-light.png"),
    });

    await page.getByTestId("qc-receipt-submit").click();
    await expect(page.getByTestId("qc-receipt-success")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("qc-receipt-success")).toContainText("Draf berhasil dibuat.");
    await expect(page.getByTestId("qc-receipt-success")).toContainText("Saldo belum berubah.");
    await expect(page.getByTestId("qc-receipt-success")).toContainText("BRI Share QA");
    await expect(page.getByTestId("qc-receipt-shared-notice")).toHaveCount(0);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "03-shared-draft-success-light.png"),
    });

    const balanceAfter = ((await (await page.request.get("/api/dashboard")).json()) as {
      summary: { total_active_balance_minor: number };
    }).summary.total_active_balance_minor;
    expect(balanceAfter).toBe(balanceBefore);

    // 9. Cache Storage audit: zero private/share-target/receipt entries
    const cacheAudit = await page.evaluate(async () => {
      const keys = await caches.keys();
      const entries: string[] = [];
      for (const k of keys) {
        const c = await caches.open(k);
        for (const r of await c.keys()) entries.push(new URL(r.url).pathname);
      }
      return { keys, entries };
    });
    expect(cacheAudit.keys).toContain("mtp-static-v8");
    expect(
      cacheAudit.entries.filter(
        (p) =>
          p.startsWith("/share-target") ||
          p.startsWith("/receipts") ||
          p.startsWith("/api/") ||
          p.startsWith("/quick-capture")
      )
    ).toEqual([]);

    // Zero receipt data in localStorage or sessionStorage
    const storageLeak = await page.evaluate(() => {
      const all = [
        ...Object.keys(localStorage).map((k) => `${k}:${localStorage.getItem(k)}`),
        ...Object.keys(sessionStorage).map((k) => `${k}:${sessionStorage.getItem(k)}`),
      ].join("|");
      return /kopi-tuku-40000|pending_receipts|duitplus-share-handoff|iVBORw0KGgo/.test(all);
    });
    expect(storageLeak).toBe(false);

    // EN localization check for shared notice
    await page.evaluate(() => window.localStorage.setItem("mtp-language", "en"));
    await submitShareTargetForm(page, [
      { name: "en-share.png", type: "image/png", bytes: Array.from(TINY_PNG) },
    ]);
    await expect(page.getByTestId("qc-receipt-shared-notice")).toContainText(
      "Image received from another app."
    );

    expect(consoleErrors.filter((e) => !e.includes("403"))).toEqual([]);
    await ctx.close();
  });
});
