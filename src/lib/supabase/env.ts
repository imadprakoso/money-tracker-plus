export type EnvLike = Record<string, string | undefined>;

export type SupabaseKeyFormat =
  | "sb_publishable_"
  | "sb_secret_"
  | "legacy_jwt"
  | "other"
  | "missing";

export function classifySupabaseKey(value: string | undefined): SupabaseKeyFormat {
  const v = value?.trim();
  if (!v) return "missing";
  if (v.startsWith("sb_publishable_")) return "sb_publishable_";
  if (v.startsWith("sb_secret_")) return "sb_secret_";
  if (v.split(".").length === 3 && v.startsWith("eyJ")) return "legacy_jwt";
  return "other";
}

export function getSupabaseUrl(env: EnvLike = process.env): string | undefined {
  return env.NEXT_PUBLIC_SUPABASE_URL?.trim() || undefined;
}

/**
 * Controlled compatibility layer:
 * Reads NEXT_PUBLIC_SUPABASE_ANON_KEY first (which may hold a `sb_publishable_` key),
 * falling back to NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.
 */
export function getSupabasePublishableKey(env: EnvLike = process.env): string | undefined {
  return (
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    undefined
  );
}

/**
 * Controlled compatibility layer:
 * Reads SUPABASE_SERVICE_ROLE_KEY first (which may hold a `sb_secret_` key),
 * falling back to SUPABASE_SECRET_KEY.
 */
export function getSupabaseSecretKey(env: EnvLike = process.env): string | undefined {
  return (
    env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    env.SUPABASE_SECRET_KEY?.trim() ||
    undefined
  );
}

export interface HostedEnvReadiness {
  has_url: boolean;
  has_publishable_key: boolean;
  has_secret_key: boolean;
  publishable_key_format: SupabaseKeyFormat;
  secret_key_format: SupabaseKeyFormat;
  missing_variables: string[];
  ready: boolean;
}

/**
 * Returns booleans and generic key-type labels only. Never returns key values,
 * fragments, lengths, or hashes.
 */
export function inspectHostedEnvReadiness(env: EnvLike = process.env): HostedEnvReadiness {
  const url = getSupabaseUrl(env);
  const pub = getSupabasePublishableKey(env);
  const sec = getSupabaseSecretKey(env);
  const missing: string[] = [];

  if (!url) missing.push("NEXT_PUBLIC_SUPABASE_URL");
  if (!pub) {
    missing.push("NEXT_PUBLIC_SUPABASE_ANON_KEY (or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)");
  }
  if (!sec) {
    missing.push("SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY)");
  }

  return {
    has_url: Boolean(url),
    has_publishable_key: Boolean(pub),
    has_secret_key: Boolean(sec),
    publishable_key_format: classifySupabaseKey(pub),
    secret_key_format: classifySupabaseKey(sec),
    missing_variables: missing,
    ready: missing.length === 0,
  };
}
