import { NextRequest, NextResponse } from "next/server";
import { waNumber } from "@/lib/broadcast";
import { optedOutSet } from "@/lib/wa-consent";
import { bad, requireWa } from "@/lib/wa-marketing";
import { segmentFields } from "@/lib/marketing/options";
import { cleanRules, resolveSegment } from "@/lib/marketing/segments";

/** Who these filters match right now, before saving: the count and the first few */
export async function POST(req: NextRequest) {
  const g = requireWa(req);
  if ("error" in g) return g.error;
  const b = (await req.json().catch(() => ({}))) as { rules?: unknown };
  const r = cleanRules(b.rules, segmentFields(g.user));
  if ("error" in r) return bad(r.error);
  const people = resolveSegment(r.value, "whatsapp"), out = optedOutSet();
  return NextResponse.json({ count: people.length, blocked: people.filter((p) => out.has(waNumber(p.address) ?? "")).length, sample: people.slice(0, 20).map((p) => ({ phone: p.address, name: p.name, company: p.company })) });
}
