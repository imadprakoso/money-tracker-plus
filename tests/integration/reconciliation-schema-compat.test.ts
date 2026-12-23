import { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SupabaseLedgerRepository } from "@/lib/data/supabase-repository";
import {
  isReconciliationSchemaMissingError,
  listReconciliationsForSharedRead,
} from "@/lib/data/reconciliation-schema";
import { ReconciliationSchemaNotReadyError } from "@/domain/errors";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const ACCOUNT_ID = "22222222-2222-4222-8222-222222222222";
const RECONCILIATION_ID = "33333333-3333-4333-8333-333333333333";

let mockRepo: SupabaseLedgerRepository;

vi.mock("@/lib/auth", () => ({
  requireSessionUser: vi.fn(async () => ({
    user: { id: USER_ID, email: "tester@example.com" },
  })),
}));

vi.mock("@/lib/data", () => ({
  getRepository: vi.fn(async () => mockRepo),
}));

import { GET as dashboardRoute } from "@/app/api/dashboard/route";
import { GET as listAccountsRoute } from "@/app/api/accounts/route";
import { GET as getAccountRoute } from "@/app/api/accounts/[id]/route";
import {
  GET as listReconciliationsRoute,
  POST as createReconciliationRoute,
} from "@/app/api/reconciliations/route";
import { POST as previewReconciliationRoute } from "@/app/api/reconciliations/preview/route";
import { POST as postReconciliationRoute } from "@/app/api/reconciliations/[id]/post/route";
import { POST as reverseReconciliationRoute } from "@/app/api/reconciliations/[id]/reverse/route";

type SupabaseErrorShape = {
  code?: string;
  message: string;
  details?: string | null;
  hint?: string | null;
};

type FakeDbOptions = {
  tableErrors?: Record<string, SupabaseErrorShape>;
  rpcErrors?: Record<string, SupabaseErrorShape>;
  reconciliationRows?: Array<Record<string, unknown>>;
  rpcResponses?: Record<string, unknown>;
  throwOnTable?: Record<string, Error>;
};

const SAMPLE_ACCOUNT_ROW = {
  id: ACCOUNT_ID,
  owner_id: USER_ID,
  name: "BCA Mobile",
  type: "bank",
  currency: "IDR",
  opening_balance_minor: 1_000_000,
  institution: "BCA",
  icon: "landmark",
  color: "blue",
  is_archived: false,
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: "2026-12-01T00:00:00.000Z",
};

const SAMPLE_TX_ROW = {
  id: "44444444-4444-4444-8444-444444444444",
  owner_id: USER_ID,
  account_id: ACCOUNT_ID,
  to_account_id: null,
  category_id: null,
  type: "expense",
  status: "posted",
  local_date: "2026-12-10",
  occurred_at: "2026-12-10T05:00:00.000Z",
  amount_minor: 200_000,
  currency: "IDR",
  merchant: "Warung",
  description: "Makan",
  notes: null,
  source: "manual",
  import_source: null,
  import_batch_id: null,
  import_source_id: null,
  import_checksum: null,
  created_at: "2026-12-10T05:00:00.000Z",
  updated_at: "2026-12-10T05:00:00.000Z",
};

function makeFakeSupabase(options: FakeDbOptions = {}): SupabaseClient {
  const tableData: Record<string, Array<Record<string, unknown>>> = {
    accounts: [SAMPLE_ACCOUNT_ROW],
    categories: [],
    transactions: [SAMPLE_TX_ROW],
    budgets: [],
    savings_goals: [],
    account_reconciliations: options.reconciliationRows ?? [],
  };

  function buildChain(table: string) {
    const result = () => {
      if (options.throwOnTable?.[table]) {
        return Promise.reject(options.throwOnTable[table]);
      }
      const err = options.tableErrors?.[table];
      if (err) {
        return Promise.resolve({ data: null, error: err, count: null });
      }
      const rows = tableData[table] ?? [];
      return Promise.resolve({ data: rows, error: null, count: rows.length });
    };

    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: () => chain,
      neq: () => chain,
      is: () => chain,
      or: () => chain,
      gte: () => chain,
      lte: () => chain,
      in: () => chain,
      order: () => chain,
      limit: () => chain,
      range: () => chain,
      maybeSingle: async () => {
        if (options.throwOnTable?.[table]) {
          throw options.throwOnTable[table];
        }
        const err = options.tableErrors?.[table];
        if (err) {
          return { data: null, error: err };
        }
        const rows = tableData[table] ?? [];
        return { data: rows[0] ?? null, error: null };
      },
      then: (
        onFulfilled?: ((value: unknown) => unknown) | null,
        onRejected?: ((reason: unknown) => unknown) | null
      ) => result().then(onFulfilled, onRejected),
    };
    return chain;
  }

  return {
    from: (table: string) => buildChain(table),
    rpc: async (fn: string) => {
      const err = options.rpcErrors?.[fn];
      if (err) {
        return { data: null, error: err };
      }
      return { data: options.rpcResponses?.[fn] ?? null, error: null };
    },
  } as unknown as SupabaseClient;
}

