export const PWA_STATIC_CACHE_PREFIX = "mtp-static-";
export const PWA_LEGACY_CACHE_PREFIX = "duitplus-static-";
export const PWA_STATIC_CACHE_NAME = "mtp-static-v8";

export const PWA_PUBLIC_ICON_ASSETS = [
  "/icon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png",
  "/icons/shortcut-expense-192.png",
  "/icons/shortcut-income-192.png",
  "/icons/shortcut-transfer-192.png",
] as const;

export const PWA_MANIFEST_PATH = "/manifest.webmanifest";
export const PWA_OFFLINE_SHELL_PATH = "/offline-capture";

export type PwaCacheStrategy =
  | "cache-first"
  | "stale-while-revalidate"
  | "network-first"
  | "bypass";

export interface PwaRequestDescriptor {
  method: string;
  url: string;
  origin: string;
  mode?: string;
  accept?: string | null;
  authorization?: string | null;
  rsc?: string | null;
  nextRouterStateTree?: string | null;
  nextRouterPrefetch?: string | null;
}

const SENSITIVE_PATH_PREFIXES = ["/api/", "/auth/", "/login", "/launch", "/receipts", "/share-target"];

export function classifyPwaCacheStrategy(
  req: PwaRequestDescriptor
): PwaCacheStrategy {
  if (req.method.toUpperCase() !== "GET") return "bypass";
  if (req.mode === "navigate") return "bypass";

  let parsed: URL;
  try {
    parsed = new URL(req.url);
  } catch {
    return "bypass";
  }

  if (parsed.origin !== req.origin) return "bypass";
  if (req.authorization) return "bypass";

  const accept = (req.accept ?? "").toLowerCase();
  if (accept.includes("text/html")) return "bypass";

  // Never cache React Server Component payloads or Next.js router prefetches
  if (
    req.rsc ||
    req.nextRouterStateTree ||
    req.nextRouterPrefetch ||
    parsed.searchParams.has("_rsc")
  ) {
    return "bypass";
  }

  const pathname = parsed.pathname;
  if (SENSITIVE_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return "bypass";
  }

  if (pathname.startsWith("/_next/static/")) {
    return "cache-first";
  }

  if (
    (PWA_PUBLIC_ICON_ASSETS as readonly string[]).includes(pathname)
  ) {
    return "stale-while-revalidate";
  }

  if (pathname === PWA_MANIFEST_PATH) {
    return "network-first";
  }

  if (pathname === PWA_OFFLINE_SHELL_PATH) {
    return "network-first";
  }

  return "bypass";
}

export interface PwaResponseDescriptor {
  ok: boolean;
  type?: string;
  cacheControl?: string | null;
  contentType?: string | null;
}

export function isCacheableStaticResponse(
  res: PwaResponseDescriptor
): boolean {
  if (!res.ok) return false;
  if (res.type && res.type !== "basic") return false;

  const cacheControl = (res.cacheControl ?? "").toLowerCase();
  if (cacheControl.includes("no-store") || cacheControl.includes("private")) {
    return false;
  }

  const contentType = (res.contentType ?? "").toLowerCase();
  if (contentType.includes("text/html")) return false;

  return true;
}

/**
 * Return ONLY obsolete caches owned by DuitPlus so unrelated browser caches are never deleted.
 */
export function getObsoleteDuitPlusCaches(cacheKeys: readonly string[]): string[] {
  return cacheKeys.filter((key) => {
    const isOwned =
      key.startsWith(PWA_STATIC_CACHE_PREFIX) ||
      key.startsWith(PWA_LEGACY_CACHE_PREFIX);
    return isOwned && key !== PWA_STATIC_CACHE_NAME;
  });
}
