import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => {
  const mockSignInWithPassword = vi.fn();
  const mockSignUp = vi.fn();
  const mockResetPasswordForEmail = vi.fn();
  const mockEnsureDefaultUserData = vi.fn();
  const mockCreateSupabaseServerClient = vi.fn();
  const mockResolveDataProvider = vi.fn(() => "supabase");
  const mockVerifySameOrigin = vi.fn(() => true);
  return {
    mockSignInWithPassword,
    mockSignUp,
    mockResetPasswordForEmail,
    mockEnsureDefaultUserData,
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

import { POST as loginRoute } from "@/app/api/auth/login/route";
import { POST as registerRoute } from "@/app/api/auth/register/route";
import { POST as forgotPasswordRoute } from "@/app/api/auth/forgot-password/route";

describe("auth route resilience against Supabase transport/timeout failures", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.mockResolveDataProvider.mockReturnValue("supabase");
    hoisted.mockVerifySameOrigin.mockReturnValue(true);
    hoisted.mockEnsureDefaultUserData.mockResolvedValue(undefined);
    hoisted.mockCreateSupabaseServerClient.mockResolvedValue({
      auth: {
        signInWithPassword: hoisted.mockSignInWithPassword,
        signUp: hoisted.mockSignUp,
        resetPasswordForEmail: hoisted.mockResetPasswordForEmail,
      },
    });
  });

  it("POST /api/auth/login returns 503 cleanly when signInWithPassword throws timeout/transport error", async () => {
    const timeoutErr = Object.assign(new Error("Supabase request timed out after 8000ms"), {
      name: "AbortError",
      code: "SUPABASE_TIMEOUT",
    });
    hoisted.mockSignInWithPassword.mockRejectedValueOnce(timeoutErr);

    const res = await loginRoute(
      new NextRequest("https://www.duitplus.my.id/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "qa@example.com", password: "ValidPassword1!" }),
      })
    );
    const json = await res.json();
    expect(res.status).toBe(503);
    expect(json.code).toBe("auth_service_unavailable");
  });

  it("POST /api/auth/login returns 503 cleanly when Supabase returns AuthRetryableFetchError", async () => {
    hoisted.mockSignInWithPassword.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { name: "AuthRetryableFetchError", status: 0, message: "fetch failed" },
    });

    const res = await loginRoute(
      new NextRequest("https://www.duitplus.my.id/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "qa@example.com", password: "ValidPassword1!" }),
      })
    );
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe("auth_service_unavailable");
  });

  it("POST /api/auth/login still returns 200 when ensureDefaultUserData fails transiently after auth succeeds", async () => {
    hoisted.mockSignInWithPassword.mockResolvedValueOnce({
      data: { user: { id: "user-123", email: "qa@example.com" }, session: {} },
      error: null,
    });
    hoisted.mockEnsureDefaultUserData.mockRejectedValueOnce(
      new Error("PostgREST timeout")
    );

    const res = await loginRoute(
      new NextRequest("https://www.duitplus.my.id/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "qa@example.com", password: "ValidPassword1!" }),
      })
    );
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.user.id).toBe("user-123");
    expect(json.mode).toBe("supabase");
  });

  it("POST /api/auth/login preserves 401 on invalid credentials", async () => {
    hoisted.mockSignInWithPassword.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { name: "AuthApiError", status: 400, message: "Invalid login credentials" },
    });

    const res = await loginRoute(
      new NextRequest("https://www.duitplus.my.id/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "qa@example.com", password: "WrongPassword1!" }),
      })
    );
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe("Invalid login credentials");
  });

  it("POST /api/auth/register and /api/auth/forgot-password return 503 on transport errors", async () => {
    hoisted.mockSignUp.mockRejectedValueOnce(new TypeError("fetch failed"));
    const regRes = await registerRoute(
      new NextRequest("https://www.duitplus.my.id/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "qa@example.com",
          password: "ValidPassword1!",
          display_name: "QA",
        }),
      })
    );
    expect(regRes.status).toBe(503);

    hoisted.mockResetPasswordForEmail.mockRejectedValueOnce(new TypeError("fetch failed"));
    const forgotRes = await forgotPasswordRoute(
      new NextRequest("https://www.duitplus.my.id/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "qa@example.com" }),
      })
    );
    expect(forgotRes.status).toBe(503);
  });
});
