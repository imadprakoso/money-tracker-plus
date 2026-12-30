import type { Metadata } from "next";
import React from "react";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { lookupUserAccountControl } from "@/lib/admin/auth";
import {
  FEATURE_AI_RECEIPT_SCAN,
  hasFeatureEntitlement,
} from "@/lib/entitlements";
import {
  parseShareErrorCode,
  parseShareHandoffId,
} from "@/lib/pwa/share-target";
import { parseQuickCaptureEntryType } from "@/lib/quick-capture/validation";
import { QuickCaptureClient } from "@/components/quick-capture/QuickCaptureClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Catat Cepat",
};

export default async function QuickCapturePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const rawType = typeof params.type === "string" ? params.type : null;
  const validType = parseQuickCaptureEntryType(rawType);
  const validShareId =
    validType === "receipt" ? parseShareHandoffId(params.share) : null;
  const validShareError =
    validType === "receipt" ? parseShareErrorCode(params.share_error) : null;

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
    // Never retain/forward shared image handoff IDs across login
    const nextPath = validType
      ? `/quick-capture?type=${validType}`
      : "/quick-capture";
    const shareNotice =
      validShareError === "login_required" ? "&share_error=login_required" : "";
    redirect(`/login?next=${encodeURIComponent(nextPath)}${shareNotice}`);
  }

  const aiReceiptEntitled = await hasFeatureEntitlement(
    user.id,
    FEATURE_AI_RECEIPT_SCAN
  );

  return (
    <QuickCaptureClient
      initialType={validType}
      aiReceiptEntitled={aiReceiptEntitled}
      currentUserId={user.id}
      initialShareId={aiReceiptEntitled ? validShareId : null}
      initialShareError={validShareError}
    />
  );
}
