import { NextRequest } from "next/server";
import { getServiceRepository } from "@/lib/data";
import { ConfigurationError } from "@/lib/config";
import { noStoreJson } from "@/lib/http";
import { hashToken } from "@/lib/security";
import {
  ACCOUNT_STATUS_UNAVAILABLE_CODE,
  ACCOUNT_SUSPENDED_CODE,
  lookupUserAccountControl,
} from "@/lib/admin/auth";
import { buildShortcutOptionsPayload } from "@/lib/shortcuts/options";

/**
 * Read-only dynamic configuration endpoint for Apple Shortcuts (v1.1+).
 * - Requires revocable Bearer personal API token (SHA-256 hash lookup)
 * - Resolves user identity exclusively from the token (ignores any client-supplied user ID)
 * - Returns only active currency book, eligible active accounts, and active categories
 * - Never returns balances, emails, tokens, transaction history, or audit logs
 */
export async function GET(req: NextRequest) {
  let repo;
  try {
    repo = getServiceRepository();
  } catch (err) {
    if (err instanceof ConfigurationError) {
      return noStoreJson(
        { code: err.code, message: err.message },
        { status: err.statusCode }
      );
    }
    throw err;
  }

  const authHeader = req.headers.get("authorization") || "";
  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  const rawToken = bearerMatch?.[1]?.trim() ?? "";

  if (!rawToken) {
    return noStoreJson(
      { code: "authentication_failed", message: "Missing Bearer personal token." },
      { status: 401 }
    );
  }

  try {
    const verified = await repo.verifyPersonalTokenHash(hashToken(rawToken));
    if (!verified) {
      return noStoreJson(
        { code: "authentication_failed", message: "Invalid or revoked personal token." },
        { status: 401 }
      );
    }

    const { owner_id: ownerId, token } = verified;

    const controlLookup = await lookupUserAccountControl(ownerId);
    if (controlLookup.dbError || controlLookup.serviceUnavailable) {
      return noStoreJson(
        {
          code: ACCOUNT_STATUS_UNAVAILABLE_CODE,
          message: "Account status verification is temporarily unavailable.",
        },
        { status: 503 }
      );
    }
    if (controlLookup.control.status === "suspended") {
      return noStoreJson(
        { code: ACCOUNT_SUSPENDED_CODE, message: "Account is suspended." },
        { status: 403 }
      );
    }

    const allowed = await repo.checkAndIncrementRateLimit(
      `shortcut_options:${ownerId}`,
      60,
      60
    );
    if (!allowed) {
      return noStoreJson(
        { code: "rate_limited", message: "Rate limit exceeded." },
        { status: 429 }
      );
    }

    const [profile, accounts, categories] = await Promise.all([
      repo.getProfile(ownerId),
      repo.listAccounts(ownerId, false),
      repo.listCategories(ownerId, false),
    ]);

    const result = buildShortcutOptionsPayload({ profile, accounts, categories });
    await repo.touchPersonalToken(token.id);

    if (!result.ok) {
      return noStoreJson(
        { code: result.code, message: result.message },
        { status: result.status }
      );
    }

    return noStoreJson(result.payload, { status: 200 });
  } catch {
    return noStoreJson(
      { code: "internal_error", message: "Unable to load shortcut options." },
      { status: 500 }
    );
  }
}
