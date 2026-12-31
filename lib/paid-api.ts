/** DBS Easy Ads: who may do what, and the CRM's leads for a range. */
import { NextRequest, NextResponse } from "next/server";
import type { PublicUser } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { userHasApp } from "@/lib/apps";
import { enabledModules } from "@/lib/licence";
import { leadFeed } from "@/lib/marketing-feed";
import type { HubError } from "@/lib/paid-hub";
import type { Lead, Range } from "@/lib/paid-rules";

/** Signed in with Ads. Only admins connect the Hub and approve changes: approving spends money. */
export function requirePaid(req: NextRequest, need: "read" | "admin" = "read"): { user: PublicUser } | { error: NextResponse } {
  const auth = requireUser(req);
  if ("error" in auth) return auth;
  if (!enabledModules().includes("paid")) return { error: bad("Ads is switched off", 404) };
  if (!userHasApp(auth.user, "paid")) return { error: bad("You don't have access to Ads", 403) };
  if (need === "admin" && auth.user.role !== "admin") return { error: bad("Only an admin can do that", 403) };
  return { user: auth.user };
}
export const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
export const hubFailed = (e: HubError) => bad(e.message, e.status);

/** Every CRM lead that may fall inside the ranges (no personal details), or null when the CRM app is off. */
export function crmLeads(...ranges: Range[]): Lead[] | null {
  if (!enabledModules().includes("crm")) return null;
  const first = ranges.map((r) => r.start).sort()[0];
  // Times are stored in UTC, so a day in India starts the evening before
  const since = new Date(Date.parse(`${first}T00:00:00Z`) - 864e5).toISOString().slice(0, 10);
  const out: Lead[] = [];
  for (let after: string | null = null; ;) {
    const page = leadFeed(since, after);
    out.push(...page.leads);
    if (!page.next) return out;
    after = page.next;
  }
}
