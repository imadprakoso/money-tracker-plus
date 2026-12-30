import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-admin-api-"));
let activeSession: { id: string; email: string } | null = null;

vi.mock("@/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth")>();
  const { isUserSuspended } = await import("@/lib/admin/auth");
  const { noStoreJson } = await import("@/lib/http");
  return {
    ...actual,
    getSessionUser: vi.fn(async () => activeSession),
    requireSessionUser: vi.fn(async () => {
      if (!activeSession) {
        return { response: noStoreJson({ error: "Unauthorized" }, { status: 401 }) };
      }
      if (await isUserSuspended(activeSession.id)) {
        return {
          response: noStoreJson(
            { code: "account_suspended", error: "Account suspended" },
            { status: 403 }
          ),
        };
      }
      return { user: activeSession };
    }),
  };
});

describe("Phase 6 Admin V1 API, authorization, suspension, tokens & privacy boundary", () => {
  const origEnv = {
    APP_ENV: process.env.APP_ENV,
    DATA_PROVIDER: process.env.DATA_PROVIDER,
    LOCAL_DATA_DIR: process.env.LOCAL_DATA_DIR,
    ALLOW_DEMO_AUTH: process.env.ALLOW_DEMO_AUTH,
  };

  let overviewRoute: typeof import("@/app/api/admin/overview/route");
  let usersRoute: typeof import("@/app/api/admin/users/route");
  let userDetailRoute: typeof import("@/app/api/admin/users/[id]/route");
  let userStatusRoute: typeof import("@/app/api/admin/users/[id]/status/route");
  let userEntitlementRoute: typeof import("@/app/api/admin/users/[id]/entitlements/route");
  let userResetRoute: typeof import("@/app/api/admin/users/[id]/reset-password/route");
  let activityRoute: typeof import("@/app/api/admin/activity/route");
  let loginRoute: typeof import("@/app/api/auth/login/route");
  let sessionRoute: typeof import("@/app/api/auth/session/route");
  let changePwRoute: typeof import("@/app/api/auth/change-password/route");
  let tokensRoute: typeof import("@/app/api/tokens/route");
  let shortcutOptionsRoute: typeof import("@/app/api/shortcut/options/route");
  let dashboardRoute: typeof import("@/app/api/dashboard/route");

  const adminUser = {
    id: "11111111-1111-4111-8111-111111111111",
    email: "demo@moneytracker.local",
  };
  let memberId = "";
  let memberEmail = "created-member@example.com";
  let memberToken = "";

  function makeReq(url: string, init?: RequestInit): NextRequest {
    const headers = new Headers(init?.headers);
    headers.set("host", "127.0.0.1:3100");
    if (init?.method && init.method !== "GET") {
      headers.set("origin", "http://127.0.0.1:3100");
      if (!headers.has("content-type")) {
        headers.set("content-type", "application/json");
      }
    }
    return new NextRequest(url, {
      method: init?.method,
      body: init?.body,
      headers,
    });
  }

  beforeAll(async () => {
    process.env.APP_ENV = "test";
    process.env.DATA_PROVIDER = "local";
    process.env.LOCAL_DATA_DIR = tmpDir;
    process.env.ALLOW_DEMO_AUTH = "true";

    overviewRoute = await import("@/app/api/admin/overview/route");
    usersRoute = await import("@/app/api/admin/users/route");
    userDetailRoute = await import("@/app/api/admin/users/[id]/route");
    userStatusRoute = await import("@/app/api/admin/users/[id]/status/route");
    userEntitlementRoute = await import("@/app/api/admin/users/[id]/entitlements/route");
    userResetRoute = await import("@/app/api/admin/users/[id]/reset-password/route");
    activityRoute = await import("@/app/api/admin/activity/route");
    loginRoute = await import("@/app/api/auth/login/route");
    sessionRoute = await import("@/app/api/auth/session/route");
    changePwRoute = await import("@/app/api/auth/change-password/route");
    tokensRoute = await import("@/app/api/tokens/route");
    shortcutOptionsRoute = await import("@/app/api/shortcut/options/route");
    dashboardRoute = await import("@/app/api/dashboard/route");
  });

  afterAll(() => {
    process.env.APP_ENV = origEnv.APP_ENV;
    process.env.DATA_PROVIDER = origEnv.DATA_PROVIDER;
    process.env.LOCAL_DATA_DIR = origEnv.LOCAL_DATA_DIR;
    process.env.ALLOW_DEMO_AUTH = origEnv.ALLOW_DEMO_AUTH;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("fails closed (401) for unauthenticated requests to every admin endpoint", async () => {
    activeSession = null;
    expect((await overviewRoute.GET(makeReq("http://127.0.0.1:3100/api/admin/overview"))).status).toBe(401);
    expect((await usersRoute.GET(makeReq("http://127.0.0.1:3100/api/admin/users"))).status).toBe(401);
    expect((await usersRoute.POST(makeReq("http://127.0.0.1:3100/api/admin/users", { method: "POST", body: "{}" }))).status).toBe(401);
    expect((await userDetailRoute.GET(makeReq("http://127.0.0.1:3100/api/admin/users/x"), { params: Promise.resolve({ id: "x" }) })).status).toBe(401);
    expect((await userStatusRoute.PATCH(makeReq("http://127.0.0.1:3100/api/admin/users/x/status", { method: "PATCH", body: "{}" }), { params: Promise.resolve({ id: "x" }) })).status).toBe(401);
    expect((await userEntitlementRoute.PUT(makeReq("http://127.0.0.1:3100/api/admin/users/x/entitlements", { method: "PUT", body: "{}" }), { params: Promise.resolve({ id: "x" }) })).status).toBe(401);
    expect((await userResetRoute.POST(makeReq("http://127.0.0.1:3100/api/admin/users/x/reset-password", { method: "POST" }), { params: Promise.resolve({ id: "x" }) })).status).toBe(401);
    expect((await activityRoute.GET(makeReq("http://127.0.0.1:3100/api/admin/activity"))).status).toBe(401);
  });

  it("allows admin to create a member user, rejects duplicate email, and records sanitized audit log", async () => {
    activeSession = adminUser;
    const createRes = await usersRoute.POST(
      makeReq("http://127.0.0.1:3100/api/admin/users", {
        method: "POST",
        body: JSON.stringify({
          full_name: "New Member",
          email: memberEmail,
          password: "InitialPassword!1",
          confirm_password: "InitialPassword!1",
          ai_receipt_scan: false,
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const createdJson = await createRes.json();
    expect(createdJson.user.role).toBe("member");
    expect(createdJson.user.status).toBe("active");
    expect(createdJson.user.ai_receipt_scan).toBe(false);
    expect(createdJson.user.must_change_password).toBe(true);
    memberId = createdJson.user.id;

    // Duplicate email rejected cleanly
    const dupRes = await usersRoute.POST(
      makeReq("http://127.0.0.1:3100/api/admin/users", {
        method: "POST",
        body: JSON.stringify({
          full_name: "Duplicate",
          email: memberEmail,
          password: "InitialPassword!1",
          confirm_password: "InitialPassword!1",
        }),
      })
    );
    expect(dupRes.status).toBe(409);

    // Self-suspension blocked
    const selfRes = await userStatusRoute.PATCH(
      makeReq(`http://127.0.0.1:3100/api/admin/users/${adminUser.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: "suspended" }),
      }),
      { params: Promise.resolve({ id: adminUser.id }) }
    );
    expect(selfRes.status).toBe(400);

    // Activity log is read-only (no mutation handlers exported)
    expect("POST" in activityRoute).toBe(false);
    expect("PATCH" in activityRoute).toBe(false);
    expect("DELETE" in activityRoute).toBe(false);
  });

  it("denies member access (403) to all admin endpoints and allows member login + password change + token creation", async () => {
    activeSession = { id: memberId, email: memberEmail };
    expect((await overviewRoute.GET(makeReq("http://127.0.0.1:3100/api/admin/overview"))).status).toBe(403);
    expect((await usersRoute.GET(makeReq("http://127.0.0.1:3100/api/admin/users"))).status).toBe(403);
    expect((await activityRoute.GET(makeReq("http://127.0.0.1:3100/api/admin/activity"))).status).toBe(403);

    // New member can log in with initial password
    const loginRes = await loginRoute.POST(
      makeReq("http://127.0.0.1:3100/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: memberEmail, password: "InitialPassword!1" }),
      })
    );
    expect(loginRes.status).toBe(200);

    // Change own password -> clears must_change_password
    const pwRes = await changePwRoute.POST(
      makeReq("http://127.0.0.1:3100/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({
          new_password: "UpdatedPassword!2",
          confirm_password: "UpdatedPassword!2",
        }),
      })
    );
    expect(pwRes.status).toBe(200);

    const sessJson = await (await sessionRoute.GET()).json();
    expect(sessJson.must_change_password).toBe(false);
    expect(sessJson.role).toBe("member");

    // Create personal API token for suspension test
    const tokRes = await tokensRoute.POST(
      makeReq("http://127.0.0.1:3100/api/tokens", {
        method: "POST",
        body: JSON.stringify({ label: "Member Shortcut" }),
      })
    );
    expect(tokRes.status).toBe(201);
    memberToken = (await tokRes.json()).raw_token;
    expect(memberToken).toMatch(/^mtp_live_/);
  });

  it("enforces account suspension on login, sessions, protected APIs, and Personal API Tokens, then restores on reactivation", async () => {
    activeSession = adminUser;
    const susRes = await userStatusRoute.PATCH(
      makeReq(`http://127.0.0.1:3100/api/admin/users/${memberId}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: "suspended", reason: "QA check" }),
      }),
      { params: Promise.resolve({ id: memberId }) }
    );
    expect(susRes.status).toBe(200);

    // Personal API Token blocked while suspended
    const optBlocked = await shortcutOptionsRoute.GET(
      makeReq("http://127.0.0.1:3100/api/shortcut/options", {
        headers: { Authorization: `Bearer ${memberToken}` },
      })
    );
    expect(optBlocked.status).toBe(403);
    expect((await optBlocked.json()).code).toBe("account_suspended");

    // Login blocked while suspended
    const loginBlocked = await loginRoute.POST(
      makeReq("http://127.0.0.1:3100/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: memberEmail, password: "UpdatedPassword!2" }),
      })
    );
    expect(loginBlocked.status).toBe(403);

    // Existing session blocked from protected financial APIs
    activeSession = { id: memberId, email: memberEmail };
    const dashBlocked = await dashboardRoute.GET(
      makeReq("http://127.0.0.1:3100/api/dashboard")
    );
    expect(dashBlocked.status).toBe(403);

    // Reactivate -> access restored
    activeSession = adminUser;
    const reactRes = await userStatusRoute.PATCH(
      makeReq(`http://127.0.0.1:3100/api/admin/users/${memberId}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: "active" }),
      }),
      { params: Promise.resolve({ id: memberId }) }
    );
    expect(reactRes.status).toBe(200);

    const optRestored = await shortcutOptionsRoute.GET(
      makeReq("http://127.0.0.1:3100/api/shortcut/options", {
        headers: { Authorization: `Bearer ${memberToken}` },
      })
    );
    expect(optRestored.status).toBe(200);
  });

  it("grants/revokes AI Receipt entitlement, sends reset email, and keeps audit logs secret-free", async () => {
    activeSession = adminUser;
    const grantRes = await userEntitlementRoute.PUT(
      makeReq(`http://127.0.0.1:3100/api/admin/users/${memberId}/entitlements`, {
        method: "PUT",
        body: JSON.stringify({ feature_key: "ai_receipt_scan", enabled: true }),
      }),
      { params: Promise.resolve({ id: memberId }) }
    );
    expect(grantRes.status).toBe(200);
    expect((await grantRes.json()).user.ai_receipt_scan).toBe(true);

    const revokeRes = await userEntitlementRoute.PUT(
      makeReq(`http://127.0.0.1:3100/api/admin/users/${memberId}/entitlements`, {
        method: "PUT",
        body: JSON.stringify({ feature_key: "ai_receipt_scan", enabled: false }),
      }),
      { params: Promise.resolve({ id: memberId }) }
    );
    expect(revokeRes.status).toBe(200);
    expect((await revokeRes.json()).user.ai_receipt_scan).toBe(false);

    const resetRes = await userResetRoute.POST(
      makeReq(`http://127.0.0.1:3100/api/admin/users/${memberId}/reset-password`, {
        method: "POST",
      }),
      { params: Promise.resolve({ id: memberId }) }
    );
    expect(resetRes.status).toBe(200);

    const actRes = await activityRoute.GET(
      makeReq("http://127.0.0.1:3100/api/admin/activity")
    );
    const actText = await actRes.text();
    expect(actText).toContain("USER_CREATED");
    expect(actText).toContain("USER_SUSPENDED");
    expect(actText).toContain("USER_REACTIVATED");
    expect(actText).toContain("FEATURE_ACCESS_GRANTED");
    expect(actText).toContain("FEATURE_ACCESS_REVOKED");
    expect(actText).toContain("PASSWORD_RESET_REQUESTED");
    expect(actText).not.toContain("InitialPassword!1");
    expect(actText).not.toContain("UpdatedPassword!2");
    expect(actText).not.toContain(memberToken);
  });
});
