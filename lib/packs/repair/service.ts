/** Repair Service pack: the rules behind the API (validation, status side effects, activity and notifications). */
import { createId } from "@paralleldrive/cuid2";
import db, { type PublicUser } from "@/lib/db";
import { canSeeLead } from "@/lib/access";
import { notify } from "@/lib/notifications";
import { repairDb } from "./db";
import { canSeeJob, repairRole, TECH_FIELDS, technicians } from "./access";
import { DEFAULT_VALUES, JOB_PAYMENT_MODES, POWER, SERVICE_TYPES, TIME_SLOTS, WARRANTY, deviceName, isStatus, statusOf, type JobPart, type JobView, type RepairJob } from "./shared";
import { repairSettings } from "./settings";
import { getInvoice } from "@/lib/invoice-db";
import { getBranch } from "@/lib/branches";
import { replyWindowOpen, sendWhatsAppText } from "@/lib/whatsapp";
import { fitParams, templatePlainText } from "@/lib/wa-templates";
import { appBase, publicLink } from "@/lib/invoice-send";
import { followRepairs } from "./pipeline";

const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const money = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0; };
const isoOrNull = (v: unknown) => (typeof v === "string" && v && !isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);

function cleanParts(v: unknown): JobPart[] | undefined {
  if (!Array.isArray(v)) return undefined;
  return v.slice(0, 50).flatMap((p) => {
    const name = str((p as JobPart)?.name, 120);
    if (!name) return [];
    return [{ id: typeof p.id === "string" && p.id.length <= 40 ? p.id : createId(), kind: p.kind === "service" ? "service" : "part", name,
      qty: Math.min(9999, Math.max(0, Number(p.qty) || 0)), rate: money(p.rate),
      warrantyDays: Math.min(3650, Math.max(0, Math.round(Number(p.warrantyDays) || 0))) } as JobPart];
  });
}

