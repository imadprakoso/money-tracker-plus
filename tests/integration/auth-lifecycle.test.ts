import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => {
  const mockGetUser = vi.fn();
  const mockSignInWithPassword = vi.fn();
  const mockSignUp = vi.fn();
  const mockExchangeCodeForSession = vi.fn();
  const mockVerifyOtp = vi.fn();
  const mockResetPasswordForEmail = vi.fn();
  const mockUpdateUser = vi.fn();
  const mockEnsureDefaultUserData = vi.fn();
  const mockGetRepository = vi.fn();
  const mockCreateSupabaseServerClient = vi.fn();
  const mockResolveDataProvider = vi.fn(() => "supabase");
  const mockVerifySameOrigin = vi.fn(() => true);

  return {
    mockGetUser,
    mockSignInWithPassword,
    mockSignUp,
    mockExchangeCodeForSession,
    mockVerifyOtp,
    mockResetPasswordForEmail,
    mockUpdateUser,
    mockEnsureDefaultUserData,
    mockGetRepository,
    mockCreateSupabaseServerClient,
    mockResolveDataProvider,
    mockVerifySameOrigin,
  };
});

vi.mock("@/lib/supabase/server", async () => {
  const actual = await vi.importActual<typeof import("@/lib/supabase/server")>(
    "@/lib/supabase/server"
  );
  return {
    ...actual,
    createSupabaseServerClient: hoisted.mockCreateSupabaseServerClient,
  };
});

vi.mock("@/lib/data/supabase-repository", () => ({
  SupabaseLedgerRepository: vi.fn().mockImplementation(() => ({
    ensureDefaultUserData: hoisted.mockEnsureDefaultUserData,
  })),
}));

vi.mock("@/lib/data", () => ({
  getRepository: hoisted.mockGetRepository,
}));

vi.mock("@/lib/config", async () => {
  const actual = await vi.importActual<typeof import("@/lib/config")>("@/lib/config");
  return {
    ...actual,
    resolveDataProvider: hoisted.mockResolveDataProvider,
  };
});

vi.mock("@/lib/http", async () => {
  const actual = await vi.importActual<typeof import("@/lib/http")>("@/lib/http");
  return {
    ...actual,
    verifySameOrigin: hoisted.mockVerifySameOrigin,
  };
});

import { POST as registerRoute } from "@/app/api/auth/register/route";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { GET as callbackRoute } from "@/app/auth/callback/route";
import { POST as forgotPasswordRoute } from "@/app/api/auth/forgot-password/route";
import { POST as resetPasswordRoute } from "@/app/api/auth/reset-password/route";

