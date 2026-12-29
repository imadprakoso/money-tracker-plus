import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => {
  const mockGetUser = vi.fn();
  const mockSignInWithPassword = vi.fn();
  const mockSignUp = vi.fn();
  const mockEnsureDefaultUserData = vi.fn();
  const mockGetProfile = vi.fn();
  const mockGetRepository = vi.fn();
  const mockCreateSupabaseServerClient = vi.fn();
  const mockGetAiConfigStatusForUser = vi.fn();
  const mockResolveDataProvider = vi.fn(() => "supabase");
  const mockIsDemoAuthEnabled = vi.fn(() => false);
  const mockVerifySameOrigin = vi.fn(() => true);

  return {
    mockGetUser,
    mockSignInWithPassword,
    mockSignUp,
    mockEnsureDefaultUserData,
    mockGetProfile,
    mockGetRepository,
    mockCreateSupabaseServerClient,
    mockGetAiConfigStatusForUser,
    mockResolveDataProvider,
    mockIsDemoAuthEnabled,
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
    getProfile: hoisted.mockGetProfile,
  })),
}));

vi.mock("@/lib/data", () => ({
  getRepository: hoisted.mockGetRepository,
}));

vi.mock("@/lib/ai", () => ({
  getAiConfigStatusForUser: hoisted.mockGetAiConfigStatusForUser,
}));

vi.mock("@/lib/config", async () => {
  const actual = await vi.importActual<typeof import("@/lib/config")>("@/lib/config");
  return {
    ...actual,
    resolveDataProvider: hoisted.mockResolveDataProvider,
    isDemoAuthEnabled: hoisted.mockIsDemoAuthEnabled,
  };
});

vi.mock("@/lib/http", async () => {
  const actual = await vi.importActual<typeof import("@/lib/http")>("@/lib/http");
  return {
    ...actual,
    verifySameOrigin: hoisted.mockVerifySameOrigin,
  };
});

import { getSessionUser } from "@/lib/auth";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { POST as registerRoute } from "@/app/api/auth/register/route";
import { GET as sessionGetRoute } from "@/app/api/auth/session/route";
import { GET as dashboardGetRoute } from "@/app/api/dashboard/route";