/** Turns a request body into the fields this person may set. Unknown or not-allowed fields are dropped. */
export function cleanJobInput(body: Record<string, unknown>, who: PublicUser, creating: boolean, before?: RepairJob): Partial<RepairJob> | { error: string } {
  const out: Partial<RepairJob> = {};
  const set = <K extends keyof RepairJob>(k: K, v: RepairJob[K] | undefined) => { if (k in body && v !== undefined) out[k] = v; };
  const cfg = repairSettings();
  // Types and brands come from the business's own lists (Settings → Repair jobs)
  if ("deviceType" in body && body.deviceType) {
    const t = typeof body.deviceType === "string" ? cfg.deviceTypes.find((x) => x.toLowerCase() === (body.deviceType as string).trim().toLowerCase()) : undefined;
    if (!t && creating) return { error: `Pick a ${cfg.itemLabel.toLowerCase()} type from the list` };
    if (t) out.deviceType = t;
  } else if (creating) out.deviceType = cfg.deviceTypes[0] ?? "Other";
  if ("brand" in body) {
    const b = str(body.brand, 60);
    if (b && cfg.brandsOnly && cfg.brands.length && !cfg.brands.some((x) => x.toLowerCase() === b.toLowerCase())) return { error: "Pick a brand from the list" };
    out.brand = b && cfg.brands.find((x) => x.toLowerCase() === b.toLowerCase()) || b;
  } set("model", str(body.model, 80)); set("serial", str(body.serial, 80));
  set("issue", str(body.issue, 2000) ?? ""); set("accessories", str(body.accessories, 300)); set("condition", str(body.condition, 300));
  set("warranty", WARRANTY.some((w) => w.id === body.warranty) ? (body.warranty as string) : undefined);
  set("estimate", "estimate" in body ? money(body.estimate) : undefined);
  set("diagnosis", str(body.diagnosis, 3000)); set("parts", cleanParts(body.parts));
  // The job's warranty is the longest one on its parts and services (shown on the status page and after delivery)
  { const ps = cleanParts(body.parts); if (ps && "parts" in body) out.warrantyDays = Math.max(0, ...ps.map((p) => p.warrantyDays ?? 0)); } set("promisedAt", isoOrNull(body.promisedAt));
  // Booking, intake, hand-over
  set("serviceType", SERVICE_TYPES.some((x) => x.id === body.serviceType) ? (body.serviceType as string) : undefined);
  set("slotDate", typeof body.slotDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.slotDate) ? body.slotDate : "slotDate" in body ? null : undefined);
  set("slot", (TIME_SLOTS as readonly string[]).includes(body.slot as string) ? (body.slot as string) : "slot" in body ? null : undefined);
  set("power", POWER.some((x) => x.id === body.power) ? (body.power as string) : undefined);
  for (const k of ["urgent", "liquid", "physical", "onsiteAgreed"] as const) set(k, k in body ? !!body[k] : undefined);
  set("diagCharge", "diagCharge" in body ? money(body.diagCharge) : undefined);
  set("work", str(body.work, 3000)); set("errorMsg", str(body.errorMsg, 300));
  set("warrantyDays", "warrantyDays" in body ? Math.min(3650, Math.max(0, Math.round(Number(body.warrantyDays) || 0))) : undefined);
  set("paymentMode", (JOB_PAYMENT_MODES as readonly string[]).includes(body.paymentMode as string) ? (body.paymentMode as string) : "paymentMode" in body ? null : undefined);
  // photoId / paymentProofId are only set by the upload route (it checks the file belongs to this job)
  const tech = repairRole(who) === "technician";
  if ("status" in body && !(before && body.status === before.status)) {
    if (!isStatus(body.status, cfg.statuses)) return { error: "Unknown status" };
    const st = statusOf(body.status, cfg.statuses);
    if (!st.on) return { error: `"${st.label}" is switched off in Settings → Repair jobs` };
    // A new job starts at the beginning: booked, picked up or received (payment and delivery come later, with their checks)
    if (creating && !["booked", "picked", "received"].includes(st.kind)) return { error: "A new job starts as booked or received" };
    // Money and hand-back decisions are the front desk's
    if (tech && (st.kind === "paid" || st.kind === "cancelled")) return { error: "Ask the front desk to record a payment or return the item unrepaired" };
    out.status = body.status;
  }
  if ("technicianId" in body) {
    const t = body.technicianId;
    if (t !== null && t !== "" && !technicians().some((x) => x.id === t)) return { error: "Pick a technician from the team" };
    out.technicianId = (t as string) || null;
  }
  if (tech) {
    for (const k of Object.keys(out)) if (!(TECH_FIELDS as readonly string[]).includes(k)) delete (out as Record<string, unknown>)[k];
    // Technicians list the parts they used; prices already on the job stay as the front desk set them
    if (out.parts && before) out.parts = out.parts.map((p) => { const old = before.parts.find((x) => x.id === p.id); return old ? { ...p, rate: old.rate } : p; });
  }
  if (creating && !out.issue) return { error: "Describe the problem" };
  return out;
}

export function toView(job: RepairJob, who: PublicUser): JobView {
  const lead = db.lead.findById(job.leadId);
  const tech = job.technicianId ? db.user.findById(job.technicianId) : null;
  const inv = job.invoiceId ? getInvoice(job.invoiceId) : null;
  return {
    ...job,
    // invoices keep paise; the repair screens work in rupees
    invoice: inv ? { id: inv.id, number: inv.number, status: inv.displayStatus, total: inv.total / 100, paid: inv.paid / 100, token: inv.publicToken } : null,
    branch: getBranch(lead?.branchId)?.name ?? null,
    customer: lead ? { name: lead.name, company: lead.company, phone: lead.phone, email: lead.email, city: (lead.city as string | null) ?? null } : null,
    technicianName: tech?.name ?? null,
    canOpenLead: !!lead && canSeeLead(who, lead),
  };
}

export function visibleJob(who: PublicUser, id: string): RepairJob | null {
  const j = repairDb.get(id);
  return j && canSeeJob(who, j) ? j : null;
}

const fmtStatus = (s: string) => statusOf(s, repairSettings().statuses).label;

