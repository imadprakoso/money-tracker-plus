import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import {
  buildAuthCallbackUrl,
  classifyAuthCallbackError,
  resolveSafeAuthOrigin,
  sanitizeAuthNextPath,
} from "@/lib/auth-redirect";

describe("auth-redirect helpers", () => {
  it("resolves NEXT_PUBLIC_SITE_URL origin when valid http(s) and falls back to req.nextUrl.origin", () => {
    const req = new NextRequest("https://app.example.com/api/auth/register");

    expect(
      resolveSafeAuthOrigin(req, {
        NODE_ENV: "test",
        NEXT_PUBLIC_SITE_URL: "https://money-tracker-plus.vercel.app/some/path",
      })
    ).toBe("https://money-tracker-plus.vercel.app");

    expect(
      resolveSafeAuthOrigin(req, {
        NODE_ENV: "test",
        NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
      })
    ).toBe("http://localhost:3000");

    expect(
      resolveSafeAuthOrigin(req, {
        NODE_ENV: "test",
        NEXT_PUBLIC_SITE_URL: "javascript:alert(1)",
      })
    ).toBe("https://app.example.com");

    expect(
      resolveSafeAuthOrigin(req, {
        NODE_ENV: "test",
        NEXT_PUBLIC_SITE_URL: "not-a-url",
      })
    ).toBe("https://app.example.com");

    expect(resolveSafeAuthOrigin(req, { NODE_ENV: "test" })).toBe(
      "https://app.example.com"
    );
  });

  it("blocks open redirects and allows only safe relative paths", () => {
    expect(sanitizeAuthNextPath("/")).toBe("/");
    expect(sanitizeAuthNextPath("/login?mode=reset")).toBe("/login?mode=reset");
    expect(sanitizeAuthNextPath(" /transactions?tab=audit ")).toBe(
      "/transactions?tab=audit"
    );

    expect(sanitizeAuthNextPath(null)).toBe("/");
    expect(sanitizeAuthNextPath("")).toBe("/");
    expect(sanitizeAuthNextPath("https://evil.example/phish")).toBe("/");
    expect(sanitizeAuthNextPath("//evil.example/phish")).toBe("/");
    expect(sanitizeAuthNextPath("/\\evil.example")).toBe("/");
    expect(sanitizeAuthNextPath("/ok\r\nInjected: header")).toBe("/");
    expect(sanitizeAuthNextPath("relative/path")).toBe("/");
  });

  it("builds /auth/callback URLs with optional sanitized next param", () => {
    expect(buildAuthCallbackUrl("https://money-tracker-plus.vercel.app", "/")).toBe(
      "https://money-tracker-plus.vercel.app/auth/callback"
    );
    expect(
      buildAuthCallbackUrl("https://money-tracker-plus.vercel.app", "/login?mode=reset")
    ).toBe(
      "https://money-tracker-plus.vercel.app/auth/callback?next=%2Flogin%3Fmode%3Dreset"
    );
    expect(
      buildAuthCallbackUrl(
        "https://money-tracker-plus.vercel.app",
        "https://evil.example"
      )
    ).toBe("https://money-tracker-plus.vercel.app/auth/callback");
  });

  it("classifies PKCE verifier errors separately from expired/invalid links", () => {
    expect(
      classifyAuthCallbackError("invalid request: both auth code and code verifier should be non-empty")
    ).toBe("pkce");
    expect(classifyAuthCallbackError("PKCE verifier mismatch")).toBe("pkce");
    expect(classifyAuthCallbackError("Email link is invalid or has expired")).toBe(
      "expired"
    );
    expect(classifyAuthCallbackError(undefined)).toBe("expired");
  });
});
