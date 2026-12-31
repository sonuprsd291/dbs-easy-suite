import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { getWAConfig } from "@/lib/config";
import { bad, canOpenChats, cleanTemplate, notFound, requireWa, statsOf, waResults } from "@/lib/wa-marketing";
import { cleanWaSequence, waEnrollments, waSequences } from "@/lib/wa-sequences";
import { handoffError } from "@/lib/marketing/journeys";
import { visibleResults } from "@/lib/marketing/visible";

type Ctx = { params: Promise<{ id: string }> };
export async function GET(req: NextRequest, { params }: Ctx) {
  const g = requireWa(req);
  if ("error" in g) return g.error;
  const s = waSequences.get((await params).id);
  if (!s) return notFound();
  return NextResponse.json({ sequence: s, counts: waSequences.people(s.id), people: waEnrollments.of(s.id), steps: waSequences.steps(s.id), stats: statsOf({ id: s.id, total: 0 }), results: visibleResults(g.user, waResults().get(s.id)), chats: canOpenChats(g.user) });
}
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const g = requireWa(req);
  if ("error" in g) return g.error;
  const s = waSequences.get((await params).id);
  if (!s) return notFound();
  const v = cleanWaSequence({ ...s, ...((await req.json().catch(() => ({}))) as object) }, s.id, cleanTemplate);
  if ("error" in v) return bad(v.error);
  const no = handoffError("whatsapp", g.user, s.handoff, v.value.handoff);
  if (no) return bad(no);
  const c = getWAConfig();
  if (v.value.active && !s.active && !(c.phoneNumberId && c.accessToken)) return bad("WhatsApp isn't connected yet. An admin can add it in Settings → WhatsApp.");
  const saved = waSequences.update(s, v.value);
  if (s.active !== saved.active) audit(g.user.id, `whatsapp.sequence.${saved.active ? "on" : "off"}`, saved.name);
  return NextResponse.json({ sequence: saved });
}
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const g = requireWa(req);
  if ("error" in g) return g.error;
  const s = waSequences.get((await params).id);
  if (!s) return notFound();
  waSequences.remove(s.id);
  audit(g.user.id, "whatsapp.sequence.delete", s.name);
  return NextResponse.json({ ok: true });
}
