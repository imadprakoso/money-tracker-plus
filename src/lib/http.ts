import { NextResponse } from "next/server";
import { DomainError } from "@/domain/errors";
import { AiUnavailableError, ConfigurationError } from "@/lib/config";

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
  const message = err instanceof Error ? err.message : "Request failed";
  return NextResponse.json({ error: message }, { status: fallbackStatus });
}
