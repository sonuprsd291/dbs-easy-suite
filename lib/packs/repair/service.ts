/** Repair Service pack: the rules behind the API (validation, status side effects, activity and notifications). */
import { createId } from "@paralleldrive/cuid2";
import db, { type PublicUser } from "@/lib/db";
import { canSeeLead } from "@/lib/access";
import { notify } from "@/lib/notifications";
import { repairDb } from "./db";
import { canSeeJob, repairRole, TECH_FIELDS, technicians } from "./access";
import { DEVICE_TYPES, WARRANTY, deviceName, isStatus, statusOf, type JobPart, type JobView, type RepairJob } from "./shared";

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
  return {
    ...job,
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
  } else if (before.status !== after.status) {
    const now = new Date().toISOString();
    const stamps: Partial<RepairJob> = {};
    if (after.status === "ready" && !after.readyAt) stamps.readyAt = now;
    if (after.status === "delivered" && !after.deliveredAt) stamps.deliveredAt = now;
    if (Object.keys(stamps).length) repairDb.update(after.id, stamps);
    db.leadNote.add(after.leadId, who.id, `Repair ${name}: ${fmtStatus(before.status)} → ${fmtStatus(after.status)}`, "system");
    // Ready for pickup: tell the lead's owner so they can call the customer
    const lead = db.lead.findById(after.leadId);
    if (after.status === "ready" && lead?.assignedTo) void notify([lead.assignedTo], { kind: "task", title: `Ready for pickup: ${name}`, body: lead.name, url: `/crm/repair/${after.id}` }, who.id);
  }
  if (after.technicianId && after.technicianId !== before?.technicianId) {
    const lead = db.lead.findById(after.leadId);
    void notify([after.technicianId], { kind: "assigned", title: `New repair job: ${name}`, body: [lead?.name, after.issue].filter(Boolean).join(" · ").slice(0, 140), url: `/crm/repair/${after.id}` }, who.id);
    if (before) db.leadNote.add(after.leadId, who.id, `Repair ${name} given to ${db.user.findById(after.technicianId)?.name ?? "a technician"}`, "system");
  }
}
