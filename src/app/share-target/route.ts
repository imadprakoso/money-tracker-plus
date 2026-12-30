import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { lookupUserAccountControl } from "@/lib/admin/auth";
import {
  FEATURE_AI_RECEIPT_SCAN,
  hasFeatureEntitlement,
} from "@/lib/entitlements";
import { NO_STORE_HEADERS } from "@/lib/http";

export const dynamic = "force-dynamic";

function redirectNoStore(req: NextRequest, pathWithQuery: string): NextResponse {
  const destination = new URL(pathWithQuery, req.nextUrl.origin);
  return NextResponse.redirect(destination, {
    status: 303,
    headers: NO_STORE_HEADERS,
  });
}

/**
 * Safe network fallback for POST /share-target when a request reaches the server
 * without an active compatible service worker.
 *
 * Security invariants:
 * - NEVER reads, parses, persists, or logs request body / multipart image contents.
 * - Fails closed for unauthenticated and non-entitled users.
 * - Guides entitled users to retry via the updated installed PWA.
 */
export async function POST(req: NextRequest) {
  let user = null;
  try {
    user = await getSessionUser();
    if (user) {
      const controlLookup = await lookupUserAccountControl(user.id);
      if (controlLookup.dbError || controlLookup.control.status === "suspended") {
        user = null;
      }
    }
  } catch {
    user = null;
  }

  if (!user) {
    return redirectNoStore(
      req,
      "/login?next=%2Fquick-capture%3Ftype%3Dreceipt&share_error=login_required"
    );
  }

  const entitled = await hasFeatureEntitlement(user.id, FEATURE_AI_RECEIPT_SCAN);
  if (!entitled) {
    return redirectNoStore(
      req,
      "/quick-capture?type=receipt&share_error=feature_locked"
    );
  }

  return redirectNoStore(
    req,
    "/quick-capture?type=receipt&share_error=sw_update_required"
  );
}

export async function GET(req: NextRequest) {
  let user = null;
  try {
    user = await getSessionUser();
    if (user) {
      const controlLookup = await lookupUserAccountControl(user.id);
      if (controlLookup.dbError || controlLookup.control.status === "suspended") {
        user = null;
      }
    }
  } catch {
    user = null;
  }

  if (!user) {
    return redirectNoStore(req, "/login?next=%2Fquick-capture%3Ftype%3Dreceipt");
  }

  return redirectNoStore(req, "/quick-capture?type=receipt");
}