function jsonReq(url: string, method: string, body?: unknown) {
  return new NextRequest(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

const EXPECTED_NOT_READY_BODY = {
  error: "Fitur rekonsiliasi belum siap pada database ini.",
  code: "RECONCILIATION_SCHEMA_NOT_READY",
};

describe("Reconciliation missing-schema compatibility", () => {
  beforeEach(() => {
    mockRepo = new SupabaseLedgerRepository(makeFakeSupabase());
  });

  describe("Shared read routes remain available when account_reconciliations is absent", () => {
    it("GET /api/dashboard returns 200 with healthy data on PGRST205 missing table", async () => {
      mockRepo = new SupabaseLedgerRepository(
        makeFakeSupabase({
          tableErrors: {
            account_reconciliations: {
              code: "PGRST205",
              message: "Could not find the table 'public.account_reconciliations' in the schema cache",
            },
          },
        })
      );

      const res = await dashboardRoute(
        new NextRequest("http://localhost/api/dashboard?month=2026-12")
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.summary.total_active_balance_minor).toBe(800_000);
      expect(body.reconciliations).toEqual([]);
      expect(body.accounts).toHaveLength(1);
    });

    it("GET /api/accounts returns 200 with unchanged balance on 42P01 missing table", async () => {
      mockRepo = new SupabaseLedgerRepository(
        makeFakeSupabase({
          tableErrors: {
            account_reconciliations: {
              code: "42P01",
              message: 'relation "public.account_reconciliations" does not exist',
            },
          },
        })
      );

      const res = await listAccountsRoute(new NextRequest("http://localhost/api/accounts"));
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
      const body = await res.json();
      expect(body.accounts).toHaveLength(1);
      expect(body.accounts[0].current_balance_minor).toBe(800_000);
    });

    it("GET /api/accounts/[id] returns 200 with unchanged balance on PGRST205 missing table", async () => {
      mockRepo = new SupabaseLedgerRepository(
        makeFakeSupabase({
          tableErrors: {
            account_reconciliations: {
              code: "PGRST205",
              message: "Could not find the table 'public.account_reconciliations' in the schema cache",
            },
          },
        })
      );

      const res = await getAccountRoute(
        new NextRequest(`http://localhost/api/accounts/${ACCOUNT_ID}`),
        { params: Promise.resolve({ id: ACCOUNT_ID }) }
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.account.current_balance_minor).toBe(800_000);
    });
  });

  describe("Non-schema errors are NEVER masked on shared reads (and are sanitized)", () => {
    it("re-throws sanitized InternalServerError on 42501 permission denied even when referencing account_reconciliations", async () => {
      mockRepo = new SupabaseLedgerRepository(
        makeFakeSupabase({
          tableErrors: {
            account_reconciliations: {
              code: "42501",
              message: "permission denied for table account_reconciliations",
            },
          },
        })
      );

      await expect(
        dashboardRoute(new NextRequest("http://localhost/api/dashboard?month=2026-12"))
      ).rejects.toMatchObject({ statusCode: 500, code: "reconciliation_internal_error" });

      await expect(
        listAccountsRoute(new NextRequest("http://localhost/api/accounts"))
      ).rejects.toMatchObject({ statusCode: 500, code: "reconciliation_internal_error" });

      const accountRes = await getAccountRoute(
        new NextRequest(`http://localhost/api/accounts/${ACCOUNT_ID}`),
        { params: Promise.resolve({ id: ACCOUNT_ID }) }
      );
      expect(accountRes.status).toBe(500);
      expect(accountRes.headers.get("cache-control")).toBe("private, no-store, max-age=0");
      expect(JSON.stringify(await accountRes.json())).not.toMatch(/permission denied|account_reconciliations/i);
    });

    it("re-throws sanitized InternalServerError on unrelated 42P01 and re-throws network errors", async () => {
      mockRepo = new SupabaseLedgerRepository(
        makeFakeSupabase({
          tableErrors: {
            account_reconciliations: {
              code: "42P01",
              message: 'relation "public.accounts" does not exist',
            },
          },
        })
      );
      await expect(
        dashboardRoute(new NextRequest("http://localhost/api/dashboard?month=2026-12"))
      ).rejects.toMatchObject({ statusCode: 500, code: "reconciliation_internal_error" });

      mockRepo = new SupabaseLedgerRepository(
        makeFakeSupabase({
          throwOnTable: {
            account_reconciliations: new Error("fetch failed: ECONNRESET"),
          },
        })
      );
      await expect(
        listAccountsRoute(new NextRequest("http://localhost/api/accounts"))
      ).rejects.toThrow(/ECONNRESET/);
    });
  });

  describe("Reconciliation endpoints fail closed with 503 no-store contract", () => {
    it("GET /api/reconciliations returns 503 RECONCILIATION_SCHEMA_NOT_READY without leaking SQL", async () => {
      mockRepo = new SupabaseLedgerRepository(
        makeFakeSupabase({
          tableErrors: {
            account_reconciliations: {
              code: "PGRST205",
              message: "Could not find the table 'public.account_reconciliations' in the schema cache",
            },
          },
        })
      );

      const res = await listReconciliationsRoute(
        new NextRequest("http://localhost/api/reconciliations")
      );
      expect(res.status).toBe(503);
      expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
      expect(await res.json()).toEqual(EXPECTED_NOT_READY_BODY);
    });

    it("POST /api/reconciliations/preview returns 503 on missing table OR missing RPC", async () => {
      mockRepo = new SupabaseLedgerRepository(
        makeFakeSupabase({
          rpcResponses: {
            compute_account_cutoff_state: {
              account_id: ACCOUNT_ID,
              cutoff_at: "2026-12-22T10:00:00.000Z",
              business_timezone: "Asia/Jakarta",
              opening_balance_minor: 1_000_000,
              transaction_net_minor: -200_000,
              reconciliation_adjustment_minor: 0,
              ledger_balance_minor: 800_000,
              ledger_transaction_count: 1,
              posted_reconciliation_count: 0,
              ledger_fingerprint: "v1|fp",
            },
          },
          tableErrors: {
            account_reconciliations: {
              code: "42P01",
              message: 'relation "public.account_reconciliations" does not exist',
            },
          },
        })
      );

      const res = await previewReconciliationRoute(
        jsonReq("http://localhost/api/reconciliations/preview", "POST", {
          account_id: ACCOUNT_ID,
          cutoff_at: "2026-12-22 17:00",
          real_balance_minor: 800_000,
        })
      );
      expect(res.status).toBe(503);
      expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
      expect(await res.json()).toEqual(EXPECTED_NOT_READY_BODY);
    });

    it("POST /api/reconciliations returns 503 on PGRST202 missing RPC", async () => {
      mockRepo = new SupabaseLedgerRepository(
        makeFakeSupabase({
          rpcErrors: {
            create_reconciliation_draft_atomic: {
              code: "PGRST202",
              message: "Could not find the function public.create_reconciliation_draft_atomic in the schema cache",
            },
          },
        })
      );

      const res = await createReconciliationRoute(
        jsonReq("http://localhost/api/reconciliations", "POST", {
          account_id: ACCOUNT_ID,
          cutoff_at: "2026-12-22 17:00",
          real_balance_minor: 800_000,
          reason_code: "statement_sync",
        })
      );
      expect(res.status).toBe(503);
      expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
      expect(await res.json()).toEqual(EXPECTED_NOT_READY_BODY);
    });

    it("POST /api/reconciliations/[id]/post returns 503 on 42883 missing RPC", async () => {
      mockRepo = new SupabaseLedgerRepository(
        makeFakeSupabase({
          rpcErrors: {
            post_reconciliation_atomic: {
              code: "42883",
              message: "function public.post_reconciliation_atomic(...) does not exist",
            },
          },
        })
      );

      const res = await postReconciliationRoute(
        jsonReq(`http://localhost/api/reconciliations/${RECONCILIATION_ID}/post`, "POST", {
          expected_ledger_balance_minor: 800_000,
          expected_real_balance_minor: 800_000,
          expected_version: 1,
          expected_fingerprint: "abc",
        }),
        { params: Promise.resolve({ id: RECONCILIATION_ID }) }
      );
      expect(res.status).toBe(503);
      expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
      expect(await res.json()).toEqual(EXPECTED_NOT_READY_BODY);
    });

    it("POST /api/reconciliations/[id]/reverse returns 503 on PGRST202 missing RPC", async () => {
      mockRepo = new SupabaseLedgerRepository(
        makeFakeSupabase({
          rpcErrors: {
            reverse_reconciliation_atomic: {
              code: "PGRST202",
              message: "Could not find the function public.reverse_reconciliation_atomic in the schema cache",
            },
          },
        })
      );

      const res = await reverseReconciliationRoute(
        jsonReq(`http://localhost/api/reconciliations/${RECONCILIATION_ID}/reverse`, "POST", {
          reason: "Koreksi",
        }),
        { params: Promise.resolve({ id: RECONCILIATION_ID }) }
      );
      expect(res.status).toBe(503);
      expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
      expect(await res.json()).toEqual(EXPECTED_NOT_READY_BODY);
    });

    it("GET /api/reconciliations returns 200 and POST /api/reconciliations/preview calls compute_account_cutoff_state RPC", async () => {
      const listRes = await listReconciliationsRoute(
        new NextRequest("http://localhost/api/reconciliations")
      );
      expect(listRes.status).toBe(200);
      expect(await listRes.json()).toEqual({ reconciliations: [] });

      mockRepo = new SupabaseLedgerRepository(
        makeFakeSupabase({
          rpcResponses: {
            compute_account_cutoff_state: {
              account_id: ACCOUNT_ID,
              cutoff_at: "2026-12-22T10:00:00.000Z",
              business_timezone: "Asia/Jakarta",
              opening_balance_minor: 1_000_000,
              transaction_net_minor: -200_000,
              reconciliation_adjustment_minor: 0,
              ledger_balance_minor: 800_000,
              ledger_transaction_count: 1,
              posted_reconciliation_count: 0,
              ledger_fingerprint: "v1|sql-authoritative",
            },
          },
        })
      );

      const previewRes = await previewReconciliationRoute(
        jsonReq("http://localhost/api/reconciliations/preview", "POST", {
          account_id: ACCOUNT_ID,
          cutoff_at: "2026-12-22 17:00",
          real_balance_minor: 950_000,
        })
      );
      expect(previewRes.status).toBe(200);
      const { preview } = await previewRes.json();
      expect(preview.ledger_balance_minor).toBe(800_000);
      expect(preview.difference_minor).toBe(150_000);
      expect(preview.ledger_fingerprint).toBe("v1|sql-authoritative");
    });

    it("POST /api/reconciliations/preview returns 503 on partial migration (table exists, compute_account_cutoff_state RPC missing)", async () => {
      mockRepo = new SupabaseLedgerRepository(
        makeFakeSupabase({
          rpcErrors: {
            compute_account_cutoff_state: {
              code: "PGRST202",
              message: "Could not find the function public.compute_account_cutoff_state in the schema cache",
            },
          },
        })
      );

      const res = await previewReconciliationRoute(
        jsonReq("http://localhost/api/reconciliations/preview", "POST", {
          account_id: ACCOUNT_ID,
          cutoff_at: "2026-12-22 17:00",
          real_balance_minor: 800_000,
        })
      );
      expect(res.status).toBe(503);
      expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
      expect(await res.json()).toEqual(EXPECTED_NOT_READY_BODY);
    });

    it("sanitizes unexpected raw DB errors as HTTP 500 without leaking relation/constraint names", async () => {
      mockRepo = new SupabaseLedgerRepository(
        makeFakeSupabase({
          tableErrors: {
            account_reconciliations: {
              code: "42501",
              message: "permission denied for relation account_reconciliations constraint account_reconciliations_pkey",
            },
          },
        })
      );

      const res = await listReconciliationsRoute(
        new NextRequest("http://localhost/api/reconciliations")
      );
      expect(res.status).toBe(500);
      expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
      const body = await res.json();
      expect(JSON.stringify(body)).not.toMatch(/account_reconciliations|permission denied|pkey|42501/i);
    });
  });

  describe("isReconciliationSchemaMissingError strict classifier", () => {
    it("matches only exact reconciliation table/RPC missing-schema shapes", () => {
      expect(isReconciliationSchemaMissingError(new ReconciliationSchemaNotReadyError())).toBe(true);
      expect(
        isReconciliationSchemaMissingError({
          code: "PGRST205",
          message: "Could not find the table 'public.account_reconciliations' in the schema cache",
        })
      ).toBe(true);
      expect(
        isReconciliationSchemaMissingError({
          code: "42P01",
          message: 'relation "public.account_reconciliations" does not exist',
        })
      ).toBe(true);
      for (const rpc of [
        "compute_account_cutoff_state",
        "create_reconciliation_draft_atomic",
        "post_reconciliation_atomic",
        "reverse_reconciliation_atomic",
      ]) {
        expect(
          isReconciliationSchemaMissingError({
            code: "PGRST202",
            message: `Could not find the function public.${rpc} in the schema cache`,
          })
        ).toBe(true);
        expect(
          isReconciliationSchemaMissingError({
            code: "42883",
            message: `function public.${rpc}() does not exist`,
          })
        ).toBe(true);
        expect(
          isReconciliationSchemaMissingError(
            new Error(`Could not find the function public.${rpc} in the schema cache`)
          )
        ).toBe(true);
      }
      expect(
        isReconciliationSchemaMissingError(
          new Error('relation "public.account_reconciliations" does not exist')
        )
      ).toBe(true);
    });

    it("rejects non-schema, permission, network, and unrelated identifiers", () => {
      expect(isReconciliationSchemaMissingError(null)).toBe(false);
      expect(isReconciliationSchemaMissingError("account_reconciliations does not exist")).toBe(false);
      expect(
        isReconciliationSchemaMissingError({
          code: "42501",
          message: "permission denied for table account_reconciliations",
        })
      ).toBe(false);
      expect(
        isReconciliationSchemaMissingError({
          code: "PGRST301",
          message: "JWT expired for account_reconciliations",
        })
      ).toBe(false);
      expect(
        isReconciliationSchemaMissingError({
          code: "42P01",
          message: 'relation "public.accounts" does not exist',
        })
      ).toBe(false);
      expect(
        isReconciliationSchemaMissingError({
          code: "42883",
          message: "function public.other_rpc() does not exist",
        })
      ).toBe(false);
      expect(
        isReconciliationSchemaMissingError({
          code: "PGRST205",
          message: "Could not find the table 'public.account_reconciliations_backup' in the schema cache",
        })
      ).toBe(false);
      expect(
        isReconciliationSchemaMissingError(new Error("Request timeout while reading account_reconciliations"))
      ).toBe(false);
      // Codeless missing-column error (42703 stripped) MUST NOT be treated as missing table
      expect(
        isReconciliationSchemaMissingError(
          new Error('column account_reconciliations.foo does not exist')
        )
      ).toBe(false);
    });

    it("listReconciliationsForSharedRead returns [] only on exact missing-schema error", async () => {
      const missingRepo = {
        listReconciliations: vi.fn(async () => {
          throw new ReconciliationSchemaNotReadyError();
        }),
      };
      expect(await listReconciliationsForSharedRead(missingRepo, USER_ID)).toEqual([]);

      const authErrRepo = {
        listReconciliations: vi.fn(async () => {
          throw new Error("permission denied for table account_reconciliations");
        }),
      };
      await expect(listReconciliationsForSharedRead(authErrRepo, USER_ID)).rejects.toThrow(
        /permission denied/i
      );
    });
  });
});
