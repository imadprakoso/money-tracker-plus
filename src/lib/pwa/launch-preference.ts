export const PWA_LAUNCH_PREFERENCE_KEY = "mtp-pwa-launch-screen";
export const PWA_LAUNCH_PREFERENCE_COOKIE = "mtp_pwa_launch_screen";

export const PWA_LAUNCH_SCREEN_OPTIONS = ["summary", "quick_capture"] as const;

export type PwaLaunchScreen = (typeof PWA_LAUNCH_SCREEN_OPTIONS)[number];

export const DEFAULT_PWA_LAUNCH_SCREEN: PwaLaunchScreen = "summary";

const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

export function parseLaunchPreference(raw: unknown): PwaLaunchScreen {
  return raw === "quick_capture" ? "quick_capture" : DEFAULT_PWA_LAUNCH_SCREEN;
}

export function parseOptionalLaunchPreference(
  raw: unknown
): PwaLaunchScreen | null {
  if (raw === "quick_capture") return "quick_capture";
  if (raw === "summary") return "summary";
  return null;
}

export function resolveLaunchDestination(
  preference: PwaLaunchScreen
): "/" | "/quick-capture" {
  return preference === "quick_capture" ? "/quick-capture" : "/";
}

function resolveStorage<T>(
  provided: T | null | undefined,
  fallback: () => T | null
): T | null {
  if (provided !== undefined) return provided;
  try {
    return fallback();
  } catch {
    return null;
  }
}

export function readLaunchPreferenceCookie(
  cookieString?: string
): PwaLaunchScreen | null {
  const source =
    cookieString !== undefined
      ? cookieString
      : typeof document !== "undefined"
        ? document.cookie
        : "";
  if (!source) return null;

  const prefix = `${PWA_LAUNCH_PREFERENCE_COOKIE}=`;
  for (const part of source.split(";")) {
    const trimmed = part.trim();
    if (!trimmed.startsWith(prefix)) continue;
    const rawVal = trimmed.slice(prefix.length);
    try {
      return parseOptionalLaunchPreference(decodeURIComponent(rawVal));
    } catch {
      return null;
    }
  }
  return null;
}

export function writeLaunchPreferenceCookie(next: PwaLaunchScreen): boolean {
  if (typeof document === "undefined") return false;
  const safe = parseLaunchPreference(next);
  try {
    const isHttps =
      typeof window !== "undefined" && window.location?.protocol === "https:";
    const secureAttr = isHttps ? "; Secure" : "";
    document.cookie = `${PWA_LAUNCH_PREFERENCE_COOKIE}=${encodeURIComponent(safe)}; Path=/; Max-Age=${COOKIE_MAX_AGE_SECONDS}; SameSite=Lax${secureAttr}`;
    return true;
  } catch {
    return false;
  }
}

export function resolveEffectiveLaunchPreference(options?: {
  storage?: Pick<Storage, "getItem"> | null;
  cookiePreference?: PwaLaunchScreen | null;
  cookieString?: string;
}): {
  preference: PwaLaunchScreen;
  source: "local_storage" | "cookie" | "default";
} {
  const target = resolveStorage(options?.storage, () =>
    typeof window !== "undefined" ? window.localStorage : null
  );

  if (target) {
    try {
      const raw = target.getItem(PWA_LAUNCH_PREFERENCE_KEY);
      if (raw !== null) {
        return {
          preference: parseLaunchPreference(raw),
          source: "local_storage",
        };
      }
    } catch {
      // Fall through to non-sensitive device-local cookie fallback
    }
  }

  const explicitCookie = parseOptionalLaunchPreference(
    options?.cookiePreference
  );
  if (explicitCookie !== null) {
    return { preference: explicitCookie, source: "cookie" };
  }

  const parsedCookie = readLaunchPreferenceCookie(options?.cookieString);
  if (parsedCookie !== null) {
    return { preference: parsedCookie, source: "cookie" };
  }

  return { preference: DEFAULT_PWA_LAUNCH_SCREEN, source: "default" };
}

export function readLaunchPreference(
  storage?: Pick<Storage, "getItem"> | null
): PwaLaunchScreen {
  const target = resolveStorage(storage, () =>
    typeof window !== "undefined" ? window.localStorage : null
  );
  if (!target) return DEFAULT_PWA_LAUNCH_SCREEN;
  try {
    return parseLaunchPreference(target.getItem(PWA_LAUNCH_PREFERENCE_KEY));
  } catch {
    return DEFAULT_PWA_LAUNCH_SCREEN;
  }
}

export function writeLaunchPreference(
  next: PwaLaunchScreen,
  storage?: Pick<Storage, "getItem" | "setItem"> | null
): boolean {
  const safe = parseLaunchPreference(next);

  // Explicit storage argument preserves isolated unit-test semantics
  if (storage !== undefined) {
    if (!storage) return false;
    try {
      storage.setItem(PWA_LAUNCH_PREFERENCE_KEY, safe);
      return true;
    } catch {
      return false;
    }
  }

  let localVerified = false;
  const target = resolveStorage(undefined, () =>
    typeof window !== "undefined" ? window.localStorage : null
  );
  if (target) {
    try {
      target.setItem(PWA_LAUNCH_PREFERENCE_KEY, safe);
      localVerified = target.getItem(PWA_LAUNCH_PREFERENCE_KEY) === safe;
    } catch {
      localVerified = false;
    }
  }

  const cookieWritten = writeLaunchPreferenceCookie(safe);
  return localVerified || cookieWritten;
}