describe("Performance Phase 1 — Slice A: Provisioning leaves ordinary request path", () => {
  const fakeRepo = {
    mode: "supabase" as const,
    ensureDefaultUserData: hoisted.mockEnsureDefaultUserData,
    getProfile: hoisted.mockGetProfile,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.mockResolveDataProvider.mockReturnValue("supabase");
    hoisted.mockIsDemoAuthEnabled.mockReturnValue(false);
    hoisted.mockVerifySameOrigin.mockReturnValue(true);
    hoisted.mockGetRepository.mockResolvedValue(fakeRepo);
    hoisted.mockCreateSupabaseServerClient.mockResolvedValue({
      auth: {
        getUser: hoisted.mockGetUser,
        signInWithPassword: hoisted.mockSignInWithPassword,
        signUp: hoisted.mockSignUp,
      },
    });
    hoisted.mockGetProfile.mockResolvedValue({
      id: "11111111-1111-4111-8111-111111111111",
      email: "owner@example.com",
      display_name: "Owner",
      default_currency: "IDR",
    });
    hoisted.mockGetAiConfigStatusForUser.mockResolvedValue({
      configured: false,
      available: false,
      source: "none",
      provider: "disabled",
      provider_label: "Belum dikonfigurasi",
      model: null,
      key_hint: null,
      status: "unconfigured",
      capabilities: { text: false, receipt_vision: false },
    });
  });

  it("valid Supabase getSessionUser validates auth without calling getRepository or ensureDefaultUserData", async () => {
    hoisted.mockGetUser.mockResolvedValueOnce({
      data: {
        user: {
          id: "11111111-1111-4111-8111-111111111111",
          email: "owner@example.com",
          user_metadata: { display_name: "Owner" },
        },
      },
      error: null,
    });

    const user = await getSessionUser();

    expect(hoisted.mockGetUser).toHaveBeenCalledTimes(1);
    expect(user).toEqual({
      id: "11111111-1111-4111-8111-111111111111",
      email: "owner@example.com",
    });
    expect(hoisted.mockGetRepository).not.toHaveBeenCalled();
    expect(hoisted.mockEnsureDefaultUserData).not.toHaveBeenCalled();
  });

  it("invalid/expired Supabase auth returns null without provisioning", async () => {
    hoisted.mockGetUser.mockResolvedValueOnce({
      data: { user: null },
      error: new Error("JWT expired"),
    });

    const user = await getSessionUser();

    expect(user).toBeNull();
    expect(hoisted.mockGetRepository).not.toHaveBeenCalled();
    expect(hoisted.mockEnsureDefaultUserData).not.toHaveBeenCalled();
  });

  it("successful Supabase login provisions exactly once with authenticated user identity", async () => {
    hoisted.mockSignInWithPassword.mockResolvedValueOnce({
      data: {
        user: {
          id: "22222222-2222-4222-8222-222222222222",
          email: "auth-real@example.com",
        },
        session: { access_token: "stub-token" },
      },
      error: null,
    });

    const req = new NextRequest("http://127.0.0.1:3100/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "auth-real@example.com",
        password: "Password123!",
        user_id: "99999999-9999-4999-8999-999999999999",
      }),
    });
    const res = await loginRoute(req);

    expect(res.status).toBe(200);
    expect(hoisted.mockSignInWithPassword).toHaveBeenCalledTimes(1);
    expect(hoisted.mockEnsureDefaultUserData).toHaveBeenCalledTimes(1);
    expect(hoisted.mockEnsureDefaultUserData).toHaveBeenCalledWith(
      "22222222-2222-4222-8222-222222222222",
      "auth-real@example.com"
    );
  });

  it("Supabase registration with immediate session provisions exactly once", async () => {
    hoisted.mockSignUp.mockResolvedValueOnce({
      data: {
        user: {
          id: "33333333-3333-4333-8333-333333333333",
          email: "newuser@example.com",
        },
        session: { access_token: "stub-token" },
      },
      error: null,
    });

    const req = new NextRequest("http://127.0.0.1:3100/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "newuser@example.com",
        password: "Password123!",
        display_name: "New User",
      }),
    });
    const res = await registerRoute(req);
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(json.needs_confirmation).toBe(false);
    expect(hoisted.mockEnsureDefaultUserData).toHaveBeenCalledTimes(1);
    expect(hoisted.mockEnsureDefaultUserData).toHaveBeenCalledWith(
      "33333333-3333-4333-8333-333333333333",
      "newuser@example.com",
      "New User"
    );
  });

  it("Supabase registration requiring email confirmation does not provision before session exists", async () => {
    hoisted.mockSignUp.mockResolvedValueOnce({
      data: {
        user: {
          id: "44444444-4444-4444-8444-444444444444",
          email: "pending@example.com",
        },
        session: null,
      },
      error: null,
    });

    const req = new NextRequest("http://127.0.0.1:3100/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "pending@example.com",
        password: "Password123!",
        display_name: "Pending User",
      }),
    });
    const res = await registerRoute(req);
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(json.needs_confirmation).toBe(true);
    expect(hoisted.mockEnsureDefaultUserData).not.toHaveBeenCalled();
  });

  it("GET /api/auth/session with valid Supabase session does not provision", async () => {
    hoisted.mockGetUser.mockResolvedValueOnce({
      data: {
        user: {
          id: "11111111-1111-4111-8111-111111111111",
          email: "owner@example.com",
          user_metadata: { display_name: "Owner" },
        },
      },
      error: null,
    });

    const res = await sessionGetRoute();
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.authenticated).toBe(true);
    expect(json.user.id).toBe("11111111-1111-4111-8111-111111111111");
    expect(hoisted.mockEnsureDefaultUserData).not.toHaveBeenCalled();
    expect(res.headers.get("cache-control")).toContain("no-store");
  });
});

