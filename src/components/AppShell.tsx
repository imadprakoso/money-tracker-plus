"use client";

import React, { Suspense, useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useApp } from "@/components/Providers";
import {
  BrandMark,
  CompactThemeSwitch,
  Navigation,
} from "@/components/Navigation";
import { GlobalSearch } from "@/components/search/GlobalSearch";
import { BrandTitleSync } from "@/components/BrandTitleSync";
import { OfflineStatusIndicator } from "@/components/offline/OfflineStatusIndicator";

export function PageSkeleton() {
  const { t } = useApp();
  return (
    <div aria-label={t("Memuat data")} aria-busy="true" className="space-y-6">
      <div className="skeleton h-9 w-44 rounded-full" />
      <div className="grid gap-5 md:grid-cols-[1.15fr_1.4fr]">
        <div className="skeleton h-[218px] rounded-card" />
        <div className="grid grid-cols-2 gap-4">
          <div className="skeleton h-[218px] rounded-card" />
          <div className="skeleton h-[218px] rounded-card" />
        </div>
      </div>
      <div className="panel space-y-4 p-6">
        <div className="skeleton h-6 w-52 rounded-full" />
        {[0, 1, 2, 3].map((item) => (
          <div className="flex items-center gap-4" key={item}>
            <div className="skeleton size-12 rounded-full" />
            <div className="flex-1 space-y-2">
              <div className="skeleton h-4 w-1/3 rounded-full" />
              <div className="skeleton h-3 w-24 rounded-full" />
            </div>
            <div className="skeleton h-4 w-20 rounded-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function AuthenticatedShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { session, sessionLoading, t } = useApp();

  useEffect(() => {
    if (!sessionLoading && !session?.authenticated && pathname !== "/login") {
      router.replace("/login");
    }
  }, [pathname, router, session, sessionLoading]);

  const shouldRenderChildren = sessionLoading || Boolean(session?.authenticated);

  return (
    <div className="min-h-dvh">
      <a
        href="#main-content"
        className="sr-only focus-visible:not-sr-only focus-visible:fixed focus-visible:left-4 focus-visible:top-3 focus-visible:z-50 focus-visible:rounded-full focus-visible:bg-primary focus-visible:px-4 focus-visible:py-2 focus-visible:text-sm focus-visible:font-medium focus-visible:text-onprimary focus-visible:shadow-md lg:focus-visible:left-[16rem]"
      >
        {t("Lewati ke konten utama")}
      </a>
      <Suspense fallback={null}>
        <Navigation />
      </Suspense>
      <header
        className="sticky top-0 z-20 border-b pt-[env(safe-area-inset-top)] backdrop-blur-xl lg:ml-60"
        style={{
          backgroundColor: "color-mix(in srgb, var(--background) 88%, transparent)",
          borderColor: "color-mix(in srgb, var(--card-border) 42%, transparent)",
        }}
      >
        <div className="mx-auto flex h-16 max-w-[1340px] items-center justify-between px-4 sm:px-8 xl:px-12 2xl:px-16">
          <span className="lg:hidden">
            <BrandMark />
          </span>
          <span aria-hidden="true" className="hidden size-10 lg:block" />
          <div className="flex items-center gap-2">
            <OfflineStatusIndicator />
            <GlobalSearch />
            <CompactThemeSwitch />
          </div>
        </div>
      </header>
      <main id="main-content" tabIndex={-1} className="lg:ml-60">
        <div className="mx-auto max-w-[1340px] px-4 pb-[calc(94px+env(safe-area-inset-bottom))] pt-6 sm:px-8 lg:pb-10 lg:pt-8 xl:px-12 2xl:px-16">
          {shouldRenderChildren ? (
            <Suspense fallback={<PageSkeleton />}>
              <div key={pathname} className="page-enter">
                {children}
              </div>
            </Suspense>
          ) : (
            <PageSkeleton />
          )}
        </div>
      </main>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  if (
    pathname === "/login" ||
    pathname === "/" ||
    pathname === "/quick-capture" ||
    pathname === "/launch" ||
    pathname === "/offline-capture"
  ) {
    return (
      <>
        <BrandTitleSync />
        {children}
      </>
    );
  }

  return (
    <>
      <BrandTitleSync />
      <AuthenticatedShell>{children}</AuthenticatedShell>
    </>
  );
}
