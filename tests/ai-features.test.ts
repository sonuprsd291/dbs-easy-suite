import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { addDays, businessToday } from "../lib/business-date";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-test-"));
process.env.DB_PATH = path.join(dir, "test.db");

/* eslint-disable @typescript-eslint/no-explicit-any */
let db: any, g: any, F: any, H: any, V: any, W: any, I: any, ai: any, stage: string, lost: string, me: any, other: any;
const realFetch = globalThis.fetch;
const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString();
let n = 0;
const lead = (name: string, extra: Record<string, unknown> = {}) => {
  const l = db.lead.create({ name, phone: `+9190000000${10 + n++}`, stageId: stage, source: "manual" });
  for (const [k, v] of Object.entries(extra)) g.prepare(`UPDATE Lead SET ${k} = ? WHERE id = ?`).run(v, l.id);
  return l.id as string;
};
const ids = (kind: string, u: any = null) => F.collect(kind, u).map((i: any) => i.id);

before(async () => {
  const m = await import("../lib/db");
  db = m.default; g = m.getDb();
  F = await import("../lib/followups"); H = await import("../lib/hsn"); V = await import("../lib/voice-text"); W = await import("../lib/whatsapp"); I = await import("../lib/invoice-db"); ai = await import("../lib/ai");
  const stages = db.stage.findManyWithLeads();
  stage = stages.find((s: any) => s.type !== "won" && s.type !== "lost").id; lost = stages.find((s: any) => s.type === "lost").id;
  const add = (id: string, role: string) => g.prepare("INSERT INTO User (id, name, email, passwordHash, role) VALUES (?, ?, ?, 'x', ?)").run(id, id, `${id}@example.com`, role);
  add("u1", "user"); add("u2", "user");
  me = db.user.findById("u1"); other = db.user.findById("u2");
});
after(() => { globalThis.fetch = realFetch; });

test("follow-ups: only overdue open leads, for the person who owns them", () => {
  const due = lead("Due", { nextFollowUpAt: day(-2), assignedTo: "u1" });
  const later = lead("Later", { nextFollowUpAt: day(2), assignedTo: "u1" });
  const closed = lead("Lost", { nextFollowUpAt: day(-2), assignedTo: "u1", stageId: lost });
  const theirs = lead("Theirs", { nextFollowUpAt: day(-2), assignedTo: "u2" });
  assert.deepEqual(ids("lead").sort(), [due, theirs].sort());
  assert.deepEqual(ids("lead", me), [due]); assert.deepEqual(ids("lead", other), [theirs]);
  assert.ok(![later, closed].includes(ids("lead", me)[0]));
});

test("follow-ups: opted out or already written to are left out; sent ones return only with a new date", () => {
  const out = lead("Opted out", { nextFollowUpAt: day(-2) }), wrote = lead("Wrote", { nextFollowUpAt: day(-2) }), auto = lead("Auto only", { nextFollowUpAt: day(-2) });
  const conv = (id: string, leadId: string, opt = 0) => g.prepare("INSERT INTO Conversation (id, waId, phone, leadId, optedOut, updatedAt) VALUES (?, ?, ?, ?, ?, ?)").run(id, id, id, leadId, opt, day(0));
  conv("9101", out, 1); conv("9102", wrote); conv("9103", auto);
  db.message.create({ conversationId: "9102", direction: "outbound", body: "Hello, any update?", sentBy: "u1" });
  db.message.create({ conversationId: "9103", direction: "outbound", body: "Welcome", sentBy: "auto" });
  const now = ids("lead");
  assert.ok(!now.includes(out)); assert.ok(!now.includes(wrote)); assert.ok(now.includes(auto));
  F.logFollowUp({ kind: "lead", id: auto }, "sent", "u1");
  assert.ok(!ids("lead").includes(auto));
  assert.ok(db.leadNote.list(auto).some((x: any) => x.body === "Follow-up message sent"));
  const skip = lead("Skip", { nextFollowUpAt: day(-1) }); F.logFollowUp({ kind: "lead", id: skip }, "skip", "u1");
  assert.ok(!ids("lead").includes(skip));
  g.prepare("UPDATE FollowUpLog SET createdAt = ? WHERE refId = ?").run(day(-1.5), skip);
  assert.ok(ids("lead").includes(skip));
});

test("follow-ups: overdue invoices and unanswered quotes, and not once paid", () => {
  const today = businessToday(), d = (x: number) => addDays(today, x); // business dates are IST, not UTC
  const doc = (type: string, issue: number, due: number | null, name: string) => {
    const inv = I.createInvoice({ type, customerName: name, issueDate: d(issue), dueDate: due == null ? null : d(due), taxMode: "intra", items: [{ description: "Bottle", qty: 1, rate: 10000, gstRate: 18 }] }, "u1", { status: "sent" });
    return inv.id as string;
  };
  const late = doc("invoice", -30, -10, "Late"), fine = doc("invoice", -5, 10, "Fine"), quote = doc("quote", -6, 10, "Quote"), fresh = doc("quote", 0, 10, "Fresh");
  assert.deepEqual(ids("invoice"), [late]); assert.deepEqual(ids("quote"), [quote]);
  assert.ok(![fine, fresh].includes(late));
  assert.match(F.collect("invoice", null)[0].why, /10 days late/);
  const inv = I.getInvoice(late);
  I.addPayment(late, { amount: inv.total, paidOn: d(0) });
  assert.deepEqual(ids("invoice"), []);
  assert.equal(F.followUpResults(true).payDays, 30);
});

