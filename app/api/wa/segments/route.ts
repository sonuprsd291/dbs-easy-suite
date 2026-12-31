import { NextRequest, NextResponse } from "next/server";
import { bad, requireWa } from "@/lib/wa-marketing";
import { segmentFields, segmentOptions } from "@/lib/marketing/options";
import { cleanRules, loadPeople, resolveSegment, segments } from "@/lib/marketing/segments";

/** Saved segments with how many people are in each now, and what a filter can be built from */
export async function GET(req: NextRequest) {
  const g = requireWa(req);
  if ("error" in g) return g.error;
  const all = segments.all(), people = all.length ? loadPeople("whatsapp") : [];
  return NextResponse.json({ segments: all.map((s) => ({ ...s, people: resolveSegment(s.rules, "whatsapp", people).length })), fields: segmentFields(g.user).map((f) => f.id), options: segmentOptions() });
}
export async function POST(req: NextRequest) {
  const g = requireWa(req);
  if ("error" in g) return g.error;
  const b = (await req.json().catch(() => ({}))) as { name?: string; rules?: unknown };
  const name = String(b.name ?? "").trim().slice(0, 100);
  if (!name) return bad("Give the segment a name");
  const r = cleanRules(b.rules, segmentFields(g.user));
  if ("error" in r) return bad(r.error);
  return NextResponse.json({ segment: segments.save({ name, rules: r.value }) }, { status: 201 });
}
