import type { Metadata } from "next";
import React from "react";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import {
  FEATURE_AI_RECEIPT_SCAN,
  hasFeatureEntitlement,
} from "@/lib/entitlements";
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

  let user = null;
  try {
    user = await getSessionUser();
  } catch {
    user = null;
  }

  if (!user) {
    const nextPath = validType
      ? `/quick-capture?type=${validType}`
      : "/quick-capture";
    redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  }

  const aiReceiptEntitled = await hasFeatureEntitlement(
    user.id,
    FEATURE_AI_RECEIPT_SCAN
  );

  return (
    <QuickCaptureClient
      initialType={validType}
      aiReceiptEntitled={aiReceiptEntitled}
    />
  );
}
