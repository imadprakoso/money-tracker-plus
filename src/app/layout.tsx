import type { Metadata, Viewport } from "next";
import React from "react";
import "./globals.css";
import { Providers } from "@/components/Providers";
import { AppShell } from "@/components/AppShell";

export const metadata: Metadata = {
  metadataBase: new URL("https://duitplus.my.id"),
  title: {
    default: "DuitPlus — Catat dan Kelola Keuangan dengan Lebih Mudah",
    template: "%s · DuitPlus",
  },
  description:
    "Kelola keuangan pribadi, catat transaksi, pindai struk dengan AI, dan gunakan Apple Shortcuts dalam satu aplikasi.",
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    url: "https://duitplus.my.id",
    siteName: "DuitPlus",
    locale: "id_ID",
    title: "DuitPlus — Catat dan Kelola Keuangan dengan Lebih Mudah",
    description:
      "Kelola keuangan pribadi, catat transaksi, pindai struk dengan AI, dan gunakan Apple Shortcuts dalam satu aplikasi.",
  },
  twitter: {
    card: "summary_large_image",
    title: "DuitPlus — Catat dan Kelola Keuangan dengan Lebih Mudah",
    description:
      "Kelola keuangan pribadi, catat transaksi, pindai struk dengan AI, dan gunakan Apple Shortcuts dalam satu aplikasi.",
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
    title: "DuitPlus",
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
