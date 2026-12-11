import { NextRequest, NextResponse } from "next/server";
import db, { getDb } from "@/lib/db";
import { enabledModules } from "@/lib/licence";
import { emailSettings, publicMailbox, threads } from "@/lib/email-db";
import { coreToOffer } from "@/lib/email-core";
import { emailUsers, myMailboxes, requireEmail } from "@/lib/email-api";

/** Everything the Email screens need to start: my role and mailboxes, the team, counts, and (managers) pick-lists for automations */
export async function GET(req: NextRequest) {
  const g = requireEmail(req);
  if ("error" in g) return g.error;
  const boxes = myMailboxes(g.user);
  const mods = enabledModules();
  let stages: { id: string; name: string }[] = [], labels: string[] = [];
  if (g.role === "manager") {
    if (mods.includes("crm")) try { stages = getDb().prepare("SELECT id, name FROM Stage ORDER BY position").all() as typeof stages; } catch { /* no CRM */ }
    try { labels = Object.keys(db.contact.list({ id: g.user.id, role: "admin" }, { limit: 1 }).counts).sort(); } catch { /* none */ }
  }
  return NextResponse.json({
    role: g.role, me: { id: g.user.id, name: g.user.name },
    mailboxes: boxes.map(publicMailbox), users: emailUsers(), counts: threads.counts(boxes.map((m) => m.id), g.user.id),
    settings: g.role === "manager" ? emailSettings() : null, core: g.role === "manager" ? coreToOffer() : null, crm: mods.includes("crm"), billing: mods.includes("invoice"), stages, labels,
  });
}