test("follow-ups: a saved message is reused until the facts change", async () => {
  ai.saveAiSlots([{ from: null, provider: "gemini", model: "", baseUrl: "", apiKey: "k" }]);
  const prompts: string[] = [];
  globalThis.fetch = (async (_u: any, init: any) => { prompts.push(init.body); return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Hello from us" }] } }] })); }) as any;
  const id = lead("Draft me", { nextFollowUpAt: day(-1) });
  const item = () => F.collect("lead", null).find((i: any) => i.id === id);
  assert.equal(await F.writeDraft(item(), ""), "Hello from us");
  assert.match(prompts[0], /never quote or mention them/);
  const saved = () => g.prepare("SELECT text FROM FollowUpDraft WHERE refId = ? AND basis = ?").get(id, item().basis);
  assert.ok(saved());
  g.prepare("UPDATE Lead SET nextFollowUpAt = ? WHERE id = ?").run(day(-0.5), id);
  assert.ok(!saved());
});

test("voice notes: words are kept, found by AI context, and asked for only once", async () => {
  g.prepare("INSERT INTO Conversation (id, waId, phone, updatedAt) VALUES ('v', 'v', 'v', ?)").run(day(0));
  const m = db.message.create({ conversationId: "v", direction: "inbound", type: "audio", mediaMime: "audio/ogg; codecs=opus", mediaState: "ready" });
  fs.mkdirSync(path.dirname(W.waMediaPath(m.id)), { recursive: true }); fs.writeFileSync(W.waMediaPath(m.id), Buffer.from("OggS"));
  let calls = 0, sent = "";
  globalThis.fetch = (async (_u: any, init: any) => { calls++; sent = init.body; return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Do sau bottle chahiye" }] } }] })); }) as any;
  const [a, b] = await Promise.all([V.transcribeMessage(m.id), V.transcribeMessage(m.id)]);
  assert.equal(a, "Do sau bottle chahiye"); assert.equal(b, a); assert.equal(calls, 1);
  assert.match(sent, /"mime_type":"audio\/ogg"/);
  const { chatLines } = await import("../lib/ai-context");
  assert.match(chatLines([db.message.findById(m.id)]), /\(voice note\) Do sau bottle/);
  assert.equal(V.autoVoiceOn(), false);
  // Groq and OpenAI use their speech address; a model that can't listen is never asked
  ai.saveAiSlots([{ from: null, provider: "anthropic", model: "", baseUrl: "", apiKey: "k" }]); assert.equal(ai.aiCanHear(), false);
  ai.saveAiSlots([{ from: null, provider: "anthropic", model: "", baseUrl: "", apiKey: "k" }, { from: null, provider: "groq", model: "m", baseUrl: "", apiKey: "g" }]);
  let url = ""; globalThis.fetch = (async (u: any, init: any) => { url = String(u); assert.equal(init.body.get("file").name, "voice.ogg"); return new Response(JSON.stringify({ text: " Namaste " })); }) as any;
  assert.equal(await ai.aiTranscribe({ mime: "audio/ogg", data: Buffer.from("x") }), "Namaste");
  assert.match(url, /api\.groq\.com\/openai\/v1\/audio\/transcriptions$/);
});

test("hsn: codes are checked against the official list; your own items come first", async () => {
  assert.equal((await H.officialCode(["99999999", "9617 00"])).code, "961700");
  const short = await H.officialCode(["73239999"]); assert.equal(short.shortened, true); assert.ok("73239999".startsWith(short.code));
  assert.equal(await H.officialCode(["00000000"]), null); assert.equal(await H.officialCode([]), null);
  assert.match((await H.hsnDescription("998313"))!, /technology consulting/i);
  assert.match((await H.hsnDescription("73239390"))!, /\(other\)$/);
  assert.equal(H.itemKey("Steel Bottle 1L"), H.itemKey("steel bottle (500 ml)")); assert.notEqual(H.itemKey("Steel Bottle"), H.itemKey("Plastic Bottle"));
  const add = (id: string, name: string, hsn: string, rate: number) => g.prepare("INSERT INTO InvoiceProduct (id, name, hsn, gstRate, unit, createdAt, updatedAt) VALUES (?, ?, ?, ?, 'pcs', ?, ?)").run(id, name, hsn, rate, day(0), day(0));
  assert.equal(await H.ownItemCode("Steel bottle 2L"), null);
  (await import("../lib/invoice-items")).savedItems?.list?.(); (await import("../lib/inventory-db")).items.list({ all: true });
  add("p1", "Steel Bottle 1L", "7323", 18); add("p2", "Magic Thing", "0000", 18);
  assert.deepEqual((({ hsn, gstRate, item }) => ({ hsn, gstRate, item }))((await H.ownItemCode("Steel bottle 2L"))!), { hsn: "7323", gstRate: 18, item: "Steel Bottle 1L" });
  assert.equal(await H.ownItemCode("Magic Thing"), null);
  add("p3", "Steel Bottle 3L", "7323", 5); assert.equal((await H.ownItemCode("Steel bottle 2L"))!.gstRate, null);
  add("p4", "Steel Bottle 4L", "9617", 18); assert.equal(await H.ownItemCode("Steel bottle 2L"), null);
});

test("lead analysis: the AI sees the form's answers, your own fields and the ad, not ids or contact details", async () => {
  const f = db.customField.create({ key: "role", label: "What is your role?", type: "text" });
  const id = lead("Form lead", { utmMedium: "instant-form", utmCampaign: "Dec offer", utmTerm: "Bakeries", utmContent: "Ad 2", city: "Gurgaon", custom: JSON.stringify({ [f.key]: "Owner" }),
    extra: JSON.stringify({ "what_is_your_monthly_marketing_budget?": "₹30,000–50,000", "please_share_your_existing_online_presence": "Can you help a bakery?\nGoal: more cake orders", do_you_get_orders_on_whatsapp: "Daily", leadgen_id: "1111222233334444", meta_form_id: "5555666677778888", work_email: "x@example.com" }) });
  ai.saveAiSlots([{ from: null, provider: "gemini", model: "", baseUrl: "", apiKey: "k" }]);
  let sent = "";
  globalThis.fetch = (async (_u: any, init: any) => { sent = JSON.stringify(JSON.parse(init.body)); return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ summary: "Bakery owner", score: 60, temperature: "warm" }) }] } }] })); }) as any;
  const { analyseLead } = await import("../lib/lead-insights");
  assert.equal((await analyseLead(id))!.temperature, "warm");
  for (const has of ["what is your monthly marketing budget?: ₹30,000–50,000", "Can you help a bakery?", "more cake orders", "do you get orders on whatsapp: Daily", "What is your role?: Owner", "Campaign: Dec offer · Ad set: Bakeries · Ad: Ad 2", "Location: Gurgaon"]) assert.ok(sent.includes(has), has);
  for (const no of ["1111222233334444", "5555666677778888", "x@example.com"]) assert.ok(!sent.includes(no), no);
  // Nothing to add, or a damaged record: no empty headings and no crash
  const { leadContext } = await import("../lib/ai-context");
  assert.doesNotMatch(leadContext(lead("Plain", { extra: "{oops", custom: "[]" })), /Form answers|Lead fields|Came from/);
});

