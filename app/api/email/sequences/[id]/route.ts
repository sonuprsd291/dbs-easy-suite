import { NextRequest, NextResponse } from "next/server";
import { enrollments, sequences } from "@/lib/email-db";
import { bad, cleanSequence, notFound, requireEmail } from "@/lib/email-api";
import { handoffError } from "@/lib/marketing/journeys";
import { emailResults, visibleResults } from "@/lib/email-results";

type Ctx = { params: Promise<{ id: string }> };
export async function GET(req: NextRequest, { params }: Ctx) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const s = sequences.get((await params).id);
  if (!s) return notFound();
  return NextResponse.json({ sequence: s, people: enrollments.of(s.id, 300), stats: sequences.mailStats(s.id), results: visibleResults(g.user, emailResults().get(`sequence:${s.id}`)) });
}
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const s = sequences.get((await params).id);
  if (!s) return notFound();
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const c = cleanSequence({ ...s, ...b });
  if ("error" in c) return bad(c.error);
  const no = handoffError("email", g.user, s.handoff, c.value.handoff);
  if (no) return bad(no);
  return NextResponse.json({ sequence: sequences.save({ ...c.value, id: s.id }) });
}
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  sequences.remove((await params).id);
  return NextResponse.json({ ok: true });
}
