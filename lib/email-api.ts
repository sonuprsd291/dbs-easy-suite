/** DBS Easy Email: who may do what, input checks, and the background jobs (reading mail, campaigns, sequences). */
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import db, { getDb, toPublicUser, type PublicUser } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { userHasApp } from "@/lib/apps";
import { enabledModules } from "@/lib/licence";
import { notify } from "@/lib/notifications";
import { businessToday } from "@/lib/business-date";
import { appUrl } from "@/lib/app-url";
import { abSize } from "@/lib/email-ab";
import {
  campaigns, cleanAddr, emailSettings, enrollments, isEmail, lists, mailboxes, recipients, sequences, suppression,
  type AbTest, type Campaign, type Mailbox, type MailboxInput, type Sequence, type Step, type Thread, type Trigger,
} from "@/lib/email-db";
import { MailboxDown, sendTracked, syncMailbox } from "@/lib/email-send";
import { htmlHasContent } from "@/lib/email-html";
import { stripDesign, unfilled } from "@/lib/email-blocks";
import { loadPeople, resolveSegment, segments, type Person } from "@/lib/marketing/segments";

export type EmailRole = "manager" | "member";
export const emailRole = (u: Pick<PublicUser, "role" | "appRoles">): EmailRole => (u.role === "admin" || u.appRoles?.email === "manager" ? "manager" : "member");
export const emailOn = () => enabledModules().includes("email");

/** Signed in with Email. `need: "manage"` = Email managers and admins (mailboxes, marketing, sequences, settings). */
export function requireEmail(req: NextRequest, need: "read" | "manage" = "read"): { user: PublicUser; role: EmailRole } | { error: NextResponse } {
  const auth = requireUser(req);
  if ("error" in auth) return auth;
  if (!emailOn()) return { error: NextResponse.json({ error: "Email is switched off" }, { status: 404 }) };
  if (!userHasApp(auth.user, "email")) return { error: NextResponse.json({ error: "You don't have access to Email" }, { status: 403 }) };
  const role = emailRole(auth.user);
  if (need === "manage" && role !== "manager") return { error: NextResponse.json({ error: "Only Email managers can do that" }, { status: 403 }) };
  return { user: auth.user, role };
}

export const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
export const notFound = () => bad("Not found", 404);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);

/** Mailboxes this person works in: managers all of them; others the ones they're a member of (no member list = everyone). */
export function myMailboxes(u: PublicUser): Mailbox[] {
  const all = mailboxes.all();
  return emailRole(u) === "manager" ? all : all.filter((m) => !m.members || m.members.includes(u.id));
}
export const canSeeThread = (u: PublicUser, t: Thread | null) => !!t && myMailboxes(u).some((m) => m.id === t.mailboxId);

/** Mailbox details from a request (a blank password keeps the saved one) */
export function cleanMailbox(b: Record<string, unknown>, partial: boolean): { error: string } | { value: MailboxInput } {
  const v: MailboxInput = {};
  const name = str(b.name, 80), address = str(b.address, 160)?.toLowerCase();
  if (!partial || b.name !== undefined) { if (!name) return { error: "Give the mailbox a name, like Support" }; v.name = name; }
  if (!partial || b.address !== undefined) { if (!address || !isEmail(address)) return { error: "Enter the email address, like info@yourbusiness.com" }; v.address = address; }
  for (const k of ["fromName", "imapHost", "smtpHost", "username", "signature"] as const) if (b[k] !== undefined) v[k] = str(b[k], k === "signature" ? 3000 : 160) || null as never;
  if (typeof b.password === "string" && b.password) v.password = b.password.slice(0, 300);
  for (const k of ["imapPort", "smtpPort"] as const) if (b[k] !== undefined) { const n = Number(b[k]); if (!Number.isInteger(n) || n < 1 || n > 65535) return { error: "Ports are numbers like 993, 465 or 587" }; v[k] = n; }
  for (const k of ["imapSecure", "smtpSecure", "sync"] as const) if (b[k] !== undefined) v[k] = !!b[k];
  if (b.dailyLimit !== undefined) v.dailyLimit = Math.max(1, Math.min(100000, Math.round(Number(b.dailyLimit) || 300)));
  if (b.perMinute !== undefined) v.perMinute = Math.max(1, Math.min(600, Math.round(Number(b.perMinute) || 10)));
  if (b.members !== undefined) v.members = Array.isArray(b.members) ? [...new Set(b.members.map(String).filter((id) => !!db.user.findById(id)))] : null;
  if (!partial) {
    if (!v.smtpHost) return { error: "Enter the outgoing (SMTP) server, like smtp.hostinger.com" };
    if (!v.username) v.username = v.address!;
    if (!v.password) return { error: "Enter the mailbox password (or app password)" };
  }
  return { value: v };
}

