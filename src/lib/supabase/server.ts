import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { requireServiceRoleConfigured, resolveDataProvider } from "@/lib/config";
import {
  getSupabasePublishableKey,
  getSupabaseSecretKey,
  getSupabaseUrl,
} from "./env";

const DEFAULT_SUPABASE_TIMEOUT_MS = 8_000;
const DEFAULT_SUPABASE_TRANSPORT_RETRIES = 1;

export interface SupabaseServerFetchOptions {
  baseFetch?: typeof fetch;
  timeoutMs?: number;
  maxTransportRetries?: number;
}

function getRequestMethod(input: RequestInfo | URL, init?: RequestInit): string {
  if (init?.method) return init.method.toUpperCase();
  if (typeof Request !== "undefined" && input instanceof Request) {
    return input.method.toUpperCase();
  }
  return "GET";
}

function getRequestPathname(input: RequestInfo | URL): string {
  try {
    const raw =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    return new URL(raw).pathname;
  } catch {
    return "";
  }
}

function isRetryableSupabaseRequest(input: RequestInfo | URL, init?: RequestInit): boolean {
  const method = getRequestMethod(input, init);
  if (method === "GET" || method === "HEAD") {
    return true;
  }
  if (method === "POST") {
    const pathname = getRequestPathname(input);
    return pathname.endsWith("/auth/v1/token");
  }
  return false;
}

function createTimeoutError(timeoutMs: number): Error {
  const err = new Error(`Supabase request timed out after ${timeoutMs}ms`);
  err.name = "AbortError";
  (err as Error & { code?: string }).code = "SUPABASE_TIMEOUT";
  return err;
}

export function isSupabaseTransportError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const record = err as { name?: unknown; message?: unknown; code?: unknown; status?: unknown };
  const name = typeof record.name === "string" ? record.name : "";
  const code = typeof record.code === "string" ? record.code : "";
  const message = typeof record.message === "string" ? record.message.toLowerCase() : "";
  const status = typeof record.status === "number" ? record.status : undefined;

  if (code === "SUPABASE_TIMEOUT") return true;
  if (name === "AbortError" || name === "TimeoutError" || name === "AuthRetryableFetchError") {
    return true;
  }
  if (status === 0 || (status !== undefined && status >= 500)) {
    return true;
  }
  if (name === "TypeError" && (message.includes("fetch") || message.includes("network"))) {
    return true;
  }
  return (
    message.includes("timed out") ||
    message.includes("fetch failed") ||
    message.includes("socket hang up") ||
    message.includes("econnreset") ||
    message.includes("und_err") ||
    message.includes("network")
  );
}

/**
 * Custom server-side fetch for Supabase in Vercel Serverless runtimes.
 * - Sets Connection: close to prevent stale keep-alive sockets across frozen Lambda invocations.
 * - Enforces a bounded per-attempt timeout via AbortController.
 * - Retries once ONLY on pre-response transport/timeout errors for GET/HEAD and POST /auth/v1/token.
 */
export function createSupabaseServerFetch(
  options: SupabaseServerFetchOptions = {}
): typeof fetch {
  const baseFetch = options.baseFetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_SUPABASE_TIMEOUT_MS;
  const maxTransportRetries = options.maxTransportRetries ?? DEFAULT_SUPABASE_TRANSPORT_RETRIES;

  return async function supabaseServerFetch(
    input: RequestInfo | URL,
    init?: RequestInit
  ): Promise<Response> {
    const canRetry = isRetryableSupabaseRequest(input, init);
    const maxAttempts = 1 + (canRetry ? Math.max(0, maxTransportRetries) : 0);
    const callerSignal = init?.signal ?? undefined;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const headers = new Headers(
        init?.headers ?? (typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined)
      );
      headers.set("connection", "close");

      const controller = new AbortController();
      let timedOut = false;
      let callerAborted = false;

      const onCallerAbort = () => {
        callerAborted = true;
        controller.abort(callerSignal?.reason);
      };

      if (callerSignal) {
        if (callerSignal.aborted) {
          onCallerAbort();
        } else {
          callerSignal.addEventListener("abort", onCallerAbort, { once: true });
        }
      }

      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort(createTimeoutError(timeoutMs));
      }, timeoutMs);

      try {
        return await baseFetch(input, {
          ...init,
          headers,
          signal: controller.signal,
        });
      } catch (err) {
        const finalError = timedOut ? createTimeoutError(timeoutMs) : err;
        const shouldRetry = !callerAborted && attempt < maxAttempts && (timedOut || isSupabaseTransportError(err));
        if (!shouldRetry) {
          throw finalError;
        }
      } finally {
        clearTimeout(timer);
        if (callerSignal) {
          callerSignal.removeEventListener("abort", onCallerAbort);
        }
      }
    }

    throw createTimeoutError(timeoutMs);
  };
}

const supabaseServerFetch = createSupabaseServerFetch();

export function isSupabaseConfigured(): boolean {
  return resolveDataProvider() === "supabase";
}

export async function createSupabaseServerClient() {
  if (resolveDataProvider() !== "supabase") {
    throw new Error("Supabase data provider is not active");
  }
  const url = getSupabaseUrl()!;
  const publishableKey = getSupabasePublishableKey()!;
  const cookieStore = await cookies();
  return createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {
          // Server component read-only context
        }
      },
    },
    global: {
      fetch: supabaseServerFetch,
    },
  });
}

export function createSupabaseServiceClient() {
  requireServiceRoleConfigured();
  const url = getSupabaseUrl()!;
  const secretKey = getSupabaseSecretKey()!;
  return createClient(url, secretKey, {
    auth: { persistSession: false },
    global: {
      fetch: supabaseServerFetch,
    },
  });
}
