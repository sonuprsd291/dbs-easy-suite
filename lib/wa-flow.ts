/**
 * WhatsApp question flow: asks a new contact a few questions one by one (PIN code, email, what they need…),
 * saves each answer on the lead, routes the lead to its branch as soon as the PIN arrives, and ends with the
 * branch's support contact. Chats that go quiet get a nudge; a team member writing in the chat stops the flow.
 * After the flow, a customer can send a new PIN at any time to move to the right branch.
 */
import { featureOn } from "@/lib/features";
import db, { getDb, type FullLead } from "@/lib/db";
import { getBrand, getSetting } from "@/lib/config";
import { sendWhatsAppText, waNumber } from "@/lib/whatsapp";
import { fitParams, sendTemplateOrText } from "@/lib/wa-templates";
import { branchForPin, getBranch, leadValue, listBranches, pinRoutingOn, routeBranch } from "@/lib/branches";
import { notify, leadAudience } from "@/lib/notifications";
import { askText, checkAnswer, fillFlow, flowField, inviteValue, loosePin, parseFlow, type FlowConfig, type FlowStep } from "@/lib/wa-flow-rules";

type FlowRow = { conversationId: string; leadId: string; step: number; tries: number; status: "active" | "invited" | "done" | "stalled" | "human"; askedAt: string; nudges: number; startedAt: string };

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

/** The flow as set up; switched off while the "WhatsApp question flow" feature is off */
export const flowConfig = (): FlowConfig => { const c = parseFlow(getSetting("wa.flow", "") || null); return featureOn("waFlow") ? c : { ...c, on: false }; };
const get = (convId: string) => (d().prepare("SELECT * FROM WaFlow WHERE conversationId = ?").get(convId) as FlowRow | undefined) ?? null;
const put = (r: FlowRow) => d().prepare(`INSERT INTO WaFlow (conversationId, leadId, step, tries, status, askedAt, nudges, startedAt) VALUES (@conversationId, @leadId, @step, @tries, @status, @askedAt, @nudges, @startedAt)
  ON CONFLICT(conversationId) DO UPDATE SET leadId=@leadId, step=@step, tries=@tries, status=@status, askedAt=@askedAt, nudges=@nudges`).run(r);
const del = (convId: string) => d().prepare("DELETE FROM WaFlow WHERE conversationId = ?").run(convId);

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
  if (s.save.startsWith("custom:")) {
    const key = s.save.slice(7);
    const upd = db.lead.setCustom(lead.id, { [key]: value }) ?? lead;
    // e.g. "Laptop or Printer?" can change the branch
    return upd.zip && listBranches().some((b) => b.onlyField === key) ? routeBranch(upd, { by: null }) : upd;
  }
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
  "SELECT 1 AS x FROM Message WHERE conversationId = ? AND direction = 'outbound' AND sentBy IS NOT NULL AND sentBy NOT IN ('auto', 'broadcast', 'sequence') AND createdAt > ? LIMIT 1", convId, since)[0];

/** The customer already has a device in for repair (any of their leads): they're not a new enquiry, so no questions. */
const inForRepair = (phone: string) => {
  const tail = phone.replace(/\D/g, "").slice(-10);
  if (tail.length < 10) return false;
  try {
    return !!db.query<{ x: number }>("SELECT 1 AS x FROM RepairJob j JOIN Lead l ON l.id = j.leadId WHERE j.status NOT IN ('delivered', 'cancelled') AND replace(replace(replace(l.phone, '+', ''), ' ', ''), '-', '') LIKE ? LIMIT 1", `%${tail}`)[0];
  } catch { return false; } // repair pack not set up
};

/** Something other than the question was sent after it (a job update, a team member): stop asking. The question itself goes out within seconds of askedAt. */
const otherSince = (convId: string, askedAt: string) => !!db.query<{ x: number }>(
  "SELECT 1 AS x FROM Message WHERE conversationId = ? AND direction = 'outbound' AND createdAt > ? LIMIT 1", convId, new Date(Date.parse(askedAt) + 15_000).toISOString())[0];

/**
 * Called by the auto-replies for every customer text. Returns true when the flow handled the message
 * (so no other auto-reply goes out).
 */
