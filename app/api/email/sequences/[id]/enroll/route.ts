import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { enrollments, isEmail, lists, sequences } from "@/lib/email-db";
import { bad, notFound, requireEmail } from "@/lib/email-api";

/** Start people on it by hand: { emails: "a@x.com, b@y.com" } or { listId }. Or stop one: { stop: "<enrollment id>" } */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const s = sequences.get((await params).id);
  if (!s) return notFound();
  const b = (await req.json().catch(() => ({}))) as { emails?: string; listId?: string; stop?: string };
  if (b.stop) { const e = enrollments.get(b.stop); if (!e || e.sequenceId !== s.id) return notFound(); enrollments.stop(e.id, "stopped by hand"); return NextResponse.json({ ok: true }); }
  let people: { email: string; name: string | null; contactId: string | null }[] = [];
  if (b.listId) { if (!lists.get(b.listId)) return notFound(); people = lists.members(b.listId, "", 100_000).filter((m) => !m.suppressed).map((m) => ({ email: m.email, name: m.name, contactId: m.contactId })); }
  else {
    const raw = String(b.emails ?? "").split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
    if (!raw.length || raw.some((x) => !isEmail(x))) return bad("Enter valid email addresses, separated by commas");
    people = raw.map((email) => { const c = db.contact.findMatch(null, email); return { email, name: c?.name ?? null, contactId: c?.id ?? null }; });
  }
  let n = 0;
  for (const p of people) if (enrollments.enroll(s, p)) n++;
  return NextResponse.json({ started: n, already: people.length - n });
}
