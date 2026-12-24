import { describe, expect, it } from "vitest";
import {
  buildTransactionPageOrFilter,
  compareTransactionsDesc,
  decodeTransactionCursor,
  encodeTransactionCursor,
  isAfterTransactionCursor,
  parseTransactionPageQuery,
  type TransactionCursorPayload,
} from "@/lib/data/transaction-cursor";
import { ValidationError } from "@/domain/errors";

const ID_1 = "11111111-1111-4111-8111-111111111111";
const ID_2 = "22222222-2222-4222-8222-222222222222";
const ID_3 = "33333333-3333-4333-8333-333333333333";
const ACC_1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const CAT_1 = "cccccccc-cccc-4ccc-8ccc-ccccccccccc1";

describe("P0-C2 Slice 1 — Transaction cursor codec and deterministic ordering", () => {
  it("round-trips an opaque URL-safe cursor preserving microsecond occurred_at and excluding owner_id/secrets", () => {
    const payload: TransactionCursorPayload = {
      local_date: "2026-12-20",
      occurred_at: "2026-12-20T10:15:30.123456+00:00",
      id: ID_2,
    };
    const token = encodeTransactionCursor(payload);
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);

    const decodedJson = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
    expect(decodedJson).not.toHaveProperty("owner_id");
    expect(decodedJson).not.toHaveProperty("secret");

    expect(decodeTransactionCursor(token)).toEqual(payload);
  });

  it("rejects malformed, tampered, invalid-version, invalid-date, invalid-timestamp, invalid-UUID, and oversized cursors", () => {
    const bads = [
      "",
      "   ",
      "not-valid-base64!!!",
      Buffer.from("not-json", "utf8").toString("base64url"),
      Buffer.from(JSON.stringify({ v: 2, d: "2026-12-20", o: "2026-12-20T00:00:00Z", i: ID_1 }), "utf8").toString("base64url"),
      Buffer.from(JSON.stringify({ v: 1, d: "2026-13-45", o: "2026-12-20T00:00:00Z", i: ID_1 }), "utf8").toString("base64url"),
      Buffer.from(JSON.stringify({ v: 1, d: "2026-12-20", o: "not-a-timestamp", i: ID_1 }), "utf8").toString("base64url"),
      Buffer.from(JSON.stringify({ v: 1, d: "2026-12-20", o: "2026-12-20T00:00:00Z", i: "not-a-uuid" }), "utf8").toString("base64url"),
      Buffer.from(JSON.stringify({ v: 1, d: "2026-12-20", o: "2026-12-20T00:00:00Z", i: ID_1, extra: "x" }), "utf8").toString("base64url"),
      "a".repeat(1025),
    ];
    for (const bad of bads) {
      expect(() => decodeTransactionCursor(bad)).toThrow(ValidationError);
    }
  });

  it("validates query params strictly with default limit=20 and max limit=100", () => {
    const def = parseTransactionPageQuery(new URLSearchParams("pagination=cursor"));
    expect(def.limit).toBe(20);
    expect(def.cursor).toBeNull();

    const full = parseTransactionPageQuery(
      new URLSearchParams(
        `pagination=cursor&limit=100&currency=USD&startDate=2026-11-01&endDate=2026-12-31&accountId=${ACC_1}&categoryId=${CAT_1}&type=expense&status=voided&tag=food&search=coffee`
      )
    );
    expect(full).toMatchObject({
      limit: 100,
      currency: "USD",
      startDate: "2026-11-01",
      endDate: "2026-12-31",
      accountId: ACC_1,
      categoryId: CAT_1,
      type: "expense",
      status: "voided",
      tag: "food",
      search: "coffee",
    });

    const invalidQueries = [
      "limit=0",
      "limit=-1",
      "limit=101",
      "limit=abc",
      "limit=1.5",
      "currency=EUR",
      "type=invalid",
      "status=archived",
      "startDate=2026-13-01",
      "endDate=2026-02-30",
      "startDate=2026-12-31&endDate=2026-12-01",
      "accountId=bad-uuid",
      "categoryId=bad-uuid",
      "cursor=bad!!!",
    ];
    for (const qs of invalidQueries) {
      expect(() => parseTransactionPageQuery(new URLSearchParams(qs))).toThrow(ValidationError);
    }
  });

  it("orders deterministically by local_date DESC, occurred_at (microseconds) DESC, id DESC", () => {
    const rows: TransactionCursorPayload[] = [
      { local_date: "2026-12-19", occurred_at: "2026-12-19T23:59:59.999999Z", id: ID_3 },
      { local_date: "2026-12-20", occurred_at: "2026-12-20T10:00:00.123455+00:00", id: ID_3 },
      { local_date: "2026-12-20", occurred_at: "2026-12-20T10:00:00.123456Z", id: ID_1 },
      { local_date: "2026-12-20", occurred_at: "2026-12-20T10:00:00.123456+00:00", id: ID_3 },
      { local_date: "2026-12-20", occurred_at: "2026-12-20T10:00:00.123456Z", id: ID_2 },
    ];
    const sorted = [...rows].sort(compareTransactionsDesc);
    expect(sorted.map((r) => `${r.local_date}|${r.occurred_at}|${r.id}`)).toEqual([
      `2026-12-20|2026-12-20T10:00:00.123456+00:00|${ID_3}`,
      `2026-12-20|2026-12-20T10:00:00.123456Z|${ID_2}`,
      `2026-12-20|2026-12-20T10:00:00.123456Z|${ID_1}`,
      `2026-12-20|2026-12-20T10:00:00.123455+00:00|${ID_3}`,
      `2026-12-19|2026-12-19T23:59:59.999999Z|${ID_3}`,
    ]);

    expect(isAfterTransactionCursor(sorted[0], sorted[0])).toBe(false);
    expect(isAfterTransactionCursor(sorted[1], sorted[0])).toBe(true);
    expect(isAfterTransactionCursor(sorted[2], sorted[1])).toBe(true);
    expect(isAfterTransactionCursor(sorted[3], sorted[2])).toBe(true);
    expect(isAfterTransactionCursor(sorted[4], sorted[3])).toBe(true);
    expect(isAfterTransactionCursor(sorted[0], sorted[1])).toBe(false);
  });

  it("builds safe PostgREST continuation expressions for cursor only, accountId only, and combined", () => {
    const cursor: TransactionCursorPayload = {
      local_date: "2026-12-20",
      occurred_at: "2026-12-20T10:00:00.123456+00:00",
      id: ID_2,
    };
    expect(buildTransactionPageOrFilter({ cursor: null, accountId: undefined })).toBeNull();
    expect(buildTransactionPageOrFilter({ cursor: null, accountId: ACC_1 })).toBe(
      `account_id.eq.${ACC_1},destination_account_id.eq.${ACC_1}`
    );
    const cursorExpr =
      `local_date.lt.2026-12-20,` +
      `and(local_date.eq.2026-12-20,occurred_at.lt."2026-12-20T10:00:00.123456+00:00"),` +
      `and(local_date.eq.2026-12-20,occurred_at.eq."2026-12-20T10:00:00.123456+00:00",id.lt.${ID_2})`;
    expect(buildTransactionPageOrFilter({ cursor, accountId: undefined })).toBe(cursorExpr);
    expect(buildTransactionPageOrFilter({ cursor, accountId: ACC_1 })).toBe(
      `and(or(account_id.eq.${ACC_1},destination_account_id.eq.${ACC_1}),or(${cursorExpr}))`
    );
  });
});
