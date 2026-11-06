import db, { type FullLead } from "./db";
import { fieldDefs, matchAll, type Cond } from "./lead-fields";

/**
 * Automatic field values: "if <conditions> then set <custom field> to <value>".
 * Rules run top to bottom; the first rule that matches decides a field, later rules can't change it.
 * A value that is already filled in (typed by hand or answered in the form) is never overwritten.
 */
export interface FieldRule {
  id: string;
  name: string;
  conds: Cond[];
  /** key of a custom field */
  target: string;
  value: string;
}

export function getFieldRules(): FieldRule[] {
  try {
    const arr = JSON.parse(db.settings.get("fieldrules.rules") || "[]");
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((r) => r && typeof r === "object" && r.id && r.target)
      .map((r) => ({
        id: String(r.id), name: String(r.name ?? ""),
        conds: Array.isArray(r.conds) ? r.conds.filter((c: Cond) => c && c.field && c.op) : [],
        target: String(r.target),
        value: String(r.value ?? "").slice(0, 500),
      }));
  } catch { return []; }
}

function customOf(lead: FullLead): Record<string, string> {
  try { const c = lead.custom ? JSON.parse(lead.custom as string) : {}; return c && typeof c === "object" ? c : {}; } catch { return {}; }
}

/** Values the rules would set on this lead right now (only for fields that are still empty). */
export function fieldRuleValues(lead: FullLead, rules = getFieldRules(), defs = fieldDefs(db.customField.findAll())): Record<string, string> {
  if (!rules.length) return {};
  const known = new Set(db.customField.findAll().map((f) => f.key));
  const have = customOf(lead);
  const out: Record<string, string> = {};
  for (const r of rules) {
    if (!r.value.trim() || !known.has(r.target) || have[r.target] || out[r.target]) continue;
    if (!matchAll(lead as unknown as Record<string, unknown>, r.conds, defs)) continue;
    out[r.target] = r.value.trim();
  }
  return out;
}

/** Apply the rules to one lead; returns the (possibly updated) lead. */
export function applyFieldRules(lead: FullLead): FullLead {
  try {
    const values = fieldRuleValues(lead);
    if (!Object.keys(values).length) return lead;
    return db.lead.setCustom(lead.id, values) ?? lead;
  } catch (e) {
    console.warn("[field-rules]", e);
    return lead;
  }
}

/** Run the rules over every lead (fills empty values only). Returns how many leads changed. */
export function applyFieldRulesToAll(): { checked: number; changed: number } {
  const rules = getFieldRules();
  const defs = fieldDefs(db.customField.findAll());
  let checked = 0, changed = 0;
  for (const s of db.stage.findManyWithLeads()) {
    for (const l of s.leads as unknown as FullLead[]) {
      checked++;
      const values = fieldRuleValues(l, rules, defs);
      if (Object.keys(values).length) { db.lead.setCustom(l.id, values); changed++; }
    }
  }
  return { checked, changed };
}
