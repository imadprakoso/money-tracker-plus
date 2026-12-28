import type { Metadata, Viewport } from "next";
import React from "react";
import "./globals.css";
import { Providers } from "@/components/Providers";
import { AppShell } from "@/components/AppShell";
import {
  BRAND_NAME,
  CANONICAL_SITE_ORIGIN,
  CANONICAL_SITE_URL,
  DEFAULT_SITE_DESCRIPTION,
  DEFAULT_SITE_TITLE_ID,
} from "@/lib/brand-metadata";

export const metadata: Metadata = {
  metadataBase: new URL(CANONICAL_SITE_ORIGIN),
  applicationName: BRAND_NAME,
  title: {
    default: DEFAULT_SITE_TITLE_ID,
    template: `%s | ${BRAND_NAME}`,
  },
  description: DEFAULT_SITE_DESCRIPTION,
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    url: CANONICAL_SITE_URL,
    siteName: BRAND_NAME,
    locale: "id_ID",
    title: DEFAULT_SITE_TITLE_ID,
    description: DEFAULT_SITE_DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: DEFAULT_SITE_TITLE_ID,
    description: DEFAULT_SITE_DESCRIPTION,
  },
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/icon.svg",
    shortcut: "/icon.svg",
    apple: "/icon.svg",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: BRAND_NAME,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#525252",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id" suppressHydrationWarning>
      <body>
        <Providers>
          <AppShell>{children}</AppShell>
        </Providers>
      </body>
    </html>
  );
}
