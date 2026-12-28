import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/login",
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
    sitemap: "https://duitplus.my.id/sitemap.xml",
  };
}