test("lead analysis: phone numbers and emails are left out whatever the field is called; budgets and quantities stay", async () => {
  const { withoutContacts, leadContext } = await import("../lib/ai-context");
  for (const n of ["9876543210", "98765 43210", "98765-43210", "+91 98765 43210", "+91-9876543210", "919876543210", "09876543210", "987-654-3210", "+971 50 123 4567", "+1 (415) 555-2671", "011-23456789", "owner@shop.co.in", "९८७६५४३२१०"])
    assert.equal(withoutContacts("Anything", n), "", n);
  assert.equal(withoutContacts("What is your WhatsApp number?", "971501234567"), "");
  assert.equal(withoutContacts("contact_number", "23456789"), "");
  assert.equal(withoutContacts("Message", "Call 9876543210 or a.b@x.com after 5 pm"), "Call (phone number given) or (email given) after 5 pm");
  for (const keep of ["₹30,000–50,000", "60000-80000", "60000 - 80000", "₹70,000 - ₹90,000", "50000 bottles", "9000000", "2027-01-15", "15/01/2027 10:30", "Within 30 days", "560001", "@cakeshop on Instagram", "https://cakeshop.in/menu"])
    assert.equal(withoutContacts("Budget or need", keep), keep);
  assert.equal(withoutContacts("How many orders do you get on WhatsApp?", "200-300 a month"), "200-300 a month");

  const phone = db.customField.create({ key: "owner_direct", label: "Owner direct line", type: "text" });
  const size = db.customField.create({ key: "size", label: "Shop size", type: "text" });
  const text = leadContext(lead("Contact lead", { custom: JSON.stringify({ [phone.key]: "98111 22333", [size.key]: "1200 sq ft" }),
    extra: JSON.stringify({ contact_number: "9811122334", "What is your WhatsApp number?": "+91 98111 22335", anything_else: "Mail me at me@bakery.in, need 500 boxes" }) }));
  for (const no of ["98111", "9811122334", "me@bakery.in", "contact number", "Owner direct line"]) assert.ok(!text.includes(no), no);
  for (const has of ["Shop size: 1200 sq ft", "need 500 boxes"]) assert.ok(text.includes(has), has);
});
