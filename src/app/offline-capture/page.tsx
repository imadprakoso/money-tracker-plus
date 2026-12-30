import type { Metadata } from "next";
import React from "react";
import { OfflineCaptureShell } from "@/components/offline/OfflineCaptureShell";

export const metadata: Metadata = {
  title: {
    absolute: "DuitPlus",
  },
  robots: {
    index: false,
    follow: false,
  },
};

/**
 * Generic public offline application shell.
 * Contains ZERO private server-rendered financial data or user credentials.
 */
export default function OfflineCapturePage() {
  return <OfflineCaptureShell />;
}
