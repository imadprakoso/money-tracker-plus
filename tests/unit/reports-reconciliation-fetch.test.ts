import { describe, expect, it } from "vitest";
import { resolveReconciliationsFetchResult } from "@/components/reports/reconciliation-fetch";

describe("Reports /api/reconciliations strict fetch handling (MB-10)", () => {
  it("falls back to [] ONLY on exact HTTP 503 + code RECONCILIATION_SCHEMA_NOT_READY", async () => {
    const res = new Response(
      JSON.stringify({
        error: "Fitur rekonsiliasi belum siap pada database ini.",
        code: "RECONCILIATION_SCHEMA_NOT_READY",
      }),
      { status: 503, headers: { "Content-Type": "application/json" } }
    );
    expect(await resolveReconciliationsFetchResult(res)).toEqual({
      ok: true,
      reconciliations: [],
    });
  });

  it("returns ok:false on transient 503, 401, 403, 404, 500, malformed JSON, missing array, or network null", async () => {
    const cases: Array<Response | null> = [
      null,
      new Response(JSON.stringify({ error: "Service busy" }), { status: 503 }),
      new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
      new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 }),
      new Response(JSON.stringify({ error: "Not found" }), { status: 404 }),
      new Response(JSON.stringify({ error: "Internal error" }), { status: 500 }),
      new Response("not-json", { status: 200 }),
      new Response(JSON.stringify({}), { status: 200 }),
      new Response(
        JSON.stringify({ code: "RECONCILIATION_SCHEMA_NOT_READY" }),
        { status: 500 }
      ),
    ];

    for (const c of cases) {
      expect(await resolveReconciliationsFetchResult(c)).toEqual({ ok: false });
    }
  });

  it("returns reconciliations on healthy 200 response", async () => {
    const sample = [{ id: "rec-1" }];
    const res = new Response(JSON.stringify({ reconciliations: sample }), { status: 200 });
    expect(await resolveReconciliationsFetchResult(res)).toEqual({
      ok: true,
      reconciliations: sample,
    });
  });
});
