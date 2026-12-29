"use client";

import { useSyncExternalStore } from "react";
import {
  getPwaInstallSnapshot,
  getServerPwaInstallSnapshot,
  subscribePwaInstall,
  triggerPwaInstall,
  type PwaInstallState,
} from "@/lib/pwa/install";

export function usePwaInstall(): PwaInstallState & {
  promptInstall: typeof triggerPwaInstall;
} {
  const snapshot = useSyncExternalStore(
    subscribePwaInstall,
    getPwaInstallSnapshot,
    getServerPwaInstallSnapshot
  );

  return {
    ...snapshot,
    promptInstall: triggerPwaInstall,
  };
}
