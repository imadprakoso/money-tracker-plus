import React from "react";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { lookupUserAccountControl } from "@/lib/admin/auth";
import { AdminShell } from "@/components/admin/AdminShell";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";

export const dynamic = "force-dynamic";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getSessionUser();
  if (!user) {
    redirect("/login?next=/admin");
  }

  const lookup = await lookupUserAccountControl(user.id);
  if (
    lookup.serviceUnavailable ||
    lookup.dbError ||
    lookup.control.status === "suspended" ||
    lookup.control.role !== "admin"
  ) {
    return <AdminAccessDenied />;
  }

  return <AdminShell>{children}</AdminShell>;
}
