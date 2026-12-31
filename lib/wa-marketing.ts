/**
 * DBS Easy WhatsApp: drafts, live audiences, send times and results. The sending itself, the delivery ticks and the
 * replies are the CRM's own (lib/broadcast.ts), so both use one connection, one history and one opt-out list.
 */
import { createId } from "@paralleldrive/cuid2";
import { NextRequest, NextResponse } from "next/server";
import db, { getDb, type PublicUser } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { userHasApp } from "@/lib/apps";
import { enabledModules } from "@/lib/licence";
import { counts, startWorker, waNumber, type BroadcastRow, type BroadcastTemplate, type Counts } from "@/lib/broadcast";
import { optedInSet, optedOutSet } from "@/lib/wa-consent";
import { cappedSet, quietNow, waSettings } from "@/lib/wa-marketing-rules";
import { loadPeople, phoneKey, resolveSegment, segments, toMs, type Person } from "@/lib/marketing/segments";
import { acted, credit, opened, type Results, type Touch } from "@/lib/marketing/attribution";
import { loadOutcomes, personKeys } from "@/lib/marketing/outcomes";

/** Signed in with WhatsApp. Whoever an admin gives the app to can use all of it (see ASK_FIRST in lib/apps.ts). */
export function requireWa(req: NextRequest): { user: PublicUser } | { error: NextResponse } {
  const auth = requireUser(req);
  if ("error" in auth) return auth;
  if (!enabledModules().includes("whatsapp")) return { error: bad("WhatsApp is switched off", 404) };
  if (!userHasApp(auth.user, "whatsapp")) return { error: bad("You don't have access to WhatsApp", 403) };
  return { user: auth.user };
}
export const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
export const notFound = () => bad("Not found", 404);

// ---- Broadcasts ----

/** People from an earlier broadcast, by what they did with it */
export const FOLLOW = ["not_read", "read", "replied", "button", "failed"] as const;
export type Follow = { id: string; group: (typeof FOLLOW)[number]; button?: string };
export type WaAudience = { everyone: boolean; segmentIds: string[]; excludeIds: string[]; optedInOnly: boolean; follow: Follow | null };
export type WaBroadcast = Omit<BroadcastRow, "template" | "audience"> & { template: BroadcastTemplate; audience: WaAudience };

const NO_TEMPLATE: BroadcastTemplate = { name: "", language: "en", params: [] };
const obj = (raw: string) => { try { const v = JSON.parse(raw); return v && typeof v === "object" ? v : {}; } catch { return {}; } };
const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map(String).filter(Boolean))].slice(0, 100) : []);

export function cleanWaAudience(v: unknown): WaAudience {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const f = (o.follow && typeof o.follow === "object" ? o.follow : null) as Record<string, unknown> | null;
  const group = FOLLOW.find((g) => g === f?.group);
  return {
    everyone: o.everyone === true, segmentIds: ids(o.segmentIds), excludeIds: ids(o.excludeIds), optedInOnly: o.optedInOnly === true,
    follow: f && group && typeof f.id === "string" ? { id: f.id, group, ...(group === "button" ? { button: String(f.button ?? "").slice(0, 100) } : {}) } : null,
  };
}
export function cleanTemplate(v: unknown): { error: string } | { value: BroadcastTemplate } {
  const t = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const name = typeof t.name === "string" ? t.name.trim() : "";
  if (name && !/^[a-z0-9_]{1,512}$/.test(name)) return { error: "Pick an approved template" };
  return { value: { name, language: typeof t.language === "string" && t.language ? t.language.slice(0, 10) : "en", params: (Array.isArray(t.params) ? t.params : []).slice(0, 10).map((x) => String(x ?? "").slice(0, 300)) } };
}

