/**
 * Repair pack: the lead pipeline follows the repair, like a service-centre ERP's deal status
 * (New → Qualified → Device received → Repair in progress → Send invoice → Payment received → Delivered / Won, Lost).
 * Each job status can name a lead stage; a lead sits at the stage of its least advanced open job,
 * and moves to the delivered stage once everything is back with the customer.
 */
import db, { type StageType } from "@/lib/db";
import { fireStageConversions } from "@/lib/conversions";
import { repairDb } from "./db";
import { repairSettings } from "./settings";
import { isOpen, statusOf, type StatusDef } from "./shared";

/** The lead stage for a lead's repairs right now, or null to leave the lead where it is. */
export function stageForRepairs(leadId: string, list: StatusDef[] = repairSettings().statuses): string | null {
  const jobs = repairDb.list({ leadId }).filter((j) => statusOf(j.status, list).kind !== "cancelled");
  if (!jobs.length) return null;
  const idx = (id: string) => { const i = list.findIndex((s) => s.id === id); return i < 0 ? list.length : i; };
  const open = jobs.filter((j) => isOpen(j.status, list));
  const at = open.length ? Math.min(...open.map((j) => idx(j.status))) : list.findIndex((s) => s.kind === "delivered");
  // The nearest status at or before it that names a stage (custom steps ride along with the one before)
  for (let i = at; i >= 0; i--) if (list[i]?.stage && list[i].kind !== "cancelled") return list[i].stage!;
  return null;
}

/** Move the lead to where its repairs are. Returns the new stage name when it moved. */
export function followRepairs(leadId: string, byUserId: string | null = null): string | null {
  const target = stageForRepairs(leadId);
  const lead = db.lead.findById(leadId);
  if (!target || !lead || lead.stageId === target) return null;
  const st = db.stage.findById(target);
  if (!st) return null;
  const moved = db.lead.update(lead.id, { stageId: target });
  if (!moved) return null;
  db.leadNote.add(lead.id, byUserId, `Moved to ${st.name} (repair status)`, "system");
  void fireStageConversions(moved).catch(() => {});
  return st.name;
}

const WANTED: { name: string; type: StageType; color: string; alias?: RegExp }[] = [
  { name: "New", type: "open", color: "#64748b", alias: /^new( lead)?$/i },
  { name: "Qualified", type: "qualified", color: "#0ea5e9", alias: /^qualif(ied|ication)$/i },
  { name: "Device received", type: "open", color: "#14b8a6" },
  { name: "Repair in progress", type: "open", color: "#eab308" },
  { name: "Send invoice", type: "open", color: "#f97316" },
  { name: "Payment received", type: "open", color: "#2563eb" },
  { name: "Delivered / Won", type: "won", color: "#16a34a", alias: /^(delivered( \/ won)?|won)$/i },
  { name: "Lost", type: "lost", color: "#ef4444", alias: /^lost$/i },
];
/** Which repair status kind moves the lead to which of the stages above */
const BY_KIND: Record<string, string> = { booked: "Qualified", picked: "Qualified", received: "Device received", working: "Repair in progress", ready: "Send invoice", paid: "Payment received", out: "Payment received", delivered: "Delivered / Won" };

/**
 * * Set up the ERP-style pipeline: adds the stages that are missing (existing ones with the same or a similar name, e.g. "Won", are reused and renamed;
 * nothing is deleted), puts them first in this order, and points each repair status at its stage.
 */
export function setupRepairPipeline(): { ok: true; created: string[]; kept: string[] } {
  const all = db.stage.findMany({ orderBy: { position: "asc" } });
  const created: string[] = [];
  const ids: Record<string, string> = {};
  for (const w of WANTED) {
    const hit = all.find((s) => s.name.trim().toLowerCase() === w.name.toLowerCase() || (w.alias && w.alias.test(s.name.trim())));
    if (hit && !Object.values(ids).includes(hit.id)) { ids[w.name] = hit.id; if (hit.type !== w.type || hit.name !== w.name) db.stage.update(hit.id, { type: w.type, name: w.name }); continue; }
    const s = db.stage.create({ name: w.name, color: w.color, type: w.type });
    ids[w.name] = s.id; created.push(w.name);
  }
  const mine = WANTED.map((w) => ids[w.name]);
  const others = db.stage.findMany({ orderBy: { position: "asc" } }).filter((s) => !mine.includes(s.id));
  // The lost stage stays last, after any other stages the business keeps
  db.stage.reorder([...mine.slice(0, -1), ...others.map((s) => s.id), mine[mine.length - 1]]);
  const list = repairSettings().statuses.map((s) => ({ ...s, stage: s.kind === "cancelled" ? null : s.kind === "working" && s.id !== "repair" ? null : ids[BY_KIND[s.kind]] ?? null }));
  db.settings.setMany({ "repair.statuses": JSON.stringify(list), "repair.deliveredStage": ids["Delivered / Won"] });
  return { ok: true, created, kept: others.map((s) => s.name) };
}
