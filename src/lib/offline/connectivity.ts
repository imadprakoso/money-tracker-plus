import { OFFLINE_REQUEST_TIMEOUT_MS } from "./types";

export interface AuthoritativeSessionCheck {
  reachable: boolean;
  authenticated: boolean;
  userId: string | null;
  defaultCurrency: "IDR" | "USD";
  ownerMismatch: boolean;
}

/**
 * navigator.onLine is treated STRICTLY as a hint, never proof of reachability.
 */
export function getOnlineHint(): boolean {
  if (typeof navigator === "undefined") return true;
  return navigator.onLine !== false;
}

/**
 * Performs an authoritative no-store session verification against the server.
 * Offline trust state never substitutes for this check.
 */
export async function verifyAuthoritativeSession(
  expectedOwnerId?: string | null,
  fetchImpl: typeof fetch = fetch
): Promise<AuthoritativeSessionCheck> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OFFLINE_REQUEST_TIMEOUT_MS);

  try {
    const res = await fetchImpl("/api/auth/session", {
      method: "GET",
      cache: "no-store",
      credentials: "same-origin",
      signal: controller.signal,
    });

    if (res.status === 401) {
      return {
        reachable: true,
        authenticated: false,
        userId: null,
        defaultCurrency: "IDR",
        ownerMismatch: false,
      };
    }

    if (!res.ok) {
      return {
        reachable: false,
        authenticated: false,
        userId: null,
        defaultCurrency: "IDR",
        ownerMismatch: false,
      };
    }

    const json = (await res.json().catch(() => null)) as {
      authenticated?: boolean;
      user?: { id?: string };
      profile?: { default_currency?: string };
    } | null;

    if (!json) {
      return {
        reachable: false,
        authenticated: false,
        userId: null,
        defaultCurrency: "IDR",
        ownerMismatch: false,
      };
    }

    const authenticated = json.authenticated === true && Boolean(json.user?.id);
    const userId = authenticated ? String(json.user?.id) : null;
    const defaultCurrency: "IDR" | "USD" =
      json.profile?.default_currency === "USD" ? "USD" : "IDR";
    const ownerMismatch =
      Boolean(expectedOwnerId) && Boolean(userId) && userId !== expectedOwnerId;

    return {
      reachable: true,
      authenticated,
      userId,
      defaultCurrency,
      ownerMismatch,
    };
  } catch {
    return {
      reachable: false,
      authenticated: false,
      userId: null,
      defaultCurrency: "IDR",
      ownerMismatch: false,
    };
  } finally {
    clearTimeout(timer);
  }
}
