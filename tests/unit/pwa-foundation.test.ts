import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  classifyPwaCacheStrategy,
  getObsoleteDuitPlusCaches,
  isCacheableStaticResponse,
  PWA_PUBLIC_ICON_ASSETS,
  PWA_STATIC_CACHE_NAME,
} from "@/lib/pwa/cache-policy";
import {
  DEFAULT_PWA_LAUNCH_SCREEN,
  parseLaunchPreference,
  parseOptionalLaunchPreference,
  PWA_LAUNCH_PREFERENCE_COOKIE,
  PWA_LAUNCH_PREFERENCE_KEY,
  readLaunchPreference,
  readLaunchPreferenceCookie,
  resolveEffectiveLaunchPreference,
  resolveLaunchDestination,
  writeLaunchPreference,
} from "@/lib/pwa/launch-preference";
import {
  detectInstallPlatform,
  detectStandaloneMode,
  getPwaInstallSnapshot,
  initPwaInstallCapture,
  PWA_INSTALL_DISMISSED_KEY,
  readInstallDismissed,
  resetPwaInstallStoreForTest,
  triggerPwaInstall,
  writeInstallDismissed,
} from "@/lib/pwa/install";

const ROOT = process.cwd();

function readPngDimensions(filePath: string): { width: number; height: number } {
  const buf = fs.readFileSync(filePath);
  // Verify PNG signature (89 50 4E 47 0D 0A 1A 0A)
  expect(buf.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  expect(buf.subarray(12, 16).toString("ascii")).toBe("IHDR");
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

describe("Phase 5.1 — Web App Manifest & PNG app icons", () => {
  it("configures a valid DuitPlus standalone manifest with stable id and separate PNG icons", () => {
    const raw = fs.readFileSync(path.join(ROOT, "public/manifest.webmanifest"), "utf8");
    const manifest = JSON.parse(raw) as {
      id: string;
      name: string;
      short_name: string;
      description: string;
      lang: string;
      start_url: string;
      scope: string;
      display: string;
      orientation: string;
      background_color: string;
      theme_color: string;
      prefer_related_applications: boolean;
      shortcuts?: unknown[];
      share_target?: unknown;
      icons: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
    };

    expect(manifest.id).toBe("/");
    expect(manifest.name).toBe("DuitPlus");
    expect(manifest.short_name).toBe("DuitPlus");
    expect(manifest.start_url).toBe("/launch");
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(manifest.orientation).toBe("any");
    expect(manifest.lang).toBe("id");
    expect(manifest.background_color).toBe("#ffffff");
    expect(manifest.theme_color).toBe("#525252");
    expect(manifest.prefer_related_applications).toBe(false);
    expect(manifest.share_target).toBeDefined();
    expect(raw).not.toMatch(/Money Tracker\+|Money\+/i);

    // Phase 5.3: exactly three Android home screen shortcuts in priority order
    expect(Array.isArray(manifest.shortcuts)).toBe(true);
    expect(manifest.shortcuts).toHaveLength(3);
    const shortcuts = manifest.shortcuts as Array<{
      name: string;
      short_name: string;
      url: string;
      icons: Array<{ src: string; sizes: string; type: string }>;
    }>;
    expect(shortcuts.map((s) => s.url)).toEqual([
      "/quick-capture?type=expense",
      "/quick-capture?type=income",
      "/quick-capture?type=transfer",
    ]);
    expect(shortcuts.map((s) => s.short_name)).toEqual([
      "Pengeluaran",
      "Pemasukan",
      "Transfer",
    ]);
    for (const s of shortcuts) {
      expect(s.url.startsWith("/")).toBe(true);
      expect(s.url).not.toMatch(/token|key|password|account_id|receipt/i);
      expect(s.icons[0]?.sizes).toBe("192x192");
      expect(s.icons[0]?.type).toBe("image/png");
    }

    const has192 = manifest.icons.some(
      (i) => i.src === "/icons/icon-192.png" && i.sizes === "192x192" && i.type === "image/png" && i.purpose === "any"
    );
    const has512 = manifest.icons.some(
      (i) => i.src === "/icons/icon-512.png" && i.sizes === "512x512" && i.type === "image/png" && i.purpose === "any"
    );
    const hasMaskable = manifest.icons.some(
      (i) =>
        i.src === "/icons/icon-maskable-512.png" &&
        i.sizes === "512x512" &&
        i.type === "image/png" &&
        i.purpose === "maskable"
    );
    expect(has192).toBe(true);
    expect(has512).toBe(true);
    expect(hasMaskable).toBe(true);
  });

  it("ships valid PNG assets matching declared icon dimensions", () => {
    expect(readPngDimensions(path.join(ROOT, "public/icons/icon-192.png"))).toEqual({
      width: 192,
      height: 192,
    });
    expect(readPngDimensions(path.join(ROOT, "public/icons/icon-512.png"))).toEqual({
      width: 512,
      height: 512,
    });
    expect(readPngDimensions(path.join(ROOT, "public/icons/icon-maskable-512.png"))).toEqual({
      width: 512,
      height: 512,
    });
    expect(readPngDimensions(path.join(ROOT, "public/icons/apple-touch-icon.png"))).toEqual({
      width: 180,
      height: 180,
    });
    expect(readPngDimensions(path.join(ROOT, "public/icons/shortcut-expense-192.png"))).toEqual({
      width: 192,
      height: 192,
    });
    expect(readPngDimensions(path.join(ROOT, "public/icons/shortcut-income-192.png"))).toEqual({
      width: 192,
      height: 192,
    });
    expect(readPngDimensions(path.join(ROOT, "public/icons/shortcut-transfer-192.png"))).toEqual({
      width: 192,
      height: 192,
    });
  });
});

describe("Phase 5.1 — Service Worker strict cache policy", () => {
  const origin = "https://www.duitplus.my.id";

  it("strictly bypasses API, auth, receipts, navigations, HTML, RSC, cross-origin, and non-GET requests", () => {
    const bypassCases = [
      { method: "GET", url: `${origin}/api/dashboard?month=2026-12` },
      { method: "GET", url: `${origin}/api/transactions?pagination=cursor&limit=20` },
      { method: "GET", url: `${origin}/api/auth/session` },
      { method: "POST", url: `${origin}/api/auth/login` },
      { method: "GET", url: `${origin}/auth/callback?code=123` },
      { method: "GET", url: `${origin}/login` },
      { method: "GET", url: `${origin}/launch` },
      { method: "GET", url: `${origin}/launch?_rsc=abc` },
      { method: "GET", url: `${origin}/receipts/abc.jpg` },
      { method: "POST", url: `${origin}/share-target` },
      { method: "GET", url: `${origin}/share-target` },
      { method: "GET", url: `${origin}/`, mode: "navigate" },
      { method: "GET", url: `${origin}/transactions`, accept: "text/html" },
      { method: "GET", url: `${origin}/?_rsc=abc` },
      { method: "GET", url: `${origin}/transactions`, rsc: "1" },
      { method: "GET", url: `${origin}/icons/icon-192.png`, authorization: "Bearer secret" },
      { method: "GET", url: "https://evil.example/icons/icon-192.png" },
      { method: "POST", url: `${origin}/manifest.webmanifest` },
    ];

    for (const c of bypassCases) {
      expect(classifyPwaCacheStrategy({ origin, ...c })).toBe("bypass");
    }
  });

  it("allows only immutable Next.js static chunks, public icons, and network-first manifest", () => {
    expect(
      classifyPwaCacheStrategy({
        origin,
        method: "GET",
        url: `${origin}/_next/static/chunks/app-123.js`,
      })
    ).toBe("cache-first");

    for (const iconPath of PWA_PUBLIC_ICON_ASSETS) {
      expect(
        classifyPwaCacheStrategy({
          origin,
          method: "GET",
          url: `${origin}${iconPath}`,
        })
      ).toBe("stale-while-revalidate");
    }

    expect(
      classifyPwaCacheStrategy({
        origin,
        method: "GET",
        url: `${origin}/manifest.webmanifest`,
      })
    ).toBe("network-first");
  });

  it("rejects caching private, no-store, non-basic, error, or HTML responses", () => {
    expect(
      isCacheableStaticResponse({
        ok: true,
        type: "basic",
        cacheControl: "public, max-age=31536000, immutable",
        contentType: "application/javascript",
      })
    ).toBe(true);
    expect(
      isCacheableStaticResponse({ ok: false, type: "basic", contentType: "image/png" })
    ).toBe(false);
    expect(
      isCacheableStaticResponse({
        ok: true,
        type: "opaque",
        contentType: "image/png",
      })
    ).toBe(false);
    expect(
      isCacheableStaticResponse({
        ok: true,
        type: "basic",
        cacheControl: "private, no-store, max-age=0",
        contentType: "application/json",
      })
    ).toBe(false);
    expect(
      isCacheableStaticResponse({
        ok: true,
        type: "basic",
        cacheControl: "public, max-age=60",
        contentType: "text/html; charset=utf-8",
      })
    ).toBe(false);
  });

  it("removes only obsolete DuitPlus-owned caches and keeps public/sw.js aligned", () => {
    expect(
      getObsoleteDuitPlusCaches([
        "mtp-static-v3",
        "duitplus-static-v1",
        PWA_STATIC_CACHE_NAME,
        "unrelated-third-party-cache",
      ])
    ).toEqual(["mtp-static-v3", "duitplus-static-v1"]);

    const swSource = fs.readFileSync(path.join(ROOT, "public/sw.js"), "utf8");
    expect(swSource).toContain(`const CACHE_NAME = "${PWA_STATIC_CACHE_NAME}";`);
    expect(swSource).toContain('"/api/"');
    expect(swSource).toContain('"/auth/"');
    expect(swSource).toContain('"/login"');
    expect(swSource).toContain('"/launch"');
    expect(swSource).toContain('request.mode === "navigate"');
    expect(swSource).toContain('"no-store"');
    expect(swSource).toContain('"private"');
    expect(swSource).toContain('"authorization"');
    expect(swSource).toContain('"rsc"');
    expect(swSource).toContain('OWNED_PREFIXES.some');
  });
});

describe("Phase 5.1 — PWA installation detection & event lifecycle", () => {
  afterEach(() => {
    resetPwaInstallStoreForTest();
    vi.unstubAllGlobals();
  });

  it("detects platforms and standalone display modes accurately", () => {
    expect(
      detectInstallPlatform("Mozilla/5.0 (Linux; Android 14; SM-S928B) SamsungBrowser/26.0")
    ).toBe("android-samsung");
    expect(
      detectInstallPlatform("Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/131.0.0.0 Mobile")
    ).toBe("android-chrome");
    expect(
      detectInstallPlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Safari/604.1")
    ).toBe("ios-safari");
    expect(detectInstallPlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7)")).toBe(
      "desktop"
    );

    expect(
      detectStandaloneMode({
        matchMedia: (q) => ({ matches: q === "(display-mode: standalone)" }) as MediaQueryList,
        navigator: {} as Navigator,
      })
    ).toBe(true);
    expect(
      detectStandaloneMode({
        matchMedia: () => ({ matches: false }) as MediaQueryList,
        navigator: { standalone: true } as unknown as Navigator,
      })
    ).toBe(true);
    expect(
      detectStandaloneMode({
        matchMedia: () => ({ matches: false }) as MediaQueryList,
        navigator: {} as Navigator,
      })
    ).toBe(false);
  });

  it("persists dismissal preference safely", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };
    expect(readInstallDismissed(storage)).toBe(false);
    writeInstallDismissed(storage, true);
    expect(store.get(PWA_INSTALL_DISMISSED_KEY)).toBe("1");
    expect(readInstallDismissed(storage)).toBe(true);
    writeInstallDismissed(storage, false);
    expect(readInstallDismissed(storage)).toBe(false);
  });

  it("captures beforeinstallprompt without auto-prompting and handles dismissed / accepted / appinstalled", async () => {
    const listeners = new Map<string, Set<EventListener>>();
    const storageMap = new Map<string, string>();
    const fakeWindow = {
      navigator: { userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/131.0.0.0 Mobile" },
      localStorage: {
        getItem: (k: string) => storageMap.get(k) ?? null,
        setItem: (k: string, v: string) => void storageMap.set(k, v),
        removeItem: (k: string) => void storageMap.delete(k),
      },
      matchMedia: () => ({
        matches: false,
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
      addEventListener: (type: string, cb: EventListener) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(cb);
      },
      removeEventListener: (type: string, cb: EventListener) => {
        listeners.get(type)?.delete(cb);
      },
      dispatch(type: string, event: Event) {
        for (const cb of listeners.get(type) ?? []) cb(event);
      },
    };
    vi.stubGlobal("window", fakeWindow);

    const cleanup = initPwaInstallCapture();
    expect(getPwaInstallSnapshot().canPrompt).toBe(false);
    expect(getPwaInstallSnapshot().platform).toBe("android-chrome");

    const promptMock = vi.fn().mockResolvedValue(undefined);
    const dismissEvent = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      platforms: ["web"],
      userChoice: Promise.resolve({ outcome: "dismissed" as const, platform: "web" }),
      prompt: promptMock,
    });
    fakeWindow.dispatch("beforeinstallprompt", dismissEvent);

    expect(dismissEvent.defaultPrevented).toBe(true);
    expect(promptMock).not.toHaveBeenCalled();
    expect(getPwaInstallSnapshot().canPrompt).toBe(true);

    const outcome1 = await triggerPwaInstall();
    expect(outcome1).toBe("dismissed");
    expect(promptMock).toHaveBeenCalledTimes(1);
    expect(getPwaInstallSnapshot().canPrompt).toBe(false);
    expect(getPwaInstallSnapshot().dismissed).toBe(true);
    expect(getPwaInstallSnapshot().isInstalled).toBe(false);

    const acceptPrompt = vi.fn().mockResolvedValue(undefined);
    const acceptEvent = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      platforms: ["web"],
      userChoice: Promise.resolve({ outcome: "accepted" as const, platform: "web" }),
      prompt: acceptPrompt,
    });
    fakeWindow.dispatch("beforeinstallprompt", acceptEvent);
    const outcome2 = await triggerPwaInstall();
    expect(outcome2).toBe("accepted");
    expect(getPwaInstallSnapshot().isInstalled).toBe(true);
    expect(getPwaInstallSnapshot().dismissed).toBe(false);

    // appinstalled also marks installed safely
    cleanup();
    resetPwaInstallStoreForTest();
    const cleanup2 = initPwaInstallCapture();
    fakeWindow.dispatch("appinstalled", new Event("appinstalled"));
    expect(getPwaInstallSnapshot().isInstalled).toBe(true);
    expect(getPwaInstallSnapshot().canPrompt).toBe(false);
    cleanup2();
  });
});

