/** What each email campaign and sequence led to: leads, won deals and payments, credited as in lib/marketing/attribution.ts. */
import type { PublicUser } from "@/lib/db";
import { userHasApp } from "@/lib/apps";
import { enabledModules } from "@/lib/licence";
import { edb } from "@/lib/email-db";
import { acted, credit, noResults, opened, type Results, type Touch } from "@/lib/marketing/attribution";
import { loadOutcomes, personKeys } from "@/lib/marketing/outcomes";
import { toMs } from "@/lib/marketing/segments";

let cache: { at: number; map: Map<string, Results> } | null = null;

/** By "campaign:<id>" and "sequence:<id>". Worked out at most once a minute. */
export function emailResults(fresh = false): Map<string, Results> {
  if (!fresh && cache && Date.now() - cache.at < 60_000) return cache.map;
  const rows = edb().prepare(`SELECT r.campaignId, e.sequenceId, r.email, COALESCE(r.contactId, e.contactId) AS contactId, r.openedAt, r.clickedAt, r.repliedAt
    FROM EmailRecipient r LEFT JOIN EmailEnrollment e ON e.id = r.enrollmentId WHERE r.openedAt IS NOT NULL`).all() as
    { campaignId: string | null; sequenceId: string | null; email: string; contactId: string | null; openedAt: string; clickedAt: string | null; repliedAt: string | null }[];
  const touches: Touch[] = [];
  let since = Infinity;
  for (const r of rows) {
    const source = r.campaignId ? `campaign:${r.campaignId}` : r.sequenceId ? `sequence:${r.sequenceId}` : null;
    if (!source) continue;
    const keys = personKeys(r);
    for (const [at, make] of [[r.openedAt, opened], [r.clickedAt, acted], [r.repliedAt, acted]] as const) {
      const t = toMs(at);
      if (t != null) { touches.push(make(source, keys, t)); since = Math.min(since, t); }
    }
  }
  const map = touches.length ? credit(touches, loadOutcomes(since)) : new Map<string, Results>();
  cache = { at: Date.now(), map };
  return map;
}

/** Lead results only for people who may open the CRM, money only for people who may open Billing. Null = not shown. */
export function visibleResults(u: PublicUser, r: Results = noResults()) {
  const mods = enabledModules() as string[], can = (app: string) => mods.includes(app) && userHasApp(u, app);
  const crm = can("crm"), billing = can("invoice");
  return { leads: crm ? r.leads : null, won: crm ? r.won : null, wonValue: crm ? r.wonValue : null, sales: billing ? r.sales : null, revenue: billing ? r.revenue : null };
}
