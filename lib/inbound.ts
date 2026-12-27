import crypto from "crypto";
import type { NextRequest } from "next/server";
import db from "./db";
import { clientIp } from "./auth";
import { fireConversions } from "./conversions";
import { leadAudience, notify } from "./notifications";
import { mergeEnquiry, oneOpenLeadOn, openLeadForPhone } from "./one-open-lead";
import { emailTeam } from "./notify";
import { autoAssign } from "./assign";
import { applyFieldRules } from "./field-rules";
import { normaliseInbound, readBody } from "./tracking";
import { cleanTags } from "./tags";

export type InboundResult =
  | { ok: true; id: string; spam?: boolean }
  | { ok: false; status: number; error: string };

// ── Rate limit for public (browser) submissions ─────────────────────────────
const hits = new Map<string, { count: number; until: number }>();
let cleanupAfter = 0;
export function publicRateLimited(ip: string, max = 20, windowMs = 10 * 60 * 1000): boolean {
  const now = Date.now();
  if (now >= cleanupAfter) {
    for (const [key, entry] of hits) if (entry.until <= now) hits.delete(key);
    cleanupAfter = now + 60_000;
  }
  const entry = hits.get(ip);
  if (entry && entry.until > now) {
    if (entry.count >= max) return true;
    entry.count++;
    return false;
  }
  if (!entry && hits.size >= 5000) return true;
  hits.set(ip, { count: 1, until: now + windowMs });
  return false;
}

// ── API key for server-to-server senders (Gravity Forms, Zapier, custom backends) ─
export function getInboundKey(): string {
  let key = db.settings.get("inbound.key");
  if (!key) {
    key = `crm_${crypto.randomBytes(24).toString("base64url")}`;
    db.settings.set("inbound.key", key);
  }
  return key;
}

export function rotateInboundKey(): string {
  db.settings.delete("inbound.key");
  return getInboundKey();
}

