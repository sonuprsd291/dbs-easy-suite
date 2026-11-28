/** Repair Service pack: the rules behind the API (validation, status side effects, activity and notifications). */
import { createId } from "@paralleldrive/cuid2";
import db, { type PublicUser } from "@/lib/db";
import { canSeeLead } from "@/lib/access";
import { notify } from "@/lib/notifications";
import { repairDb } from "./db";
import { canSeeJob, repairRole, TECH_FIELDS, technicians } from "./access";
import { DEFAULT_VALUES, PAYMENT_MODES, POWER, SERVICE_TYPES, TIME_SLOTS, WARRANTY, deviceName, isStatus, statusOf, type JobPart, type JobView, type RepairJob } from "./shared";
import { repairSettings } from "./settings";
import { getInvoice } from "@/lib/invoice-db";
import { getBranch } from "@/lib/branches";
import { sendWhatsAppText } from "@/lib/whatsapp";
import { fitParams } from "@/lib/wa-templates";
import { appBase, publicLink } from "@/lib/invoice-send";
import { fireStageConversions } from "@/lib/conversions";

const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const money = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0; };
const isoOrNull = (v: unknown) => (typeof v === "string" && v && !isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);

function cleanParts(v: unknown): JobPart[] | undefined {
  if (!Array.isArray(v)) return undefined;
  return v.slice(0, 50).flatMap((p) => {
    const name = str((p as JobPart)?.name, 120);
    if (!name) return [];
    return [{ id: typeof p.id === "string" && p.id.length <= 40 ? p.id : createId(), kind: p.kind === "service" ? "service" : "part", name,
      qty: Math.min(9999, Math.max(0, Number(p.qty) || 0)), rate: money(p.rate) } as JobPart];
  });
}

/** Turns a request body into the fields this person may set. Unknown or not-allowed fields are dropped. */
export function cleanJobInput(body: Record<string, unknown>, who: PublicUser, creating: boolean): Partial<RepairJob> | { error: string } {
  const out: Partial<RepairJob> = {};
  const set = <K extends keyof RepairJob>(k: K, v: RepairJob[K] | undefined) => { if (k in body && v !== undefined) out[k] = v; };
  const cfg = repairSettings();
  // Types and brands come from the business's own lists (CRM settings → Repair jobs)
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
  set("diagnosis", str(body.diagnosis, 3000)); set("parts", cleanParts(body.parts)); set("promisedAt", isoOrNull(body.promisedAt));
  // Booking, intake, hand-over
  set("serviceType", SERVICE_TYPES.some((x) => x.id === body.serviceType) ? (body.serviceType as string) : undefined);
  set("slotDate", typeof body.slotDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.slotDate) ? body.slotDate : "slotDate" in body ? null : undefined);
  set("slot", (TIME_SLOTS as readonly string[]).includes(body.slot as string) ? (body.slot as string) : "slot" in body ? null : undefined);
  set("power", POWER.some((x) => x.id === body.power) ? (body.power as string) : undefined);
  for (const k of ["urgent", "liquid", "physical", "onsiteAgreed"] as const) set(k, k in body ? !!body[k] : undefined);
  set("diagCharge", "diagCharge" in body ? money(body.diagCharge) : undefined);
  set("work", str(body.work, 3000)); set("errorMsg", str(body.errorMsg, 300));
  set("warrantyDays", "warrantyDays" in body ? Math.min(3650, Math.max(0, Math.round(Number(body.warrantyDays) || 0))) : undefined);
  set("paymentMode", (PAYMENT_MODES as readonly string[]).includes(body.paymentMode as string) ? (body.paymentMode as string) : "paymentMode" in body ? null : undefined);
  for (const k of ["photoId", "paymentProofId"] as const) set(k, typeof body[k] === "string" && (body[k] as string).length <= 40 ? (body[k] as string) || null : body[k] === null ? null : undefined);
  if ("status" in body) { if (!isStatus(body.status)) return { error: "Unknown status" }; out.status = body.status; }
  if ("technicianId" in body) {
    const t = body.technicianId;
    if (t !== null && t !== "" && !technicians().some((x) => x.id === t)) return { error: "Pick a technician from the team" };
    out.technicianId = (t as string) || null;
  }
  if (repairRole(who) === "technician") {
    for (const k of Object.keys(out)) if (!(TECH_FIELDS as readonly string[]).includes(k)) delete (out as Record<string, unknown>)[k];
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

const fmtStatus = (s: string) => statusOf(s).label;

/** Side effects of a change: timestamps, a line on the lead's activity, and a ping to whoever needs to act. */
export function afterChange(before: RepairJob | null, after: RepairJob, who: PublicUser) {
  const name = `${deviceName(after)} (${after.code})`;
  if (!before) {
    db.leadNote.add(after.leadId, who.id, `${repairSettings().itemLabel} booked in: ${name}${after.issue ? `. Problem: ${after.issue.slice(0, 160)}` : ""}`, "system");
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
    // Delivered, and nothing else of theirs is still with us: move the lead on (a won stage sends the sale to Meta / Google)
    const cfg = repairSettings();
    if (after.status === "delivered" && lead && !repairDb.openForLeads([lead.id]).length && cfg.deliveredStage && lead.stageId !== cfg.deliveredStage && db.stage.findById(cfg.deliveredStage)) {
      const moved = db.lead.update(lead.id, { stageId: cfg.deliveredStage });
      if (moved) { db.leadNote.add(lead.id, null, `Moved to ${db.stage.findById(cfg.deliveredStage)?.name} (everything delivered)`, "system"); void fireStageConversions(moved).catch(() => {}); }
    }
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
    case "link": return invs.length === 1 && jobs.every((j) => j.invoiceId === invs[0].id) && ["ready", "out", "delivered"].includes(job.status) ? publicLink(invs[0]) : customerLink(lead.id);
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
    if (m?.template) {
      const keys = m.params?.length ? m.params : DEFAULT_VALUES;
      const params = await fitParams(m.template, m.lang, keys.map((k) => messageValue(k, jobs, lead)));
      const r = await sendWhatsAppText(lead.phone, "", { name: m.template, language: m.lang, params }, lead.id, "auto");
      db.leadNote.add(lead.id, null, r.ok ? `WhatsApp sent: ${codes} ${statusOf(job.status).label}` : `WhatsApp for ${codes} failed: ${r.error}`, "system");
    } else if (m?.text) {
      const body = m.text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_x, k: string) => messageValue(k, jobs, lead));
      const r = await sendWhatsAppText(lead.phone, body, undefined, lead.id, "auto");
      if (!r.ok) db.leadNote.add(lead.id, null, `WhatsApp for ${codes} failed: ${r.error}`, "system");
    }
    // In with us: one receipt PDF for everything received together
    if (job.status === "received" && cfg.docs.receipt.auto && cfg.docs.receipt.template) await (await import("./docs")).queueReceipt(jobs);
    // Delivered: ask for a review once everything is back with the customer
    const reviewUrl = messageValue("review", jobs, lead);
    if (job.status === "delivered" && cfg.review.template && reviewUrl && !repairDb.openForLeads([lead.id]).length && !reviewedRecently(lead.id)) {
      const params = await fitParams(cfg.review.template, cfg.review.lang, [messageValue("name", jobs, lead), reviewUrl]);
      const r = await sendWhatsAppText(lead.phone, "", { name: cfg.review.template, language: cfg.review.lang, params }, lead.id, "auto");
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
