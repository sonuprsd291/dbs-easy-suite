import { NextRequest, NextResponse } from "next/server";
import { mailboxes, sequences } from "@/lib/email-db";
import { bad, cleanSequence, requireEmail } from "@/lib/email-api";
import { handoffChoices, handoffError } from "@/lib/marketing/journeys";
import { emailResults, visibleResults } from "@/lib/email-results";

export async function GET(req: NextRequest) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const boxes = Object.fromEntries(mailboxes.all().map((m) => [m.id, m.address]));
  const results = emailResults();
  return NextResponse.json({ handoffTo: handoffChoices("email", g.user), sequences: sequences.all().map((s) => ({ ...s, from: s.mailboxId ? boxes[s.mailboxId] ?? null : null, people: sequences.stats(s.id), stats: sequences.mailStats(s.id), results: visibleResults(g.user, results.get(`sequence:${s.id}`)) })) });
}
export async function POST(req: NextRequest) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const c = cleanSequence((await req.json().catch(() => ({}))) as Record<string, unknown>);
  if ("error" in c) return bad(c.error);
  if (c.value.active && !c.value.mailboxId && !mailboxes.all().length) return bad("Connect a mailbox first");
  const no = handoffError("email", g.user, null, c.value.handoff);
  if (no) return bad(no);
  return NextResponse.json({ sequence: sequences.save(c.value) }, { status: 201 });
}