export function keyMatches(given: string | null | undefined): boolean {
  const key = db.settings.get("inbound.key");
  if (!given || !key || given.length !== key.length) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(key);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Fingerprint of a submission from a trusted sender, to recognise a retry whose first answer got lost. The submission ID
 * alone isn't enough: "cf7_12" exists on every website, so everything else that was sent has to be the same too.
 */
function submissionHash(raw: Record<string, unknown>): string | null {
  if (typeof raw.event_id !== "string" || !raw.event_id.trim()) return null;
  const sent = Object.entries(raw).filter(([k]) => k !== "key").sort(([a], [b]) => (a < b ? -1 : 1));
  return crypto.createHash("sha256").update(JSON.stringify(sent)).digest("hex");
}

/**
 * Where a form wants its leads to go, sent by trusted senders only (API key: the WordPress plugin, Zapier…):
 * `tags` (list or "a, b"), `stage` (stage id or name) and `assign_to` (teammate id or email).
 * Taken out of the body so they never land in the lead's extra fields.
 */
export type InboundRoute = { tags: string[]; stage: string; assignTo: string; wa: { name: string; language: string; params: string[] } | null };
function takeRoute(raw: Record<string, unknown>): InboundRoute {
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
  const tagsRaw = raw.tags ?? raw.lead_tags;
  const tags = Array.isArray(tagsRaw) ? tagsRaw.map(str) : str(tagsRaw).split(",");
  // A WhatsApp template to send the customer right away: { name, language, params: [...] } (object or JSON text)
  let wa: InboundRoute["wa"] = null;
  try {
    const w = typeof raw.wa_template === "string" ? JSON.parse(raw.wa_template) : raw.wa_template;
    if (w && typeof w === "object" && typeof w.name === "string" && /^[a-z0-9_]{1,512}$/.test(w.name)) {
      wa = { name: w.name, language: typeof w.language === "string" && /^[a-zA-Z_]{2,10}$/.test(w.language) ? w.language : "en", params: Array.isArray(w.params) ? w.params.slice(0, 10).map((x: unknown) => str(x).slice(0, 500)) : [] };
    }
  } catch { /* not a template */ }
  const route = { tags: cleanTags(tags.map((t) => t.trim()).filter(Boolean)), stage: str(raw.stage ?? raw.lead_stage), assignTo: str(raw.assign_to ?? raw.owner), wa };
  for (const k of ["tags", "lead_tags", "stage", "lead_stage", "assign_to", "owner", "wa_template"]) delete raw[k];
  return route;
}

/** Apply a form's routing to the new (or merged) lead: add tags, move to the stage, give it to the teammate. */
function applyRoute(leadId: string, route: InboundRoute, isNew: boolean) {
  const cur = db.lead.findById(leadId);
  if (!cur) return;
  const patch: { tags?: string; stageId?: string; assignedTo?: string } = {};
  if (route.tags.length) {
    let have: string[] = [];
    try { have = JSON.parse(cur.tags || "[]"); } catch { /* none */ }
    patch.tags = JSON.stringify(cleanTags([...have, ...route.tags]));
  }
  if (isNew && route.stage) {
    const want = route.stage.toLowerCase();
    const st = db.stage.findMany().find((s) => s.id === route.stage || s.name.toLowerCase() === want);
    if (st) patch.stageId = st.id;
  }
  if (isNew && route.assignTo) {
    const u = db.user.findById(route.assignTo) ?? db.user.findByEmail(route.assignTo.toLowerCase());
    if (u?.active) patch.assignedTo = u.id;
  }
  if (Object.keys(patch).length) db.lead.update(leadId, patch);
  // The form's instant WhatsApp reply (free text while the chat is open, the approved template otherwise). Never blocks the form.
  const phone = cur.phone;
  if (route.wa && phone) {
    const failed = (why: string) => { try { db.leadNote.add(leadId, null, `The form's WhatsApp reply (${route.wa!.name}) wasn't sent: ${why}`, "system"); } catch { /* note only */ } };
    void import("@/lib/wa-templates")
      .then((m) => m.sendTemplateOrText(phone, route.wa!, leadId, "auto"))
      .then((r) => { if (!r.ok) failed(r.error); })
      .catch((e) => { console.warn("[inbound] WhatsApp reply", e); failed(e instanceof Error ? e.message : "error"); });
  }
}

/** Parse, normalise, store, then fire conversions + push in the background. */
export async function createInboundLead(req: NextRequest, opts: { trusted: boolean; raw?: Record<string, unknown> }): Promise<InboundResult> {
  const raw = opts.raw ?? (await readBody(req));
  const hash = opts.trusted ? submissionHash(raw) : null; // before takeRoute, which takes fields out
  const route = opts.trusted ? takeRoute(raw) : null;
  const ctx = {
    ip: clientIp(req) === "local" ? null : clientIp(req),
    userAgent: req.headers.get("user-agent"),
    referer: opts.trusted ? null : req.headers.get("referer"),
  };
  if (opts.trusted) {
    // A server calling us has its own IP/UA — don't attribute those to the visitor
    ctx.ip = null;
    ctx.userAgent = null;
  }
  const r = await createLeadFromRaw(raw, ctx, { hash }, route ?? undefined);
  return r;
}

/** Same pipeline without an HTTP request (used by the Meta Instant Form webhook). */
export async function createLeadFromRaw(
  raw: Record<string, unknown>,
  ctx: { ip?: string | null; userAgent?: string | null; referer?: string | null } = {},
  opts: { skipLeadEvent?: boolean; createdAt?: string; hash?: string | null } = {},
  route?: InboundRoute
): Promise<InboundResult> {
  const n = normaliseInbound(raw, ctx, db.customField.findAll());
  if (n.honeypot) return { ok: true, id: "ignored", spam: true }; // pretend success to bots
  if (!n.name.trim() && !n.email && !n.phone) {
    return { ok: false, status: 400, error: "A name, email or phone is required" };
  }

  // The same submission sent again: answer with its lead, without a second lead, alert or WhatsApp reply
  const received = opts.hash ? db.inboundReceipt.leadId(opts.hash) : null;
  if (received) return { ok: true, id: received };

  const { honeypot: _h, ...data } = n;
  void _h;
  // One open lead per phone: a repeat enquiry goes onto the open lead
  if (oneOpenLeadOn() && !opts.createdAt) {
    const open = openLeadForPhone(data.phone);
    if (open) {
      const merged = mergeEnquiry(open, data as Record<string, unknown>, (data.formName as string) || (data.source as string) || "a form");
      if (opts.hash) db.inboundReceipt.add(opts.hash, merged.id);
      if (route) applyRoute(merged.id, route, false);
      void notify(leadAudience(merged), { kind: "lead", title: `${merged.name} enquired again`, body: "Added to their open lead", url: `/crm/leads/${merged.id}` });
      return { ok: true, id: merged.id };
    }
  }
  const created = db.lead.create({ ...data, name: data.name.trim().slice(0, 200), stageId: db.stage.first()?.id ?? "new", createdAt: opts.createdAt });
  if (opts.hash) db.inboundReceipt.add(opts.hash, created.id);
  let lead = autoAssign(applyFieldRules(created));
  if (route) { applyRoute(lead.id, route, true); lead = db.lead.findById(lead.id) ?? lead; }
  // Where it came from, at the top of the lead's activity
  const page = (lead as { landingPage?: string | null }).landingPage;
  const form = (lead as { formName?: string | null }).formName;
  db.leadNote.add(lead.id, null, `New lead from ${form ? `the form “${form}”` : lead.source === "meta" ? "a Meta ad form" : `${lead.source || "the website"}`}${page ? ` on ${page.replace(/^https?:\/\//, "").replace(/\/$/, "").slice(0, 120)}` : ""}`, "system");

  if (!opts.skipLeadEvent) fireConversions(lead).catch((e) => console.warn("[conversions]", e));
  // Catching up on old leads shouldn't buzz everyone's phone or inbox for each one
  if (opts.createdAt && Date.now() - Date.parse(opts.createdAt) > 864e5) return { ok: true, id: lead.id };
  // WhatsApp welcome / PIN request that starts the question flow (lib/wa-flow.ts), if switched on
  void import("@/lib/wa-flow").then((m) => m.inviteToFlow(lead)).catch((e) => console.warn("[wa-flow] invite", e));
  notify(leadAudience(lead), {
    kind: lead.assignedTo ? "assigned" : "lead",
    title: lead.assignedTo ? "New lead assigned to you" : "New lead",
    body: `${lead.name}${lead.company ? ` · ${lead.company}` : ""}${lead.utmCampaign ? ` · ${lead.utmCampaign}` : ""}`,
    url: `/crm/leads/${lead.id}`,
  });
  emailTeam("lead", {
    subject: `New lead: ${lead.name}`,
    lines: [`New lead: ${lead.name}`, ...(lead.phone ? [`Phone: ${lead.phone}`] : []), ...(lead.email ? [`Email: ${lead.email}`] : []), ...(lead.utmCampaign ? [`Campaign: ${lead.utmCampaign}`] : [])],
    path: `/crm/leads/${lead.id}`,
  });

  return { ok: true, id: lead.id };
}