/** Side effects of a change: timestamps, a line on the lead's activity, and a ping to whoever needs to act. */
export function afterChange(before: RepairJob | null, after: RepairJob, who: Pick<PublicUser, "id"> | { id: null }) {
  const name = `${deviceName(after)} (${after.code})`;
  if (!before) {
    db.leadNote.add(after.leadId, who.id, `${repairSettings().itemLabel} booked in: ${name}${after.issue ? `. Problem: ${after.issue.slice(0, 160)}` : ""}`, "system");
    followRepairs(after.leadId, who.id);
    outbox(after);
  } else if (before.status !== after.status) {
    const now = new Date().toISOString();
    const stamps: Partial<RepairJob> = {};
    if (after.status === "ready" && !after.readyAt) stamps.readyAt = now;
    if (after.status === "delivered" && !after.deliveredAt) stamps.deliveredAt = now;
    if (Object.keys(stamps).length) repairDb.update(after.id, stamps);
    db.leadNote.add(after.leadId, who.id, `Repair ${name}: ${fmtStatus(before.status)} → ${fmtStatus(after.status)}`, "system");
    const lead = db.lead.findById(after.leadId);
    // Everyone involved hears about it: the lead's owner, the technician and the branch team
    const to = [...new Set([lead?.assignedTo, after.technicianId, ...(getBranch(lead?.branchId)?.members ?? [])].filter((x): x is string => !!x))];
    if (to.length) void notify(to, { kind: "task", title: `${name}: ${fmtStatus(after.status)}`, body: lead?.name ?? "", url: `/crm/repair/${after.id}` }, who.id);
    // The lead follows its repairs (Device received → Repair in progress → … → Delivered / Won once everything is back)
    followRepairs(after.leadId, who.id);
    outbox(after);
  }
  if (after.technicianId && after.technicianId !== before?.technicianId) {
    const lead = db.lead.findById(after.leadId);
    void notify([after.technicianId], { kind: "assigned", title: `New repair job: ${name}`, body: [lead?.name, after.issue].filter(Boolean).join(" · ").slice(0, 140), url: `/crm/repair/${after.id}` }, who.id);
    if (before) db.leadNote.add(after.leadId, who.id, `Repair ${name} given to ${db.user.findById(after.technicianId)?.name ?? "a technician"}`, "system");
  }
}

/** Public page for the customer: one job's receipt and status */
export const jobLink = (job: RepairJob) => `${appBase()}/r/${job.publicToken}`;
/** Public page for the customer: all their items, one link for every message */
export const customerLink = (leadId: string) => `${appBase()}/r/${repairDb.customerToken(leadId)}`;

/**
 * The value for one {{n}} of a status message, for one job or for several of one customer's jobs sent together
 * ("2 devices: HP printer, Dell laptop", "JOB-0012, JOB-0013").
 */
