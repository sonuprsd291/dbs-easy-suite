/** The CRM's Ads tab: who may open it, and the CRM's leads for a range. */
import { NextRequest, NextResponse } from "next/server";
import type { PublicUser } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { enabledModules } from "@/lib/licence";
import { leadFeed } from "@/lib/marketing-feed";
import type { HubError } from "@/lib/paid-hub";
import type { Lead, Range } from "@/lib/paid-rules";

/** Ad spend is for admins only. */
export function requirePaid(req: NextRequest): { user: PublicUser } | { error: NextResponse } {
  const auth = requireUser(req);
  if ("error" in auth) return auth;
  if (!enabledModules().includes("crm")) return { error: bad("The CRM is switched off", 404) };
  if (auth.user.role !== "admin") return { error: bad("Only an admin can see ad spend", 403) };
  return { user: auth.user };
}
export const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
export const hubFailed = (e: HubError) => bad(e.message, e.status);

/** Every CRM lead that may fall inside the ranges (no personal details). */
export function crmLeads(...ranges: Range[]): Lead[] {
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
