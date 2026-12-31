import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { bad, broadcasts, canOpenChats, cleanTemplate, cleanWaAudience, notFound, recipientsOf, requireWa, statsOf, waResults } from "@/lib/wa-marketing";
import { quietNow, waSettings } from "@/lib/wa-marketing-rules";
import { visibleResults } from "@/lib/marketing/visible";
import { broadcastReport } from "@/lib/wa-broadcast-report";

type Ctx = { params: Promise<{ id: string }> };
export async function GET(req: NextRequest, { params }: Ctx) {
  const g = requireWa(req);
  if ("error" in g) return g.error;
  const b = broadcasts.get((await params).id);
  if (!b) return notFound();
  const show = req.nextUrl.searchParams.get("show") ?? "all";
  // The whole list for a download; the page itself shows the first 300
  if (req.nextUrl.searchParams.get("download")) {
    const everyone = recipientsOf(b.id, show, -1);
    audit(g.user.id, "whatsapp.broadcast.export", `${b.name}: ${everyone.length} people`);
    return NextResponse.json({ recipients: everyone });
  }
  const s = waSettings(), follow = b.audience.follow ? broadcasts.get(b.audience.follow.id)?.name ?? "a deleted broadcast" : null;
  return NextResponse.json({
    broadcast: b, stats: statsOf(b), results: visibleResults(g.user, waResults().get(b.id)), recipients: recipientsOf(b.id, show),
    report: b.status === "draft" || b.status === "scheduled" ? null : broadcastReport(b.id),
    followName: follow, chats: canOpenChats(g.user), quietUntil: b.app && quietNow(s) ? s.quietTo : null,
  });
}
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const g = requireWa(req);
  if ("error" in g) return g.error;
  const b = broadcasts.get((await params).id);
  if (!b) return notFound();
  if (b.status !== "draft" && b.status !== "scheduled") return bad("It has already gone, so it can't be changed", 409);
  const v = (await req.json().catch(() => ({}))) as { name?: string; template?: unknown; audience?: unknown };
  const t = v.template === undefined ? { value: b.template } : cleanTemplate(v.template);
  if ("error" in t) return bad(t.error);
  const name = v.name === undefined ? b.name : String(v.name).trim().slice(0, 80);
  if (!name) return bad("Give the broadcast a name");
  return NextResponse.json({ broadcast: broadcasts.update(b.id, { name, template: t.value, audience: v.audience === undefined ? b.audience : cleanWaAudience(v.audience) }) });
}
export async function DELETE(req: NextRequest, { params }: Ctx) {
  const g = requireWa(req);
  if ("error" in g) return g.error;
  const b = broadcasts.get((await params).id);
  if (!b) return notFound();
  if (b.status === "sending") return bad("Stop it first", 409);
  broadcasts.remove(b.id);
  audit(g.user.id, "whatsapp.broadcast.delete", b.name);
  return NextResponse.json({ ok: true });
}