export async function handleFlow(conv: { id: string; phone: string }, o: { text: string | null; leadId: string | null; firstMessage: boolean; welcome?: string | null; heldBack?: boolean }): Promise<boolean> {
  const cfg = flowConfig();
  if (!o.leadId) return false;
  const lead = db.lead.findById(o.leadId);
  if (!lead) return false;
  const send = (body: string) => sendWhatsAppText(conv.phone, body, undefined, lead!.id, "auto");
  const now = () => new Date().toISOString();
  let row = get(conv.id);
  // The chat's earlier lead was deleted and they came back as a new lead: start fresh for this one
  if (row && row.leadId !== lead.id) { del(conv.id); row = null; }

  if (row?.status === "active" && humanJoined(conv.id, row.startedAt)) { put({ ...row, status: "human" }); return false; }

  // WhatsApp held their first message back (e.g. a type it doesn't pass on): that doesn't open the 24-hour
  // window, so a typed question would fail. Greet them with the approved welcome template instead; their reply opens it.
  if (!row && o.heldBack) {
    if (!cfg.on || !cfg.invite.template || !(o.firstMessage || cfg.who === "unanswered")) return true;
    const v1 = inviteValue(cfg.invite.value1, lead.name, (k) => flowField(lead as unknown as Record<string, unknown>, k, (x) => leadValue(lead as unknown as Record<string, unknown>, x)), cfg.invite.fallback);
    const r = await sendWhatsAppText(conv.phone, "", { name: cfg.invite.template, language: cfg.invite.lang || "en", params: await fitParams(cfg.invite.template, cfg.invite.lang || "en", [v1]) }, lead.id, "auto");
    if (!r.ok) { db.leadNote.add(lead.id, null, `Could not send the WhatsApp welcome: ${r.error}`, "system"); return true; }
    // step -1: their reply opens the window; then the questions start from the first one
    put({ conversationId: conv.id, leadId: lead.id, step: -1, tries: 0, status: "invited", askedAt: now(), nudges: 0, startedAt: now() });
    db.leadNote.add(lead.id, null, "Sent the WhatsApp welcome template (their first message didn't come through)", "system");
    return true;
  }
  if (o.heldBack && row?.status !== "active") return true;
  // Start: someone new (or, if set, a known lead with a question still unanswered)
  if (!row) {
    if (!cfg.on || !cfg.steps.length || !(o.firstMessage || cfg.who === "unanswered")) return pinFix(cfg, conv, lead, o.text, row, send);
    if (inForRepair(conv.phone)) return false;
    const i = nextStep(cfg, lead, 0);
    if (i < 0) return pinFix(cfg, conv, lead, o.text, row, send);
    let ask = fillFlow(askText(cfg.steps[i]), { name: lead.name, business: getBrand().name || "us" });
    // A returning customer whose first answers we already have: greet them before skipping ahead
    if (i > 0 && !o.welcome) ask = `Welcome back${/^\+?\d[\d\s]+$/.test(lead.name) ? "" : `, ${lead.name.split(" ")[0]}`}! 👋\n\n${ask}`;
    put({ conversationId: conv.id, leadId: lead.id, step: i, tries: 0, status: "active", askedAt: now(), nudges: 0, startedAt: now() });
    db.leadNote.add(lead.id, null, "Started the WhatsApp questions", "system");
    await send(o.welcome ? `${o.welcome}\n\n${ask}` : ask);
    return true;
  }

  // A website / Meta lead answering our welcome template: now ask the first open question
  if (row.status === "invited") {
    if (!cfg.on) return false;
    // The welcome asked a question itself (e.g. "what's the problem?"): their reply is that answer
    const ans = cfg.invite.answers && row.step !== -1 ? cfg.steps.findIndex((s) => s.id === cfg.invite.answers) : -1;
    if (ans >= 0 && o.text && !current(lead, cfg.steps[ans])) {
      row = { ...row, step: ans, tries: 0, status: "active" };
      put(row);
      db.leadNote.add(lead.id, null, "Started the WhatsApp questions", "system");
      return answer(cfg, row, lead, o.text, send);
    }
    const i = nextStep(cfg, lead, 0);
    if (i < 0) { put({ ...row, status: "done" }); return false; }
    put({ ...row, step: i, tries: 0, status: "active", askedAt: now(), nudges: 0 });
    db.leadNote.add(lead.id, null, "Started the WhatsApp questions", "system");
    await send(fillFlow(askText(cfg.steps[i]), { name: lead.name, business: getBrand().name || "us" }));
    return true;
  }

  // They went quiet and came back: carry on where they stopped
  if (row.status === "stalled" && o.text && cfg.on) row = { ...row, status: "active", tries: 0 };
  if (row.status !== "active") return pinFix(cfg, conv, lead, o.text, row, send);
  if (!o.text) return true; // a photo or voice note mid-flow: wait for a typed answer

  return answer(cfg, row, lead, o.text, send);
}

