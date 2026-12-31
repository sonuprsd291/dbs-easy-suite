import type { NextConfig } from "next";
import { readFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync("./package.json", "utf8")) as { version: string };

const nextConfig: NextConfig = {
  poweredByHeader: false, // don't advertise the framework in every response
  env: { APP_VERSION: version },
  output: "standalone",
  // The WordPress plugin package the CRM hands to connected sites (read from disk at runtime)
  outputFileTracingIncludes: { "/api/leads/inbound/plugin": ["./integrations/wordpress/dbs-easy-form/**/*"] },
  // Dev only: let tunnels (for testing webhooks / WordPress against a local CRM) load the app
  allowedDevOrigins: ["*.trycloudflare.com", "*.ngrok-free.app", "*.ngrok.app", "*.loca.lt"],
  experimental: {
    agentFeedback: true,
    // Lead files allow 15 MB; without this Next cuts every request body off at 10 MB and larger uploads fail
    proxyClientMaxBodySize: "105mb",
  },
  // Old addresses (before apps got their own folders) keep working: bookmarks, push notifications, shared links
  async redirects() {
    const crm = ["pipeline", "today", "dashboard", "tasks", "inbox", "automations"].map((p) => ({ source: `/${p}`, destination: `/crm/${p}`, permanent: false }));
    return [
      ...crm,
      { source: "/leads/:id", destination: "/crm/leads/:id", permanent: false },
      { source: "/billing", destination: "/invoicing", permanent: false },
      { source: "/users", destination: "/settings/team", permanent: false },
      { source: "/invoices", destination: "/invoicing/invoices", permanent: false },
      { source: "/invoices/:path*", destination: "/invoicing/invoices/:path*", permanent: false },
    ];
  },
  async headers() {
    const common = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=(self), payment=()" },
    ];
    return [
      { source: "/:path*", headers: common },
      { source: "/i/:path*", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
      { source: "/api/pub-invoice/:path*", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
      // Clickjacking protection everywhere except the lead form and booking pages, which customers embed in their
      // sites. A customer's own booking (/b/x/…), with its cancel button, stays protected.
      // SAMEORIGIN: only the app itself may frame its pages (e.g. the invoice PDF preview popup)
      { source: "/((?!form(?:/|$)|b/(?!x/)[^/]+$).*)", headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }] },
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
