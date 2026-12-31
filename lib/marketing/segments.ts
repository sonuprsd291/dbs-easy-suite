/**
 * Segments: saved filters over the shared customer list, worked out fresh every time they are used. Nobody is copied
 * into a segment, so a lead that moves stage or a customer who pays joins or leaves by itself.
 *
 * Shared by the marketing apps. `channel` decides who counts as one person: the same email address for email, the same
 * number for WhatsApp.
 */
import { createId } from "@paralleldrive/cuid2";
import { getDb } from "@/lib/db";
import { parseTags } from "@/lib/tags";
import { enabledModules } from "@/lib/licence";
import { optedInSet } from "@/lib/wa-consent";
import { FIELDS, fieldDef, type FieldDef, type Rule, type SegmentRules } from "./fields";

export type Channel = "email" | "whatsapp";
export type Segment = { id: string; name: string; rules: SegmentRules; createdAt: string; updatedAt: string };
type LeadFacts = { id: string; stageId: string; stageType: string; source: string; owners: string[]; tags: string[]; createdAt: number; value: number };
export type Person = {
  address: string; name: string | null; company: string | null; contactId: string | null; leadId: string | null;
  labels: string[]; contactCreated: number | null; leads: LeadFacts[];
  paid: number; lastPaid: number | null; opened: number | null; clicked: number | null; chatted: number | null; waRead: number | null; waReplied: number | null; waIn: boolean;
};

let ready = false;
function sdb() {
  const d = getDb();
  if (!ready) {
    d.exec("CREATE TABLE IF NOT EXISTS MarketingSegment (id TEXT PRIMARY KEY, name TEXT NOT NULL, rules TEXT NOT NULL, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL)");
    ready = true;
  }
  return d;
}

/** Times are stored as ISO, or as SQLite's "2026-01-31 10:00:00", which is UTC too */
export const toMs = (t: string | null | undefined): number | null => {
  if (!t) return null;
  const n = Date.parse(/^\d{4}-\d\d-\d\d \d/.test(t) ? `${t.replace(" ", "T")}Z` : t);
  return Number.isFinite(n) ? n : null;
};
export const emailKey = (e: string | null | undefined) => { const t = (e ?? "").trim().toLowerCase(); return /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[a-z0-9-]{2,}$/.test(t) ? t : null; };
/** The last ten digits, the same key Contacts are matched by */
export const phoneKey = (p: string | null | undefined) => { const t = (p ?? "").replace(/\D/g, "").slice(-10); return t.length === 10 ? t : null; };

const latest = (a: number | null, b: number | null) => (a == null ? b : b == null ? a : Math.max(a, b));
const has = (table: string) => !!getDb().prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);