/** One answer to the current question: check it, save it, ask the next one (or finish). */
async function answer(cfg: FlowConfig, row: FlowRow, lead: FullLead, text: string, send: (b: string) => Promise<unknown>): Promise<boolean> {
  const now = () => new Date().toISOString();
  const o = { text };
  const step = cfg.steps[row.step];
  if (!step) { put({ ...row, status: "done" }); return false; }
  let r = checkAnswer(step, o.text);
  // A PIN outside every branch: ask again
  if (r.ok && r.value && step.kind === "pin" && step.inArea && pinRoutingOn() && listBranches().length && !branchForPin(r.value, lead as unknown as Record<string, unknown>)) r = { ok: false, error: cfg.notServed };
  const vars = { name: lead.name, business: getBrand().name || "us" };
  if (!r.ok) {
    if (row.tries >= 2) {
      // Three misses: keep what they wrote as a note and move on
      db.leadNote.add(lead.id, null, `On WhatsApp, "${step.ask.slice(0, 80)}": ${o.text.slice(0, 300)} (not a valid answer)`, "system");
    } else {
      put({ ...row, tries: row.tries + 1, askedAt: now() });
      await send(r.error === cfg.notServed ? r.error : `${r.error} ${fillFlow(askText(step), vars)}`);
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

/**
 * A new lead from your website or a Meta form (not WhatsApp): send the welcome template, or the
 * "please send your PIN" template when the PIN is missing or wrong. Their reply carries on with the questions.
 */
export async function inviteToFlow(lead: FullLead) {
  const cfg = flowConfig();
  const inv = cfg.invite;
  if (!cfg.on || !inv.on || !lead.phone || lead.source === "whatsapp") return;
  const waId = waNumber(lead.phone);
  if (waId.length < 10) return;
  const known = db.conversation.findByWaId(waId);
  if (known && get(known.id)) return; // already asked
  const pinStep = cfg.steps.findIndex((s) => s.save === "zip");
  const badPin = pinStep >= 0 && !/^\d{6}$/.test(String(lead.zip ?? "").trim());
  const template = badPin && inv.pinTemplate ? inv.pinTemplate : inv.template;
  if (!template) return;
  const v1 = template === inv.template ? inviteValue(inv.value1, lead.name, (k) => flowField(lead as unknown as Record<string, unknown>, k, (x) => leadValue(lead as unknown as Record<string, unknown>, x)), inv.fallback) : (lead.name ?? "").trim().split(/\s+/)[0] || "there";
  const r = await sendTemplateOrText(lead.phone, { name: template, language: inv.lang || "en", params: [v1] }, lead.id, "auto");
  if (!r.ok) { db.leadNote.add(lead.id, null, `Could not send the WhatsApp welcome: ${r.error}`, "system"); return; }
  const conv = db.conversation.findByWaId(waId);
  if (!conv) return;
  const at = new Date().toISOString();
  // The PIN template asks the question itself, so their reply is the answer; the welcome waits for any reply
  put(badPin && inv.pinTemplate
    ? { conversationId: conv.id, leadId: lead.id, step: pinStep, tries: 0, status: "active", askedAt: at, nudges: 0, startedAt: at }
    : { conversationId: conv.id, leadId: lead.id, step: 0, tries: 0, status: "invited", askedAt: at, nudges: 0, startedAt: at });
  db.leadNote.add(lead.id, null, badPin && inv.pinTemplate ? "Sent the WhatsApp PIN request" : "Sent the WhatsApp welcome", "system");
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
      if (humanJoined(conv.id, row.startedAt) || otherSince(conv.id, row.askedAt) || inForRepair(conv.phone)) { put({ ...row, status: "human" }); continue; }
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
