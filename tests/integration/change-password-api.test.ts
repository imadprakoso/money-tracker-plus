import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetLocalRepositoryCacheForTest } from "@/lib/data";

const hoisted = vi.hoisted(() => {
  const mockUpdateUser = vi.fn();
  const mockReauthenticate = vi.fn();
  const mockSignOut = vi.fn();
  const mockCreateSupabaseServerClient = vi.fn();
  const mockResolveDataProvider = vi.fn(() => "supabase");
  const mockVerifySameOrigin = vi.fn(() => true);
  const currentUserRef: { value: { id: string; email: string } | null } = {
    value: { id: "user-pw-1", email: "qa@example.com" },
  };
  return {
    mockUpdateUser,
    mockReauthenticate,
    mockSignOut,
    mockCreateSupabaseServerClient,
    mockResolveDataProvider,
    mockVerifySameOrigin,
    currentUserRef,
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

vi.mock("@/lib/auth", async () => {
  const actual = await vi.importActual<typeof import("@/lib/auth")>("@/lib/auth");
  return {
    ...actual,
    requireSessionUser: vi.fn(async () => {
      if (!hoisted.currentUserRef.value) {
        return {
          response: new Response(JSON.stringify({ error: "Unauthorized" }), {
            status: 401,
            headers: {
              "Content-Type": "application/json",
              "Cache-Control": "private, no-store, max-age=0",
            },
          }),
        };
      }
      return {
        user: hoisted.currentUserRef.value,
        mode: hoisted.mockResolveDataProvider() as "local" | "supabase",
      };
    }),
  };
});

import { POST as changePasswordPost } from "@/app/api/auth/change-password/route";
import { POST as reauthenticatePost } from "@/app/api/auth/reauthenticate/route";
import { getLocalRepository } from "@/lib/data";

describe("Phase 5.3 — Self-service password change & reauthentication", () => {
  const testDir = fs.mkdtempSync(path.join(os.tmpdir(), "duitplus-p53-pw-"));

  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.mockResolveDataProvider.mockReturnValue("supabase");
    hoisted.mockVerifySameOrigin.mockReturnValue(true);
    hoisted.currentUserRef.value = { id: "user-pw-1", email: "qa@example.com" };
    hoisted.mockSignOut.mockResolvedValue({ error: null });
    hoisted.mockCreateSupabaseServerClient.mockResolvedValue({
      auth: {
        updateUser: hoisted.mockUpdateUser,
        reauthenticate: hoisted.mockReauthenticate,
        signOut: hoisted.mockSignOut,
      },
    });
  });

  afterAll(() => {
    fs.rmSync(testDir, { recursive: true, force: true });
  });

  it("enforces auth, CSRF, min 8 chars, confirmation match, and exact non-trimmed password in Supabase mode", async () => {
    hoisted.currentUserRef.value = null;
    const unauthRes = await changePasswordPost(
      new NextRequest("https://www.duitplus.my.id/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ new_password: "NewPassword1!", confirm_password: "NewPassword1!" }),
      })
    );
    expect(unauthRes.status).toBe(401);
    expect(unauthRes.headers.get("cache-control")).toContain("no-store");

    hoisted.currentUserRef.value = { id: "user-pw-1", email: "qa@example.com" };
    hoisted.mockVerifySameOrigin.mockReturnValueOnce(false);
    const csrfRes = await changePasswordPost(
      new NextRequest("https://www.duitplus.my.id/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ new_password: "NewPassword1!", confirm_password: "NewPassword1!" }),
      })
    );
    expect(csrfRes.status).toBe(403);

    const shortRes = await changePasswordPost(
      new NextRequest("https://www.duitplus.my.id/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ new_password: "short", confirm_password: "short" }),
      })
    );
    expect(shortRes.status).toBe(400);

    const mismatchRes = await changePasswordPost(
      new NextRequest("https://www.duitplus.my.id/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ new_password: "NewPassword1!", confirm_password: "DifferentPassword2!" }),
      })
    );
    expect(mismatchRes.status).toBe(400);

    const exactPassword = "  My$trong P@ss 2026!  ";
    hoisted.mockUpdateUser.mockResolvedValueOnce({ data: { user: {} }, error: null });
    const okRes = await changePasswordPost(
      new NextRequest("https://www.duitplus.my.id/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          new_password: exactPassword,
          confirm_password: exactPassword,
          // Client-supplied target user_id must be ignored completely
          user_id: "00000000-0000-0000-0000-000000000000",
        }),
      })
    );
    const okJson = await okRes.json();
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(okJson.ok).toBe(true);
    expect(okJson.other_sessions_revoked).toBe(true);
    expect(hoisted.mockUpdateUser).toHaveBeenCalledWith({ password: exactPassword });
    expect(hoisted.mockSignOut).toHaveBeenCalledWith({ scope: "others" });
  });

  it("handles Supabase reauthentication_needed -> reauthenticate OTP -> retry with nonce and transport 503", async () => {
    hoisted.mockUpdateUser.mockResolvedValueOnce({
      data: { user: null },
      error: { code: "reauthentication_needed", message: "Reauthentication needed" },
    });
    const reauthReqRes = await changePasswordPost(
      new NextRequest("https://www.duitplus.my.id/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          new_password: "UpdatedPassword123!",
          confirm_password: "UpdatedPassword123!",
        }),
      })
    );
    const reauthJson = await reauthReqRes.json();
    expect(reauthReqRes.status).toBe(403);
    expect(reauthJson.requires_reauthentication).toBe(true);

    hoisted.mockReauthenticate.mockResolvedValueOnce({ error: null });
    const otpRes = await reauthenticatePost(
      new NextRequest("https://www.duitplus.my.id/api/auth/reauthenticate", {
        method: "POST",
      })
    );
    expect(otpRes.status).toBe(200);
    expect(hoisted.mockReauthenticate).toHaveBeenCalledTimes(1);

    hoisted.mockUpdateUser.mockResolvedValueOnce({ data: { user: {} }, error: null });
    const retryRes = await changePasswordPost(
      new NextRequest("https://www.duitplus.my.id/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          new_password: "UpdatedPassword123!",
          confirm_password: "UpdatedPassword123!",
          nonce: "123456",
        }),
      })
    );
    expect(retryRes.status).toBe(200);
    expect(hoisted.mockUpdateUser).toHaveBeenLastCalledWith({
      password: "UpdatedPassword123!",
      nonce: "123456",
    });

    hoisted.mockUpdateUser.mockRejectedValueOnce(new TypeError("fetch failed"));
    const outageRes = await changePasswordPost(
      new NextRequest("https://www.duitplus.my.id/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          new_password: "UpdatedPassword123!",
          confirm_password: "UpdatedPassword123!",
        }),
      })
    );
    expect(outageRes.status).toBe(503);
  });

  it("invalidates previous password and isolates cross-user accounts in local mode", async () => {
    process.env.APP_ENV = "test";
    process.env.DATA_PROVIDER = "local";
    process.env.LOCAL_DATA_DIR = testDir;
    resetLocalRepositoryCacheForTest();
    hoisted.mockResolveDataProvider.mockReturnValue("local");

    const repo = getLocalRepository(testDir);
    const userA = await repo.registerUser("pwa@example.com", "InitialPass1!", "User A");
    const userB = await repo.registerUser("pwb@example.com", "OtherPass1!", "User B");
    hoisted.currentUserRef.value = userA;

    const res = await changePasswordPost(
      new NextRequest("http://localhost/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          new_password: "BrandNewPassword9!",
          confirm_password: "BrandNewPassword9!",
          user_id: userB.id, // Must be ignored
        }),
      })
    );
    expect(res.status).toBe(200);

    // Old password rejected, new password works
    expect(await repo.authenticateUser("pwa@example.com", "InitialPass1!")).toBeNull();
    expect(await repo.authenticateUser("pwa@example.com", "BrandNewPassword9!")).toEqual(userA);
    // Other user unaffected
    expect(await repo.authenticateUser("pwb@example.com", "OtherPass1!")).toEqual(userB);
    // Audit log contains zero password values
    const logs = await repo.listAuditLogs(userA.id, 10);
    expect(JSON.stringify(logs)).not.toContain("BrandNewPassword9!");
    expect(JSON.stringify(logs)).not.toContain("InitialPass1!");
  });
});
