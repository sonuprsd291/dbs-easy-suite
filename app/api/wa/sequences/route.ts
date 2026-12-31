import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { getWAConfig } from "@/lib/config";
import { enabledModules } from "@/lib/licence";
import { bad, cleanTemplate, requireWa, statsOf, waResults } from "@/lib/wa-marketing";
import { cleanWaSequence, waSequences } from "@/lib/wa-sequences";
import { segmentOptions } from "@/lib/marketing/options";
import { handoffChoices } from "@/lib/marketing/journeys";
import { visibleResults } from "@/lib/marketing/visible";

/** Every automated series with its numbers, and what one can start from */
export async function GET(req: NextRequest) {
  const g = requireWa(req);
  if ("error" in g) return g.error;
  const c = getWAConfig(), mods = enabledModules() as string[], o = segmentOptions(), results = waResults();
  return NextResponse.json({
    sequences: waSequences.all().map((s) => ({ ...s, people: waSequences.people(s.id), stats: statsOf({ id: s.id, total: 0 }), results: visibleResults(g.user, results.get(s.id)) })),
    connected: !!(c.phoneNumberId && c.accessToken), crm: mods.includes("crm"), billing: mods.includes("invoice"), handoffTo: handoffChoices("whatsapp", g.user), stages: o.stages, labels: o.labels.map((l) => l.id),
  });
}
/** Always starts switched off */
export async function POST(req: NextRequest) {
  const g = requireWa(req);
  if ("error" in g) return g.error;
  const v = cleanWaSequence({ ...((await req.json().catch(() => ({}))) as object), active: false, handoff: null }, null, cleanTemplate);
  if ("error" in v) return bad(v.error);
  const s = waSequences.create(v.value, g.user.id);
  audit(g.user.id, "whatsapp.sequence.create", s.name);
  return NextResponse.json({ sequence: s }, { status: 201 });
}