/** A subject test from a request; null = no test */
export function cleanAb(v: unknown): AbTest | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const num = (x: unknown, lo: number, hi: number, d: number) => Math.max(lo, Math.min(hi, Math.round(Number(x) || d)));
  return { subjectB: str(o.subjectB, 250) ?? "", percent: num(o.percent, 10, 100, 20), hours: num(o.hours, 1, 72, 4), metric: o.metric === "clicked" ? "clicked" : "opened" };
}

const STEP_UNITS = ["hours", "days"] as const;
export const TRIGGERS: Trigger["type"][] = ["manual", "lead_created", "lead_stage", "contact_label", "invoice_sent", "invoice_overdue"];
export function cleanSequence(b: Record<string, unknown>): { error: string } | { value: Omit<Sequence, "id" | "watermark" | "createdAt" | "updatedAt"> } {
  const name = str(b.name, 120);
  if (!name) return { error: "Give the sequence a name" };
  const t = (b.trigger ?? {}) as Record<string, unknown>;
  if (!TRIGGERS.includes(t.type as Trigger["type"])) return { error: "Pick what starts it" };
  const trigger: Trigger = { type: t.type as Trigger["type"], value: str(t.value, 120) || null };
  if ((trigger.type === "lead_stage" || trigger.type === "contact_label") && !trigger.value) return { error: trigger.type === "lead_stage" ? "Pick the pipeline stage" : "Pick the contact label" };
  const raw = Array.isArray(b.steps) ? b.steps : [];
  const steps: Step[] = [];
  for (const [i, s] of raw.slice(0, 20).entries()) {
    const o = (s ?? {}) as Record<string, unknown>;
    const subject = str(o.subject, 250), body = typeof o.body === "string" ? o.body.slice(0, 200_000) : "";
    if (b.active) { const gap = unfilled(subject ?? "", body); if (gap) return { error: `Email ${i + 1}: fill in ${gap} first` }; }
    if (!subject || !htmlHasContent(stripDesign(body))) return { error: `Email ${i + 1} needs a subject and some text` };
    const wait = Math.max(0, Math.min(365, Math.round(Number(o.wait) || 0)));
    steps.push({ id: str(o.id, 40) || Math.random().toString(36).slice(2, 10), wait, unit: STEP_UNITS.includes(o.unit as "days") ? (o.unit as "days") : "days", subject, body });
  }
  if (!steps.length) return { error: "Add at least one email" };
  const mailboxId = str(b.mailboxId, 40) || null;
  if (mailboxId && !mailboxes.get(mailboxId)) return { error: "Pick a mailbox to send from" };
  return { value: { name, mailboxId, trigger, steps, stopOnReply: b.stopOnReply !== false, active: !!b.active } };
}

// ── background jobs ──────────────────────────────────────────────────────────

/** New mail in a thread: tell whoever it's assigned to, else everyone who works in that mailbox */
export function tellAboutMail(t: Thread, from: string) {
  const m = mailboxes.get(t.mailboxId);
  if (!m) return;
  const to = t.assignedTo ? [t.assignedTo] : db.user.findAll().filter((u) => u.active).map(toPublicUser)
    .filter((u) => userHasApp(u, "email") && (emailRole(u) === "manager" || !m.members || m.members.includes(u.id))).map((u) => u.id);
  void notify(to, { kind: "email", title: `${t.peerName || from}: ${t.subject}`.slice(0, 120), body: (t.snippet ?? "").slice(0, 160), url: `/email?t=${t.id}`, group: `email:${t.id}` });
}