/** Everyone reachable on a channel, with what we know about them from the apps that are on */
export function loadPeople(channel: Channel): Person[] {
  const d = getDb(), mods = enabledModules() as string[];
  const keyOf = channel === "email" ? emailKey : phoneKey;
  const people = new Map<string, Person>();
  const byContact = new Map<string, Person>(), byLead = new Map<string, Person>(), byEmail = new Map<string, Person>(), byPhone = new Map<string, Person>();
  const person = (key: string, address: string) => {
    let p = people.get(key);
    if (!p) people.set(key, p = { address, name: null, company: null, contactId: null, leadId: null, labels: [], contactCreated: null, leads: [], paid: 0, lastPaid: null, opened: null, clicked: null, chatted: null, waRead: null, waReplied: null, waIn: false });
    return p;
  };
  const known = (p: Person, email: string | null, phone: string | null) => {
    const e = emailKey(email), n = phoneKey(phone);
    if (e && !byEmail.has(e)) byEmail.set(e, p);
    if (n && !byPhone.has(n)) byPhone.set(n, p);
  };

  type C = { id: string; name: string; email: string | null; phone: string | null; company: string | null; labels: string | null; createdAt: string };
  // Contacts that exist only because of sample leads are samples too
  const samples = new Set((d.prepare("SELECT contactId FROM Lead WHERE contactId IS NOT NULL GROUP BY contactId HAVING MIN(isDemo) = 1").all() as { contactId: string }[]).map((r) => r.contactId));
  for (const c of d.prepare("SELECT id, name, email, phone, company, labels, createdAt FROM Contact ORDER BY createdAt").all() as C[]) {
    const raw = channel === "email" ? c.email : c.phone, key = keyOf(raw);
    if (!key || samples.has(c.id)) continue;
    const p = person(key, channel === "email" ? key : raw!);
    p.name ??= c.name; p.company ??= c.company; p.contactId ??= c.id; p.contactCreated ??= toMs(c.createdAt);
    p.labels.push(...parseTags(c.labels).map((x) => x.toLowerCase()));
    byContact.set(c.id, p);
    known(p, c.email, c.phone);
  }

  if (mods.includes("crm")) {
    type L = { id: string; name: string; email: string | null; phone: string | null; company: string | null; contactId: string | null; stageId: string; stageType: string | null; source: string | null; assignedTo: string | null; coOwners: string | null; tags: string | null; createdAt: string; value: number };
    for (const l of d.prepare(`SELECT l.id, l.name, l.email, l.phone, l.company, l.contactId, l.stageId, s.type AS stageType, l.source, l.assignedTo, l.coOwners, l.tags, l.createdAt, l.value
      FROM Lead l LEFT JOIN Stage s ON s.id = l.stageId WHERE l.isDemo = 0 ORDER BY l.createdAt DESC`).all() as L[]) {
      const raw = channel === "email" ? l.email : l.phone, key = keyOf(raw);
      const p = (l.contactId ? byContact.get(l.contactId) : undefined) ?? (key ? person(key, channel === "email" ? key : raw!) : null);
      if (!p) continue;
      p.name ??= l.name; p.company ??= l.company; p.leadId ??= l.id;
      p.leads.push({ id: l.id, stageId: l.stageId, stageType: l.stageType ?? "open", source: (l.source ?? "").toLowerCase(), owners: [l.assignedTo ?? "none", ...parseTags(l.coOwners)],
        tags: parseTags(l.tags).map((t) => t.toLowerCase()), createdAt: toMs(l.createdAt) ?? 0, value: l.value || 0 });
      byLead.set(l.id, p);
      if (l.contactId && !byContact.has(l.contactId)) { byContact.set(l.contactId, p); p.contactId ??= l.contactId; }
      known(p, l.email, l.phone);
    }
    for (const r of d.prepare("SELECT c.phone, c.leadId, MAX(m.createdAt) AS at FROM Conversation c JOIN Message m ON m.conversationId = c.id WHERE c.channel = 'whatsapp' AND m.direction = 'inbound' GROUP BY c.id").all() as { phone: string; leadId: string | null; at: string }[]) {
      const p = (r.leadId ? byLead.get(r.leadId) : undefined) ?? byPhone.get(phoneKey(r.phone) ?? "");
      if (p) p.chatted = latest(p.chatted, toMs(r.at));
    }
  }

  if (mods.includes("invoice") && has("InvoicePayment")) {
    // amount + tds is what settled the bill; money taken as an advance counts once it is put against an invoice
    for (const r of d.prepare(`SELECT i.contactId, i.leadId, i.customerEmail, i.customerPhone, SUM(p.amount + p.tds) AS paid, MAX(p.paidOn) AS last
      FROM InvoicePayment p JOIN Invoice i ON i.id = p.invoiceId WHERE i.type = 'invoice' AND i.status <> 'cancelled' GROUP BY i.id`).all() as { contactId: string | null; leadId: string | null; customerEmail: string | null; customerPhone: string | null; paid: number; last: string }[]) {
      const p = (r.contactId ? byContact.get(r.contactId) : undefined) ?? (r.leadId ? byLead.get(r.leadId) : undefined)
        ?? byEmail.get(emailKey(r.customerEmail) ?? "") ?? byPhone.get(phoneKey(r.customerPhone) ?? "");
      if (p) { p.paid += r.paid / 100; p.lastPaid = latest(p.lastPaid, toMs(r.last)); }
    }
  }

  if (mods.includes("email") && has("EmailRecipient")) {
    for (const r of d.prepare("SELECT email, MAX(openedAt) AS o, MAX(clickedAt) AS c FROM EmailRecipient WHERE openedAt IS NOT NULL GROUP BY email").all() as { email: string; o: string | null; c: string | null }[]) {
      const p = byEmail.get(r.email);
      if (p) { p.opened = latest(p.opened, toMs(r.o)); p.clicked = latest(p.clicked, toMs(r.c)); }
    }
  }

  if (mods.includes("whatsapp")) {
    for (const r of d.prepare("SELECT phone, MAX(COALESCE(readAt, CASE WHEN status = 'read' THEN sentAt END)) AS r, MAX(repliedAt) AS a FROM BroadcastRecipient WHERE status = 'read' OR repliedAt IS NOT NULL GROUP BY phone").all() as { phone: string; r: string | null; a: string | null }[]) {
      const p = byPhone.get(phoneKey(r.phone) ?? "");
      if (p) { p.waRead = latest(p.waRead, latest(toMs(r.r), toMs(r.a))); p.waReplied = latest(p.waReplied, toMs(r.a)); }
    }
    for (const w of optedInSet()) { const p = byPhone.get(phoneKey(w) ?? ""); if (p) p.waIn = true; }
  }
  return [...people.values()];
}

