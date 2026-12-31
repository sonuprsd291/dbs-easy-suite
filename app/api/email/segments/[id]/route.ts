import { NextRequest, NextResponse } from "next/server";
import { campaigns } from "@/lib/email-db";
import { bad, notFound, requireEmail } from "@/lib/email-api";
import { segmentFields } from "@/lib/email-segments";
import { cleanRules, segments } from "@/lib/marketing/segments";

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
  const used = campaigns.all().find((c) => c.status === "scheduled" && c.segmentIds.includes(s.id));
  if (used) return bad(`"${used.name}" is scheduled to go to this segment. Change that campaign first`, 409);
  segments.remove(s.id);
  return NextResponse.json({ ok: true });
}