let lastSync = 0;
/** Every minute: read mailboxes (every 2 minutes), send campaign batches, start and send sequence emails */
export async function runEmail() {
  if (!emailOn()) return;
  if (Date.now() - lastSync > 110_000) {
    lastSync = Date.now();
    for (const m of mailboxes.all()) if (m.sync && m.imapHost) await syncMailbox(m, tellAboutMail).catch(() => {});
  }
  await runCampaigns().catch((e) => console.warn("[email] campaigns", e));
  try { startSequences(); } catch (e) { console.warn("[email] sequence triggers", e); }
  await sendSequenceSteps().catch((e) => console.warn("[email] sequences", e));
}

/** Sent this minute, per mailbox, across campaigns and sequences */
const minuteBudget = new Map<string, { at: number; left: number }>();
/** Mailboxes that just refused to send: left alone for a while instead of trying every person on the list */
const resting = new Map<string, number>();
const rest = (m: Mailbox) => resting.set(m.id, Date.now() + 10 * 60_000);
function take(m: Mailbox): boolean {
  if ((resting.get(m.id) ?? 0) > Date.now()) return false;
  const minute = Math.floor(Date.now() / 60_000);
  const b = minuteBudget.get(m.id);
  if (!b || b.at !== minute) minuteBudget.set(m.id, { at: minute, left: m.perMinute });
  const cur = minuteBudget.get(m.id)!;
  if (cur.left <= 0 || mailboxes.sentToday(m.id) >= m.dailyLimit) return false;
  cur.left--;
  return true;
}

export type AudienceMember = { email: string; name: string | null; contactId: string | null; blocked: boolean };
/** Everyone on these lists and in these segments right now, each address once. `blocked` = unsubscribed or bounced. */
export function audienceOf(c: Pick<Campaign, "listIds" | "segmentIds"> & { resendOf?: string | null }): AudienceMember[] {
  const seen = new Map<string, AudienceMember>();
  if (c.resendOf) {
    for (const p of campaigns.notOpened(c.resendOf)) if (!seen.has(p.email)) seen.set(p.email, { ...p, blocked: suppression.has(p.email) });
    return [...seen.values()];
  }
  for (const lid of c.listIds) for (const p of lists.members(lid, "", 1_000_000)) if (!seen.has(p.email)) seen.set(p.email, { email: p.email, name: p.name, contactId: p.contactId, blocked: !!p.suppressed });
  const chosen = c.segmentIds.map((id) => segments.get(id)).filter((s) => !!s);
  if (chosen.length) {
    const people: Person[] = loadPeople("email");
    for (const s of chosen) for (const p of resolveSegment(s.rules, "email", people)) if (!seen.has(p.address)) seen.set(p.address, { email: p.address, name: p.name, contactId: p.contactId, blocked: suppression.has(p.address) });
  }
  return [...seen.values()];
}

/** The campaign's audience, queued once when it starts. Returns how many will get it. */
export function queueCampaign(id: string): number {
  const c = campaigns.get(id);
  if (!c) return 0;
  const people = audienceOf(c), able = people.filter((p) => !p.blocked);
  // A subject test needs its two groups picked at random, not in list order
  if (c.ab) for (let i = able.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [able[i], able[j]] = [able[j], able[i]]; }
  const tested = c.ab ? abSize(able.length, c.ab.percent) * 2 : 0;
  getDb().transaction(() => {
    for (const p of people) if (p.blocked) recipients.add({ campaignId: c.id, email: p.email, name: p.name, contactId: p.contactId, status: "skipped" });
    able.forEach((p, i) => recipients.add({ campaignId: c.id, email: p.email, name: p.name, contactId: p.contactId, ...(c.ab ? (i < tested ? { variant: i % 2 ? "b" : "a" } : { status: "held" }) : {}) }));
  })();
  return able.length;
}

/** The subject this person gets */
const subjectFor = (c: Campaign, r: { variant: string | null }) => (c.ab && (r.variant === "b" || (r.variant === "rest" && c.abWinner === "b")) ? c.ab.subjectB : c.subject);

/** The better subject so far. A tie, or nothing to go by, goes to the first one. */
export function betterSubject(c: Campaign): "a" | "b" {
  const { a, b } = campaigns.variantStats(c.id), m = c.ab?.metric ?? "opened";
  const rate = (s: typeof a) => (s.sent ? s[m] / s.sent : 0);
  return rate(b) > rate(a) ? "b" : "a";
}