describe("Phase 5.3.1 — Device-local PWA launch preference", () => {
  it("parses only exact valid values and defaults everything else to summary", () => {
    expect(parseLaunchPreference("quick_capture")).toBe("quick_capture");
    expect(parseLaunchPreference("summary")).toBe("summary");
    expect(parseLaunchPreference(null)).toBe(DEFAULT_PWA_LAUNCH_SCREEN);
    expect(parseLaunchPreference(undefined)).toBe(DEFAULT_PWA_LAUNCH_SCREEN);
    expect(parseLaunchPreference("")).toBe(DEFAULT_PWA_LAUNCH_SCREEN);
    expect(parseLaunchPreference("invalid")).toBe(DEFAULT_PWA_LAUNCH_SCREEN);
    expect(parseLaunchPreference("SUMMARY")).toBe(DEFAULT_PWA_LAUNCH_SCREEN);
    expect(parseLaunchPreference("QUICK_CAPTURE")).toBe(DEFAULT_PWA_LAUNCH_SCREEN);
    expect(parseLaunchPreference("/quick-capture")).toBe(DEFAULT_PWA_LAUNCH_SCREEN);
    expect(parseLaunchPreference({ value: "quick_capture" })).toBe(
      DEFAULT_PWA_LAUNCH_SCREEN
    );
  });

  it("maps launch preferences to exact safe internal routes", () => {
    expect(resolveLaunchDestination("summary")).toBe("/");
    expect(resolveLaunchDestination("quick_capture")).toBe("/quick-capture");
  });

  it("persists and reads preference safely under namespaced key and handles unavailable storage", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };

    expect(readLaunchPreference(storage)).toBe("summary");
    expect(writeLaunchPreference("quick_capture", storage)).toBe(true);
    expect(store.get(PWA_LAUNCH_PREFERENCE_KEY)).toBe("quick_capture");
    expect(readLaunchPreference(storage)).toBe("quick_capture");

    // Corrupted/invalid value safely falls back to summary
    store.set(PWA_LAUNCH_PREFERENCE_KEY, "unexpected_value");
    expect(readLaunchPreference(storage)).toBe("summary");

    // Write sanitizes invalid value at runtime
    expect(
      writeLaunchPreference("bogus" as "summary", storage)
    ).toBe(true);
    expect(store.get(PWA_LAUNCH_PREFERENCE_KEY)).toBe("summary");

    // Null storage degrades cleanly
    expect(readLaunchPreference(null)).toBe("summary");
    expect(writeLaunchPreference("quick_capture", null)).toBe(false);

    // Throwing storage degrades cleanly
    const throwingStorage = {
      getItem: () => {
        throw new Error("SecurityError: storage blocked");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    expect(readLaunchPreference(throwingStorage)).toBe("summary");
    expect(writeLaunchPreference("quick_capture", throwingStorage)).toBe(false);
  });

  it("handles optional cookie parsing and deterministic precedence in resolveEffectiveLaunchPreference", () => {
    expect(parseOptionalLaunchPreference("quick_capture")).toBe("quick_capture");
    expect(parseOptionalLaunchPreference("summary")).toBe("summary");
    expect(parseOptionalLaunchPreference(null)).toBeNull();
    expect(parseOptionalLaunchPreference("")).toBeNull();
    expect(parseOptionalLaunchPreference("invalid")).toBeNull();

    expect(
      readLaunchPreferenceCookie(
        `foo=bar; ${PWA_LAUNCH_PREFERENCE_COOKIE}=quick_capture; other=1`
      )
    ).toBe("quick_capture");
    expect(
      readLaunchPreferenceCookie(`${PWA_LAUNCH_PREFERENCE_COOKIE}=summary`)
    ).toBe("summary");
    expect(
      readLaunchPreferenceCookie(`${PWA_LAUNCH_PREFERENCE_COOKIE}=bogus`)
    ).toBeNull();
    expect(readLaunchPreferenceCookie("foo=bar")).toBeNull();
    expect(readLaunchPreferenceCookie("")).toBeNull();

    const makeStorage = (val: string | null) => ({
      getItem: (k: string) => (k === PWA_LAUNCH_PREFERENCE_KEY ? val : null),
    });

    // localStorage explicit quick_capture overrides summary cookie
    expect(
      resolveEffectiveLaunchPreference({
        storage: makeStorage("quick_capture"),
        cookiePreference: "summary",
      })
    ).toEqual({ preference: "quick_capture", source: "local_storage" });

    // localStorage explicit summary overrides quick_capture cookie
    expect(
      resolveEffectiveLaunchPreference({
        storage: makeStorage("summary"),
        cookiePreference: "quick_capture",
      })
    ).toEqual({ preference: "summary", source: "local_storage" });

    // localStorage explicit invalid value falls back to summary (never stale cookie)
    expect(
      resolveEffectiveLaunchPreference({
        storage: makeStorage("bogus"),
        cookiePreference: "quick_capture",
      })
    ).toEqual({ preference: "summary", source: "local_storage" });

    // localStorage absent falls back to valid cookie
    expect(
      resolveEffectiveLaunchPreference({
        storage: makeStorage(null),
        cookiePreference: "quick_capture",
      })
    ).toEqual({ preference: "quick_capture", source: "cookie" });

    // localStorage throwing falls back to valid cookie
    expect(
      resolveEffectiveLaunchPreference({
        storage: {
          getItem: () => {
            throw new Error("SecurityError");
          },
        },
        cookiePreference: "quick_capture",
      })
    ).toEqual({ preference: "quick_capture", source: "cookie" });

    // Both absent / invalid fall back to default summary
    expect(
      resolveEffectiveLaunchPreference({
        storage: makeStorage(null),
        cookiePreference: null,
        cookieString: "foo=bar",
      })
    ).toEqual({ preference: "summary", source: "default" });
  });
});
