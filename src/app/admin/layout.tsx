import React from "react";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { getUserAccountControl } from "@/lib/admin/auth";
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

  const control = await getUserAccountControl(user.id);
  if (control.status === "suspended" || control.role !== "admin") {
    return <AdminAccessDenied />;
  }

  return <AdminShell>{children}</AdminShell>;
}
