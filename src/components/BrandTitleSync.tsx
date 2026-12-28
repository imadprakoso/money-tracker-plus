"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useApp } from "@/components/Providers";
import { resolveDocumentTitle } from "@/lib/brand-metadata";

export function BrandTitleSync() {
  const pathname = usePathname();
  const { language, session, sessionLoading } = useApp();

  useEffect(() => {
    if (pathname === "/login") return;
    if (pathname === "/" && sessionLoading) return;

    const nextTitle = resolveDocumentTitle({
      pathname,
      authenticated: Boolean(session?.authenticated),
      language,
    });
    document.title = nextTitle;
    const raf = window.requestAnimationFrame(() => {
      document.title = nextTitle;
    });
    return () => window.cancelAnimationFrame(raf);
  }, [language, pathname, session?.authenticated, sessionLoading]);

  return null;
}
