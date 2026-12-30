// Conservative Service Worker for DuitPlus (Phase 5.6)
// STRICT ALLOWLIST ONLY: caches versioned immutable static chunks, public icons,
// network-first manifest.webmanifest, and the generic public /offline-capture shell
// (plus its exact referenced /_next/static/ JS/CSS assets).
// Handles same-origin POST /share-target strictly in-browser via temporary bounded
// IndexedDB handoff (max 5 min, single-use, user-bound, fail-closed auth & entitlement).
// NEVER caches /api/*, /auth/*, /login, /receipts, /share-target, private HTML,
// RSC payloads, Authorization requests, or private/no-store responses.

const CACHE_NAME = "mtp-static-v8";
const OWNED_PREFIXES = ["mtp-static-", "duitplus-static-"];
const PUBLIC_ICON_ASSETS = [
  "/icon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png",
  "/icons/shortcut-expense-192.png",
  "/icons/shortcut-income-192.png",
  "/icons/shortcut-transfer-192.png",
];
const MANIFEST_PATH = "/manifest.webmanifest";
const OFFLINE_SHELL_PATH = "/offline-capture";
const OFFLINE_FALLBACK_ROUTES = new Set([
  "/quick-capture",
  "/launch",
  "/offline-capture",
]);
const SHARE_TARGET_PATH = "/share-target";
const SENSITIVE_PREFIXES = [
  "/api/",
  "/auth/",
  "/login",
  "/launch",
  "/receipts",
  "/share-target",
];

// Temporary Share Target handoff DB (kept aligned with src/lib/pwa/share-target.ts)
const SHARE_DB_NAME = "duitplus-share-handoff";
const SHARE_DB_VERSION = 1;
const SHARE_STORE_NAME = "pending_receipts";
const SHARE_TTL_MS = 5 * 60 * 1000;
const SHARE_MAX_RECORDS = 3;
const SHARE_MAX_TOTAL_BYTES = 12 * 1024 * 1024;
const SHARE_MAX_FILE_BYTES = 5 * 1024 * 1024;
const SHARE_ALLOWED_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);

function redirectNoStore(location) {
  return new Response(null, {
    status: 303,
    headers: {
      Location: location,
      "Cache-Control": "private, no-store, max-age=0",
      Pragma: "no-cache",
    },
  });
}

function shareErrorRedirect(code) {
  if (code === "login_required") {
    return redirectNoStore(
      "/login?next=%2Fquick-capture%3Ftype%3Dreceipt&share_error=login_required"
    );
  }
  return redirectNoStore(
    `/quick-capture?type=receipt&share_error=${encodeURIComponent(code)}`
  );
}

function generateOpaqueHandoffId() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function normalizeShareMime(raw) {
  const base = String(raw || "").split(";")[0].trim().toLowerCase();
  return base === "image/jpg" ? "image/jpeg" : base;
}

function sniffShareMime(bytes) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

function sanitizeFileName(rawName, mimeType) {
  const ext =
    mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
  const cleaned = String(rawName || "")
    .replace(/[/\\]/g, "_")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 80);
  return cleaned || `shared-receipt.${ext}`;
}

function openShareDb() {
  return new Promise((resolve, reject) => {
    let req;
    try {
      req = indexedDB.open(SHARE_DB_NAME, SHARE_DB_VERSION);
    } catch (err) {
      reject(err);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SHARE_STORE_NAME)) {
        db.createObjectStore(SHARE_STORE_NAME, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IDB open failed"));
    req.onblocked = () => reject(new Error("IDB blocked"));
  });
}

function purgeExpiredSharesBestEffort() {
  if (typeof indexedDB === "undefined") return Promise.resolve();
  const now = Date.now();
  return openShareDb()
    .then(
      (db) =>
        new Promise((resolve) => {
          try {
            const tx = db.transaction(SHARE_STORE_NAME, "readwrite");
            const store = tx.objectStore(SHARE_STORE_NAME);
            const req = store.getAll();
            req.onsuccess = () => {
              const items = Array.isArray(req.result) ? req.result : [];
              for (const rec of items) {
                if (!rec || typeof rec.expiresAt !== "number" || rec.expiresAt <= now) {
                  if (rec && rec.id) store.delete(rec.id);
                }
              }
            };
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onerror = () => {
              db.close();
              resolve();
            };
            tx.onabort = () => {
              db.close();
              resolve();
            };
          } catch {
            db.close();
            resolve();
          }
        })
    )
    .catch(() => {});
}

async function persistShareHandoff(record) {
  const db = await openShareDb();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(SHARE_STORE_NAME, "readwrite");
      const store = tx.objectStore(SHARE_STORE_NAME);
      const getAllReq = store.getAll();

      getAllReq.onsuccess = () => {
        const now = record.createdAt;
        const existing = Array.isArray(getAllReq.result) ? getAllReq.result : [];
        const survivors = [];

        for (const rec of existing) {
          if (
            !rec ||
            rec.userId !== record.userId ||
            typeof rec.expiresAt !== "number" ||
            rec.expiresAt <= now
          ) {
            if (rec && rec.id) store.delete(rec.id);
          } else {
            survivors.push(rec);
          }
        }

        survivors.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
        let totalBytes =
          record.sizeBytes +
          survivors.reduce((sum, item) => sum + (item.sizeBytes || 0), 0);

        while (
          survivors.length >= SHARE_MAX_RECORDS ||
          totalBytes > SHARE_MAX_TOTAL_BYTES
        ) {
          const oldest = survivors.shift();
          if (!oldest) break;
          store.delete(oldest.id);
          totalBytes -= oldest.sizeBytes || 0;
        }

        store.put(record);
      };

      getAllReq.onerror = () => reject(getAllReq.error || new Error("IDB read failed"));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("IDB write failed"));
      tx.onabort = () => reject(tx.error || new Error("IDB write aborted"));
    });
  } finally {
    db.close();
  }
}

