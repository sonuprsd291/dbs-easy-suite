/**
 * The address customers and teammates open (invoice links, repair status pages, emails).
 * APP_URL wins when it's set. Without it, the suite remembers the address people actually use
 * (learned from signed-in browser requests), so links never point at the server's internal 0.0.0.0:3000.
 */
import type { NextRequest } from "next/server";
import db from "@/lib/db";

const env = () => (process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/+$/, "");
let known: string | null | undefined;

/** The public address, or "" when nobody has opened the suite through its real address yet. */
export function appUrl(): string {
  const e = env();
  if (e) return e;
  if (known === undefined) { try { known = db.settings.get("app.url") || null; } catch { known = null; } }
  return known ?? "";
}

/** The address this request came in on, when it's a real public one (not localhost, 0.0.0.0 or a private IP). */
export function requestOrigin(req: NextRequest): string | null {
  const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "").split(",")[0].trim().toLowerCase();
  const name = host.replace(/:\d+$/, "");
  if (!name || !name.includes(".") || /^[\d.]+$/.test(name) || name.startsWith("[") || name.endsWith(".local") || name.endsWith(".localhost")) return null;
  if (!/^[a-z0-9.-]+(:\d+)?$/.test(host)) return null;
  const proto = (req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol.replace(":", "")).split(",")[0].trim();
  return `${proto === "http" ? "http" : "https"}://${host}`;
}

/** Remember the real address from a signed-in browser request (only ones the browser marks as same-origin). */
export function rememberAppUrl(req: NextRequest) {
  if (env() || req.headers.get("sec-fetch-site") !== "same-origin") return;
  const o = requestOrigin(req);
  if (!o || o === appUrl()) return;
  try { db.settings.set("app.url", o); known = o; } catch { /* links fall back to the request's address */ }
}

/** The base for links made while answering a request. */
export const baseFor = (req: NextRequest) => appUrl() || requestOrigin(req) || req.nextUrl.origin.replace(/\/+$/, "");
