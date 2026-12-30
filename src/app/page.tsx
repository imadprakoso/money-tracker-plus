import type { Metadata } from "next";
import React from "react";
import { getSessionUser } from "@/lib/auth";
import { lookupUserAccountControl } from "@/lib/admin/auth";
import { AuthenticatedShell } from "@/components/AppShell";
import DashboardPageClient from "@/components/dashboard/DashboardPageClient";
import { LandingPage } from "@/components/landing/LandingPage";
import { DEFAULT_SITE_TITLE_ID } from "@/lib/brand-metadata";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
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

  if (user) {
    return {
      title: "Ringkasan",
    };
  }

  return {
    title: {
      absolute: DEFAULT_SITE_TITLE_ID,
    },
    alternates: {
      canonical: "/",
    },
  };
}

export default async function RootPage() {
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

  if (user) {
    return (
      <AuthenticatedShell>
        <DashboardPageClient />
      </AuthenticatedShell>
    );
  }

  return <LandingPage />;
}
