import type { Language } from "@/components/i18n/translations";

export const CANONICAL_SITE_ORIGIN = "https://www.duitplus.my.id";
export const CANONICAL_SITE_URL = "https://www.duitplus.my.id/";
export const BRAND_NAME = "DuitPlus";

export const DEFAULT_SITE_TITLE_ID =
  "DuitPlus — Catat dan Kelola Keuangan dengan Lebih Mudah";
export const DEFAULT_SITE_TITLE_EN =
  "DuitPlus — Track and Manage Your Finances with Clarity";

export const DEFAULT_SITE_DESCRIPTION =
  "Kelola keuangan pribadi, catat transaksi, pindai struk dengan AI, dan gunakan Apple Shortcuts dalam satu aplikasi.";

export type AuthPageView = "login" | "register" | "forgot" | "reset";

function formatPageTitle(pageLabel: string): string {
  return `${pageLabel} | ${BRAND_NAME}`;
}

export function resolveDocumentTitle({
  pathname,
  authenticated,
  language,
  authView = "login",
}: {
  pathname: string;
  authenticated: boolean;
  language: Language;
  authView?: AuthPageView;
}): string {
  const isEn = language === "en";

  if (pathname === "/login") {
    if (authView === "register") {
      return formatPageTitle(isEn ? "Sign Up" : "Daftar");
    }
    if (authView === "forgot") {
      return formatPageTitle(isEn ? "Reset Password" : "Atur Ulang Kata Sandi");
    }
    if (authView === "reset") {
      return formatPageTitle(isEn ? "New Password" : "Kata Sandi Baru");
    }
    return formatPageTitle(isEn ? "Sign In" : "Masuk");
  }

  if (pathname === "/transactions") {
    return formatPageTitle(isEn ? "Transactions" : "Transaksi");
  }
  if (pathname === "/accounts") {
    return formatPageTitle(isEn ? "Accounts" : "Akun");
  }
  if (pathname === "/reports") {
    return formatPageTitle(isEn ? "Reports" : "Laporan");
  }
  if (pathname === "/settings") {
    return formatPageTitle(isEn ? "Settings" : "Pengaturan");
  }
  if (pathname === "/add") {
    return formatPageTitle(isEn ? "Add Transaction" : "Catat Transaksi");
  }
  if (pathname === "/quick-capture") {
    return formatPageTitle(isEn ? "Quick Capture" : "Catat Cepat");
  }
  if (pathname === "/import") {
    return formatPageTitle(isEn ? "Import CSV" : "Impor CSV");
  }
  if (pathname === "/admin/users") {
    return formatPageTitle(isEn ? "Admin Users" : "Pengguna Admin");
  }
  if (pathname === "/admin/activity") {
    return formatPageTitle(isEn ? "Admin Activity" : "Aktivitas Admin");
  }
  if (pathname.startsWith("/admin")) {
    return formatPageTitle(isEn ? "Administration" : "Administrasi");
  }

  if (pathname === "/" && authenticated) {
    return formatPageTitle(isEn ? "Summary" : "Ringkasan");
  }

  return isEn ? DEFAULT_SITE_TITLE_EN : DEFAULT_SITE_TITLE_ID;
}
