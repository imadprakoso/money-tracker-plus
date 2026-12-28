import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Emit metadata (<meta name="description">, canonical, OG tags) in <head> for all clients including Lighthouse & crawlers.
  htmlLimitedBots: /.*/,
};

export default nextConfig;
