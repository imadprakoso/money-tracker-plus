import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Impor CSV",
};

export default function ImportLayout({ children }: { children: ReactNode }) {
  return children;
}
