/** Repair pack settings (Settings table, keys repair.*). */
import db from "@/lib/db";

export type RepairMessages = Record<string, { template: string; lang: string }>;

export function repairSettings() {
  const s = db.settings.getMany(["repair.prefix", "repair.terms", "repair.warrantyDays", "repair.messages", "repair.deliveredStage", "repair.requirePayment"]);
  let messages: RepairMessages = {};
  try { const v = JSON.parse(s["repair.messages"] || "{}"); if (v && typeof v === "object") messages = v; } catch { /* none */ }
  return {
    prefix: s["repair.prefix"] || "JOB",
    terms: s["repair.terms"] || "Please collect your device within 30 days of being told it is ready. We are not responsible for data on the device; keep a backup. Repairs carry a 90-day warranty on the work done.",
    warrantyDays: Number(s["repair.warrantyDays"]) || 90,
    /** WhatsApp template per job status: {{1}} first name, {{2}} job number, {{3}} device, {{4}} link */
    messages,
    /** Lead stage to move to when a job is delivered (a "won" stage sends the conversion to Meta / Google) */
    deliveredStage: s["repair.deliveredStage"] || "",
    /** A job can't be delivered until it's paid (invoice paid, or payment mode recorded) */
    requirePayment: s["repair.requirePayment"] === "1",
  };
}
