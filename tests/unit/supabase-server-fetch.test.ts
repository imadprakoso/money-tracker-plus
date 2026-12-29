import { describe, expect, it, vi } from "vitest";
import {
  createSupabaseServerFetch,
  isSupabaseTransportError,
} from "@/lib/supabase/server";

describe("createSupabaseServerFetch", () => {
  it("sets Connection: close on every outbound Supabase request", async () => {
    const baseFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), { status: 200 })
    );
    const wrapped = createSupabaseServerFetch({ baseFetch, timeoutMs: 2_000 });

    const res = await wrapped("https://example.supabase.co/rest/v1/profiles", {
      method: "GET",
      headers: { apikey: "test-key" },
    });

    expect(res.status).toBe(200);
    expect(baseFetch).toHaveBeenCalledTimes(1);
    const [, init] = baseFetch.mock.calls[0];
    const headers = new Headers(init?.headers);
    expect(headers.get("connection")).toBe("close");
    expect(headers.get("apikey")).toBe("test-key");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("retries once on pre-response transport error for GET and POST /auth/v1/token", async () => {
    const getFetch = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(new Response("{}", { status: 200 }));
    const wrappedGet = createSupabaseServerFetch({
      baseFetch: getFetch,
      timeoutMs: 2_000,
    });
    const getRes = await wrappedGet("https://example.supabase.co/rest/v1/profiles");
    expect(getRes.status).toBe(200);
    expect(getFetch).toHaveBeenCalledTimes(2);

    const tokenFetch = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new Error("socket hang up"))
      .mockResolvedValueOnce(new Response("{}", { status: 200 }));
    const wrappedToken = createSupabaseServerFetch({
      baseFetch: tokenFetch,
      timeoutMs: 2_000,
    });
    const tokenRes = await wrappedToken(
      "https://example.supabase.co/auth/v1/token?grant_type=password",
      { method: "POST", body: "{}" }
    );
    expect(tokenRes.status).toBe(200);
    expect(tokenFetch).toHaveBeenCalledTimes(2);
  });

  it("aborts hung requests cleanly, retries once for safe endpoints, and fails fast after retry", async () => {
    const hangFetch = vi.fn<typeof fetch>(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const abortErr = new Error("aborted");
            abortErr.name = "AbortError";
            reject(abortErr);
          });
        })
    );

    const wrapped = createSupabaseServerFetch({
      baseFetch: hangFetch,
      timeoutMs: 40,
      maxTransportRetries: 1,
    });

    const started = Date.now();
    await expect(
      wrapped("https://example.supabase.co/auth/v1/token?grant_type=password", {
        method: "POST",
        body: "{}",
      })
    ).rejects.toMatchObject({ name: "AbortError", code: "SUPABASE_TIMEOUT" });
    const elapsed = Date.now() - started;

    expect(hangFetch).toHaveBeenCalledTimes(2);
    expect(elapsed).toBeLessThan(1_500);
  });

  it("does NOT retry HTTP error responses (401, 400, 500)", async () => {
    for (const status of [400, 401, 500]) {
      const baseFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response("{}", { status }));
      const wrapped = createSupabaseServerFetch({ baseFetch, timeoutMs: 2_000 });
      const res = await wrapped(
        "https://example.supabase.co/auth/v1/token?grant_type=password",
        { method: "POST", body: "{}" }
      );
      expect(res.status).toBe(status);
      expect(baseFetch).toHaveBeenCalledTimes(1);
    }
  });

  it("does NOT retry non-idempotent mutations on transport/timeout errors", async () => {
    for (const url of [
      "https://example.supabase.co/rest/v1/transactions",
      "https://example.supabase.co/rest/v1/rpc/create_transaction",
      "https://example.supabase.co/auth/v1/signup",
    ]) {
      const baseFetch = vi
        .fn<typeof fetch>()
        .mockRejectedValue(new TypeError("fetch failed"));
      const wrapped = createSupabaseServerFetch({
        baseFetch,
        timeoutMs: 2_000,
        maxTransportRetries: 1,
      });
      await expect(wrapped(url, { method: "POST", body: "{}" })).rejects.toThrow(
        "fetch failed"
      );
      expect(baseFetch).toHaveBeenCalledTimes(1);
    }
  });

  it("does NOT retry when the caller aborts the signal", async () => {
    const caller = new AbortController();
    const baseFetch = vi.fn<typeof fetch>().mockImplementation(() => {
      caller.abort(new Error("caller cancelled"));
      const err = new Error("aborted");
      err.name = "AbortError";
      return Promise.reject(err);
    });
    const wrapped = createSupabaseServerFetch({ baseFetch, timeoutMs: 2_000 });

    await expect(
      wrapped("https://example.supabase.co/rest/v1/profiles", {
        method: "GET",
        signal: caller.signal,
      })
    ).rejects.toBeDefined();
    expect(baseFetch).toHaveBeenCalledTimes(1);
  });

  it("classifies transport/timeout errors accurately with isSupabaseTransportError", () => {
    const timeoutErr = Object.assign(new Error("timed out"), {
      name: "AbortError",
      code: "SUPABASE_TIMEOUT",
    });
    expect(isSupabaseTransportError(timeoutErr)).toBe(true);
    expect(isSupabaseTransportError({ name: "AuthRetryableFetchError", status: 0 })).toBe(
      true
    );
    expect(isSupabaseTransportError({ name: "AuthApiError", status: 502 })).toBe(true);
    expect(isSupabaseTransportError(new TypeError("fetch failed"))).toBe(true);
    expect(
      isSupabaseTransportError({
        name: "AuthApiError",
        status: 400,
        message: "Invalid login credentials",
      })
    ).toBe(false);
    expect(
      isSupabaseTransportError({
        name: "AuthApiError",
        status: 401,
        message: "Email not confirmed",
      })
    ).toBe(false);
  });
});