const toRow = (r: BroadcastRow): WaBroadcast => ({ ...r, template: { ...NO_TEMPLATE, ...obj(r.template) }, audience: cleanWaAudience(obj(r.audience)) });
export const broadcasts = {
  /** All of them, the ones sent from the CRM before this app was on included */
  all: (limit = 200) => (getDb().prepare("SELECT * FROM Broadcast WHERE app IS NOT 'sequence' ORDER BY createdAt DESC LIMIT ?").all(limit) as BroadcastRow[]).map(toRow),
  get: (id: string) => { const r = getDb().prepare("SELECT * FROM Broadcast WHERE id = ? AND app IS NOT 'sequence'").get(id) as BroadcastRow | undefined; return r ? toRow(r) : null; },
  create(v: { name: string; template?: BroadcastTemplate; audience?: WaAudience; userId: string }): WaBroadcast {
    const id = createId(), now = new Date().toISOString();
    getDb().prepare("INSERT INTO Broadcast (id, name, template, audience, status, total, createdBy, createdAt, updatedAt, app) VALUES (?, ?, ?, ?, 'draft', 0, ?, ?, ?, 'whatsapp')")
      .run(id, v.name, JSON.stringify(v.template ?? NO_TEMPLATE), JSON.stringify(v.audience ?? cleanWaAudience(null)), v.userId, now, now);
    return this.get(id)!;
  },
  update(id: string, v: { name?: string; template?: BroadcastTemplate; audience?: WaAudience }) {
    const b = this.get(id)!;
    getDb().prepare("UPDATE Broadcast SET name = ?, template = ?, audience = ?, updatedAt = ? WHERE id = ? AND status IN ('draft', 'scheduled')")
      .run(v.name ?? b.name, JSON.stringify(v.template ?? b.template), JSON.stringify(v.audience ?? b.audience), new Date().toISOString(), id);
    return this.get(id)!;
  },
  /** Moves it on only from the states given, so two clicks (or two tabs) can't start it twice */
  move(id: string, from: BroadcastRow["status"][], to: BroadcastRow["status"], extra: { scheduledAt?: string | null; note?: string | null } = {}): boolean {
    return getDb().prepare(`UPDATE Broadcast SET status = ?, note = ?, scheduledAt = COALESCE(?, scheduledAt), updatedAt = ? WHERE id = ? AND status IN (${from.map(() => "?").join(",")})`)
      .run(to, extra.note ?? null, extra.scheduledAt ?? null, new Date().toISOString(), id, ...from).changes > 0;
  },
  remove(id: string) {
    const d = getDb();
    d.transaction(() => { d.prepare("DELETE FROM BroadcastRecipient WHERE broadcastId = ?").run(id); d.prepare("DELETE FROM Broadcast WHERE id = ?").run(id); })();
  },
};

/** What stops this broadcast from going out, or null when it's ready */
export function notReady(b: WaBroadcast): string | null {
  if (!b.template.name) return "Pick an approved template first";
  if (b.template.params.some((p) => !p.trim())) return "Fill in every value in the template";
  if (!b.audience.everyone && !b.audience.segmentIds.length && !b.audience.follow) return "Pick who gets it";
  if (b.audience.segmentIds.some((s) => !segments.get(s)) || b.audience.excludeIds.some((s) => !segments.get(s))) return "One of the segments was deleted. Check who gets it";
  return null;
}

// ---- Who gets it ----

export type Reach = { recipients: { phone: string; name: string | null; company: string | null; leadId: string | null; contactId: string | null }[]; skipped: { noPhone: number; optedOut: number; notOptedIn: number; tooMany: number } };
const GROUP_SQL: Record<Follow["group"], string> = {
  not_read: "status IN ('sent', 'delivered') AND repliedAt IS NULL", read: "status = 'read' AND repliedAt IS NULL",
  replied: "repliedAt IS NOT NULL", button: "button = @button", failed: "status = 'failed'",
};

