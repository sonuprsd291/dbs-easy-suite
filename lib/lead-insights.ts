/**
 * Lead analysis: one lead's full timeline and the facts behind it (reply speed, silence, chat balance), an AI read of
 * the lead (score, intent, objections, next action), and a weekly AI report on what is and isn't converting.
 * AI results are kept in their own table (LeadInsight) so lists can show the score without asking the AI again.
 */
import db, { getDb, query, settings, type Message } from "@/lib/db";
import { canSeeLead, seesAllLeads } from "@/lib/access";
import { aiConfigured, aiJson } from "@/lib/ai-assist";
import { aboutBusiness } from "@/lib/ai-knowledge";
import { leadContext, chatLines, messageWords } from "@/lib/ai-context";
import { buildStats } from "@/lib/stats";

type Who = Parameters<typeof canSeeLead>[0];

let ready = false;
function table() {
  if (ready) return;
  getDb().exec(`CREATE TABLE IF NOT EXISTS LeadInsight (
    leadId TEXT PRIMARY KEY, score INTEGER NOT NULL, temperature TEXT NOT NULL, data TEXT NOT NULL, updatedAt TEXT NOT NULL)`);
  ready = true;
}

// ── Timeline ──────────────────────────────────────────────────────────────

export type TimelineEvent = { at: string; kind: "created" | "note" | "system" | "message_in" | "message_out" | "team_note" | "task" | "task_done" | "first_reply"; by?: string | null; text: string };

export function leadMessages(leadId: string): (Message & { channel?: string })[] {
  return db.conversation.findMany({ leadId }).flatMap((c) => db.message.findByConversation(c.id).map((m) => ({ ...m, channel: (c as unknown as { channel?: string }).channel ?? "whatsapp" })))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Everything that happened to a lead, oldest first. */
export function leadTimeline(leadId: string, limit = 400): TimelineEvent[] {
  const l = db.lead.findById(leadId);
  if (!l) return [];
  const ev: TimelineEvent[] = [{ at: l.createdAt, kind: "created", text: `Lead created (source: ${l.source || "unknown"}${l.utmCampaign ? `, campaign: ${l.utmCampaign}` : ""})` }];
  if (l.firstResponseAt) ev.push({ at: l.firstResponseAt, kind: "first_reply", text: "First reply to the customer" });
  for (const n of db.leadNote.list(leadId)) ev.push({ at: n.createdAt, kind: n.kind === "system" ? "system" : "note", by: n.userName, text: n.body.slice(0, 2000) });
  for (const m of leadMessages(leadId)) {
    const text = messageWords(m);
    if (!text) continue;
    ev.push({ at: m.createdAt, kind: m.direction === "inbound" ? "message_in" : m.direction === "note" ? "team_note" : "message_out", by: m.direction === "inbound" ? "Customer" : m.sentBy === "auto" ? "Auto-reply" : m.sentBy === "broadcast" ? "Broadcast" : m.sentBy === "sequence" ? "Automated message" : m.sentBy ? db.user.findById(m.sentBy)?.name ?? null : null, text: text.slice(0, 2000) });
  }
  for (const t of db.task.list({ leadId, status: "all" })) {
    ev.push({ at: t.createdAt, kind: "task", by: t.assigneeName, text: `Task: ${t.title}${t.dueAt ? ` (due ${t.dueAt.slice(0, 10)})` : ""}` });
    if (t.done && t.completedAt) ev.push({ at: t.completedAt, kind: "task_done", by: t.assigneeName, text: `Done: ${t.title}` });
  }
  return ev.sort((a, b) => a.at.localeCompare(b.at)).slice(-limit);
}

/** Numbers about how the lead has been handled. */
export function leadFacts(leadId: string) {
  const l = db.lead.findById(leadId);
  if (!l) return null;
  const msgs = leadMessages(leadId).filter((m) => m.direction !== "note");
  const inbound = msgs.filter((m) => m.direction === "inbound"), outbound = msgs.filter((m) => m.direction === "outbound");
  const lastIn = inbound.at(-1)?.createdAt ?? null, lastOut = outbound.at(-1)?.createdAt ?? null;
  const notes = db.leadNote.list(leadId).filter((n) => n.kind === "comment");
  const lastTouch = [lastOut, notes[0]?.createdAt].filter(Boolean).sort().at(-1) ?? null;
  const days = (iso: string | null) => (iso ? Math.floor((Date.now() - Date.parse(iso)) / 86400000) : null);
  // Our replies: average minutes from a customer message to our next message
  const gaps: number[] = [];
  for (let i = 0; i < msgs.length; i++) {
    if (msgs[i].direction !== "inbound" || (i > 0 && msgs[i - 1].direction === "inbound")) continue;
    const next = msgs.slice(i + 1).find((m) => m.direction === "outbound");
    if (next) gaps.push((Date.parse(next.createdAt) - Date.parse(msgs[i].createdAt)) / 60000);
  }
  const stage = db.stage.findById(l.stageId);
  return {
    stage: stage?.name ?? "", stageType: (stage as unknown as { type?: string })?.type ?? "open",
    ageDays: days(l.createdAt),
    firstReplyMinutes: l.firstResponseAt ? Math.max(0, Math.round((Date.parse(l.firstResponseAt) - Date.parse(l.createdAt)) / 60000)) : null,
    avgReplyMinutes: gaps.length ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length) : null,
    messagesFromCustomer: inbound.length, messagesFromUs: outbound.length,
    lastCustomerMessageAt: lastIn, lastContactByUsAt: lastTouch,
    daysSinceCustomerWrote: days(lastIn), daysSinceWeContacted: days(lastTouch),
    waitingForOurReply: !!lastIn && (!lastOut || lastOut < lastIn),
    followUpOverdue: !!l.nextFollowUpAt && l.nextFollowUpAt < new Date().toISOString(),
    nextFollowUpAt: l.nextFollowUpAt ?? null,
  };
}

