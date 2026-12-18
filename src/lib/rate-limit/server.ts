import { NextResponse } from "next/server";
import {
  ConfigurationError,
  requireServiceRoleConfigured,
  resolveDataProvider,
} from "@/lib/config";
import { getLocalRepository } from "@/lib/data";
import { createSupabaseServiceClient } from "@/lib/supabase/server";

if (typeof window !== "undefined") {
  throw new Error(
    "src/lib/rate-limit/server.ts is server-only and must never run in the browser."
  );
}

export class RateLimitUnavailableError extends ConfigurationError {
  constructor(
    message = "Layanan pembatasan permintaan sedang tidak tersedia. Coba lagi nanti."
  ) {
    super(message, "rate_limit_unavailable");
    this.name = "RateLimitUnavailableError";
  }
}

/**
 * Dedicated server-only rate-limit boundary.
 * Uses the privileged Supabase RPC strictly for check_and_increment_rate_limit
 * so ordinary ledger repositories never attach a service-role client.
 */
export async function checkServerRateLimit(
  bucketKey: string,
  limit: number,
  windowSeconds: number
): Promise<boolean> {
  let provider: "local" | "supabase";
  try {
    provider = resolveDataProvider();
  } catch {
    throw new RateLimitUnavailableError();
  }

  if (provider === "local") {
    try {
      return await getLocalRepository().checkAndIncrementRateLimit(
        bucketKey,
        limit,
        windowSeconds
      );
    } catch {
      throw new RateLimitUnavailableError();
    }
  }

  let svc;
  try {
    requireServiceRoleConfigured();
    svc = createSupabaseServiceClient();
  } catch {
    throw new RateLimitUnavailableError();
  }

  try {
    const { data, error } = await svc.rpc("check_and_increment_rate_limit", {
      p_bucket_key: bucketKey,
      p_limit: limit,
      p_window_seconds: windowSeconds,
    });
    if (error || typeof data !== "boolean") {
      throw new RateLimitUnavailableError();
    }
    return data;
  } catch (err) {
    if (err instanceof RateLimitUnavailableError) throw err;
    throw new RateLimitUnavailableError();
  }
}

/**
 * Route-level helper returning a controlled 429/503 JSON response when blocked or unavailable,
 * or null when the request is allowed to proceed.
 */
export async function enforceServerRateLimit(
  bucketKey: string,
  limit: number,
  windowSeconds: number,
  deniedMessage: string
): Promise<NextResponse | null> {
  try {
    const allowed = await checkServerRateLimit(bucketKey, limit, windowSeconds);
    if (!allowed) {
      return NextResponse.json({ error: deniedMessage }, { status: 429 });
    }
    return null;
  } catch (err) {
    if (err instanceof RateLimitUnavailableError || err instanceof ConfigurationError) {
      return NextResponse.json(
        { code: err.code, error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      {
        code: "rate_limit_unavailable",
        error: "Layanan pembatasan permintaan sedang tidak tersedia. Coba lagi nanti.",
      },
      { status: 503 }
    );
  }
}
