import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  cookieJar,
  createSupabaseServerClientMock,
  createSupabaseServiceClientMock,
  userClientFromMock,
  userClientRpcMock,
  adminClientFromMock,
  adminClientRpcMock,
  stubParseNaturalLanguageMock,
  stubCapabilities,
} = vi.hoisted(() => ({
  cookieJar: new Map<string, string>(),
  createSupabaseServerClientMock: vi.fn(),
  createSupabaseServiceClientMock: vi.fn(),
  userClientFromMock: vi.fn(),
  userClientRpcMock: vi.fn(),
  adminClientFromMock: vi.fn(),
  adminClientRpcMock: vi.fn(),
  stubParseNaturalLanguageMock: vi.fn(),
  stubCapabilities: { text: true, receipt_vision: false },
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get(name: string) {
      const value = cookieJar.get(name);
      return value !== undefined ? { name, value } : undefined;
    },
    getAll() {
      return Array.from(cookieJar.entries()).map(([name, value]) => ({ name, value }));
    },
    set(name: string, value: string) {
      cookieJar.set(name, value);
    },
    delete(name: string) {
      cookieJar.delete(name);
    },
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: createSupabaseServerClientMock,
  createSupabaseServiceClient: createSupabaseServiceClientMock,
}));

vi.mock("@/lib/ai", () => ({
  getAiProviderForUser: vi.fn(async () => ({
    providerName: "gemini",
    modelName: "gemini-2.5-flash",
    capabilities: stubCapabilities,
    parseNaturalLanguage: stubParseNaturalLanguageMock,
  })),
}));

import * as dataModule from "@/lib/data";
import { getRepository, getServiceRepository, resetLocalRepositoryCacheForTest } from "@/lib/data";
import { LocalLedgerRepository } from "@/lib/data/local-repository";
import { SupabaseLedgerRepository } from "@/lib/data/supabase-repository";
import { checkServerRateLimit, RateLimitUnavailableError } from "@/lib/rate-limit/server";
import { POST as parseTextRoute } from "@/app/api/ai/parse-text/route";
import { POST as uploadReceiptRoute } from "@/app/api/receipts/upload/route";

const USER_A_ID = "11111111-1111-4111-8111-111111111111";
const USER_B_ID = "22222222-2222-4222-8222-222222222222";
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-rl-boundary-"));

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

function createChainableQuery(resolvedData: unknown = []) {
  const q: Record<string, unknown> = {};
  const chainFn = vi.fn(() => q);
  q.select = chainFn;
  q.eq = chainFn;
  q.neq = chainFn;
  q.is = chainFn;
  q.in = chainFn;
  q.gte = chainFn;
  q.lte = chainFn;
  q.order = chainFn;
  q.limit = chainFn;
  q.range = chainFn;
  q.insert = chainFn;
  q.update = chainFn;
  q.maybeSingle = vi.fn(async () => ({ data: resolvedData, error: null }));
  q.single = vi.fn(async () => ({ data: resolvedData, error: null }));
  q.then = (resolve: (val: { data: unknown; error: null }) => void) =>
    Promise.resolve({ data: Array.isArray(resolvedData) ? resolvedData : [], error: null }).then(
      resolve
    );
  return q;
}

