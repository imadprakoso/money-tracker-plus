import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  createSupabaseServerClientMock,
  createSupabaseServiceClientMock,
  maybeSingleMock,
} = vi.hoisted(() => ({
  createSupabaseServerClientMock: vi.fn(),
  createSupabaseServiceClientMock: vi.fn(),
  maybeSingleMock: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: createSupabaseServerClientMock,
  createSupabaseServiceClient: createSupabaseServiceClientMock,
}));

import {
  ACCOUNT_STATUS_UNAVAILABLE_CODE,
  ADMIN_AUTH_UNAVAILABLE_CODE,
  lookupUserAccountControl,
  requireAdminUser,
} from "@/lib/admin/auth";
import { requireSessionUser } from "@/lib/auth";

const TEST_USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

describe("Admin & account-status fail-closed behavior on DB/service errors", () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.APP_ENV = "production";
    process.env.DATA_PROVIDER = "supabase";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_dummy";
    process.env.SUPABASE_SECRET_KEY = "sb_secret_dummy_test";

    createSupabaseServerClientMock.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: TEST_USER_ID, email: "member@example.com" } },
          error: null,
        }),
      },
    });

    createSupabaseServiceClientMock.mockReturnValue({
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: maybeSingleMock,
          })),
        })),
      })),
    });
  });

  afterEach(() => {
    process.env = { ...savedEnv };
  });

  it("reports dbError=true on real DB error even if message mentions user_account_controls", async () => {
    maybeSingleMock.mockResolvedValue({
      data: null,
      error: {
        code: "XX000",
        message: "connection failure on user_account_controls",
      },
    });

    const lookup = await lookupUserAccountControl(TEST_USER_ID);
    expect(lookup.dbError).toBe(true);
    expect(lookup.serviceUnavailable).toBe(false);
    expect(lookup.control.role).toBe("member");

    const sessionRes = await requireSessionUser();
    expect("response" in sessionRes).toBe(true);
    if ("response" in sessionRes) {
      expect(sessionRes.response.status).toBe(503);
      const body = await sessionRes.response.json();
      expect(body.code).toBe(ACCOUNT_STATUS_UNAVAILABLE_CODE);
    }

    const adminRes = await requireAdminUser();
    expect("response" in adminRes).toBe(true);
    if ("response" in adminRes) {
      expect(adminRes.response.status).toBe(503);
      const body = await adminRes.response.json();
      expect(body.code).toBe(ACCOUNT_STATUS_UNAVAILABLE_CODE);
    }
  });

  it("fails closed with 503 admin_auth_unavailable when privileged key is missing in Supabase mode", async () => {
    delete process.env.SUPABASE_SECRET_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    const lookup = await lookupUserAccountControl(TEST_USER_ID);
    expect(lookup.serviceUnavailable).toBe(true);
    expect(lookup.dbError).toBe(false);
    expect(lookup.control.role).toBe("member");

    const adminRes = await requireAdminUser();
    expect("response" in adminRes).toBe(true);
    if ("response" in adminRes) {
      expect(adminRes.response.status).toBe(503);
      const body = await adminRes.response.json();
      expect(body.code).toBe(ADMIN_AUTH_UNAVAILABLE_CODE);
    }
  });

  it("treats explicit missing table codes (42P01 / PGRST205) as member/active without granting admin", async () => {
    maybeSingleMock.mockResolvedValue({
      data: null,
      error: {
        code: "42P01",
        message: 'relation "public.user_account_controls" does not exist',
      },
    });

    const lookup = await lookupUserAccountControl(TEST_USER_ID);
    expect(lookup.dbError).toBe(false);
    expect(lookup.serviceUnavailable).toBe(false);
    expect(lookup.control.role).toBe("member");
    expect(lookup.control.status).toBe("active");
  });
});
