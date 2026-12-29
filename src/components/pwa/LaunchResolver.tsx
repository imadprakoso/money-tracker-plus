"use client";

import React, { useCallback, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useApp } from "@/components/Providers";
import {
  resolveEffectiveLaunchPreference,
  resolveLaunchDestination,
  writeLaunchPreference,
  writeLaunchPreferenceCookie,
  type PwaLaunchScreen,
} from "@/lib/pwa/launch-preference";

export function LaunchResolver({
  cookiePreference = null,
}: {
  cookiePreference?: PwaLaunchScreen | null;
}) {
  const router = useRouter();
  const { t } = useApp();
  const didRedirectRef = useRef(false);

  const performLaunchRedirect = useCallback(() => {
    const { preference, source } = resolveEffectiveLaunchPreference({
      cookiePreference,
    });

    if (source === "local_storage") {
      writeLaunchPreferenceCookie(preference);
    } else if (source === "cookie" && preference === "quick_capture") {
      writeLaunchPreference("quick_capture");
    }

    const target = resolveLaunchDestination(preference);
    router.replace(target);
  }, [cookiePreference, router]);

  useEffect(() => {
    if (!didRedirectRef.current) {
      didRedirectRef.current = true;
      performLaunchRedirect();
    }

    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        didRedirectRef.current = true;
        performLaunchRedirect();
      }
    };

    window.addEventListener("pageshow", handlePageShow);
    return () => {
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, [performLaunchRedirect]);

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-dvh items-center justify-center bg-background pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] text-foreground"
    >
      <span
        aria-hidden="true"
        className="size-6 animate-spin rounded-full border-2 border-line border-t-primary"
      />
      <span className="sr-only">{t("Membuka DuitPlus…")}</span>
    </div>
  );
}