/** `cap` = leave out people who had their share of broadcasts this week */
export function reachOf(a: WaAudience, cap = true): Reach {
  const people = loadPeople("whatsapp");
  const picked = new Map<string, { raw: string; person: Person | undefined }>();
  const add = (raw: string, person: Person | undefined) => { const k = phoneKey(raw) ?? raw; if (!picked.has(k)) picked.set(k, { raw, person }); };
  if (a.follow) {
    const byPhone = new Map(people.map((p) => [phoneKey(p.address), p]));
    const rows = getDb().prepare(`SELECT phone FROM BroadcastRecipient WHERE broadcastId = @id AND ${GROUP_SQL[a.follow.group]}`)
      .all({ id: a.follow.id, ...(a.follow.group === "button" ? { button: a.follow.button ?? "" } : {}) }) as { phone: string }[];
    for (const r of rows) add(r.phone, byPhone.get(phoneKey(r.phone)));
  } else if (a.everyone) for (const p of people) add(p.address, p);
  else for (const id of a.segmentIds) { const s = segments.get(id); if (s) for (const p of resolveSegment(s.rules, "whatsapp", people)) add(p.address, p); }
  for (const id of a.excludeIds) { const s = segments.get(id); if (s) for (const p of resolveSegment(s.rules, "whatsapp", people)) picked.delete(phoneKey(p.address)!); }

  const out = optedOutSet(), yes = a.optedInOnly ? optedInSet() : null, capped = cappedSet(cap ? waSettings().maxPerWeek : 0);
  const r: Reach = { recipients: [], skipped: { noPhone: 0, optedOut: 0, notOptedIn: 0, tooMany: 0 } };
  for (const { raw, person: p } of picked.values()) {
    const phone = waNumber(raw);
    if (!phone) r.skipped.noPhone++;
    else if (out.has(phone)) r.skipped.optedOut++;
    else if (yes && !yes.has(phone)) r.skipped.notOptedIn++;
    else if (capped.has(phone)) r.skipped.tooMany++;
    else r.recipients.push({ phone, name: p?.name ?? null, company: p?.company ?? null, leadId: p?.leadId ?? null, contactId: p?.contactId ?? null });
  }
  return r;
}

export const MAX_PEOPLE = 20_000;
/** Work out who gets it now, and start sending. Returns how many people, or why not. */
export function start(id: string, from: BroadcastRow["status"][]): { queued: number } | { error: string } {
  const b = broadcasts.get(id);
  if (!b || !from.includes(b.status)) return { error: "This broadcast has already gone" };
  const why = notReady(b);
  if (why) return { error: why };
  const { recipients } = reachOf(b.audience);
  if (!recipients.length) return { error: "Nobody matches right now" };
  if (recipients.length > MAX_PEOPLE) return { error: `That's over ${MAX_PEOPLE.toLocaleString("en-IN")} people. Split it into smaller segments` };
  const d = getDb(), now = new Date().toISOString();
  d.transaction(() => {
    d.prepare("UPDATE Broadcast SET status = 'sending', total = ?, startedAt = ?, note = NULL, updatedAt = ? WHERE id = ?").run(recipients.length, now, now, id);
    const ins = d.prepare("INSERT INTO BroadcastRecipient (id, broadcastId, leadId, contactId, name, company, phone) VALUES (?, ?, ?, ?, ?, ?, ?)");
    for (const r of recipients) ins.run(createId(), id, r.leadId, r.contactId, r.name, r.company, r.phone);
  })();
  startWorker(id);
  return { queued: recipients.length };
}

/** Every minute: start what's due, and carry on with anything a restart or quiet hours interrupted. */
export function runWaMarketing(now = Date.now()) {
  const d = getDb();
  for (const b of d.prepare("SELECT id, scheduledAt FROM Broadcast WHERE status = 'scheduled' AND scheduledAt <= ?").all(new Date(now).toISOString()) as { id: string; scheduledAt: string }[]) {
    // An offer that's hours late may no longer be true: ask instead of sending it
    if (now - Date.parse(b.scheduledAt) > 6 * 3600e3) { broadcasts.move(b.id, ["scheduled"], "draft", { note: "This wasn't sent: the suite was off at the time you set. Send it now, or pick a new time." }); continue; }
    const r = start(b.id, ["scheduled"]);
    if ("error" in r) broadcasts.move(b.id, ["scheduled"], "draft", { note: `This wasn't sent: ${r.error}.` });
  }
  if (quietNow(waSettings(), now)) return;
  for (const b of d.prepare("SELECT id FROM Broadcast WHERE status = 'sending' AND app = 'whatsapp'").all() as { id: string }[]) startWorker(b.id);
}

// ---- Results ----