/** Nothing left to send now. Done, unless people are waiting for a subject test: then it starts the clock, or picks the winner. */
export function settleCampaign(c: Campaign): "sent" | "waiting" | "winner" {
  if (!c.ab || !campaigns.stats(c.id).held) { campaigns.setStatus(c.id, "sent"); return "sent"; }
  if (!c.abDecideAt) { campaigns.setDecideAt(c.id, new Date(Date.now() + c.ab.hours * 3_600_000).toISOString()); return "waiting"; }
  if (c.abDecideAt > new Date().toISOString()) return "waiting";
  campaigns.setWinner(c.id, betterSubject(c));
  return "winner";
}

export async function runCampaigns() {
  const nowIso = new Date().toISOString();
  for (const c of campaigns.all()) {
    if (c.status === "scheduled" && c.scheduledAt && c.scheduledAt <= nowIso) { queueCampaign(c.id); campaigns.setStatus(c.id, "sending"); c.status = "sending"; }
    if (c.status !== "sending") continue;
    const m = c.mailboxId ? mailboxes.get(c.mailboxId) : null;
    if (!m) { campaigns.setStatus(c.id, "paused"); continue; }
    const batch = recipients.queued(c.id, m.perMinute);
    if (!batch.length) { settleCampaign(c); continue; }
    const max = emailSettings().maxPerWeek;
    for (const r of batch) {
      if (max && (recipients.weekly(r.email).get(r.email) ?? 0) >= max) { recipients.done(r.id, "skipped", `Already got ${max} campaign email${max === 1 ? "" : "s"} this week`); continue; }
      if (!take(m)) break;
      const contact = r.contactId ? db.contact.findById(r.contactId) : null;
      const res = await sendTracked(m, c.body, subjectFor(c, r), { email: r.email, name: r.name ?? contact?.name ?? null, company: contact?.company ?? null }, r);
      if (res instanceof MailboxDown) { rest(m); campaigns.setNote(c.id, `${res.message} Trying again every 10 minutes.`); break; }
      if (res === "sent") campaigns.setNote(c.id, null);
      // Paused by a person (or by too many bounces) while this batch was going out
      if (campaigns.get(c.id)?.status !== "sending") break;
    }
  }
}

/** Looks for new events since each active sequence's watermark and starts people on it */
function startSequences() {
  const crm = enabledModules().includes("crm"), billing = enabledModules().includes("invoice");
  const d = getDb();
  for (const s of sequences.all()) {
    if (!s.active || !s.steps.length) continue;
    const since = s.watermark ?? new Date().toISOString();
    const nowIso = new Date().toISOString();
    type P = { email: string | null; name: string | null; contactId?: string | null; leadId?: string | null; invoiceId?: string | null };
    let people: P[] = [];
    try {
      if (s.trigger.type === "lead_created" && crm)
        people = d.prepare("SELECT email, name, contactId, id AS leadId FROM Lead WHERE createdAt > ? AND createdAt <= ? AND email IS NOT NULL AND email <> ''").all(since, nowIso) as P[];
      else if (s.trigger.type === "lead_stage" && crm)
        people = d.prepare("SELECT email, name, contactId, id AS leadId FROM Lead WHERE stageId = ? AND stageChangedAt > ? AND stageChangedAt <= ? AND email IS NOT NULL AND email <> ''").all(s.trigger.value, since, nowIso) as P[];
      else if (s.trigger.type === "contact_label")
        people = (d.prepare("SELECT email, name, id AS contactId, labels FROM Contact WHERE updatedAt > ? AND updatedAt <= ? AND email IS NOT NULL AND email <> ''").all(since, nowIso) as (P & { labels: string | null })[])
          .filter((c) => { try { return (JSON.parse(c.labels || "[]") as string[]).some((l) => l.toLowerCase() === (s.trigger.value ?? "").toLowerCase()); } catch { return false; } });
      else if (s.trigger.type === "invoice_sent" && billing)
        people = d.prepare("SELECT customerEmail AS email, customerName AS name, contactId, leadId, id AS invoiceId FROM Invoice WHERE type = 'invoice' AND sentAt > ? AND sentAt <= ? AND customerEmail IS NOT NULL AND customerEmail <> ''").all(since, nowIso) as P[];
      else if (s.trigger.type === "invoice_overdue" && billing) {
        // Became overdue since the last look: due date passed, still owing
        const today = businessToday(), from = since.slice(0, 10);
        people = d.prepare("SELECT customerEmail AS email, customerName AS name, contactId, leadId, id AS invoiceId FROM Invoice WHERE type = 'invoice' AND status IN ('sent','partial','overdue') AND paid < total AND dueDate >= ? AND dueDate < ? AND customerEmail IS NOT NULL AND customerEmail <> '' AND archivedAt IS NULL").all(from, today) as P[];
      }
    } catch (e) { console.warn("[email] trigger", s.name, e instanceof Error ? e.message : e); }
    for (const p of people) if (p.email) enrollments.enroll(s, { email: p.email, name: p.name, contactId: p.contactId ?? null, leadId: p.leadId ?? null, invoiceId: p.invoiceId ?? null });
    sequences.setWatermark(s.id, s.trigger.type === "invoice_overdue" ? `${businessToday()}T00:00:00.000Z` : nowIso);
  }
}

