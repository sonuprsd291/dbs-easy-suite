import type { NextConfig } from "next";
import { readFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync("./package.json", "utf8")) as { version: string };

const nextConfig: NextConfig = {
  env: { APP_VERSION: version },
  output: "standalone",
  // Dev only: let tunnels (for testing webhooks / WordPress against a local CRM) load the app
  allowedDevOrigins: ["*.trycloudflare.com", "*.ngrok-free.app", "*.ngrok.app", "*.loca.lt"],
  experimental: {
    agentFeedback: true,
    // Lead files allow 15 MB; without this Next cuts every request body off at 10 MB and larger uploads fail
    proxyClientMaxBodySize: "20mb",
  },
  async headers() {
    const common = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
    ];
    return [
      { source: "/:path*", headers: common },
      // Clickjacking protection everywhere except the lead form, which customers embed in their sites
      { source: "/((?!form(?:/|$)).*)", headers: [{ key: "X-Frame-Options", value: "DENY" }] },
    ];
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