describe("MT-006 auth lifecycle (register -> callback -> login -> forgot -> reset)", () => {
  const fakeRepo = {
    mode: "supabase" as const,
    ensureDefaultUserData: hoisted.mockEnsureDefaultUserData,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.mockResolveDataProvider.mockReturnValue("supabase");
    hoisted.mockVerifySameOrigin.mockReturnValue(true);
    hoisted.mockGetRepository.mockResolvedValue(fakeRepo);
    hoisted.mockEnsureDefaultUserData.mockResolvedValue(undefined);
    hoisted.mockCreateSupabaseServerClient.mockResolvedValue({
      auth: {
        getUser: hoisted.mockGetUser,
        signInWithPassword: hoisted.mockSignInWithPassword,
        signUp: hoisted.mockSignUp,
        exchangeCodeForSession: hoisted.mockExchangeCodeForSession,
        verifyOtp: hoisted.mockVerifyOtp,
        resetPasswordForEmail: hoisted.mockResetPasswordForEmail,
        updateUser: hoisted.mockUpdateUser,
      },
    });
  });

  it("register trims email, preserves exact password bytes (including spaces/symbols), and passes emailRedirectTo", async () => {
    const exactPassword = "  My$ecret Pass!9  ";
    hoisted.mockSignUp.mockResolvedValueOnce({
      data: {
        user: { id: "user-1", email: "new@example.com" },
        session: null,
      },
      error: null,
    });

    const req = new NextRequest("https://money-tracker-plus.vercel.app/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "  new@example.com  ",
        password: exactPassword,
        display_name: "New User",
      }),
    });
    const res = await registerRoute(req);
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(json.needs_confirmation).toBe(true);
    expect(hoisted.mockSignUp).toHaveBeenCalledWith({
      email: "new@example.com",
      password: exactPassword,
      options: {
        data: { display_name: "New User" },
        emailRedirectTo: "https://money-tracker-plus.vercel.app/auth/callback",
      },
    });
  });

  it("login trims email, preserves exact password, surfaces Supabase errors cleanly, and handles unverified users", async () => {
    const exactPassword = "  My$ecret Pass!9  ";
    hoisted.mockSignInWithPassword.mockResolvedValueOnce({
      data: { user: { id: "user-1", email: "new@example.com" }, session: {} },
      error: null,
    });

    const okRes = await loginRoute(
      new NextRequest("https://money-tracker-plus.vercel.app/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "  new@example.com ", password: exactPassword }),
      })
    );
    expect(okRes.status).toBe(200);
    expect(hoisted.mockSignInWithPassword).toHaveBeenCalledWith({
      email: "new@example.com",
      password: exactPassword,
    });
    expect(hoisted.mockEnsureDefaultUserData).toHaveBeenCalledWith(
      "user-1",
      "new@example.com"
    );

    hoisted.mockSignInWithPassword.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { message: "Email not confirmed" },
    });
    const unverifiedRes = await loginRoute(
      new NextRequest("https://money-tracker-plus.vercel.app/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "pending@example.com", password: exactPassword }),
      })
    );
    expect(unverifiedRes.status).toBe(401);
    expect((await unverifiedRes.json()).error).toBe("Email not confirmed");

    hoisted.mockSignInWithPassword.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { message: "Invalid login credentials" },
    });
    const badRes = await loginRoute(
      new NextRequest("https://money-tracker-plus.vercel.app/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "new@example.com", password: "WrongPassword1!" }),
      })
    );
    expect(badRes.status).toBe(401);
    expect((await badRes.json()).error).toBe("Invalid login credentials");
  });

  it("GET /auth/callback exchanges PKCE code, initializes profile & defaults, sets no-store, and blocks open redirects", async () => {
    hoisted.mockExchangeCodeForSession.mockResolvedValueOnce({
      data: {
        user: {
          id: "user-cb-1",
          email: "cb@example.com",
          user_metadata: { display_name: "Callback User" },
        },
      },
      error: null,
    });

    const res = await callbackRoute(
      new NextRequest(
        "https://money-tracker-plus.vercel.app/auth/callback?code=pkce-code-123&next=https://evil.example"
      )
    );
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://money-tracker-plus.vercel.app/");
    expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(hoisted.mockExchangeCodeForSession).toHaveBeenCalledWith("pkce-code-123");
    expect(hoisted.mockEnsureDefaultUserData).toHaveBeenCalledWith(
      "user-cb-1",
      "cb@example.com",
      "Callback User"
    );
  });

  it("GET /auth/callback verifies OTP token_hash, preserves safe relative next, and classifies PKCE vs expired errors", async () => {
    hoisted.mockVerifyOtp.mockResolvedValueOnce({
      data: { user: { id: "user-otp-1", email: "otp@example.com", user_metadata: {} } },
      error: null,
    });

    const okRes = await callbackRoute(
      new NextRequest(
        "https://money-tracker-plus.vercel.app/auth/callback?token_hash=hash-abc&type=recovery&next=%2Flogin%3Fmode%3Dreset"
      )
    );
    expect(okRes.status).toBe(302);
    expect(okRes.headers.get("location")).toBe(
      "https://money-tracker-plus.vercel.app/login?mode=reset"
    );
    expect(hoisted.mockVerifyOtp).toHaveBeenCalledWith({
      token_hash: "hash-abc",
      type: "recovery",
    });

    hoisted.mockExchangeCodeForSession.mockResolvedValueOnce({
      data: { user: null },
      error: { message: "both auth code and code verifier should be non-empty" },
    });
    const pkceRes = await callbackRoute(
      new NextRequest("https://money-tracker-plus.vercel.app/auth/callback?code=abc")
    );
    expect(pkceRes.status).toBe(302);
    expect(pkceRes.headers.get("location")).toBe(
      "https://money-tracker-plus.vercel.app/login?auth_notice=pkce"
    );

    const missingRes = await callbackRoute(
      new NextRequest("https://money-tracker-plus.vercel.app/auth/callback")
    );
    expect(missingRes.status).toBe(302);
    expect(missingRes.headers.get("location")).toBe(
      "https://money-tracker-plus.vercel.app/login?auth_error=link_invalid"
    );
  });

  it("forgot-password is non-enumerating and surfaces 429 rate limits cleanly", async () => {
    hoisted.mockResetPasswordForEmail.mockResolvedValueOnce({ error: null });
    const okRes = await forgotPasswordRoute(
      new NextRequest("https://money-tracker-plus.vercel.app/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "  user@example.com " }),
      })
    );
    expect(okRes.status).toBe(200);
    expect(hoisted.mockResetPasswordForEmail).toHaveBeenCalledWith("user@example.com", {
      redirectTo:
        "https://money-tracker-plus.vercel.app/auth/callback?next=%2Flogin%3Fmode%3Dreset",
    });

    // Non-existent user error still returns generic 200 (no account enumeration)
    hoisted.mockResetPasswordForEmail.mockResolvedValueOnce({
      error: { status: 400, message: "User not found" },
    });
    const nonEnumRes = await forgotPasswordRoute(
      new NextRequest("https://money-tracker-plus.vercel.app/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "unknown@example.com" }),
      })
    );
    expect(nonEnumRes.status).toBe(200);
    expect((await nonEnumRes.json()).message).toBe((await okRes.json()).message);

    // Rate limit surfaces 429
    hoisted.mockResetPasswordForEmail.mockResolvedValueOnce({
      error: { status: 429, message: "email rate limit exceeded" },
    });
    const rlRes = await forgotPasswordRoute(
      new NextRequest("https://money-tracker-plus.vercel.app/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "user@example.com" }),
      })
    );
    expect(rlRes.status).toBe(429);
  });

  it("reset-password requires auth, enforces min 8 chars without trimming, updates password, and ensures defaults", async () => {
    hoisted.mockGetUser.mockResolvedValueOnce({
      data: { user: null },
      error: { message: "no session" },
    });
    const unauthRes = await resetPasswordRoute(
      new NextRequest("https://money-tracker-plus.vercel.app/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: "NewPassword123!" }),
      })
    );
    expect(unauthRes.status).toBe(401);

    hoisted.mockGetUser.mockResolvedValueOnce({
      data: { user: { id: "user-rst-1", email: "rst@example.com" } },
      error: null,
    });
    const shortRes = await resetPasswordRoute(
      new NextRequest("https://money-tracker-plus.vercel.app/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: "short" }),
      })
    );
    expect(shortRes.status).toBe(400);

    const exactNewPw = "  New$ecret 2026!  ";
    hoisted.mockGetUser.mockResolvedValueOnce({
      data: { user: { id: "user-rst-1", email: "rst@example.com" } },
      error: null,
    });
    hoisted.mockUpdateUser.mockResolvedValueOnce({ error: null });
    const okRes = await resetPasswordRoute(
      new NextRequest("https://money-tracker-plus.vercel.app/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: exactNewPw }),
      })
    );
    expect(okRes.status).toBe(200);
    expect(hoisted.mockUpdateUser).toHaveBeenCalledWith({ password: exactNewPw });
    expect(hoisted.mockEnsureDefaultUserData).toHaveBeenCalledWith(
      "user-rst-1",
      "rst@example.com"
    );
  });
});