async function sendSequenceSteps() {
  const byId = new Map(sequences.all().map((s) => [s.id, s]));
  for (const e of enrollments.due(100)) {
    const s = byId.get(e.sequenceId);
    if (!s || !s.active) continue;
    const step = s.steps[e.step];
    if (!step) { enrollments.advance(e.id, e.step, null); continue; }
    const m = s.mailboxId ? mailboxes.get(s.mailboxId) : mailboxes.all()[0];
    if (!m || !take(m)) continue;
    // The thing that started it has moved on: an overdue invoice got paid
    if (e.invoiceId) {
      try { const inv = getDb().prepare("SELECT paid, total, status FROM Invoice WHERE id = ?").get(e.invoiceId) as { paid: number; total: number; status: string } | undefined;
        if (s.trigger.type === "invoice_overdue" && (!inv || inv.paid >= inv.total || inv.status === "cancelled")) { enrollments.stop(e.id, "paid"); continue; } } catch { /* no billing */ }
    }
    const r = recipients.add({ enrollmentId: e.id, email: e.email, name: e.name, contactId: e.contactId });
    const contact = e.contactId ? db.contact.findById(e.contactId) : null;
    const extra = invoiceValues(e.invoiceId);
    const res = await sendTracked(m, step.body, step.subject, { email: e.email, name: e.name ?? contact?.name ?? null, company: contact?.company ?? null, ...extra }, r);
    // Nobody misses a step because the mailbox was down: this one goes when it's back
    if (res instanceof MailboxDown) { rest(m); recipients.remove(r.id); continue; }
    if (res === "skipped") { enrollments.stop(e.id, "unsubscribed"); continue; }
    const next = s.steps[e.step + 1];
    enrollments.advance(e.id, e.step + 1, next ? new Date(Date.now() + next.wait * (next.unit === "days" ? 86_400_000 : 3_600_000)).toISOString() : null);
  }
}

/** {{invoice_number}}, {{amount_due}}, {{due_date}}, {{invoice_link}} for invoice sequences */
function invoiceValues(id: string | null): Record<string, string> {
  if (!id) return {};
  try {
    const inv = getDb().prepare("SELECT number, total, paid, dueDate, publicToken FROM Invoice WHERE id = ?").get(id) as { number: string; total: number; paid: number; dueDate: string | null; publicToken: string } | undefined;
    if (!inv) return {};
    const due = Math.max(0, inv.total - inv.paid) / 100;
    return {
      invoice_number: inv.number, amount_due: `₹${due.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`,
      due_date: inv.dueDate ? new Date(inv.dueDate + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "",
      invoice_link: `${appUrl()}/i/${inv.publicToken}`,
    };
  } catch { return {}; }
}

export const emailUsers = () => db.user.findAll().filter((u) => u.active).map(toPublicUser).filter((u) => userHasApp(u, "email")).map((u) => ({ id: u.id, name: u.name, role: emailRole(u) }));
export { cleanAddr, emailSettings };
