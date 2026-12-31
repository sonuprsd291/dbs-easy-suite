import { NextRequest, NextResponse } from "next/server";
import { bad, notFound, requireEmail } from "@/lib/email-api";
import { segmentFields } from "@/lib/marketing/options";
import { cleanRules, segmentInUse, segments } from "@/lib/marketing/segments";

type Ctx = { params: Promise<{ id: string }> };
export async function GET(req: NextRequest, { params }: Ctx) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const s = segments.get((await params).id);
  return s ? NextResponse.json({ segment: s }) : notFound();
}
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const s = segments.get((await params).id);
  if (!s) return notFound();
  const b = (await req.json().catch(() => ({}))) as { name?: string; rules?: unknown };
  const name = String(b.name ?? s.name).trim().slice(0, 100);
  if (!name) return bad("Give the segment a name");
  const r = b.rules === undefined ? { value: s.rules } : cleanRules(b.rules, segmentFields(g.user));
  if ("error" in r) return bad(r.error);
  return NextResponse.json({ segment: segments.save({ id: s.id, name, rules: r.value }) });
}
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const g = requireEmail(req, "manage");
  if ("error" in g) return g.error;
  const s = segments.get((await params).id);
  if (!s) return notFound();
  const used = segmentInUse(s.id);
  if (used) return bad(`"${used}" is scheduled to go to this segment. Change that first`, 409);
  segments.remove(s.id);
  return NextResponse.json({ ok: true });
}