export type WaStats = Counts & { total: number; optedOut: number; buttons: { text: string; people: number }[]; cost: Cost };
/** `rupees` before GST, for the `charged` messages we have a rate for; `unknown` = charged without one */
export type Cost = { rupees: number; charged: number; unknown: number };
export const costFor = (id: string): Cost => getDb().prepare("SELECT COALESCE(SUM(cost), 0) AS rupees, COALESCE(SUM(charged), 0) AS charged, COALESCE(SUM(charged = 1 AND cost IS NULL), 0) AS unknown FROM BroadcastRecipient WHERE broadcastId = ?").get(id) as Cost;
export function statsOf(b: Pick<WaBroadcast, "id" | "total">): WaStats {
  const d = getDb();
  return {
    ...counts(b.id), total: b.total,
    optedOut: (d.prepare("SELECT COUNT(*) AS n FROM BroadcastRecipient WHERE broadcastId = ? AND optedOutAt IS NOT NULL").get(b.id) as { n: number }).n,
    buttons: d.prepare("SELECT button AS text, COUNT(*) AS people FROM BroadcastRecipient WHERE broadcastId = ? AND button IS NOT NULL GROUP BY button ORDER BY people DESC").all(b.id) as { text: string; people: number }[],
    cost: costFor(b.id),
  };
}

const SHOW: Record<string, string> = {
  all: "1", read: "status = 'read'", not_read: "status IN ('sent', 'delivered')", replied: "repliedAt IS NOT NULL",
  opted_out: "optedOutAt IS NOT NULL", failed: "status IN ('failed', 'skipped')", queued: "status = 'queued'",
};
export type WaRecipient = { id: string; leadId: string | null; name: string | null; phone: string; status: string; error: string | null; sentAt: string | null; readAt: string | null; repliedAt: string | null; button: string | null; optedOutAt: string | null };
export const recipientsOf = (id: string, show: string, limit = 300) => getDb().prepare(`SELECT id, leadId, name, phone, status, error, sentAt, readAt, repliedAt, button, optedOutAt FROM BroadcastRecipient
  WHERE broadcastId = ? AND ${SHOW[show] ?? SHOW.all} ORDER BY sentAt IS NULL, sentAt DESC, rowid LIMIT ?`).all(id, limit) as WaRecipient[];

/** One message of a series (or a broadcast, which has only one) */
export const messageKey = (broadcastId: string, stepId: string | null) => `${broadcastId}|${stepId ?? ""}`;
/** Everyone who read or answered a message, for giving it the credit */
function readTouches(perMessage = false): { touches: Touch[]; since: number } {
  const rows = getDb().prepare(`SELECT r.broadcastId, r.stepId, r.phone, r.contactId, COALESCE(r.readAt, CASE WHEN r.status = 'read' THEN r.sentAt END) AS readAt, r.repliedAt
    FROM BroadcastRecipient r WHERE r.optedOutAt IS NULL AND (r.status = 'read' OR r.repliedAt IS NOT NULL)`).all() as { broadcastId: string; stepId: string | null; phone: string; contactId: string | null; readAt: string | null; repliedAt: string | null }[];
  const touches: Touch[] = [];
  let since = Infinity;
  for (const r of rows) {
    const keys = personKeys(r);
    for (const [at, make] of [[r.readAt, opened], [r.repliedAt, acted]] as const) {
      const t = toMs(at);
      if (t != null) { touches.push(make(perMessage ? messageKey(r.broadcastId, r.stepId) : r.broadcastId, keys, t)); since = Math.min(since, t); }
    }
  }
  return { touches, since };
}

let cache: { at: number; map: Map<string, Results> } | null = null;
/** What each broadcast led to, by its id, credited as in lib/marketing/attribution.ts. Worked out at most once a minute. */
export function waResults(fresh = false): Map<string, Results> {
  if (!fresh && cache && Date.now() - cache.at < 60_000) return cache.map;
  const { touches, since } = readTouches();
  const map = touches.length ? credit(touches, loadOutcomes(since)) : new Map<string, Results>();
  cache = { at: Date.now(), map };
  return map;
}

/** The same, for the leads, won deals and invoices of one period only, whenever the message itself went. `perMessage` = by messageKey */
export function periodResults(from: number, to: number, perMessage = false): Map<string, Results> {
  const { touches, since } = readTouches(perMessage);
  return touches.length ? credit(touches, loadOutcomes(Math.max(since, from)).filter((o) => o.at <= to)) : new Map();
}

/** Is a chat with these people open to this person in the CRM? */
export const canOpenChats = (u: PublicUser) => enabledModules().includes("crm") && userHasApp(u, "crm");
export const userName = (id: string | null) => (id ? db.user.findById(id)?.name ?? null : null);
