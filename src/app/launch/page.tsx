import type { Metadata } from "next";
import React from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { lookupUserAccountControl } from "@/lib/admin/auth";
import { LaunchResolver } from "@/components/pwa/LaunchResolver";
import {
  parseOptionalLaunchPreference,
  PWA_LAUNCH_PREFERENCE_COOKIE,
} from "@/lib/pwa/launch-preference";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: {
    absolute: "DuitPlus",
  },
  robots: {
    index: false,
    follow: false,
  },
};

export default async function LaunchPage() {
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
    redirect("/login?next=%2Flaunch");
  }

  const cookieStore = await cookies();
  const cookiePreference = parseOptionalLaunchPreference(
    cookieStore.get(PWA_LAUNCH_PREFERENCE_COOKIE)?.value
  );

  if (cookiePreference === "quick_capture") {
    redirect("/quick-capture");
  }

  return <LaunchResolver cookiePreference={cookiePreference} />;
}
