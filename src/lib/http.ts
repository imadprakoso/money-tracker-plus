import { NextRequest, NextResponse } from "next/server";
import { DomainError } from "@/domain/errors";
import { AiUnavailableError, ConfigurationError } from "@/lib/config";

export const NO_STORE_HEADERS: Record<string, string> = {
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
};

export function applyNoStoreHeaders(res: NextResponse): NextResponse {
  res.headers.set("Cache-Control", NO_STORE_HEADERS["Cache-Control"]);
  res.headers.set("Pragma", NO_STORE_HEADERS.Pragma);
  return res;
}

export function noStoreJson(body: unknown, init?: ResponseInit): NextResponse {
  const res = NextResponse.json(body, init);
  return applyNoStoreHeaders(res);
}

/**
 * Verifies same-origin for browser state-changing requests when an Origin header is sent.
 */
export function verifySameOrigin(req: NextRequest): boolean {
  const originHeader = req.headers.get("origin");
  if (!originHeader) {
    return true;
  }
  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(originHeader);
  } catch {
    return false;
  }
  const forwardedHost = req.headers.get("x-forwarded-host");
  const host = forwardedHost || req.headers.get("host");
  if (host) {
    const proto = req.headers.get("x-forwarded-proto") || req.nextUrl.protocol.replace(":", "") || "https";
    const expectedOrigin = `${proto}://${host}`;
    return parsedOrigin.origin === expectedOrigin || parsedOrigin.origin === req.nextUrl.origin;
  }
  return parsedOrigin.origin === req.nextUrl.origin;
}

export function toErrorResponse(err: unknown, fallbackStatus = 400): NextResponse {
  if (err instanceof DomainError) {
    return NextResponse.json(
      {
        error: err.message,
        code: err.code,
        ...(err.details ? { details: err.details } : {}),
      },
      { status: err.statusCode }
    );
  }
  if (err instanceof ConfigurationError || err instanceof AiUnavailableError) {
    return NextResponse.json(
      { error: err.message, code: err.code },
      { status: err.statusCode }
    );
  }
  if (fallbackStatus >= 500) {
    return NextResponse.json(
      { error: "Terjadi kesalahan internal pada server.", code: "internal_error" },
      { status: fallbackStatus }
    );
  }
  const message = err instanceof Error ? err.message : "Request failed";
  return NextResponse.json({ error: message }, { status: fallbackStatus });
}