// ── AI read of one lead ───────────────────────────────────────────────────

export type LeadAnalysis = {
  summary: string; intent: string; score: number; temperature: "hot" | "warm" | "cold";
  buyingSignals: string[]; objections: string[]; risks: string[];
  nextStep: string; nextStepWhen: string; message: string; facts: ReturnType<typeof leadFacts>; updatedAt: string;
};

const list = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x).slice(0, 240)).filter(Boolean).slice(0, 6) : []);

export async function analyseLead(leadId: string): Promise<LeadAnalysis | null> {
  const facts = leadFacts(leadId);
  if (!facts) return null;
  const r = await aiJson<Record<string, unknown>>(
    `${aboutBusiness()}You are an experienced sales manager reviewing one lead for an Indian business. From the lead's details, form answers, timeline, WhatsApp chat and the handling facts, reply as
{"summary": "2-3 short sentences: who they are (business, role, place), what they want, where things stand",
 "intent": "what the customer actually wants to buy or achieve, one line",
 "score": 0-100 (how likely they buy soon: engagement, clear need, budget/timeline mentioned, responsiveness, our speed),
 "temperature": "hot" | "warm" | "cold",
 "buyingSignals": ["short phrases from the form answers, chat or notes that show interest (budget, decision maker, clear goal, price asked, timeline, quantities, visit)"],
 "objections": ["concerns they raised: price, trust, timing, competitor, features"],
 "risks": ["what could lose this lead: slow replies from us, silence, no follow-up, unanswered question"],
 "nextStep": "the single most useful next action for the salesperson",
 "nextStepWhen": "now | today | this week | wait",
 "message": "a short, friendly WhatsApp follow-up to send now, in the language the customer uses (English, Hindi or Hinglish). If they told us their business, goal or question in the form, refer to it and never ask for it again"}
Only use facts in the data and the business facts. Quote the customer's words briefly where useful. Form answers count as a stated need even before any chat; a question asked there is waiting for our answer. If there's little data, say so and score conservatively.`,
    `${leadContext(leadId)}\n\nHandling facts: ${JSON.stringify(facts)}`, undefined, 1400);
  if (!r?.summary) return null;
  const score = Math.max(0, Math.min(100, Math.round(Number(r.score) || 0)));
  const t = String(r.temperature);
  const out: LeadAnalysis = {
    summary: String(r.summary).slice(0, 800), intent: String(r.intent ?? "").slice(0, 300), score,
    temperature: t === "hot" || t === "warm" || t === "cold" ? t : score >= 70 ? "hot" : score >= 40 ? "warm" : "cold",
    buyingSignals: list(r.buyingSignals), objections: list(r.objections), risks: list(r.risks),
    nextStep: String(r.nextStep ?? "").slice(0, 400), nextStepWhen: String(r.nextStepWhen ?? "").slice(0, 20), message: String(r.message ?? "").slice(0, 1200),
    facts, updatedAt: new Date().toISOString(),
  };
  table();
  getDb().prepare("INSERT INTO LeadInsight (leadId, score, temperature, data, updatedAt) VALUES (?, ?, ?, ?, ?) ON CONFLICT(leadId) DO UPDATE SET score = excluded.score, temperature = excluded.temperature, data = excluded.data, updatedAt = excluded.updatedAt")
    .run(leadId, out.score, out.temperature, JSON.stringify(out), out.updatedAt);
  return out;
}

