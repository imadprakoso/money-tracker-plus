"use client";

import React, { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useApp } from "@/components/Providers";
import {
  readLaunchPreference,
  resolveLaunchDestination,
} from "@/lib/pwa/launch-preference";

export function LaunchResolver() {
  const router = useRouter();
  const { t } = useApp();
  const didRedirectRef = useRef(false);

  useEffect(() => {
    if (didRedirectRef.current) return;
    didRedirectRef.current = true;
    const pref = readLaunchPreference();
    const target = resolveLaunchDestination(pref);
    router.replace(target);
  }, [router]);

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