describe("Server-Only Rate-Limit Boundary (Cycle 1)", () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    cookieJar.clear();
    resetLocalRepositoryCacheForTest();

    userClientFromMock.mockImplementation((table: string) => {
      if (table === "profiles") return createChainableQuery({ id: USER_A_ID });
      if (table === "accounts") {
        return createChainableQuery([
          { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", owner_id: USER_A_ID, name: "BCA", type: "bank", currency: "IDR", opening_balance_minor: 0, is_archived: false },
        ]);
      }
      if (table === "categories") {
        return createChainableQuery([
          { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", owner_id: USER_A_ID, name: "Kopi", kind: "expense", icon: "Kopi", color: "ochre", is_archived: false },
        ]);
      }
      return createChainableQuery([]);
    });
    userClientRpcMock.mockResolvedValue({ data: true, error: null });

    createSupabaseServerClientMock.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: USER_A_ID, email: "alice@example.com" } },
        }),
      },
      from: userClientFromMock,
      rpc: userClientRpcMock,
      storage: {
        from: vi.fn(() => ({
          upload: vi.fn().mockResolvedValue({ error: null }),
          createSignedUrl: vi.fn().mockResolvedValue({ data: { signedUrl: "https://example.com/signed" }, error: null }),
        })),
      },
    });

    adminClientFromMock.mockImplementation((table: string) =>
      table === "user_feature_entitlements"
        ? createChainableQuery({ enabled: true })
        : createChainableQuery(null)
    );
    adminClientRpcMock.mockResolvedValue({ data: true, error: null });
    createSupabaseServiceClientMock.mockReturnValue({
      from: adminClientFromMock,
      rpc: adminClientRpcMock,
    });

    stubParseNaturalLanguageMock.mockResolvedValue({
      type: "expense",
      amount_minor: 25000,
      local_date: "2026-12-18",
      account_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      category_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      merchant: "Tuku",
      description: "Kopi pagi",
      missing_fields: [],
      field_confidence: { amount: 0.98 },
    });
  });

  afterEach(() => {
    process.env = { ...savedEnv };
    vi.restoreAllMocks();
    resetLocalRepositoryCacheForTest();
  });

  it("uses privileged service-role client ONLY for check_and_increment_rate_limit in Supabase mode without creating a privileged ledger repo", async () => {
    process.env.APP_ENV = "production";
    process.env.DATA_PROVIDER = "supabase";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_dummy";
    process.env.SUPABASE_SECRET_KEY = "sb_secret_dummy_rate_limit_only";

    adminClientRpcMock.mockResolvedValueOnce({ data: true, error: null });
    const first = await checkServerRateLimit(`ai-text:${USER_A_ID}`, 40, 60);
    expect(first).toBe(true);

    adminClientRpcMock.mockResolvedValueOnce({ data: false, error: null });
    const second = await checkServerRateLimit(`ai-text:${USER_A_ID}`, 40, 60);
    expect(second).toBe(false);

    expect(createSupabaseServiceClientMock).toHaveBeenCalledTimes(2);
    expect(createSupabaseServerClientMock).not.toHaveBeenCalled();
    expect(adminClientRpcMock).toHaveBeenNthCalledWith(1, "check_and_increment_rate_limit", {
      p_bucket_key: `ai-text:${USER_A_ID}`,
      p_limit: 40,
      p_window_seconds: 60,
    });

    // Ordinary repository remains strictly user-scoped
    createSupabaseServiceClientMock.mockClear();
    const repo = await getRepository();
    expect(createSupabaseServiceClientMock).not.toHaveBeenCalled();
    await expect(repo.checkAndIncrementRateLimit("rl:user-repo", 5, 60)).rejects.toThrow(
      /Service client required/i
    );
    expect(createSupabaseServiceClientMock).not.toHaveBeenCalled();

    // Shortcut service repository still keeps its adminClient contract
    const svcRepo = getServiceRepository();
    expect(await svcRepo.checkAndIncrementRateLimit(`shortcut:${USER_A_ID}`, 30, 60)).toBe(true);
  });

  it("fails closed with RateLimitUnavailableError (503) and zero secret/DB error leakage when service key is missing or RPC fails", async () => {
    process.env.APP_ENV = "production";
    process.env.DATA_PROVIDER = "supabase";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_dummy";
    delete process.env.SUPABASE_SECRET_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    let missingErr: unknown;
    try {
      await checkServerRateLimit(`ai-text:${USER_A_ID}`, 40, 60);
    } catch (e) {
      missingErr = e;
    }
    expect(missingErr).toBeInstanceOf(RateLimitUnavailableError);
    expect((missingErr as RateLimitUnavailableError).statusCode).toBe(503);
    expect((missingErr as RateLimitUnavailableError).message).not.toMatch(/sb_secret_|service_role/i);

    process.env.SUPABASE_SECRET_KEY = "sb_secret_dummy_rate_limit_only";
    adminClientRpcMock.mockResolvedValueOnce({
      data: null,
      error: { message: "permission denied for relation api_rate_limits sb_secret_leaked" },
    });

    let rpcErr: unknown;
    try {
      await checkServerRateLimit(`receipt-up:${USER_A_ID}`, 20, 60);
    } catch (e) {
      rpcErr = e;
    }
    expect(rpcErr).toBeInstanceOf(RateLimitUnavailableError);
    expect((rpcErr as RateLimitUnavailableError).statusCode).toBe(503);
    expect((rpcErr as RateLimitUnavailableError).message).not.toMatch(
      /api_rate_limits|permission denied|sb_secret_/i
    );
  });

  it("preserves existing local rate-limit behavior in local mode", async () => {
    const dir = fs.mkdtempSync(path.join(tmpRoot, "local-rl-"));
    process.env.APP_ENV = "test";
    process.env.DATA_PROVIDER = "local";
    process.env.LOCAL_DATA_DIR = dir;
    resetLocalRepositoryCacheForTest();
    new LocalLedgerRepository(dir);

    expect(await checkServerRateLimit(`rl:${USER_B_ID}`, 2, 60)).toBe(true);
    expect(await checkServerRateLimit(`rl:${USER_B_ID}`, 2, 60)).toBe(true);
    expect(await checkServerRateLimit(`rl:${USER_B_ID}`, 2, 60)).toBe(false);
    expect(createSupabaseServiceClientMock).not.toHaveBeenCalled();
  });
});