export function savedAnalysis(leadId: string): LeadAnalysis | null {
  table();
  const row = getDb().prepare("SELECT data FROM LeadInsight WHERE leadId = ?").get(leadId) as { data: string } | undefined;
  try { return row ? (JSON.parse(row.data) as LeadAnalysis) : null; } catch { return null; }
}

/** The person's open leads with a saved AI score, best first. */
export function scoredLeads(user: Who, limit = 10) {
  table();
  const rows = query<{ leadId: string; score: number; temperature: string; updatedAt: string; data: string }>("SELECT * FROM LeadInsight ORDER BY CASE temperature WHEN 'hot' THEN 0 WHEN 'warm' THEN 1 ELSE 2 END, score DESC LIMIT 500");
  const out: { id: string; name: string; score: number; temperature: string; nextStep: string; stage: string; updatedAt: string }[] = [];
  for (const r of rows) {
    const l = db.lead.findById(r.leadId);
    if (!l || !canSeeLead(user, l)) continue;
    const st = db.stage.findById(l.stageId) as unknown as { name: string; type?: string } | null;
    if (st?.type === "won" || st?.type === "lost") continue;
    let next = ""; try { next = (JSON.parse(r.data) as LeadAnalysis).nextStep; } catch { /* old row */ }
    out.push({ id: l.id, name: l.name, score: r.score, temperature: r.temperature, nextStep: next, stage: st?.name ?? "", updatedAt: r.updatedAt });
    if (out.length >= limit) break;
  }
  return out;
}

// ── Follow-up discipline (no AI) ──────────────────────────────────────────

/** Per owner: open leads, overdue follow-ups, leads waiting for our reply, leads gone quiet (7+ days since we contacted). */
export function followUpDiscipline(user: Who) {
  const stages = db.stage.findManyWithLeads();
  const open = new Set(stages.filter((s) => (s as unknown as { type?: string }).type !== "won" && (s as unknown as { type?: string }).type !== "lost").map((s) => s.id));
  const leads = stages.flatMap((s) => s.leads).filter((l) => open.has(l.stageId) && canSeeLead(user, l));
  const now = new Date().toISOString();
  const lastIn = new Map<string, string>(), lastOut = new Map<string, string>();
  for (const r of query<{ leadId: string; direction: string; at: string }>("SELECT c.leadId AS leadId, m.direction AS direction, MAX(m.createdAt) AS at FROM Message m JOIN Conversation c ON c.id = m.conversationId WHERE c.leadId IS NOT NULL AND m.direction IN ('inbound','outbound') GROUP BY c.leadId, m.direction")) {
    (r.direction === "inbound" ? lastIn : lastOut).set(r.leadId, r.at);
  }
  const lastNote = new Map(query<{ leadId: string; at: string }>("SELECT leadId, MAX(createdAt) AS at FROM LeadNote WHERE kind = 'comment' GROUP BY leadId").map((r) => [r.leadId, r.at]));
  const names = new Map(db.user.findAll().map((u) => [u.id, u.name]));
  const week = new Date(Date.now() - 7 * 86400000).toISOString();
  const rows = new Map<string, { owner: string; open: number; overdue: number; waiting: number; quiet: number; never: number }>();
  const examples: { id: string; name: string; owner: string; problem: string; rank: number }[] = [];
  for (const l of leads) {
    const k = l.assignedTo ?? "none";
    const r = rows.get(k) ?? { owner: l.assignedTo ? names.get(l.assignedTo) ?? "?" : "Unassigned", open: 0, overdue: 0, waiting: 0, quiet: 0, never: 0 };
    r.open++;
    const inn = lastIn.get(l.id), out = [lastOut.get(l.id), lastNote.get(l.id)].filter(Boolean).sort().at(-1);
    let problem = "", rank = 9;
    if (!out && !l.firstResponseAt) { r.never++; problem = "Never contacted"; rank = 3; }
    else if (out && out < week) { r.quiet++; problem = "No contact for 7+ days"; rank = 4; }
    if (l.nextFollowUpAt && l.nextFollowUpAt < now) { r.overdue++; problem = "Follow-up overdue"; rank = 2; }
    if (inn && (!out || out < inn)) { r.waiting++; problem = "Customer is waiting for our reply"; rank = 1; }
    rows.set(k, r);
    if (problem) examples.push({ id: l.id, name: l.name, owner: r.owner, problem, rank });
  }
  // Most urgent first: waiting for us, then overdue, never contacted, gone quiet
  examples.sort((a, b) => a.rank - b.rank);
  return { owners: [...rows.values()].sort((a, b) => b.overdue + b.waiting - (a.overdue + a.waiting)), examples: examples.slice(0, 25).map((e) => ({ id: e.id, name: e.name, owner: e.owner, problem: e.problem })) };
}

