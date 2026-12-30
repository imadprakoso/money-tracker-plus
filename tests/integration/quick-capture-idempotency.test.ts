import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const cookieJar = new Map<string, string>();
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

import { resetLocalRepositoryCacheForTest } from "@/lib/data";
import { LocalLedgerRepository } from "@/lib/data/local-repository";
import { LOCAL_SESSION_COOKIE } from "@/lib/auth";
import { signSessionToken } from "@/lib/security";
import {
  GET as getQuickCaptureRoute,
  POST as postQuickCaptureRoute,
} from "@/app/api/quick-capture/route";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mtp-p56-idem-"));

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

function loginAs(user: { id: string; email: string }) {
  cookieJar.clear();
  cookieJar.set(
    LOCAL_SESSION_COOKIE,
    signSessionToken({ userId: user.id, email: user.email })
  );
}

function makePost(body: Record<string, unknown>) {
  return new NextRequest("http://127.0.0.1:3100/api/quick-capture", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Host: "127.0.0.1:3100",
      Origin: "http://127.0.0.1:3100",
    },
    body: JSON.stringify(body),
  });
}

describe("Phase 5.6 — Durable Quick Capture Idempotency, Owner Binding & Reconciliation", () => {
  let repo: LocalLedgerRepository;
  let userA: { id: string; email: string };
  let userB: { id: string; email: string };
  let briAId: string;
  let bcaAId: string;
  let bankBId: string;
  let idx = 0;

  beforeEach(async () => {
    idx += 1;
    const dir = path.join(tmpRoot, `case-${idx}`);
    process.env.APP_ENV = "test";
    process.env.DATA_PROVIDER = "local";
    process.env.LOCAL_DATA_DIR = dir;
    resetLocalRepositoryCacheForTest();
    cookieJar.clear();

    repo = new LocalLedgerRepository(dir);
    userA = (await repo.registerUser("p56-a@example.com", "StrongPass123!", "A"))!;
    userB = (await repo.registerUser("p56-b@example.com", "StrongPass123!", "B"))!;
    briAId = (
      await repo.createAccount(userA.id, {
        name: "BRI",
        type: "bank",
        currency: "IDR",
        opening_balance_minor: 1_000_000,
      })
    ).id;
    bcaAId = (
      await repo.createAccount(userA.id, {
        name: "BCA",
        type: "bank",
        currency: "IDR",
        opening_balance_minor: 500_000,
      })
    ).id;
    bankBId = (
      await repo.createAccount(userB.id, {
        name: "Bank B",
        type: "bank",
        currency: "IDR",
        opening_balance_minor: 200_000,
      })
    ).id;
  });

  it("handles identical retry (200 deduplicated), concurrent duplicate, payload mismatch (409), and GET reconciliation", async () => {
    loginAs(userA);
    const payload = {
      type: "expense",
      account_id: briAId,
      amount_minor: 45_000,
      currency: "IDR",
      local_date: "2026-12-30",
      description: "Kopi pagi",
      idempotency_key: "qc_phase56_retry_001",
      expected_owner_id: userA.id,
    };

    // Concurrent duplicate submission -> only 1 draft created
    const [r1, r2] = await Promise.all([
      postQuickCaptureRoute(makePost(payload)),
      postQuickCaptureRoute(makePost(payload)),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 201]);
    const j1 = await r1.json();
    const j2 = await r2.json();
    expect(j1.transaction.id).toBe(j2.transaction.id);
    expect(j1.transaction.status).toBe("draft");

    // Reusing same key with different amount -> 409 idempotency_conflict
    const mismatchRes = await postQuickCaptureRoute(
      makePost({ ...payload, amount_minor: 99_000 })
    );
    expect(mismatchRes.status).toBe(409);
    expect((await mismatchRes.json()).code).toBe("idempotency_conflict");

    // GET reconciliation finds exact draft
    const recRes = await getQuickCaptureRoute(
      new NextRequest(
        `http://127.0.0.1:3100/api/quick-capture?idempotency_key=qc_phase56_retry_001&expected_owner_id=${userA.id}`
      )
    );
    expect(recRes.status).toBe(200);
    const recJson = await recRes.json();
    expect(recJson.found).toBe(true);
    expect(recJson.transaction.id).toBe(j1.transaction.id);

    // Absent key returns found: false
    const missRes = await getQuickCaptureRoute(
      new NextRequest(
        "http://127.0.0.1:3100/api/quick-capture?idempotency_key=qc_phase56_absent_999"
      )
    );
    expect((await missRes.json()).found).toBe(false);

    // Account balance unaffected (draft only)
    const allTx = await repo.listTransactions(userA.id);
    expect(allTx).toHaveLength(1);
    expect(allTx[0].status).toBe("draft");
  });

  it("enforces owner mismatch (403) and cross-user idempotency isolation", async () => {
    loginAs(userA);
    const createA = await postQuickCaptureRoute(
      makePost({
        type: "income",
        account_id: briAId,
        amount_minor: 100_000,
        currency: "IDR",
        local_date: "2026-12-30",
        description: "A income",
        idempotency_key: "qc_shared_key_001",
      })
    );
    expect(createA.status).toBe(201);
    const txA = (await createA.json()).transaction;

    // User B tries to submit with expected_owner_id = userA -> 403 owner_mismatch
    loginAs(userB);
    const spoofingRes = await postQuickCaptureRoute(
      makePost({
        type: "expense",
        account_id: bankBId,
        amount_minor: 10_000,
        currency: "IDR",
        local_date: "2026-12-30",
        description: "Spoof",
        idempotency_key: "qc_spoof_key_001",
        expected_owner_id: userA.id,
      })
    );
    expect(spoofingRes.status).toBe(403);
    expect((await spoofingRes.json()).code).toBe("owner_mismatch");

    // User B queries User A's key -> found: false (strictly scoped)
    const crossGet = await getQuickCaptureRoute(
      new NextRequest(
        "http://127.0.0.1:3100/api/quick-capture?idempotency_key=qc_shared_key_001"
      )
    );
    expect((await crossGet.json()).found).toBe(false);

    // User B uses same key string on own account -> independent draft created
    const createB = await postQuickCaptureRoute(
      makePost({
        type: "expense",
        account_id: bankBId,
        amount_minor: 20_000,
        currency: "IDR",
        local_date: "2026-12-30",
        description: "B expense",
        idempotency_key: "qc_shared_key_001",
      })
    );
    expect(createB.status).toBe(201);
    expect((await createB.json()).transaction.id).not.toBe(txA.id);
  });

  it("creates atomic single-row transfer drafts and returns archived_account on conflict", async () => {
    loginAs(userA);
    const trRes = await postQuickCaptureRoute(
      makePost({
        type: "transfer",
        account_id: briAId,
        destination_account_id: bcaAId,
        amount_minor: 250_000,
        currency: "IDR",
        local_date: "2026-12-30",
        description: "Pindah saldo",
        idempotency_key: "qc_transfer_atomic_001",
      })
    );
    expect(trRes.status).toBe(201);
    const trJson = await trRes.json();
    expect(trJson.transaction.type).toBe("transfer");
    expect(trJson.transaction.status).toBe("draft");
    expect(trJson.transaction.account_id).toBe(briAId);
    expect(trJson.transaction.destination_account_id).toBe(bcaAId);

    // Retry transfer succeeds even if source is later archived
    await repo.updateAccount(userA.id, briAId, { is_archived: true });
    const retryTr = await postQuickCaptureRoute(
      makePost({
        type: "transfer",
        account_id: briAId,
        destination_account_id: bcaAId,
        amount_minor: 250_000,
        currency: "IDR",
        local_date: "2026-12-30",
        description: "Pindah saldo",
        idempotency_key: "qc_transfer_atomic_001",
      })
    );
    expect(retryTr.status).toBe(200);
    expect((await retryTr.json()).deduplicated).toBe(true);

    // New operation referencing archived account fails cleanly with archived_account
    const newArchived = await postQuickCaptureRoute(
      makePost({
        type: "expense",
        account_id: briAId,
        amount_minor: 10_000,
        currency: "IDR",
        local_date: "2026-12-30",
        description: "Stale",
        idempotency_key: "qc_archived_new_002",
      })
    );
    expect(newArchived.status).toBe(400);
    expect((await newArchived.json()).code).toBe("archived_account");
  });
});