describe("Performance Phase 1 — Slice C: Dashboard API returns already-loaded arrays", () => {
  const mockListAccounts = vi.fn();
  const mockListCategories = vi.fn();
  const mockListTransactions = vi.fn();
  const mockGetDashboardReadModel = vi.fn();
  const mockListBudgets = vi.fn();
  const mockListSavingsGoals = vi.fn();
  const mockListReconciliations = vi.fn();

  const dashRepo = {
    mode: "supabase" as const,
    ensureDefaultUserData: hoisted.mockEnsureDefaultUserData,
    getProfile: hoisted.mockGetProfile,
    listAccounts: mockListAccounts,
    listCategories: mockListCategories,
    listTransactions: mockListTransactions,
    getDashboardReadModel: mockGetDashboardReadModel,
    listBudgets: mockListBudgets,
    listSavingsGoals: mockListSavingsGoals,
    listReconciliations: mockListReconciliations,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.mockResolveDataProvider.mockReturnValue("supabase");
    hoisted.mockGetRepository.mockResolvedValue(dashRepo);
    hoisted.mockCreateSupabaseServerClient.mockResolvedValue({
      auth: {
        getUser: hoisted.mockGetUser,
      },
    });
  });

  it("returns 401 when unauthenticated without invoking repository reads", async () => {
    hoisted.mockGetUser.mockResolvedValueOnce({
      data: { user: null },
      error: null,
    });

    const req = new NextRequest("http://127.0.0.1:3100/api/dashboard?month=2026-12");
    const res = await dashboardGetRoute(req);

    expect(res.status).toBe(401);
    expect(mockListAccounts).not.toHaveBeenCalled();
    expect(mockListTransactions).not.toHaveBeenCalled();
  });

  it("returns accounts and transactions alongside summary with single repo queries and no-store headers", async () => {
    const ownerId = "11111111-1111-4111-8111-111111111111";
    hoisted.mockGetUser.mockResolvedValueOnce({
      data: { user: { id: ownerId, email: "owner@example.com" } },
      error: null,
    });
    const fakeAccount = {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      owner_id: ownerId,
      name: "Bank Utama",
      type: "bank",
      currency: "IDR",
      opening_balance_minor: 500_000,
      is_archived: false,
    };
    const fakeCategory = {
      id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      owner_id: ownerId,
      name: "Kopi",
      kind: "expense",
      color: "sand",
      icon: "coffee",
      is_archived: false,
    };
    const fakeTx = {
      id: "tttttttt-tttt-4ttt-8ttt-tttttttttttt",
      owner_id: ownerId,
      local_date: "2026-12-20",
      type: "expense",
      status: "posted",
      is_expected: false,
      is_refund: false,
      account_id: fakeAccount.id,
      destination_account_id: null,
      amount_minor: 35_000,
      currency: "IDR",
      category_id: fakeCategory.id,
      category_name_snapshot: "Kopi",
      merchant: "Toko Kopi",
      description: "",
      notes: "",
      input_source: "manual",
      splits: [],
      deleted_at: null,
      voided_at: null,
      reverses_transaction_id: null,
      reversal_transaction_id: null,
      created_at: "2026-12-20T00:00:00.000Z",
    };

    mockListAccounts.mockResolvedValueOnce([fakeAccount]);
    mockListCategories.mockResolvedValueOnce([fakeCategory]);
    mockGetDashboardReadModel.mockResolvedValueOnce({
      balance_ledger_rows: [fakeTx],
      period_transactions: [fakeTx],
      split_category_refs: [],
      drafts: [],
      recent_posted: [fakeTx],
      transaction_context: [fakeTx],
    });
    mockListBudgets.mockResolvedValueOnce([]);
    mockListSavingsGoals.mockResolvedValueOnce([]);
    mockListReconciliations.mockResolvedValueOnce([]);

    const req = new NextRequest("http://127.0.0.1:3100/api/dashboard?month=2026-12");
    const res = await dashboardGetRoute(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(json.response_version).toBe(2);
    expect("transactions" in json).toBe(false);
    expect(json.accounts).toEqual([fakeAccount]);
    expect(json.recent_posted).toEqual([fakeTx]);
    expect(json.transaction_context).toEqual([fakeTx]);
    expect(json.transaction_months).toEqual(["2026-12"]);
    expect(json.category_usage_counts).toEqual({ [fakeCategory.id]: 1 });
    expect(json.categories).toEqual([fakeCategory]);
    expect(json.summary).toBeDefined();
    expect(mockListAccounts).toHaveBeenCalledTimes(1);
    expect(mockListCategories).toHaveBeenCalledTimes(1);
    expect(mockGetDashboardReadModel).toHaveBeenCalledTimes(1);
    expect(mockListTransactions).not.toHaveBeenCalled();
    expect(mockListBudgets).toHaveBeenCalledTimes(1);
    expect(mockListSavingsGoals).toHaveBeenCalledTimes(1);
    expect(mockListAccounts).toHaveBeenCalledWith(ownerId, true);
    expect(hoisted.mockEnsureDefaultUserData).not.toHaveBeenCalled();
  });
});