const DAY = 86_400_000;
const list = (r: Rule) => (Array.isArray(r.value) ? r.value.map((v) => v.toLowerCase()) : []);
const num = (r: Rule) => (typeof r.value === "number" ? r.value : NaN);
const days = (r: Rule, at: number | null, now: number) => at != null && (r.op === "within" ? at >= now - num(r) * DAY : at < now - num(r) * DAY);
const money = (r: Rule, v: number) => (r.op === "gte" ? v >= num(r) : v <= num(r));

/** One lead against one rule, ignoring "none of" (the caller turns that around) */
function leadFits(r: Rule, l: LeadFacts, now: number): boolean {
  switch (r.field) {
    case "stage": return list(r).includes(l.stageId.toLowerCase());
    case "stage_type": return list(r).includes(l.stageType);
    case "source": return list(r).includes(l.source);
    case "tag": return list(r).some((t) => l.tags.includes(t));
    case "owner": return l.owners.some((o) => list(r).includes(o.toLowerCase()));
    case "lead_created": return days(r, l.createdAt, now);
    case "lead_value": return money(r, l.value);
  }
  return false;
}
function personFits(r: Rule, p: Person, now: number): boolean {
  /** "Not in the last N days" includes never */
  const recent = (at: number | null) => { const yes = at != null && at >= now - num(r) * DAY; return r.op === "within" ? yes : !yes; };
  switch (r.field) {
    case "label": { const any = list(r).some((x) => p.labels.includes(x)); return r.op === "in" ? any : !any; }
    case "contact_created": return days(r, p.contactCreated, now);
    case "bought": return r.op === "yes" ? p.paid > 0 : p.paid <= 0;
    case "paid_total": return money(r, p.paid);
    case "last_paid": return days(r, p.lastPaid, now);
    case "email_opened": return recent(p.opened);
    case "email_clicked": return recent(p.clicked);
    case "chatted": return recent(p.chatted);
    case "wa_read": return recent(p.waRead);
    case "wa_replied": return recent(p.waReplied);
    case "wa_consent": return r.op === "yes" ? p.waIn : !p.waIn;
  }
  return false;
}

/**
 * Does this person fit? With "all", the lead rules must fit one and the same lead ("source is Meta" and "stage is Won"
 * means a Meta lead that was won), while "is none of" must hold for every lead they have.
 */
export function matches(p: Person, s: SegmentRules, now = Date.now()): boolean {
  if (!s.rules.length) return false;
  const noLead = (r: Rule) => !p.leads.some((l) => leadFits(r, l, now));
  const isLead = (r: Rule) => !!fieldDef(r.field)?.lead;
  if (s.match === "any") return s.rules.some((r) => (!isLead(r) ? personFits(r, p, now) : r.op === "not_in" ? noLead(r) : p.leads.some((l) => leadFits(r, l, now))));
  const same = s.rules.filter((r) => isLead(r) && r.op !== "not_in");
  return s.rules.every((r) => (isLead(r) ? r.op !== "not_in" || noLead(r) : personFits(r, p, now)))
    && (!same.length || p.leads.some((l) => same.every((r) => leadFits(r, l, now))));
}

/** Fields whose app is on. `apps` narrows it to what one person may open. */
export const usableFields = (can: (app: string) => boolean = () => true): FieldDef[] => {
  const mods = enabledModules() as string[];
  return FIELDS.filter((f) => !f.needs || (mods.includes(f.needs) && can(f.needs)));
};

