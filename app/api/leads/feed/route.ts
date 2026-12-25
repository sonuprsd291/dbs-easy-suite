import { NextRequest, NextResponse, connection } from "next/server";
import { createHash } from "node:crypto";
import db, { query, settings } from "@/lib/db";
import { toCsv } from "@/lib/csv";
import { clientIp, isRateLimited, recordFailure } from "@/lib/auth";
import { acceptsIncoming } from "@/lib/licence";

/**
 * Live CSV of all leads for Google Sheets (=IMPORTDATA("…")) or Looker Studio, behind a secret link an admin creates
 * (Dashboard → Live data). The link holds a random token; only its hash is stored. Revoking it stops it at once.
 */
export async function GET(req: NextRequest) {
  await connection();
  if (!acceptsIncoming("crm")) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const ip = clientIp(req), k = `feed|${ip}`;
  if (isRateLimited(k, 10)) return NextResponse.json({ error: "Try again later" }, { status: 429 });
  const token = req.nextUrl.searchParams.get("token") ?? "";
  const want = settings.get("leads.feedHash");
  if (!want || !/^[A-Za-z0-9_-]{32,64}$/.test(token) || createHash("sha256").update(token).digest("hex") !== want) {
    recordFailure(k);
    return NextResponse.json({ error: "This link isn't valid" }, { status: 401 });
  }
  const stages = db.stage.findManyWithLeads();
  const stageOf = new Map(stages.map((s) => [s.id, s as unknown as { name: string; type?: string }]));
  const people = new Map(db.user.findAll().map((u) => [u.id, u.name]));
  const msg = new Map(query<{ leadId: string; inn: number; out: number }>("SELECT c.leadId AS leadId, SUM(m.direction='inbound') AS inn, SUM(m.direction='outbound') AS out FROM Message m JOIN Conversation c ON c.id = m.conversationId WHERE c.leadId IS NOT NULL GROUP BY c.leadId").map((r) => [r.leadId, r]));
  let ai = new Map<string, { score: number; temperature: string }>();
  try { ai = new Map(query<{ leadId: string; score: number; temperature: string }>("SELECT leadId, score, temperature FROM LeadInsight").map((r) => [r.leadId, r])); } catch { /* none yet */ }
  const rows: unknown[][] = [["Created", "Name", "Company", "Phone", "Email", "City", "Value", "Stage", "Outcome", "Owner", "Source", "UTM source", "UTM medium", "UTM campaign", "UTM content", "UTM term", "First reply (minutes)", "Messages from customer", "Messages from us", "Next follow-up", "Lost reason", "AI score", "AI temperature", "Link"]];
  const origin = req.nextUrl.origin;
  for (const l of stages.flatMap((s) => s.leads).sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    const x = l as unknown as Record<string, string | null>, s = stageOf.get(l.stageId), m = msg.get(l.id), a = ai.get(l.id);
    rows.push([l.createdAt.slice(0, 19).replace("T", " "), l.name, l.company, l.phone, l.email, x.city, l.value, s?.name ?? "", s?.type === "won" ? "Won" : s?.type === "lost" ? "Lost" : "Open",
      l.assignedTo ? people.get(l.assignedTo) ?? "" : "", l.source, l.utmSource, l.utmMedium, l.utmCampaign, l.utmContent, l.utmTerm,
      x.firstResponseAt ? Math.max(0, Math.round((Date.parse(x.firstResponseAt) - Date.parse(l.createdAt)) / 60000)) : "", Number(m?.inn ?? 0), Number(m?.out ?? 0),
      x.nextFollowUpAt ?? "", x.lostReason ?? "", a?.score ?? "", a?.temperature ?? "", `${origin}/crm/leads/${l.id}`]);
  }
  return new NextResponse(toCsv(rows), { headers: { "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