export function messageValue(key: string, jobs: RepairJob[], lead: NonNullable<ReturnType<typeof db.lead.findById>>): string {
  const job = jobs[0];
  const many = jobs.length > 1;
  const uniq = <T,>(a: T[]) => [...new Set(a)];
  const invIds = uniq(jobs.map((j) => j.invoiceId).filter((x): x is string => !!x));
  const invs = invIds.map((id) => getInvoice(id)).filter((x): x is NonNullable<typeof x> => !!x);
  const techs = uniq(jobs.map((j) => j.technicianId).filter((x): x is string => !!x)).map((id) => db.user.findById(id)).filter(Boolean);
  const branch = getBranch(lead.branchId);
  const item = repairSettings().itemLabel.toLowerCase();
  switch (key) {
    case "name": return (lead.name ?? "").trim().split(/\s+/)[0] || "there";
    case "code": return jobs.map((j) => j.code).join(", ");
    case "device": return many ? `${jobs.length} ${item}s: ${jobs.map((j) => deviceName(j)).join(", ")}` : deviceName(job);
    // One invoice for everything, once it's ready: the invoice; otherwise the customer's page with all their items
    case "link": return invs.length === 1 && jobs.every((j) => j.invoiceId === invs[0].id) && ["ready", "paid", "out", "delivered"].includes(job.status) ? publicLink(invs[0]) : customerLink(lead.id);
    case "tech": return techs.map((t) => t!.name).join(" and ") || "our technician";
    case "techPhone": return techs[0]?.phone ?? branch?.supportPhone ?? "";
    case "visit": return [job.slotDate ? new Date(`${job.slotDate}T12:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "soon", job.slot].filter(Boolean).join(", ");
    case "charge": return `₹${jobs.reduce((t, j) => t + (j.diagCharge || 0), 0).toLocaleString("en-IN")}`;
    case "total": return invs.length ? `₹${(invs.reduce((t, i) => t + i.total, 0) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}` : "";
    case "branch": return branch?.name ?? "";
    case "review": return branch?.details.reviewUrl || repairSettings().reviewUrl;
    default: return "";
  }
}

/**
 * WhatsApp the customer about one or more of their jobs that reached the same status (sent together by the outbox,
 * so two devices ready at once get one message). A template with the values chosen per {{n}}, or the plain message.
 * Received can also send the receipt PDF; the review request waits until the customer's last open job is delivered.
 */
export async function tellCustomer(jobs: RepairJob[], lead: ReturnType<typeof db.lead.findById>) {
  const job = jobs[0];
  try {
    if (!lead?.phone || !job) return;
    const cfg = repairSettings();
    const m = cfg.messages[job.status];
    const codes = jobs.map((j) => j.code).join(", ");
    // Free-form inside the customer's 24-hour reply window; the template is the fallback once it has closed
    const open = replyWindowOpen(lead.phone);
    const keys = m?.params?.length ? m.params : DEFAULT_VALUES;
    const plain = m?.text?.trim() ? m.text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_x, k: string) => messageValue(k, jobs, lead))
      : open && m?.template ? await templatePlainText(m.template, m.lang, keys.map((k) => messageValue(k, jobs, lead))) : null;
    if (m?.template && !(open && plain)) {
      const params = await fitParams(m.template, m.lang, keys.map((k) => messageValue(k, jobs, lead)));
      const r = await sendWhatsAppText(lead.phone, "", { name: m.template, language: m.lang, params }, lead.id, "auto");
      db.leadNote.add(lead.id, null, r.ok ? `WhatsApp sent: ${codes} ${statusOf(job.status, cfg.statuses).label}` : `WhatsApp for ${codes} failed: ${r.error}`, "system");
    } else if (plain) {
      const r = await sendWhatsAppText(lead.phone, plain, undefined, lead.id, "auto");
      db.leadNote.add(lead.id, null, r.ok ? `WhatsApp sent: ${codes} ${statusOf(job.status, cfg.statuses).label}` : `WhatsApp for ${codes} failed: ${r.error}`, "system");
    }
    // In with us: one receipt PDF for everything received together. Also when the job moved on within the minute
    // before this went out (booked and straight into repair): the receipt is still owed; ones already sent are skipped.
    const justIn = jobs.filter((j) => j.status === "received" || Date.now() - Date.parse(j.receivedAt) < 3 * 3600e3);
    if (cfg.docs.receipt.auto && justIn.length && !["cancelled", "visit", "picked"].includes(job.status)) await (await import("./docs")).queueReceipt(justIn);
    // Delivered: ask for a review once everything is back with the customer
    const reviewUrl = messageValue("review", jobs, lead);
    if (job.status === "delivered" && cfg.review.template && reviewUrl && !repairDb.openForLeads([lead.id]).length && !reviewedRecently(lead.id)) {
      const vals = [messageValue("name", jobs, lead), reviewUrl];
      const plain = replyWindowOpen(lead.phone) ? await templatePlainText(cfg.review.template, cfg.review.lang, vals) : null;
      const r = plain ? await sendWhatsAppText(lead.phone, plain, undefined, lead.id, "auto")
        : await sendWhatsAppText(lead.phone, "", { name: cfg.review.template, language: cfg.review.lang, params: await fitParams(cfg.review.template, cfg.review.lang, vals) }, lead.id, "auto");
      db.leadNote.add(lead.id, null, r.ok ? "Asked for a Google review on WhatsApp" : `Review request failed: ${r.error}`, "system");
    }
  } catch (e) { console.warn("[repair] tellCustomer", e); }
}
const reviewedRecently = (leadId: string) => !!db.query<{ x: number }>("SELECT 1 AS x FROM LeadNote WHERE leadId = ? AND body = 'Asked for a Google review on WhatsApp' AND createdAt > ? LIMIT 1", leadId, new Date(Date.now() - 6 * 3600e3).toISOString())[0];

/** Can this job be marked delivered? With "paid before delivery" on, it needs a paid invoice or a payment mode. */
export function deliveryBlock(job: RepairJob): string | null {
  if (!repairSettings().requirePayment) return null;
  const inv = job.invoiceId ? getInvoice(job.invoiceId) : null;
  if (inv && inv.paid >= inv.total && inv.total > 0) return null;
  if (job.paymentMode) return null;
  return "Record the payment first: a paid invoice, or the payment mode on the job.";
}

/**
 * Customer messages wait a moment in an outbox, so a customer's jobs that reach the same status together
 * (two devices ready, three booked in at the counter) get one message instead of several.
 */
const HOLD_MS = 45_000;
function outbox(job: RepairJob) {
  repairDb.outboxAdd(job.leadId, job.id, job.status);
}
/** Every few seconds (and in tests on demand): send what has waited long enough, grouped by customer and status. */
export async function flushOutbox(all = false) {
  const due = repairDb.outboxDue(all ? Date.now() + 1 : Date.now() - HOLD_MS);
  const groups = new Map<string, { leadId: string; status: string; ids: string[] }>();
  for (const r of due) {
    const k = `${r.leadId}|${r.status}`;
    const g = groups.get(k) ?? { leadId: r.leadId, status: r.status, ids: [] };
    if (!g.ids.includes(r.jobId)) g.ids.push(r.jobId);
    groups.set(k, g);
  }
  repairDb.outboxDone(due.map((r) => r.id));
  for (const g of groups.values()) {
    // Only jobs still at that status (one moved on quickly: its later status speaks for it)
    const jobs = g.ids.map((id) => repairDb.get(id)).filter((j): j is RepairJob => !!j && j.status === g.status);
    if (jobs.length) await tellCustomer(jobs, db.lead.findById(g.leadId));
  }
}

/**
 * The invoice for these jobs is fully paid: jobs not yet past Payment received move to it (when that status is on),
 * which tells the customer and moves the lead to its Payment received stage.
 */
export function markPaid(invoiceId: string) {
  const list = repairSettings().statuses;
  const paid = list.findIndex((s) => s.kind === "paid");
  if (paid < 0 || !list[paid].on) return;
  const inv = getInvoice(invoiceId);
  if (!inv?.leadId) return;
  for (const before of repairDb.list({ leadId: inv.leadId }).filter((j) => j.invoiceId === invoiceId)) {
    const at = list.findIndex((s) => s.id === before.status);
    if (at < 0 || at >= paid || !["received", "working", "ready"].includes(list[at].kind)) continue;
    const after = repairDb.update(before.id, { status: list[paid].id });
    if (after) afterChange(before, after, { id: null });
  }
}

const EDIT_LABELS: [keyof RepairJob, string][] = [
  ["deviceType", "Type"], ["brand", "Brand"], ["model", "Model"], ["serial", "Serial"], ["issue", "Problem"], ["accessories", "Accessories"], ["condition", "Condition"],
  ["estimate", "Estimate"], ["diagCharge", "Diagnostic charges"], ["diagnosis", "Diagnosis"], ["work", "Work done"], ["promisedAt", "Ready by"], ["warrantyDays", "Warranty days"],
  ["paymentMode", "Payment mode"], ["serviceType", "Service"], ["slotDate", "Visit date"], ["slot", "Visit time"], ["urgent", "Urgent"],
];
/** Activity: which details of a job someone changed (status and technician changes have their own lines). */
export function logJobEdits(before: RepairJob, after: RepairJob, userId: string) {
  const show = (v: unknown) => (v === null || v === undefined || v === "" ? "–" : typeof v === "boolean" ? (v ? "yes" : "no") : String(v).slice(0, 50));
  const changed = EDIT_LABELS.filter(([k]) => show(before[k]) !== show(after[k])).map(([k, l]) => `${l}: ${show(before[k])} → ${show(after[k])}`);
  const partsTxt = (j: RepairJob) => j.parts.map((p) => `${p.name} ${p.qty}×${p.rate}`).join(", ");
  if (partsTxt(before) !== partsTxt(after)) changed.push(`Parts: ${partsTxt(after) || "none"}`);
  if (changed.length) db.leadNote.add(after.leadId, userId, `Repair ${after.code} edited: ${changed.join("; ")}`.slice(0, 900), "system");
}
