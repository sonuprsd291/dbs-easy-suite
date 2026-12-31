import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { waNumber } from "@/lib/broadcast";
import { bad, cleanWaAudience, notFound, reachOf, requireWa } from "@/lib/wa-marketing";
import { waEnrollments, waSequences } from "@/lib/wa-sequences";
import { loadPeople, phoneKey, segments } from "@/lib/marketing/segments";

/** Start people by hand: { numbers } (typed) or { segmentId }. { stop: id } takes one off, { retry: true } tries refused messages again. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = requireWa(req);
  if ("error" in g) return g.error;
  const s = waSequences.get((await params).id);
  if (!s) return notFound();
  const b = (await req.json().catch(() => ({}))) as { numbers?: string; segmentId?: string; stop?: string; retry?: boolean };
  if (b.stop) {
    if (waEnrollments.get(b.stop)?.sequenceId !== s.id) return notFound();
    waEnrollments.stop(b.stop, "stopped by hand");
    return NextResponse.json({ ok: true });
  }
  if (!s.active) return bad("Switch it on first");
  if (b.retry) return NextResponse.json({ started: waEnrollments.retry(s.id), skipped: 0 });
  let who: { phone: string; name?: string | null; company?: string | null; contactId?: string | null; leadId?: string | null }[], left = 0;
  if (b.segmentId) {
    if (!segments.get(b.segmentId)) return notFound();
    const r = reachOf({ ...cleanWaAudience({ segmentIds: [b.segmentId], optedInOnly: s.optedInOnly }) }, false);
    who = r.recipients; left = r.skipped.optedOut + r.skipped.notOptedIn + r.skipped.noPhone;
  } else {
    const raw = String(b.numbers ?? "").split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);
    if (!raw.length) return bad("Type at least one WhatsApp number");
    if (raw.length > 1000) return bad("That's over 1,000 numbers. Make a segment instead");
    const wrong = raw.find((x) => !waNumber(x));
    if (wrong) return bad(`${wrong.slice(0, 30)} isn't a WhatsApp number`);
    const known = new Map(loadPeople("whatsapp").map((p) => [phoneKey(p.address), p]));
    who = raw.map((x) => { const p = known.get(phoneKey(x)); return { phone: x, name: p?.name, company: p?.company, contactId: p?.contactId, leadId: p?.leadId }; });
  }
  let started = 0;
  for (const p of who) if (waEnrollments.start(s, p, true)) started++;
  audit(g.user.id, "whatsapp.sequence.people", `${s.name}: ${started}`);
  return NextResponse.json({ started, skipped: who.length - started + left });
}
