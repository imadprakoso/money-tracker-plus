import crypto from "node:crypto";
import {
  getSupabasePublishableKey,
  getSupabaseSecretKey,
  getSupabaseUrl,
} from "./supabase/env";

export type AppEnv = "development" | "test" | "production";

export class ConfigurationError extends Error {
  public readonly code: string;
  public readonly statusCode = 503;

  constructor(message: string, code = "misconfigured") {
    super(message);
    this.name = "ConfigurationError";
    this.code = code;
  }
}

export class AiUnavailableError extends Error {
  public readonly code = "ai_unavailable";
  public readonly statusCode = 503;

  constructor(message: string) {
    super(message);
    this.name = "AiUnavailableError";
  }
}

export function getAppEnv(env: NodeJS.ProcessEnv = process.env): AppEnv {
  const explicit = env.APP_ENV?.trim().toLowerCase();
  if (explicit === "development" || explicit === "test" || explicit === "production") {
    return explicit;
  }
  if (env.NODE_ENV === "production") return "production";
  if (env.NODE_ENV === "test") return "test";
  return "development";
}

export function isProduction(env: NodeJS.ProcessEnv = process.env): boolean {
  return getAppEnv(env) === "production";
}

/**
 * Production MUST fail closed if Supabase is missing or DATA_PROVIDER=local is requested.
 */
export function resolveDataProvider(env: NodeJS.ProcessEnv = process.env): "local" | "supabase" {
  const prod = isProduction(env);
  const requested = env.DATA_PROVIDER?.trim().toLowerCase();
  const hasUrl = Boolean(getSupabaseUrl(env));
  const hasPub = Boolean(getSupabasePublishableKey(env));

  if (prod) {
    if (requested === "local") {
      throw new ConfigurationError("Local JSON repository is disabled in production.");
    }
    if (!hasUrl || !hasPub) {
      throw new ConfigurationError(
        "Supabase configuration (NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) is required in production."
      );
    }
    return "supabase";
  }

  if (requested === "supabase") {
    if (!hasUrl || !hasPub) {
      throw new ConfigurationError(
        "DATA_PROVIDER=supabase requires NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY."
      );
    }
    return "supabase";
  }

  return "local";
}

export function requireServiceRoleConfigured(env: NodeJS.ProcessEnv = process.env): void {
  if (resolveDataProvider(env) === "supabase") {
    if (!getSupabaseSecretKey(env)) {
      throw new ConfigurationError(
        "SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY) is required on the server when using Supabase."
      );
    }
  }
}

/**
 * Demo login and demo seeding are strictly forbidden in production or when using Supabase.
 */
export function isDemoAuthEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (isProduction(env)) return false;
  if (env.DISABLE_DEMO_AUTH === "true") return false;
  try {
    return resolveDataProvider(env) === "local";
  } catch {
    return false;
  }
}

/**
 * Production MUST NOT silently fall back to MockAiProvider when GEMINI_API_KEY is absent.
 * Manual ledger operations remain unaffected because this is only invoked for AI endpoints.
 */
export function resolveAiProviderMode(env: NodeJS.ProcessEnv = process.env): "mock" | "gemini" {
  const prod = isProduction(env);
  const requested = env.AI_PROVIDER?.trim().toLowerCase();

  if (prod) {
    if (requested === "mock") {
      throw new AiUnavailableError("Mock AI provider is disabled in production.");
    }
    if (!env.GEMINI_API_KEY) {
      throw new AiUnavailableError(
        "AI features are disabled in production because GEMINI_API_KEY is not configured."
      );
    }
    return "gemini";
  }

  if (requested === "gemini") {
    if (!env.GEMINI_API_KEY) {
      throw new AiUnavailableError(
        "AI_PROVIDER=gemini requires GEMINI_API_KEY to be set on the server."
      );
    }
    return "gemini";
  }

  if (!requested && env.GEMINI_API_KEY) {
    return "gemini";
  }

  return "mock";
}

let ephemeralProcessSecret: string | null = null;

export function getLocalSessionSecret(env: NodeJS.ProcessEnv = process.env): string {
  if (isProduction(env)) {
    throw new ConfigurationError("Local cookie session signing is disabled in production.");
  }
  const configured = env.LOCAL_SESSION_SECRET?.trim();
  if (configured) {
    return configured;
  }
  if (!ephemeralProcessSecret) {
    // Process-scoped random secret for dev/test if LOCAL_SESSION_SECRET is unset (never static in prod)
    ephemeralProcessSecret = crypto.randomBytes(32).toString("hex");
  }
  return ephemeralProcessSecret;
}
