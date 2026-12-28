import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  BRAND_NAME,
  CANONICAL_SITE_ORIGIN,
  CANONICAL_SITE_URL,
  DEFAULT_SITE_TITLE_EN,
  DEFAULT_SITE_TITLE_ID,
  resolveDocumentTitle,
} from "@/lib/brand-metadata";
import sitemap from "@/app/sitemap";
import robots from "@/app/robots";

describe("DuitPlus public brand metadata & canonical domain", () => {
  it("resolves exact Indonesian and English browser titles across public, auth, and app routes", () => {
    expect(
      resolveDocumentTitle({ pathname: "/", authenticated: false, language: "id" })
    ).toBe(DEFAULT_SITE_TITLE_ID);
    expect(
      resolveDocumentTitle({ pathname: "/", authenticated: false, language: "en" })
    ).toBe(DEFAULT_SITE_TITLE_EN);
    expect(
      resolveDocumentTitle({ pathname: "/", authenticated: true, language: "id" })
    ).toBe("Ringkasan | DuitPlus");
    expect(
      resolveDocumentTitle({ pathname: "/", authenticated: true, language: "en" })
    ).toBe("Summary | DuitPlus");

    expect(
      resolveDocumentTitle({ pathname: "/login", authenticated: false, language: "id", authView: "login" })
    ).toBe("Masuk | DuitPlus");
    expect(
      resolveDocumentTitle({ pathname: "/login", authenticated: false, language: "id", authView: "register" })
    ).toBe("Daftar | DuitPlus");
    expect(
      resolveDocumentTitle({ pathname: "/login", authenticated: false, language: "en", authView: "login" })
    ).toBe("Sign In | DuitPlus");
    expect(
      resolveDocumentTitle({ pathname: "/login", authenticated: false, language: "en", authView: "register" })
    ).toBe("Sign Up | DuitPlus");
    expect(
      resolveDocumentTitle({ pathname: "/login", authenticated: false, language: "id", authView: "forgot" })
    ).toBe("Atur Ulang Kata Sandi | DuitPlus");
    expect(
      resolveDocumentTitle({ pathname: "/login", authenticated: false, language: "id", authView: "reset" })
    ).toBe("Kata Sandi Baru | DuitPlus");

    expect(
      resolveDocumentTitle({ pathname: "/transactions", authenticated: true, language: "id" })
    ).toBe("Transaksi | DuitPlus");
    expect(
      resolveDocumentTitle({ pathname: "/accounts", authenticated: true, language: "id" })
    ).toBe("Akun | DuitPlus");
    expect(
      resolveDocumentTitle({ pathname: "/reports", authenticated: true, language: "id" })
    ).toBe("Laporan | DuitPlus");
    expect(
      resolveDocumentTitle({ pathname: "/settings", authenticated: true, language: "id" })
    ).toBe("Pengaturan | DuitPlus");
    expect(
      resolveDocumentTitle({ pathname: "/add", authenticated: true, language: "id" })
    ).toBe("Catat Transaksi | DuitPlus");
    expect(
      resolveDocumentTitle({ pathname: "/import", authenticated: true, language: "id" })
    ).toBe("Impor CSV | DuitPlus");

    expect(
      resolveDocumentTitle({ pathname: "/transactions", authenticated: true, language: "en" })
    ).toBe("Transactions | DuitPlus");
    expect(
      resolveDocumentTitle({ pathname: "/accounts", authenticated: true, language: "en" })
    ).toBe("Accounts | DuitPlus");
    expect(
      resolveDocumentTitle({ pathname: "/reports", authenticated: true, language: "en" })
    ).toBe("Reports | DuitPlus");
    expect(
      resolveDocumentTitle({ pathname: "/settings", authenticated: true, language: "en" })
    ).toBe("Settings | DuitPlus");
  });

  it("uses DuitPlus consistently in public/manifest.webmanifest without legacy Money Tracker+ branding", () => {
    const manifestPath = path.resolve(process.cwd(), "public/manifest.webmanifest");
    const raw = fs.readFileSync(manifestPath, "utf8");
    const parsed = JSON.parse(raw) as { name: string; short_name: string; description: string };
    expect(parsed.name).toBe(BRAND_NAME);
    expect(parsed.short_name).toBe(BRAND_NAME);
    expect(raw).not.toMatch(/Money Tracker\+|Money\+/i);
  });

  it("points sitemap and robots consistently to https://www.duitplus.my.id/", () => {
    expect(CANONICAL_SITE_ORIGIN).toBe("https://www.duitplus.my.id");
    expect(CANONICAL_SITE_URL).toBe("https://www.duitplus.my.id/");
    const entries = sitemap();
    expect(entries[0]?.url).toBe("https://www.duitplus.my.id/");
    const robotConfig = robots();
    expect(robotConfig.sitemap).toBe("https://www.duitplus.my.id/sitemap.xml");
  });
});
