import type { MetadataRoute } from "next";
import { CANONICAL_SITE_ORIGIN } from "@/lib/brand-metadata";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/login",
          "/launch",
          "/accounts",
          "/add",
          "/import",
          "/reports",
          "/settings",
          "/transactions",
          "/api/",
          "/auth/",
        ],
      },
    ],
    sitemap: `${CANONICAL_SITE_ORIGIN}/sitemap.xml`,
  };
}
