export const PWA_LAUNCH_PREFERENCE_KEY = "mtp-pwa-launch-screen";

export const PWA_LAUNCH_SCREEN_OPTIONS = ["summary", "quick_capture"] as const;

export type PwaLaunchScreen = (typeof PWA_LAUNCH_SCREEN_OPTIONS)[number];

export const DEFAULT_PWA_LAUNCH_SCREEN: PwaLaunchScreen = "summary";

export function parseLaunchPreference(raw: unknown): PwaLaunchScreen {
  return raw === "quick_capture" ? "quick_capture" : DEFAULT_PWA_LAUNCH_SCREEN;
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
  storage?: Pick<Storage, "setItem"> | null
): boolean {
  const safe = parseLaunchPreference(next);
  const target = resolveStorage(storage, () =>
    typeof window !== "undefined" ? window.localStorage : null
  );
  if (!target) return false;
  try {
    target.setItem(PWA_LAUNCH_PREFERENCE_KEY, safe);
    return true;
  } catch {
    return false;
  }
}
