export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: "accepted" | "dismissed";
    platform: string;
  }>;
  prompt(): Promise<void>;
}

export type PwaInstallPlatform =
  | "android-samsung"
  | "android-chrome"
  | "ios-safari"
  | "desktop"
  | "other";

export type PwaInstallOutcome = "accepted" | "dismissed" | "unavailable";

export interface PwaInstallState {
  isStandalone: boolean;
  isInstalled: boolean;
  canPrompt: boolean;
  dismissed: boolean;
  platform: PwaInstallPlatform;
  lastOutcome: PwaInstallOutcome | null;
}

export const PWA_INSTALL_DISMISSED_KEY = "mtp-pwa-install-dismissed";

const SERVER_SNAPSHOT: PwaInstallState = Object.freeze({
  isStandalone: false,
  isInstalled: false,
  canPrompt: false,
  dismissed: false,
  platform: "other",
  lastOutcome: null,
});

export function detectInstallPlatform(userAgent: string): PwaInstallPlatform {
  const ua = userAgent.toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) {
    return "ios-safari";
  }
  if (/android/.test(ua)) {
    if (/samsungbrowser/.test(ua)) {
      return "android-samsung";
    }
    if (/chrome|crios|edga|brave/.test(ua)) {
      return "android-chrome";
    }
    return "other";
  }
  if (/macintosh|windows|linux|cros/.test(ua)) {
    return "desktop";
  }
  return "other";
}

export function detectStandaloneMode(
  win: Pick<Window, "matchMedia" | "navigator"> | undefined
): boolean {
  if (!win) return false;
  try {
    if (
      typeof win.matchMedia === "function" &&
      (win.matchMedia("(display-mode: standalone)").matches ||
        win.matchMedia("(display-mode: minimal-ui)").matches ||
        win.matchMedia("(display-mode: fullscreen)").matches)
    ) {
      return true;
    }
  } catch {
    // Ignore matchMedia errors on restricted environments
  }
  const nav = win.navigator as Navigator & { standalone?: boolean };
  return nav?.standalone === true;
}

export function readInstallDismissed(
  storage: Pick<Storage, "getItem"> | undefined
): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(PWA_INSTALL_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeInstallDismissed(
  storage: Pick<Storage, "setItem" | "removeItem"> | undefined,
  dismissed: boolean
): void {
  if (!storage) return;
  try {
    if (dismissed) {
      storage.setItem(PWA_INSTALL_DISMISSED_KEY, "1");
    } else {
      storage.removeItem(PWA_INSTALL_DISMISSED_KEY);
    }
  } catch {
    // Ignore storage quota/privacy errors
  }
}

type Listener = () => void;

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let state: PwaInstallState = SERVER_SNAPSHOT;
let initialized = false;
let refCount = 0;
let teardownListeners: (() => void) | null = null;
const listeners = new Set<Listener>();

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

function updateState(patch: Partial<PwaInstallState>) {
  const next: PwaInstallState = { ...state, ...patch };
  if (
    next.isStandalone === state.isStandalone &&
    next.isInstalled === state.isInstalled &&
    next.canPrompt === state.canPrompt &&
    next.dismissed === state.dismissed &&
    next.platform === state.platform &&
    next.lastOutcome === state.lastOutcome
  ) {
    return;
  }
  state = next;
  emit();
}

function syncFromEnvironment() {
  if (typeof window === "undefined") return;
  const isStandalone = detectStandaloneMode(window);
  updateState({
    isStandalone,
    isInstalled: isStandalone || state.isInstalled,
    canPrompt: !isStandalone && deferredPrompt !== null,
    dismissed: readInstallDismissed(window.localStorage),
    platform: detectInstallPlatform(window.navigator.userAgent ?? ""),
  });
}

export function initPwaInstallCapture(): () => void {
  if (typeof window === "undefined") return () => {};

  refCount += 1;
  if (!initialized) {
    initialized = true;
    syncFromEnvironment();

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      const promptEvent = event as BeforeInstallPromptEvent;
      if (detectStandaloneMode(window)) return;
      deferredPrompt = promptEvent;
      updateState({ canPrompt: true });
    };

    const onAppInstalled = () => {
      deferredPrompt = null;
      writeInstallDismissed(window.localStorage, false);
      updateState({
        isInstalled: true,
        canPrompt: false,
        dismissed: false,
        lastOutcome: "accepted",
      });
    };

    const mq =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(display-mode: standalone)")
        : null;
    const onDisplayModeChange = () => {
      const standalone = detectStandaloneMode(window);
      if (standalone) {
        deferredPrompt = null;
      }
      updateState({
        isStandalone: standalone,
        isInstalled: standalone || state.isInstalled,
        canPrompt: !standalone && deferredPrompt !== null,
      });
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);
    if (mq && typeof mq.addEventListener === "function") {
      mq.addEventListener("change", onDisplayModeChange);
    }

    teardownListeners = () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
      if (mq && typeof mq.removeEventListener === "function") {
        mq.removeEventListener("change", onDisplayModeChange);
      }
    };
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    refCount = Math.max(0, refCount - 1);
    if (refCount === 0 && teardownListeners) {
      teardownListeners();
      teardownListeners = null;
      initialized = false;
    }
  };
}

export function subscribePwaInstall(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getPwaInstallSnapshot(): PwaInstallState {
  return state;
}

export function getServerPwaInstallSnapshot(): PwaInstallState {
  return SERVER_SNAPSHOT;
}

/**
 * Trigger the browser's deferred install prompt ONLY in response to a deliberate user click.
 */
export async function triggerPwaInstall(): Promise<PwaInstallOutcome> {
  if (typeof window === "undefined" || !deferredPrompt) {
    updateState({ lastOutcome: "unavailable", canPrompt: false });
    return "unavailable";
  }

  const promptEvent = deferredPrompt;
  deferredPrompt = null;
  updateState({ canPrompt: false });

  try {
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    if (choice.outcome === "accepted") {
      writeInstallDismissed(window.localStorage, false);
      updateState({
        isInstalled: true,
        dismissed: false,
        lastOutcome: "accepted",
      });
      return "accepted";
    }
    writeInstallDismissed(window.localStorage, true);
    updateState({
      dismissed: true,
      lastOutcome: "dismissed",
    });
    return "dismissed";
  } catch {
    updateState({ lastOutcome: "unavailable" });
    return "unavailable";
  }
}

export function resetPwaInstallStoreForTest() {
  if (teardownListeners) {
    teardownListeners();
    teardownListeners = null;
  }
  deferredPrompt = null;
  initialized = false;
  refCount = 0;
  listeners.clear();
  state = SERVER_SNAPSHOT;
}
