import type { Metadata } from "next";
import React from "react";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { LaunchResolver } from "@/components/pwa/LaunchResolver";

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
  } catch {
    user = null;
  }

  if (!user) {
    redirect("/login?next=%2Flaunch");
  }

  return <LaunchResolver />;
}