// ── Weekly AI report ──────────────────────────────────────────────────────

export type Insights = {
  createdAt: string; days: number; headline: string; working: string[]; problems: string[];
  lostThemes: string[]; sources: string[]; team: string[]; actions: string[]; numbers: Record<string, unknown>;
};

export async function buildInsights(days = 7): Promise<Insights | null> {
  if (!aiConfigured()) return null;
  const st = buildStats({ days, owner: "all", member: false, meId: "", tzMin: 330, breakdown: "source" });
  const numbers = {
    period_days: days, new_leads: st.kpis.cur.leads, won: st.kpis.cur.won, lost: st.kpis.cur.lost, won_value_rupees: st.kpis.cur.wonValue,
    previous: st.kpis.prev, win_rate_pct: st.kpis.cur.winRate, open_leads: st.kpis.openLeads, pipeline_value: st.kpis.pipelineValue,
    sources: st.sources, campaigns: st.campaigns, team: st.team, reply: st.response, lost_reasons: st.lostReasons, stages: st.stages.map((s) => ({ name: s.name, count: s.count })),
  };
  // A sample of recent lost and won conversations, so the AI can see why
  const since = new Date(Date.now() - Math.max(days, 30) * 86400000).toISOString();
  const closed = query<{ id: string; name: string; type: string; lostReason: string | null }>(
    "SELECT l.id, l.name, s.type, l.lostReason FROM Lead l JOIN Stage s ON s.id = l.stageId WHERE s.type IN ('won','lost') AND COALESCE(l.stageChangedAt, l.updatedAt) >= ? ORDER BY l.updatedAt DESC LIMIT 16", since);
  const samples = closed.map((c) => {
    const chat = chatLines(leadMessages(c.id), 12);
    return chat ? `### ${c.type.toUpperCase()}${c.lostReason ? ` (reason: ${c.lostReason})` : ""}\n${chat}` : "";
  }).filter(Boolean).join("\n\n").slice(0, 12000);
  const r = await aiJson<Record<string, unknown>>(
    `${aboutBusiness()}You are a sales analyst for an Indian business. From these CRM numbers and sample won/lost WhatsApp chats, write a weekly report as
{"headline": "one sentence: how the period went",
 "working": ["what is converting and why (sources, campaigns, people, approaches)"],
 "problems": ["what is hurting results: slow replies, missed follow-ups, weak sources, stuck stages"],
 "lostThemes": ["recurring reasons customers didn't buy, from lost reasons and chats"],
 "sources": ["one line per important source/campaign: leads, wins, verdict"],
 "team": ["one line per salesperson worth mentioning: speed, conversions"],
 "actions": ["the 3-5 most valuable actions for next week, specific"]}
Use only these numbers and chats (business facts are background). Be specific and short; use ₹ for money.`,
    `Numbers: ${JSON.stringify(numbers)}\n\nChats:\n${samples || "(no closed conversations in this period)"}`, undefined, 1800);
  if (!r?.headline) return null;
  const out: Insights = {
    createdAt: new Date().toISOString(), days, headline: String(r.headline).slice(0, 400),
    working: list(r.working), problems: list(r.problems), lostThemes: list(r.lostThemes), sources: list(r.sources), team: list(r.team), actions: list(r.actions),
    numbers: { new_leads: numbers.new_leads, won: numbers.won, lost: numbers.lost, won_value_rupees: numbers.won_value_rupees, win_rate_pct: numbers.win_rate_pct, median_first_reply_minutes: st.response.medianMinutes },
  };
  const hist = insightsHistory();
  getDb().prepare("INSERT INTO Settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run("ai.insights", JSON.stringify([out, ...hist].slice(0, 12)));
  return out;
}

export function insightsHistory(): Insights[] {
  try { const v = JSON.parse(settings.get("ai.insights") ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
}

/** Weekly: a fresh report on Monday mornings (India time), once; the admins are told it's ready. */
export async function weeklyInsightsDue() {
  if (!aiConfigured()) return;
  const ist = new Date(Date.now() + 330 * 60000);
  if (ist.getUTCDay() !== 1 || ist.getUTCHours() < 8) return;
  const last = insightsHistory()[0];
  if (last && Date.now() - Date.parse(last.createdAt) < 5 * 86400000) return;
  const r = await buildInsights(7);
  if (!r) return;
  const { notify } = await import("@/lib/notifications");
  const admins = db.user.findAll().filter((u) => seesAllLeads(u as unknown as Who)).map((u) => u.id);
  if (admins.length) await notify(admins, { kind: "lead", title: "Your weekly sales insights are ready", body: r.headline, url: "/crm/dashboard#insights" });
}
