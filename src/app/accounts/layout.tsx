import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Akun",
};

export default function AccountsLayout({ children }: { children: ReactNode }) {
  return children;
}
