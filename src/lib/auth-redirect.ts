import type { NextRequest } from "next/server";

const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;

/**
 * Resolve a safe public origin for Supabase Auth email redirect URLs.
 * Prefers explicitly configured NEXT_PUBLIC_SITE_URL when valid http(s).
 */
export function resolveSafeAuthOrigin(
  req: NextRequest,
  env: NodeJS.ProcessEnv = process.env
): string {
  const configured = env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return parsed.origin;
      }
    } catch {
      // Fall back to request origin when env var is malformed
    }
  }
  return req.nextUrl.origin;
}

/**
 * Accept only safe relative app paths (prevents open redirects after auth callbacks).
 */
export function sanitizeAuthNextPath(
  raw: string | null | undefined,
  fallback = "/"
): string {
  if (!raw || typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return fallback;
  if (trimmed.includes("\\") || CONTROL_CHAR_RE.test(trimmed)) return fallback;
  return trimmed;
}

/**
 * Build the /auth/callback redirect URL for signup confirmation and password recovery.
 */
export function buildAuthCallbackUrl(origin: string, nextPath?: string): string {
  const url = new URL("/auth/callback", origin);
  const safeNext = sanitizeAuthNextPath(nextPath, "/");
  if (safeNext !== "/") {
    url.searchParams.set("next", safeNext);
  }
  return url.toString();
}

/**
 * Distinguish PKCE verifier mismatch (link opened on another browser/device) from expired/invalid links.
 */
export function classifyAuthCallbackError(
  message: string | undefined
): "pkce" | "expired" {
  const normalized = (message ?? "").toLowerCase();
  if (normalized.includes("code verifier") || normalized.includes("pkce")) {
    return "pkce";
  }
  return "expired";
}