async function handleShareTargetPost(request) {
  const contentType = (request.headers.get("content-type") || "").toLowerCase();
  if (!contentType.includes("multipart/form-data")) {
    return shareErrorRedirect("unsupported_file");
  }

  // Fail-closed authoritative auth + entitlement check BEFORE parsing/storing image
  let sessionResp;
  try {
    sessionResp = await fetch("/api/auth/session", {
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {
    return shareErrorRedirect("offline");
  }

  if (sessionResp.status === 401) {
    return shareErrorRedirect("login_required");
  }
  if (!sessionResp.ok) {
    return shareErrorRedirect("offline");
  }

  let session;
  try {
    session = await sessionResp.json();
  } catch {
    return shareErrorRedirect("offline");
  }

  if (!session || session.authenticated !== true || !session.user || !session.user.id) {
    return shareErrorRedirect("login_required");
  }

  if (!session.entitlements || session.entitlements.ai_receipt_scan !== true) {
    return shareErrorRedirect("feature_locked");
  }

  let formData;
  try {
    formData = await request.formData();
  } catch {
    return shareErrorRedirect("unsupported_file");
  }

  const sharedFiles = [];
  for (const [, value] of formData.entries()) {
    if (
      value &&
      typeof value === "object" &&
      typeof value.arrayBuffer === "function"
    ) {
      sharedFiles.push(value);
    }
  }

  if (sharedFiles.length > 1) {
    return shareErrorRedirect("multiple_files");
  }
  if (sharedFiles.length === 0) {
    return shareErrorRedirect("unsupported_file");
  }

  const file = sharedFiles[0];
  if (typeof file.size !== "number" || file.size <= 0) {
    return shareErrorRedirect("unsupported_file");
  }
  if (file.size > SHARE_MAX_FILE_BYTES) {
    return shareErrorRedirect("file_too_large");
  }

  let buffer;
  try {
    buffer = await file.arrayBuffer();
  } catch {
    return shareErrorRedirect("unsupported_file");
  }

  if (!buffer || buffer.byteLength <= 0) {
    return shareErrorRedirect("unsupported_file");
  }
  if (buffer.byteLength > SHARE_MAX_FILE_BYTES) {
    return shareErrorRedirect("file_too_large");
  }

  const sniffed = sniffShareMime(new Uint8Array(buffer));
  if (!sniffed) {
    return shareErrorRedirect("unsupported_file");
  }

  const claimed = normalizeShareMime(file.type);
  if (claimed && claimed !== "application/octet-stream") {
    if (!SHARE_ALLOWED_MIMES.has(claimed) || claimed !== sniffed) {
      return shareErrorRedirect("unsupported_file");
    }
  }

  const id = generateOpaqueHandoffId();
  const createdAt = Date.now();
  const record = {
    id,
    userId: String(session.user.id),
    fileName: sanitizeFileName(file.name, sniffed),
    mimeType: sniffed,
    sizeBytes: buffer.byteLength,
    buffer,
    createdAt,
    expiresAt: createdAt + SHARE_TTL_MS,
  };

  try {
    await persistShareHandoff(record);
  } catch {
    return shareErrorRedirect("handoff_failed");
  }

  return redirectNoStore(
    `/quick-capture?type=receipt&share=${encodeURIComponent(id)}`
  );
}

/**
 * Precaches ONLY the generic public /offline-capture shell (fetched with
 * credentials: "omit") and its exact referenced versioned /_next/static/ assets.
 */
async function precacheOfflineShell() {
  try {
    const cache = await caches.open(CACHE_NAME);
    const shellResp = await fetch(OFFLINE_SHELL_PATH, {
      credentials: "omit",
      cache: "reload",
    });
    if (!shellResp || !shellResp.ok || shellResp.type !== "basic") {
      return false;
    }
    const contentType = (shellResp.headers.get("content-type") || "").toLowerCase();
    if (!contentType.includes("text/html")) {
      return false;
    }

    const html = await shellResp.clone().text();
    await cache.put(new Request(OFFLINE_SHELL_PATH), shellResp);

    const staticMatches = html.match(/\/_next\/static\/[^"'\\\s<>]+/g) || [];
    const uniqueAssets = Array.from(
      new Set(
        staticMatches
          .map((raw) => raw.replace(/&amp;/g, "&"))
          .filter((p) => p.startsWith("/_next/static/"))
      )
    );

    await Promise.all(
      uniqueAssets.map(async (assetPath) => {
        try {
          const existing = await cache.match(assetPath);
          if (existing) return;
          const res = await fetch(assetPath, { credentials: "omit" });
          if (res && res.ok && res.type === "basic") {
            await cache.put(assetPath, res);
          }
        } catch {
          // Skip individual asset failure cleanly
        }
      })
    );

    return true;
  } catch {
    return false;
  }
}

function isCacheableResponse(resp) {
  if (!resp || !resp.ok || resp.type !== "basic") return false;
  const cacheControl = (resp.headers.get("cache-control") || "").toLowerCase();
  if (cacheControl.includes("no-store") || cacheControl.includes("private")) {
    return false;
  }
  const contentType = (resp.headers.get("content-type") || "").toLowerCase();
  if (contentType.includes("text/html")) return false;
  return true;
}

function classifyStrategy(request, url) {
  if (request.method !== "GET") return "bypass";
  if (request.mode === "navigate") return "bypass";
  if (url.origin !== self.location.origin) return "bypass";
  if (request.headers.get("authorization")) return "bypass";

  const accept = (request.headers.get("accept") || "").toLowerCase();
  if (accept.includes("text/html")) return "bypass";

  if (
    request.headers.get("rsc") ||
    request.headers.get("next-router-state-tree") ||
    request.headers.get("next-router-prefetch") ||
    url.searchParams.has("_rsc")
  ) {
    return "bypass";
  }

  const pathname = url.pathname;
  if (SENSITIVE_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return "bypass";
  }

  if (pathname.startsWith("/_next/static/")) return "cache-first";
  if (PUBLIC_ICON_ASSETS.includes(pathname)) return "stale-while-revalidate";
  if (pathname === MANIFEST_PATH) return "network-first";
  return "bypass";
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PUBLIC_ICON_ASSETS))
      .then(() => precacheOfflineShell())
      .catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    Promise.all([
      caches.keys().then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                key !== CACHE_NAME &&
                OWNED_PREFIXES.some((prefix) => key.startsWith(prefix))
            )
            .map((key) => caches.delete(key))
        )
      ),
      purgeExpiredSharesBestEffort(),
    ])
  );
  self.clients.claim();
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || data.type !== "PREPARE_OFFLINE_SHELL") return;
  event.waitUntil(
    precacheOfflineShell().then((ok) => {
      if (event.ports && event.ports[0]) {
        event.ports[0].postMessage({ ok, version: CACHE_NAME });
      }
    })
  );
});

