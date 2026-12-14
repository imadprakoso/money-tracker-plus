import crypto from "node:crypto";

export interface SanitizedAuthErrorReport {
  operation: string;
  status: number | null;
  code: string | null;
  name: string;
  message: string;
}

export interface SyntheticIdentity {
  email: string;
  password: string;
}

export interface CleanupSummary {
  deletedUserIds: string[];
  failedUserIds: Array<{ userId: string; reason: string }>;
  extraCleaned: boolean;
}

/**
 * Redacts emails, JWTs, Supabase keys, personal tokens, Bearer headers,
 * credentialed URLs, and password-like fragments from diagnostic text.
 */
export function redactSensitiveText(input: string): string {
  return input
    .replace(/https?:\/\/[^/\s:@]+:[^@\s]+@/gi, "https://[REDACTED_CREDS]@")
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, "[REDACTED_JWT]")
    .replace(/\bsb_publishable_[A-Za-z0-9_-]+/g, "[REDACTED_PUBLISHABLE_KEY]")
    .replace(/\bsb_secret_[A-Za-z0-9_-]+/g, "[REDACTED_SECRET_KEY]")
    .replace(/\bmtp_live_[A-Za-z0-9_-]+/g, "[REDACTED_PERSONAL_TOKEN]")
    .replace(/\bAIza[0-9A-Za-z_-]{15,}/g, "[REDACTED_API_KEY]")
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [REDACTED_TOKEN]")
    .replace(/Authorization\s*[:=]\s*[^\s,;]+/gi, "Authorization: [REDACTED]")
    .replace(/(password|passwd|secret|apikey)\s*[:=]\s*[^\s,;]+/gi, "$1=[REDACTED]")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[REDACTED_EMAIL]");
}

/**
 * Produces strictly safe diagnostic output without returning raw error objects,
 * headers, or request/response metadata.
 */
export function formatSanitizedAuthError(
  operation: string,
  err: unknown
): SanitizedAuthErrorReport {
  const obj = (err && typeof err === "object" ? err : {}) as Record<string, unknown>;
  const rawStatus =
    typeof obj.status === "number"
      ? obj.status
      : typeof obj.statusCode === "number"
        ? obj.statusCode
        : null;
  const rawCode = typeof obj.code === "string" ? obj.code : null;
  const rawName = typeof obj.name === "string" ? obj.name : "UnknownError";
  const rawMsg =
    typeof obj.message === "string"
      ? obj.message
      : typeof err === "string"
        ? err
        : "Unknown operation error";

  return {
    operation,
    status: rawStatus,
    code: rawCode ? redactSensitiveText(rawCode) : null,
    name: redactSensitiveText(rawName),
    message: redactSensitiveText(rawMsg).slice(0, 200),
  };
}

/**
 * Generates a unique synthetic identity and strong password compliant with strict hosted policies.
 */
export function generateSyntheticUserIdentity(role: string): SyntheticIdentity {
  const unique = crypto.randomUUID();
  const entropy = crypto.randomBytes(6).toString("hex");
  return {
    email: `comm-${role}-${unique}@example.com`,
    password: `Comm!${entropy}Aa9#`,
  };
}

/**
 * Safely deletes any synthetic Auth users created (0, 1, or many) and optional related resources.
 */
export async function cleanupSyntheticUsers(
  deleteUserFn: (userId: string) => Promise<{ error?: unknown } | void>,
  userIds: Array<string | null | undefined>,
  extraCleanupFn?: () => Promise<void>
): Promise<CleanupSummary> {
  let extraCleaned = true;
  if (extraCleanupFn) {
    try {
      await extraCleanupFn();
    } catch {
      extraCleaned = false;
    }
  }

  const deletedUserIds: string[] = [];
  const failedUserIds: Array<{ userId: string; reason: string }> = [];

  for (const uid of userIds) {
    if (!uid) continue;
    try {
      const res = await deleteUserFn(uid);
      if (res && typeof res === "object" && res.error) {
        const safe = formatSanitizedAuthError(`delete_user_${uid}`, res.error);
        failedUserIds.push({ userId: uid, reason: safe.message });
      } else {
        deletedUserIds.push(uid);
      }
    } catch (err) {
      const safe = formatSanitizedAuthError(`delete_user_${uid}`, err);
      failedUserIds.push({ userId: uid, reason: safe.message });
    }
  }

  return {
    deletedUserIds,
    failedUserIds,
    extraCleaned,
  };
}