describe("Cycle 2: /api/ai/parse-text Rate-Limit & User-Scoped Ledger Boundary", () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    cookieJar.clear();
    resetLocalRepositoryCacheForTest();

    process.env.APP_ENV = "production";
    process.env.DATA_PROVIDER = "supabase";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_dummy";
    process.env.SUPABASE_SECRET_KEY = "sb_secret_dummy_rate_limit_only";

    userClientFromMock.mockImplementation((table: string) => {
      if (table === "profiles") return createChainableQuery({ id: USER_A_ID });
      if (table === "accounts") {
        return createChainableQuery([
          {
            id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            owner_id: USER_A_ID,
            name: "BCA",
            type: "bank",
            currency: "IDR",
            opening_balance_minor: 0,
            is_archived: false,
          },
        ]);
      }
      if (table === "categories") {
        return createChainableQuery([
          {
            id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
            owner_id: USER_A_ID,
            name: "Kopi",
            kind: "expense",
            icon: "Kopi",
            color: "ochre",
            is_archived: false,
          },
        ]);
      }
      return createChainableQuery([]);
    });

    createSupabaseServerClientMock.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: USER_A_ID, email: "alice@example.com" } },
        }),
      },
      from: userClientFromMock,
      rpc: userClientRpcMock,
    });

    adminClientFromMock.mockImplementation((table: string) =>
      table === "user_feature_entitlements"
        ? createChainableQuery({ enabled: true })
        : createChainableQuery(null)
    );
    adminClientRpcMock.mockResolvedValue({ data: true, error: null });
    createSupabaseServiceClientMock.mockReturnValue({
      from: adminClientFromMock,
      rpc: adminClientRpcMock,
    });

    stubParseNaturalLanguageMock.mockResolvedValue({
      type: "expense",
      amount_minor: 25000,
      local_date: "2026-12-18",
      account_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      category_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      merchant: "Tuku",
      description: "Kopi pagi",
      missing_fields: [],
      field_confidence: { amount: 0.98 },
    });
  });

  afterEach(() => {
    process.env = { ...savedEnv };
    vi.restoreAllMocks();
    resetLocalRepositoryCacheForTest();
  });

  it("uses dedicated server rate limiter for authenticated user, keeps ledger reads user-scoped, and never touches repo rate limiter or service repository", async () => {
    const repoRlSpy = vi.spyOn(SupabaseLedgerRepository.prototype, "checkAndIncrementRateLimit");
    const svcRepoSpy = vi.spyOn(dataModule, "getServiceRepository");

    const req = new NextRequest(`https://example.com/api/ai/parse-text?owner_id=${USER_B_ID}&user_id=${USER_B_ID}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-owner-id": USER_B_ID,
        "x-user-id": USER_B_ID,
      },
      body: JSON.stringify({
        text: "Kopi pagi 25 ribu BCA",
        owner_id: USER_B_ID,
        user_id: USER_B_ID,
      }),
    });

    const res = await parseTextRoute(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.draft.amount_minor).toBe(25000);

    // Must never call user repo rate limiter or broaden into getServiceRepository()
    expect(repoRlSpy).not.toHaveBeenCalled();
    expect(svcRepoSpy).not.toHaveBeenCalled();

    // Rate-limit bucket uses ONLY authenticated user A, never spoofed user B
    expect(adminClientRpcMock).toHaveBeenCalledTimes(1);
    expect(adminClientRpcMock).toHaveBeenCalledWith("check_and_increment_rate_limit", {
      p_bucket_key: `ai-text:${USER_A_ID}`,
      p_limit: 40,
      p_window_seconds: 60,
    });

    // Ledger tables read/written strictly on userClient; adminClient only checks account status control
    expect(adminClientFromMock.mock.calls.map((c) => c[0])).toEqual([
      "user_account_controls",
    ]);
    expect(userClientFromMock).toHaveBeenCalledWith("accounts");
    expect(userClientFromMock).toHaveBeenCalledWith("categories");
    expect(userClientFromMock).toHaveBeenCalledWith("transactions");
    expect(userClientFromMock).toHaveBeenCalledWith("ai_extraction_jobs");
  });

  it("returns 429 when denied and controlled 503 without secret or DB leakage when rate-limit storage is unavailable", async () => {
    adminClientRpcMock.mockResolvedValueOnce({ data: false, error: null });
    const deniedRes = await parseTextRoute(
      new NextRequest("https://example.com/api/ai/parse-text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "Makan siang 50 ribu" }),
      })
    );
    expect(deniedRes.status).toBe(429);

    delete process.env.SUPABASE_SECRET_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    const missingKeyRes = await parseTextRoute(
      new NextRequest("https://example.com/api/ai/parse-text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "Makan siang 50 ribu" }),
      })
    );
    expect(missingKeyRes.status).toBe(503);
    const missingText = await missingKeyRes.text();
    expect(missingText).not.toMatch(/sb_secret_|service_role|stack|at\s+\w+\s+\(/i);

    process.env.SUPABASE_SECRET_KEY = "sb_secret_dummy_rate_limit_only";
    adminClientRpcMock.mockResolvedValueOnce({
      data: null,
      error: { message: "relation public.api_rate_limits permission denied sb_secret_leak" },
    });
    const rpcErrRes = await parseTextRoute(
      new NextRequest("https://example.com/api/ai/parse-text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "Makan siang 50 ribu" }),
      })
    );
    expect(rpcErrRes.status).toBe(503);
    const rpcErrText = await rpcErrRes.text();
    expect(rpcErrText).not.toMatch(/api_rate_limits|permission denied|sb_secret_/i);
  });
});

describe("Cycle 3: /api/receipts/upload Rate-Limit & User-Scoped Ledger/Storage Boundary", () => {
  const savedEnv = { ...process.env };
  let storageUploadMock: ReturnType<typeof vi.fn>;
  let storageSignedUrlMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    cookieJar.clear();
    resetLocalRepositoryCacheForTest();

    process.env.APP_ENV = "production";
    process.env.DATA_PROVIDER = "supabase";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_dummy";
    process.env.SUPABASE_SECRET_KEY = "sb_secret_dummy_rate_limit_only";

    storageUploadMock = vi.fn().mockResolvedValue({ error: null });
    storageSignedUrlMock = vi.fn().mockResolvedValue({
      data: { signedUrl: "https://example.com/signed-receipt" },
      error: null,
    });

    userClientFromMock.mockImplementation((table: string) => {
      if (table === "profiles") return createChainableQuery({ id: USER_A_ID });
      if (table === "accounts") {
        return createChainableQuery([
          {
            id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            owner_id: USER_A_ID,
            name: "BCA",
            type: "bank",
            currency: "IDR",
            opening_balance_minor: 0,
            is_archived: false,
          },
        ]);
      }
      if (table === "categories") {
        return createChainableQuery([
          {
            id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
            owner_id: USER_A_ID,
            name: "Kopi",
            kind: "expense",
            icon: "Kopi",
            color: "ochre",
            is_archived: false,
          },
        ]);
      }
      if (table === "receipt_uploads") {
        return createChainableQuery({
          id: "rrrrrrrr-rrrr-4rrr-8rrr-rrrrrrrrrrrr",
          owner_id: USER_A_ID,
          storage_path: `${USER_A_ID}/receipt.png`,
          mime_type: "image/png",
          file_size_bytes: 12,
          original_filename: "struk.png",
          retention_policy: "keep",
          status: "pending",
          extracted_payload: null,
          created_at: "2026-12-18T00:00:00.000Z",
          expires_at: null,
        });
      }
      return createChainableQuery([]);
    });

    createSupabaseServerClientMock.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: USER_A_ID, email: "alice@example.com" } },
        }),
      },
      from: userClientFromMock,
      rpc: userClientRpcMock,
      storage: {
        from: vi.fn(() => ({
          upload: storageUploadMock,
          createSignedUrl: storageSignedUrlMock,
        })),
      },
    });

    adminClientFromMock.mockImplementation((table: string) =>
      table === "user_feature_entitlements"
        ? createChainableQuery({ enabled: true })
        : createChainableQuery(null)
    );
    adminClientRpcMock.mockResolvedValue({ data: true, error: null });
    createSupabaseServiceClientMock.mockReturnValue({
      from: adminClientFromMock,
      rpc: adminClientRpcMock,
    });
  });

  afterEach(() => {
    process.env = { ...savedEnv };
    vi.restoreAllMocks();
    resetLocalRepositoryCacheForTest();
  });

  it("uses dedicated server rate limiter for authenticated user, keeps receipt storage/ledger user-scoped, and never uses repo rate limiter or service repository", async () => {
    const repoRlSpy = vi.spyOn(SupabaseLedgerRepository.prototype, "checkAndIncrementRateLimit");
    const svcRepoSpy = vi.spyOn(dataModule, "getServiceRepository");

    const png1x1 = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 1]);
    const fd = new FormData();
    fd.append("file", new File([png1x1], "struk-test.png", { type: "image/png" }));
    fd.append("retention_policy", "keep");
    fd.append("owner_id", USER_B_ID);

    const req = new NextRequest(
      `https://example.com/api/receipts/upload?owner_id=${USER_B_ID}`,
      {
        method: "POST",
        headers: { "x-owner-id": USER_B_ID },
        body: fd,
      }
    );

    const res = await uploadReceiptRoute(req);
    expect(res.status).toBe(201);

    // Must never call user repo checkAndIncrementRateLimit or getServiceRepository()
    expect(repoRlSpy).not.toHaveBeenCalled();
    expect(svcRepoSpy).not.toHaveBeenCalled();

    // Bucket strictly derived from authenticated user A
    expect(adminClientRpcMock).toHaveBeenCalledTimes(1);
    expect(adminClientRpcMock).toHaveBeenCalledWith("check_and_increment_rate_limit", {
      p_bucket_key: `receipt-up:${USER_A_ID}`,
      p_limit: 20,
      p_window_seconds: 60,
    });

    // Receipt storage & ledger ops stay strictly on userClient; adminClient only reads account control & feature entitlement
    expect(adminClientFromMock.mock.calls.map((c) => c[0])).toEqual([
      "user_account_controls",
      "user_feature_entitlements",
    ]);
    expect(storageUploadMock).toHaveBeenCalledTimes(1);
    expect(userClientFromMock).toHaveBeenCalledWith("receipt_uploads");
  });

  it("returns 429 when denied and controlled 503 without secret or DB leakage when rate-limit storage is unavailable", async () => {
    adminClientRpcMock.mockResolvedValueOnce({ data: false, error: null });
    const deniedRes = await uploadReceiptRoute(
      new NextRequest("https://example.com/api/receipts/upload", {
        method: "POST",
        body: new FormData(),
      })
    );
    expect(deniedRes.status).toBe(429);

    delete process.env.SUPABASE_SECRET_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    const missingKeyRes = await uploadReceiptRoute(
      new NextRequest("https://example.com/api/receipts/upload", {
        method: "POST",
        body: new FormData(),
      })
    );
    // Entitlement check runs before rate limiting and fails closed to 403 when service key is missing
    expect(missingKeyRes.status).toBe(403);
    const missingText = await missingKeyRes.text();
    expect(missingText).toContain("feature_not_enabled");
    expect(missingText).not.toMatch(/sb_secret_|service_role|stack|at\s+\w+\s+\(/i);

    process.env.SUPABASE_SECRET_KEY = "sb_secret_dummy_rate_limit_only";
    adminClientRpcMock.mockResolvedValueOnce({
      data: null,
      error: { message: "relation public.api_rate_limits permission denied sb_secret_leak" },
    });
    const rpcErrRes = await uploadReceiptRoute(
      new NextRequest("https://example.com/api/receipts/upload", {
        method: "POST",
        body: new FormData(),
      })
    );
    expect(rpcErrRes.status).toBe(503);
    const rpcErrText = await rpcErrRes.text();
    expect(rpcErrText).not.toMatch(/api_rate_limits|permission denied|sb_secret_/i);
  });
});
