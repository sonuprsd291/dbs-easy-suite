/** Repair pack settings (Settings table, keys repair.*). */
import db from "@/lib/db";
import { DEFAULT_BRANDS, DEVICE_TYPES, listOf, resolveStatuses } from "./shared";

/** Per status: an approved template (with which value goes in each {{n}}), or a plain message used when there's no template */
export type RepairMessage = { template: string; lang: string; params?: string[]; text?: string };
export type RepairMessages = Record<string, RepairMessage>;

export function repairSettings() {
  const s = db.settings.getMany(["repair.prefix", "repair.terms", "repair.warrantyDays", "repair.messages", "repair.deliveredStage", "repair.requirePayment", "repair.review", "repair.reviewUrl", "repair.docs", "repair.types", "repair.brands", "repair.brandsOnly", "repair.itemLabel", "repair.statuses"]);
  let messages: RepairMessages = {};
  try { const v = JSON.parse(s["repair.messages"] || "{}"); if (v && typeof v === "object") messages = v; } catch { /* none */ }
  let saved: unknown = [];
  try { saved = JSON.parse(s["repair.statuses"] || "[]"); } catch { /* defaults */ }
  const statuses = resolveStatuses(saved);
  // Older setting: the stage for delivered
  const del = statuses.find((x) => x.id === "delivered");
  if (del && !del.stage && s["repair.deliveredStage"] && db.stage.findById(s["repair.deliveredStage"])) del.stage = s["repair.deliveredStage"];
  for (const x of statuses) if (x.stage && !db.stage.findById(x.stage)) x.stage = null;
  return {
    /** The job statuses: labels, colours, on/off, custom steps, and the lead stage each one moves the lead to */
    statuses,
    prefix: s["repair.prefix"] || "JOB",
    /** What this business repairs: its own types (Laptop, AC, Washing machine…) and brands, and what to call the item */
    deviceTypes: s["repair.types"] ? listOf(s["repair.types"]) : [...DEVICE_TYPES],
    brands: s["repair.brands"] !== undefined && s["repair.brands"] !== "" ? listOf(s["repair.brands"], 200) : s["repair.brands"] === "" ? [] : DEFAULT_BRANDS,
    brandsOnly: s["repair.brandsOnly"] === "1",
    itemLabel: (s["repair.itemLabel"] || "Device").slice(0, 30),
    terms: s["repair.terms"] || "Please collect your device within 30 days of being told it is ready. We are not responsible for data on the device; keep a backup. Repairs carry a 90-day warranty on the work done.",
    warrantyDays: Number(s["repair.warrantyDays"]) || 90,
    /** WhatsApp template per job status: {{1}} first name, {{2}} job number, {{3}} device, {{4}} link */
    messages,
    /** Lead stage to move to when a job is delivered (a "won" stage sends the conversion to Meta / Google) */
    deliveredStage: s["repair.deliveredStage"] || "",
    /** A job can't be delivered until it's paid (invoice paid, or payment mode recorded) */
    requirePayment: s["repair.requirePayment"] === "1",
    /** After delivery: ask for a Google review ({{1}} name, {{2}} the branch's review link, or this one) */
    review: parse<{ template: string; lang: string }>(s["repair.review"], { template: "", lang: "en" }),
    reviewUrl: s["repair.reviewUrl"] || "",
    /** PDFs on WhatsApp: a document template for each, sent automatically at these moments */
    docs: parse<RepairDocs>(s["repair.docs"], { receipt: { template: "", lang: "en", auto: true }, invoice: { template: "", lang: "en", auto: false }, paid: { template: "", lang: "en", auto: true } }),
  };
}

/** params: what goes in each {{n}} of the template, from DOC_VALUES (default: number, first name, amount) */
export type DocSetting = { template: string; lang: string; auto: boolean; params?: string[]; text?: string };
export type RepairDocs = { receipt: DocSetting; invoice: DocSetting; paid: DocSetting };
function parse<T>(raw: string | undefined, def: T): T {
  try { const v = JSON.parse(raw || ""); return v && typeof v === "object" ? { ...def, ...v } : def; } catch { return def; }
}