/** Who is in it now. A filter that relies on an app that's been switched off matches nobody, never everybody. */
export function resolveSegment(rules: SegmentRules, channel: Channel, people = loadPeople(channel)): Person[] {
  const ok = new Set(usableFields().map((f) => f.id));
  if (rules.rules.some((r) => !ok.has(r.field))) return [];
  const now = Date.now();
  return people.filter((p) => matches(p, rules, now));
}

/** Rules from a request, checked. */
export function cleanRules(input: unknown, fields: FieldDef[]): { error: string } | { value: SegmentRules } {
  const o = (input && typeof input === "object" ? input : {}) as { match?: unknown; rules?: unknown };
  const rules: Rule[] = [];
  for (const x of (Array.isArray(o.rules) ? o.rules : []).slice(0, 20)) {
    const r = (x ?? {}) as Record<string, unknown>;
    const f = fields.find((k) => k.id === r.field);
    if (!f) return { error: "One of the filters isn't available" };
    const op = f.ops.find((k) => k.id === r.op)?.id;
    if (!op) return { error: `Pick how to compare "${f.label}"` };
    if (f.kind === "yesno") { rules.push({ field: f.id, op }); continue; }
    if (f.kind === "list") {
      const v = Array.isArray(r.value) ? [...new Set(r.value.map((k) => String(k).trim().slice(0, 100)).filter(Boolean))].slice(0, 100) : [];
      if (!v.length) return { error: `Pick at least one choice for "${f.label}"` };
      rules.push({ field: f.id, op, value: v });
      continue;
    }
    const n = r.value === "" || r.value == null ? NaN : Number(r.value);
    if (!Number.isFinite(n) || n < 0 || (f.kind === "days" && (n < 1 || n > 3650))) return { error: f.kind === "days" ? `Enter a number of days (1 to 3650) for "${f.label}"` : `Enter an amount for "${f.label}"` };
    rules.push({ field: f.id, op, value: f.kind === "days" ? Math.round(n) : n });
  }
  if (!rules.length) return { error: "Add at least one filter" };
  return { value: { match: o.match === "any" ? "any" : "all", rules } };
}

type Row = Omit<Segment, "rules"> & { rules: string };
const toSegment = (r: Row): Segment => ({ ...r, rules: JSON.parse(r.rules) as SegmentRules });
export const segments = {
  all: () => (sdb().prepare("SELECT * FROM MarketingSegment ORDER BY createdAt DESC").all() as Row[]).map(toSegment),
  get: (id: string) => { const r = sdb().prepare("SELECT * FROM MarketingSegment WHERE id = ?").get(id) as Row | undefined; return r ? toSegment(r) : null; },
  save(v: { id?: string; name: string; rules: SegmentRules }): Segment {
    const id = v.id ?? createId(), at = new Date().toISOString();
    sdb().prepare("INSERT INTO MarketingSegment (id, name, rules, createdAt, updatedAt) VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, rules = excluded.rules, updatedAt = excluded.updatedAt")
      .run(id, v.name, JSON.stringify(v.rules), at, at);
    return this.get(id)!;
  },
  remove: (id: string) => sdb().prepare("DELETE FROM MarketingSegment WHERE id = ?").run(id),
};

/** The name of something waiting to go out to this segment, in any app. It must be changed before the segment can be deleted. */
export function segmentInUse(id: string): string | null {
  const d = getDb();
  const uses = (raw: string | null, pick: (o: never) => unknown) => { try { const l = pick(JSON.parse(raw || "[]") as never); return Array.isArray(l) && l.includes(id); } catch { return false; } };
  if (has("EmailCampaign")) {
    const c = (d.prepare("SELECT name, segmentIds AS s FROM EmailCampaign WHERE status = 'scheduled'").all() as { name: string; s: string }[]).find((x) => uses(x.s, (o) => o));
    if (c) return c.name;
  }
  type A = { segmentIds?: string[]; excludeIds?: string[] };
  return (d.prepare("SELECT name, audience AS a FROM Broadcast WHERE status = 'scheduled'").all() as { name: string; a: string }[])
    .find((x) => uses(x.a, (o: A) => [...(o.segmentIds ?? []), ...(o.excludeIds ?? [])]))?.name ?? null;
}