self.addEventListener("fetch", (event) => {
  let url;
  try {
    url = new URL(event.request.url);
  } catch {
    return;
  }

  // Intercept exact same-origin POST /share-target BEFORE generic bypass logic
  if (
    event.request.method === "POST" &&
    url.origin === self.location.origin &&
    url.pathname === SHARE_TARGET_PATH
  ) {
    event.respondWith(handleShareTargetPost(event.request));
    return;
  }

  // Network-first navigation fallback for supported Quick Capture / Launch / Offline Shell routes.
  // Always tries the real network FIRST so HTTP 401/403/307 auth redirects are never bypassed.
  if (
    event.request.method === "GET" &&
    event.request.mode === "navigate" &&
    url.origin === self.location.origin &&
    OFFLINE_FALLBACK_ROUTES.has(url.pathname)
  ) {
    event.respondWith(
      fetch(event.request).catch(async () => {
        const cached = await caches.match(OFFLINE_SHELL_PATH);
        if (cached) return cached;
        return new Response(
          "<!doctype html><html lang=\"id\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>DuitPlus — Offline</title></head><body style=\"font-family:system-ui,sans-serif;padding:24px;text-align:center\"><h1>Koneksi diperlukan</h1><p>Aktifkan Pencatatan Offline saat online untuk mencatat transaksi tanpa internet.</p></body></html>",
          {
            status: 503,
            headers: {
              "Content-Type": "text/html; charset=utf-8",
              "Cache-Control": "no-store",
            },
          }
        );
      })
    );
    return;
  }

  const strategy = classifyStrategy(event.request, url);
  if (strategy === "bypass") return;

  if (strategy === "cache-first") {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) return cached;
        return fetch(event.request).then((resp) => {
          if (isCacheableResponse(resp)) {
            const clone = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return resp;
        });
      })
    );
    return;
  }

  if (strategy === "stale-while-revalidate") {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(event.request).then((cached) => {
          const networkPromise = fetch(event.request)
            .then((resp) => {
              if (isCacheableResponse(resp)) {
                cache.put(event.request, resp.clone());
              }
              return resp;
            })
            .catch(() => cached || Response.error());
          return cached || networkPromise;
        })
      )
    );
    return;
  }

  if (strategy === "network-first") {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        fetch(event.request)
          .then((resp) => {
            if (isCacheableResponse(resp)) {
              cache.put(event.request, resp.clone());
            }
            return resp;
          })
          .catch(() =>
            cache.match(event.request).then((cached) => cached || Response.error())
          )
      )
    );
  }
});
