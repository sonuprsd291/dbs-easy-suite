import { NextRequest, NextResponse } from "next/server";
import db, { query } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canSeeLead } from "@/lib/access";
import { audit } from "@/lib/audit";

/**
 * GET ?from=YYYY-MM-DD&to=YYYY-MM-DD&page=1&limit=100 → leads created in the period that the person may see, with ad tracking,
 * how they were handled (first reply, messages each way, last contact) and the saved AI score. For analysis (MCP, exports).
 */
export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if ("error" in auth) return auth.error;
  const q = req.nextUrl.searchParams;
  const from = /^\d{4}-\d{2}-\d{2}$/.test(q.get("from") ?? "") ? `${q.get("from")}T00:00:00` : new Date(Date.now() - 90 * 86400000).toISOString();
  const to = /^\d{4}-\d{2}-\d{2}$/.test(q.get("to") ?? "") ? `${q.get("to")}T23:59:59.999` : new Date(Date.now() + 86400000).toISOString();
  const limit = Math.min(500, Math.max(1, Number(q.get("limit")) || 100));
  const page = Math.max(1, Number(q.get("page")) || 1);
  const stages = db.stage.findManyWithLeads();
  const stageOf = new Map(stages.map((s) => [s.id, s as unknown as { name: string; type?: string }]));
  const names = new Map(db.user.findAll().map((u) => [u.id, u.name]));
  const all = stages.flatMap((s) => s.leads).filter((l) => l.createdAt >= from && l.createdAt <= to && canSeeLead(auth.user, l))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const slice = all.slice((page - 1) * limit, page * limit);
  const ids = slice.map((l) => l.id);
  const counts = new Map<string, { inn: number; out: number; last: string | null }>();
  const scores = new Map<string, { score: number; temperature: string }>();
  if (ids.length) {
    const ph = ids.map(() => "?").join(",");
    for (const r of query<{ leadId: string; inn: number; out: number; last: string | null }>(
      `SELECT c.leadId AS leadId, SUM(m.direction='inbound') AS inn, SUM(m.direction='outbound') AS out, MAX(m.createdAt) AS last FROM Message m JOIN Conversation c ON c.id = m.conversationId WHERE c.leadId IN (${ph}) GROUP BY c.leadId`, ...ids)) counts.set(r.leadId, r);
    try { for (const r of query<{ leadId: string; score: number; temperature: string }>(`SELECT leadId, score, temperature FROM LeadInsight WHERE leadId IN (${ph})`, ...ids)) scores.set(r.leadId, r); } catch { /* not analysed yet */ }
  }
  const leads = slice.map((l) => {
    const x = l as unknown as Record<string, string | null>, c = counts.get(l.id), s = stageOf.get(l.stageId);
    return {
      id: l.id, name: l.name, company: l.company, phone: l.phone, email: l.email, city: x.city ?? null, value: l.value,
      stage: s?.name ?? "", outcome: s?.type === "won" ? "won" : s?.type === "lost" ? "lost" : "open", lostReason: x.lostReason,
      owner: l.assignedTo ? names.get(l.assignedTo) ?? null : null, source: l.source, tags: x.tags,
      utm: { source: l.utmSource, medium: l.utmMedium, campaign: l.utmCampaign, content: l.utmContent, term: l.utmTerm, gclid: x.gclid, fbclid: x.fbclid },
      createdAt: l.createdAt, firstReplyMinutes: x.firstResponseAt ? Math.max(0, Math.round((Date.parse(x.firstResponseAt) - Date.parse(l.createdAt)) / 60000)) : null,
      messagesFromCustomer: Number(c?.inn ?? 0), messagesFromUs: Number(c?.out ?? 0), lastMessageAt: c?.last ?? null,
      nextFollowUpAt: x.nextFollowUpAt, aiScore: scores.get(l.id)?.score ?? null, aiTemperature: scores.get(l.id)?.temperature ?? null,
    };
  });
  audit(auth.user.id, "leads.analysis", `${leads.length} of ${all.length} leads`);
  return NextResponse.json({ total: all.length, page, pages: Math.ceil(all.length / limit), leads });
}
