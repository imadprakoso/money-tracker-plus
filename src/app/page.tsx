import React from "react";
import { getSessionUser } from "@/lib/auth";
import { AuthenticatedShell } from "@/components/AppShell";
import DashboardPageClient from "@/components/dashboard/DashboardPageClient";
import { LandingPage } from "@/components/landing/LandingPage";

export const dynamic = "force-dynamic";

export default async function RootPage() {
  let user = null;
  try {
    user = await getSessionUser();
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
