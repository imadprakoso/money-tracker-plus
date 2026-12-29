// Conservative Service Worker for DuitPlus (Phase 5.1)
// STRICT ALLOWLIST ONLY: caches versioned immutable static chunks, public icons,
// and network-first manifest.webmanifest.
// NEVER caches /api/*, /auth/*, /login, /receipts, HTML navigations, RSC payloads,
// Authorization requests, private/no-store responses, or any user financial data.

const CACHE_NAME = "mtp-static-v6";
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
const SENSITIVE_PREFIXES = ["/api/", "/auth/", "/login", "/launch", "/receipts"];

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
      .catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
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
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  let url;
  try {
    url = new URL(event.request.url);
  } catch {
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
