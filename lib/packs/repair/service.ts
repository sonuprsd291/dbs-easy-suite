/** Repair Service pack: the rules behind the API (validation, status side effects, activity and notifications). */
import { createId } from "@paralleldrive/cuid2";
import db, { type PublicUser } from "@/lib/db";
import { canSeeLead } from "@/lib/access";
import { notify } from "@/lib/notifications";
import { repairDb } from "./db";
import { canSeeJob, repairRole, TECH_FIELDS, technicians } from "./access";
import { DEVICE_TYPES, PAYMENT_MODES, POWER, SERVICE_TYPES, TIME_SLOTS, WARRANTY, deviceName, isStatus, statusOf, type JobPart, type JobView, type RepairJob } from "./shared";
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
  set("deviceType", (DEVICE_TYPES as readonly string[]).includes(body.deviceType as string) ? (body.deviceType as string) : creating ? "Laptop" : undefined);
  set("brand", str(body.brand, 60)); set("model", str(body.model, 80)); set("serial", str(body.serial, 80));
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
  set("work", str(body.work, 3000));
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
    invoice: inv ? { id: inv.id, number: inv.number, status: inv.displayStatus, total: inv.total, paid: inv.paid } : null,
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
    db.leadNote.add(after.leadId, who.id, `Device received: ${name}${after.issue ? `. Problem: ${after.issue.slice(0, 160)}` : ""}`, "system");
    void tellCustomer(after, db.lead.findById(after.leadId));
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
    // Delivered: move the lead on (a won stage sends the sale to Meta / Google)
    const cfg = repairSettings();
    if (after.status === "delivered" && lead && cfg.deliveredStage && lead.stageId !== cfg.deliveredStage && db.stage.findById(cfg.deliveredStage)) {
      const moved = db.lead.update(lead.id, { stageId: cfg.deliveredStage });
      if (moved) { db.leadNote.add(lead.id, null, `Moved to ${db.stage.findById(cfg.deliveredStage)?.name} (device delivered)`, "system"); void fireStageConversions(moved).catch(() => {}); }
    }
    void tellCustomer(after, lead);
  }
  if (after.technicianId && after.technicianId !== before?.technicianId) {
    const lead = db.lead.findById(after.leadId);
    void notify([after.technicianId], { kind: "assigned", title: `New repair job: ${name}`, body: [lead?.name, after.issue].filter(Boolean).join(" · ").slice(0, 140), url: `/crm/repair/${after.id}` }, who.id);
    if (before) db.leadNote.add(after.leadId, who.id, `Repair ${name} given to ${db.user.findById(after.technicianId)?.name ?? "a technician"}`, "system");
  }
}

/** Public page for the customer: their job receipt and status */
export const jobLink = (job: RepairJob) => `${appBase()}/r/${job.publicToken}`;

/**
 * WhatsApp the customer when a job reaches a status that has a template (CRM settings → Repair jobs).
 * Values: {{1}} first name, {{2}} job number, {{3}} device, {{4}} link (the invoice once there is one, otherwise the job receipt).
 */
async function tellCustomer(job: RepairJob, lead: ReturnType<typeof db.lead.findById>) {
  try {
    const m = repairSettings().messages[job.status];
    if (!m?.template || !lead?.phone) return;
    const inv = job.invoiceId ? getInvoice(job.invoiceId) : null;
    const link = inv && ["ready", "delivered"].includes(job.status) ? publicLink(inv) : jobLink(job);
    const first = (lead.name ?? "").trim().split(/\s+/)[0] || "there";
    const params = await fitParams(m.template, m.lang, [first, job.code, deviceName(job), link]);
    const r = await sendWhatsAppText(lead.phone, "", { name: m.template, language: m.lang, params }, lead.id, "auto");
    db.leadNote.add(lead.id, null, r.ok ? `WhatsApp sent: ${job.code} ${statusOf(job.status).label}` : `WhatsApp for ${job.code} failed: ${r.error}`, "system");
  } catch (e) { console.warn("[repair] tellCustomer", e); }
}

/** Can this job be marked delivered? With "paid before delivery" on, it needs a paid invoice or a payment mode. */
export function deliveryBlock(job: RepairJob): string | null {
  if (!repairSettings().requirePayment) return null;
  const inv = job.invoiceId ? getInvoice(job.invoiceId) : null;
  if (inv && inv.paid >= inv.total && inv.total > 0) return null;
  if (job.paymentMode) return null;
  return "Record the payment first: a paid invoice, or the payment mode on the job.";
}
