import { NextRequest, NextResponse } from "next/server";
import { emailSettings, recipients } from "@/lib/email-db";
import { audienceOf, requireEmail } from "@/lib/email-api";

/** How many people a choice of lists and segments reaches now, each address once */
export async function POST(req: NextRequest) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const b = (await req.json().catch(() => ({}))) as { listIds?: unknown; segmentIds?: unknown; resendOf?: unknown };
  const ids = (v: unknown) => (Array.isArray(v) ? v.map(String).slice(0, 200) : []);
  const people = audienceOf({ listIds: ids(b.listIds), segmentIds: ids(b.segmentIds), resendOf: typeof b.resendOf === "string" ? b.resendOf : null });
  const blocked = people.filter((p) => p.blocked).length;
  // Already had their campaign emails for the week: they'd be left out if it went now
  const { maxPerWeek: max } = emailSettings(), week = max ? recipients.weekly() : null;
  const limited = week ? people.filter((p) => !p.blocked && (week.get(p.email) ?? 0) >= max).length : 0;
  return NextResponse.json({ count: people.length - blocked, blocked, limited });
}
