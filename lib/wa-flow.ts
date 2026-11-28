/**
 * WhatsApp question flow: asks a new contact a few questions one by one (PIN code, email, what they need…),
 * saves each answer on the lead, routes the lead to its branch as soon as the PIN arrives, and ends with the
 * branch's support contact. Chats that go quiet get a nudge; a team member writing in the chat stops the flow.
 * After the flow, a customer can send a new PIN at any time to move to the right branch.
 */
import db, { getDb, type FullLead } from "@/lib/db";
import { getBrand, getSetting } from "@/lib/config";
import { sendWhatsAppText } from "@/lib/whatsapp";
import { getBranch, routeBranch } from "@/lib/branches";
import { notify, leadAudience } from "@/lib/notifications";
import { askText, checkAnswer, fillFlow, loosePin, parseFlow, type FlowConfig, type FlowStep } from "@/lib/wa-flow-rules";

type FlowRow = { conversationId: string; leadId: string; step: number; tries: number; status: "active" | "done" | "stalled" | "human"; askedAt: string; nudges: number; startedAt: string };

let ready = false;
function d() {
  const g = getDb();
  if (!ready) {
    g.exec(`CREATE TABLE IF NOT EXISTS WaFlow (
      conversationId TEXT PRIMARY KEY, leadId TEXT NOT NULL, step INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active', askedAt TEXT NOT NULL, nudges INTEGER NOT NULL DEFAULT 0, startedAt TEXT NOT NULL)`);
    g.exec("CREATE INDEX IF NOT EXISTS idx_waflow_active ON WaFlow(status, askedAt)");
    ready = true;
  }
  return g;
}

export const flowConfig = (): FlowConfig => parseFlow(getSetting("wa.flow", "") || null);
const get = (convId: string) => (d().prepare("SELECT * FROM WaFlow WHERE conversationId = ?").get(convId) as FlowRow | undefined) ?? null;
const put = (r: FlowRow) => d().prepare(`INSERT INTO WaFlow (conversationId, leadId, step, tries, status, askedAt, nudges, startedAt) VALUES (@conversationId, @leadId, @step, @tries, @status, @askedAt, @nudges, @startedAt)
  ON CONFLICT(conversationId) DO UPDATE SET leadId=@leadId, step=@step, tries=@tries, status=@status, askedAt=@askedAt, nudges=@nudges`).run(r);

/** The value a step would fill, if the lead already has it. */
function current(lead: FullLead, s: FlowStep): string | null {
  if (s.save === "note") return null;
  if (s.save.startsWith("custom:")) {
    try { const v = (JSON.parse((lead.custom as string | null) || "{}") as Record<string, unknown>)[s.save.slice(7)]; return v == null || v === "" ? null : String(v); } catch { return null; }
  }
  const v = (lead as unknown as Record<string, unknown>)[s.save];
  return typeof v === "string" && v.trim() && !(s.save === "name" && /^\+?\d[\d\s]+$/.test(v)) ? v : null;
}

/** The next step at or after i that still needs an answer, or -1. */
function nextStep(cfg: FlowConfig, lead: FullLead, i: number) {
  for (let k = i; k < cfg.steps.length; k++) if (!current(lead, cfg.steps[k])) return k;
  return -1;
}

function save(lead: FullLead, s: FlowStep, value: string): FullLead {
  if (s.save === "note") { db.leadNote.add(lead.id, null, `On WhatsApp, "${s.ask.slice(0, 80)}": ${value}`, "system"); return lead; }
  if (s.save.startsWith("custom:")) return db.lead.setCustom(lead.id, { [s.save.slice(7)]: value }) ?? lead;
  const upd = db.lead.update(lead.id, { [s.save]: value } as never) ?? lead;
  return s.save === "zip" ? routeBranch(upd, { by: null }) : upd;
}

function closing(cfg: FlowConfig, lead: FullLead) {
  const b = getBranch(lead.branchId);
  const owner = lead.assignedTo ? db.user.findById(lead.assignedTo) : null;
  const vars = { name: lead.name, business: getBrand().name || "us", branch: b?.name, supportName: b?.supportName || owner?.name, supportPhone: b?.supportPhone };
  return fillFlow(b && b.supportPhone ? cfg.done : cfg.doneNoBranch, vars);
}

/** A team member wrote in the chat since the flow started: they take over. */
const humanJoined = (convId: string, since: string) => !!db.query<{ x: number }>(
  "SELECT 1 AS x FROM Message WHERE conversationId = ? AND direction = 'outbound' AND sentBy IS NOT NULL AND sentBy NOT IN ('auto', 'broadcast') AND createdAt > ? LIMIT 1", convId, since)[0];

/**
 * Called by the auto-replies for every customer text. Returns true when the flow handled the message
 * (so no other auto-reply goes out).
 */
