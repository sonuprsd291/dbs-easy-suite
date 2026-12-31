import { NextRequest, NextResponse } from "next/server";
import { audienceOf, requireEmail } from "@/lib/email-api";

/** How many people a choice of lists and segments reaches now, each address once */
export async function POST(req: NextRequest) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const b = (await req.json().catch(() => ({}))) as { listIds?: unknown; segmentIds?: unknown };
  const ids = (v: unknown) => (Array.isArray(v) ? v.map(String).slice(0, 200) : []);
  const people = audienceOf({ listIds: ids(b.listIds), segmentIds: ids(b.segmentIds) });
  const blocked = people.filter((p) => p.blocked).length;
  return NextResponse.json({ count: people.length - blocked, blocked });
}
