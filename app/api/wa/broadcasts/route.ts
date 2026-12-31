import { NextRequest, NextResponse } from "next/server";
import { getWAConfig } from "@/lib/config";
import { bad, broadcasts, cleanTemplate, cleanWaAudience, requireWa, statsOf, userName, waResults } from "@/lib/wa-marketing";
import { consentCounts } from "@/lib/wa-consent";
import { segments } from "@/lib/marketing/segments";
import { visibleResults } from "@/lib/marketing/visible";

/** Every broadcast with its numbers */
export async function GET(req: NextRequest) {
  const g = requireWa(req);
  if ("error" in g) return g.error;
  const names = new Map(segments.all().map((s) => [s.id, s.name])), results = waResults();
  const rows = broadcasts.all().map((b) => ({
    id: b.id, name: b.name, status: b.status, template: b.template.name, createdAt: b.createdAt, scheduledAt: b.scheduledAt, startedAt: b.startedAt ?? (b.app ? null : b.createdAt), finishedAt: b.finishedAt,
    note: b.note, by: userName(b.createdBy), to: !b.app ? "Picked in the CRM" : b.audience.follow ? "People from an earlier broadcast" : b.audience.everyone ? "Everyone" : b.audience.segmentIds.map((s) => names.get(s) ?? "Deleted segment").join(", "),
    stats: statsOf(b), results: visibleResults(g.user, results.get(b.id)),
  }));
  const c = getWAConfig();
  return NextResponse.json({
    broadcasts: rows, connected: !!(c.phoneNumberId && c.accessToken), consent: consentCounts(),
  });
}

/** Start a draft: empty, a copy of another (`copy`), or for people from an earlier one (`audience.follow`) */
export async function POST(req: NextRequest) {
  const g = requireWa(req);
  if ("error" in g) return g.error;
  const b = (await req.json().catch(() => ({}))) as { name?: string; copy?: string; template?: unknown; audience?: unknown };
  const from = b.copy ? broadcasts.get(String(b.copy)) : null;
  if (b.copy && !from) return bad("That broadcast was deleted", 404);
  const t = cleanTemplate(b.template ?? from?.template);
  if ("error" in t) return bad(t.error);
  const audience = cleanWaAudience(b.audience ?? (from?.app ? from.audience : null));
  if (audience.follow && !broadcasts.get(audience.follow.id)) return bad("That broadcast was deleted", 404);
  const name = String(b.name ?? (from ? `${from.name} (copy)` : "")).trim().slice(0, 80) || `Broadcast ${new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}`;
  return NextResponse.json({ broadcast: broadcasts.create({ name, template: t.value, audience, userId: g.user.id }) }, { status: 201 });
}