export async function handleFlow(conv: { id: string; phone: string }, o: { text: string | null; leadId: string | null; firstMessage: boolean; welcome?: string | null }): Promise<boolean> {
  const cfg = flowConfig();
  if (!o.leadId) return false;
  let lead = db.lead.findById(o.leadId);
  if (!lead) return false;
  const send = (body: string) => sendWhatsAppText(conv.phone, body, undefined, lead!.id, "auto");
  const now = () => new Date().toISOString();
  let row = get(conv.id);

  if (row?.status === "active" && humanJoined(conv.id, row.startedAt)) { put({ ...row, status: "human" }); return false; }

  // Start: someone new (or, if set, a known lead with a question still unanswered)
  if (!row) {
    if (!cfg.on || !cfg.steps.length || !(o.firstMessage || cfg.who === "unanswered")) return pinFix(cfg, conv, lead, o.text, row, send);
    const i = nextStep(cfg, lead, 0);
    if (i < 0) return pinFix(cfg, conv, lead, o.text, row, send);
    const ask = fillFlow(askText(cfg.steps[i]), { name: lead.name, business: getBrand().name || "us" });
    put({ conversationId: conv.id, leadId: lead.id, step: i, tries: 0, status: "active", askedAt: now(), nudges: 0, startedAt: now() });
    db.leadNote.add(lead.id, null, "Started the WhatsApp questions", "system");
    await send(o.welcome ? `${o.welcome}\n\n${ask}` : ask);
    return true;
  }

  // They went quiet and came back: carry on where they stopped
  if (row.status === "stalled" && o.text && cfg.on) row = { ...row, status: "active", tries: 0 };
  if (row.status !== "active") return pinFix(cfg, conv, lead, o.text, row, send);
  if (!o.text) return true; // a photo or voice note mid-flow: wait for a typed answer

  const step = cfg.steps[row.step];
  if (!step) { put({ ...row, status: "done" }); return false; }
  const r = checkAnswer(step, o.text);
  const vars = { name: lead.name, business: getBrand().name || "us" };
  if (!r.ok) {
    if (row.tries >= 2) {
      // Three misses: keep what they wrote as a note and move on
      db.leadNote.add(lead.id, null, `On WhatsApp, "${step.ask.slice(0, 80)}": ${o.text.slice(0, 300)} (not a valid answer)`, "system");
    } else {
      put({ ...row, tries: row.tries + 1, askedAt: now() });
      await send(`${r.error} ${fillFlow(askText(step), vars)}`);
      return true;
    }
  } else if (r.value) lead = save(lead, step, r.value);

  const i = nextStep(cfg, lead, row.step + 1);
  if (i < 0) {
    put({ ...row, step: cfg.steps.length, tries: 0, status: "done", askedAt: now() });
    db.leadNote.add(lead.id, null, "Finished the WhatsApp questions", "system");
    await send(closing(cfg, lead));
    return true;
  }
  put({ ...row, step: i, tries: 0, askedAt: now(), nudges: 0 });
  await send(fillFlow(askText(cfg.steps[i]), { ...vars, name: lead.name }));
  return true;
}

/** After the flow (or with none), a message that is just a PIN moves the lead to that PIN's branch. */
async function pinFix(cfg: FlowConfig, conv: { id: string }, lead: FullLead, text: string | null, row: FlowRow | null, send: (b: string) => Promise<unknown>) {
  if (!cfg.on || !cfg.pinFix || !text || !row || row.status === "human") return false;
  const pin = loosePin(text);
  if (!pin || pin === lead.zip) return false;
  const before = lead.branchId;
  let upd = db.lead.update(lead.id, { zip: pin }) ?? lead;
  db.leadNote.add(lead.id, null, `Customer corrected their PIN on WhatsApp: ${lead.zip ?? "none"} → ${pin}`, "system");
  upd = routeBranch(upd, { by: null });
  const b = getBranch(upd.branchId);
  await send(b && upd.branchId !== before
    ? `Thanks, we've updated your PIN code to ${pin}. ${closing(cfg, upd)}`
    : `Thanks, we've updated your PIN code to ${pin}.`);
  return true;
}

/** Every minute: nudge chats waiting on an answer, and hand over the ones that went quiet. */
export async function runFlowNudges() {
  const cfg = flowConfig();
  if (!cfg.on) return;
  const after = Math.max(5, Number(cfg.nudge.after) || 30) * 60_000;
  const due = d().prepare("SELECT * FROM WaFlow WHERE status = 'active' AND askedAt < ? LIMIT 50").all(new Date(Date.now() - after).toISOString()) as FlowRow[];
  for (const row of due) {
    try {
      const conv = db.conversation.findById(row.conversationId, 1);
      const lead = db.lead.findById(row.leadId);
      const step = cfg.steps[row.step];
      if (!conv || !lead || !step) { put({ ...row, status: "done" }); continue; }
      if (humanJoined(conv.id, row.startedAt)) { put({ ...row, status: "human" }); continue; }
      // WhatsApp only allows free text within 24 hours of the customer's last message
      const open = conv.lastInboundAt && Date.now() - Date.parse(conv.lastInboundAt) < 23.5 * 3600e3;
      if (cfg.nudge.on && open && row.nudges < Math.max(0, Number(cfg.nudge.max) || 0)) {
        const vars = { name: lead.name, business: getBrand().name || "us" };
        await sendWhatsAppText(conv.phone, `${fillFlow(cfg.nudge.text, vars)}\n\n${fillFlow(askText(step), vars)}`, undefined, lead.id, "auto");
        put({ ...row, nudges: row.nudges + 1, askedAt: new Date().toISOString() });
        continue;
      }
      put({ ...row, status: "stalled" });
      db.leadNote.add(lead.id, null, `Stopped answering the WhatsApp questions at "${fillFlow(step.ask, { name: lead.name, business: getBrand().name || "us" }).slice(0, 80)}". Follow up by hand.`, "system");
      void notify(lead.assignedTo ? [lead.assignedTo] : leadAudience(lead), { kind: "message", title: `${lead.name} went quiet`, body: "Stopped answering the WhatsApp questions. Give them a call.", url: `/crm/leads/${lead.id}` });
    } catch (e) { console.warn("[wa-flow]", e instanceof Error ? e.message : e); }
  }
}

/** For the lead page and inbox: where this chat is in the flow. */
export function flowState(conversationId: string) {
  const r = get(conversationId);
  if (!r) return null;
  const cfg = flowConfig();
  return { status: r.status, step: r.step, total: cfg.steps.length, ask: cfg.steps[r.step]?.ask ?? null, nudges: r.nudges };
}
