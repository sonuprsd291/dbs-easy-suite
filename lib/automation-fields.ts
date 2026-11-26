/** Lead fields an automation can filter on ("Only when…"). Pure data + matching, shared by the editor and the engine. */
/** `join` links a row to the one before it ("and" if missing). Or starts a new group: A and B or C = (A and B) or C. */
export type Cond = { field: string; op: string; value: string; join?: "and" | "or" };

export type FieldDef = { key: string; label: string; group: string; kind?: "text" | "number" | "stage" | "owner" | "source" };

export const COND_FIELDS: FieldDef[] = [
  { key: "name", label: "Name", group: "Lead" }, { key: "company", label: "Company", group: "Lead" },
  { key: "email", label: "Email", group: "Lead" }, { key: "phone", label: "Phone", group: "Lead" },
  { key: "value", label: "Deal value", group: "Lead", kind: "number" }, { key: "source", label: "Lead source", group: "Lead", kind: "source" },
  { key: "stageId", label: "Stage", group: "Lead", kind: "stage" }, { key: "assignedTo", label: "Owner", group: "Lead", kind: "owner" },
  { key: "tags", label: "Tags", group: "Lead" }, { key: "notes", label: "Notes", group: "Lead" }, { key: "lostReason", label: "Lost reason", group: "Lead" },
  { key: "formName", label: "Form / campaign form name", group: "Where it came from" }, { key: "landingPage", label: "Landing page", group: "Where it came from" },
  { key: "referrer", label: "Referrer", group: "Where it came from" },
  { key: "utmSource", label: "UTM source", group: "Campaign" }, { key: "utmMedium", label: "UTM medium", group: "Campaign" },
  { key: "utmCampaign", label: "UTM campaign", group: "Campaign" }, { key: "utmContent", label: "UTM content", group: "Campaign" }, { key: "utmTerm", label: "UTM term", group: "Campaign" },
  { key: "adGroup", label: "Ad group", group: "Campaign" }, { key: "ad", label: "Ad name", group: "Campaign" }, { key: "adId", label: "Ad ID", group: "Campaign" },
  { key: "placement", label: "Placement", group: "Campaign" }, { key: "network", label: "Network", group: "Campaign" },
  { key: "device", label: "Device", group: "Campaign" }, { key: "matchType", label: "Match type", group: "Campaign" },
  { key: "firstName", label: "First name", group: "Contact details" }, { key: "lastName", label: "Last name", group: "Contact details" },
  { key: "address", label: "Address", group: "Contact details" }, { key: "city", label: "City", group: "Contact details" },
  { key: "state", label: "State", group: "Contact details" }, { key: "zip", label: "ZIP / PIN code", group: "Contact details" }, { key: "country", label: "Country", group: "Contact details" },
];

export const COND_OPS: { key: string; label: string; needsValue: boolean }[] = [
  { key: "is", label: "is", needsValue: true }, { key: "is_not", label: "is not", needsValue: true },
  { key: "contains", label: "contains any of", needsValue: true }, { key: "not_contains", label: "contains none of", needsValue: true },
  { key: "starts_with", label: "starts with", needsValue: true },
  { key: "is_empty", label: "is empty", needsValue: false }, { key: "not_empty", label: "is not empty", needsValue: false },
  { key: "gt", label: "is more than", needsValue: true }, { key: "lt", label: "is less than", needsValue: true },
];

const BASE = new Set(COND_FIELDS.map((f) => f.key));
const OPS = new Set(COND_OPS.map((o) => o.key));
export const isCondField = (k: string) => BASE.has(k) || /^custom\.[a-z0-9_]{1,60}$/.test(k) || /^extra\.[A-Za-z0-9_ .-]{1,60}$/.test(k);

export function cleanConditions(raw: unknown): Cond[] | null {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > 10) return null;
  const out: Cond[] = [];
  for (const c of raw as Record<string, unknown>[]) {
    const field = typeof c?.field === "string" ? c.field : "";
    const op = typeof c?.op === "string" ? c.op : "";
    const value = typeof c?.value === "string" ? c.value.trim().slice(0, 300) : "";
    if (!isCondField(field) || !OPS.has(op)) return null;
    if (COND_OPS.find((o) => o.key === op)!.needsValue && !value) return null;
    const join = c?.join === "or" && out.length > 0 ? "or" as const : undefined;
    out.push(join ? { field, op, value, join } : { field, op, value });
  }
  return out;
}

function parseJson(v: unknown): Record<string, unknown> {
  try { const o = JSON.parse(String(v ?? "")); return o && typeof o === "object" ? o : {}; } catch { return {}; }
}

/** The text a condition compares against. */
export function leadFieldValue(lead: Record<string, unknown>, field: string): string {
  if (field.startsWith("custom.")) return String(parseJson(lead.custom)[field.slice(7)] ?? "");
  if (field.startsWith("extra.")) return String(parseJson(lead.extra)[field.slice(6)] ?? "");
  if (field === "tags") { try { const t = JSON.parse(String(lead.tags ?? "[]")); return Array.isArray(t) ? t.join(", ") : ""; } catch { return ""; } }
  return lead[field] === null || lead[field] === undefined ? "" : String(lead[field]);
}

/** Splits the rows into groups at each "or". */
export function condGroups(conds: Cond[]): Cond[][] {
  const groups: Cond[][] = [];
  conds.forEach((c, i) => { if (i === 0 || c.join === "or") groups.push([c]); else groups[groups.length - 1].push(c); });
  return groups;
}

/** Every row in at least one group must hold (rows joined by And; Or starts a new group). No rows = match.
 *  Several values separated by commas mean "any of". Text compares case-insensitively. */
export function leadMatches(lead: Record<string, unknown>, conds: Cond[]): boolean {
  if (!conds.length) return true;
  return condGroups(conds).some((g) => g.every((c) => condHolds(lead, c)));
}

function condHolds(lead: Record<string, unknown>, c: Cond): boolean {
  {
    const v = leadFieldValue(lead, c.field).trim().toLowerCase();
    const wants = c.value.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    switch (c.op) {
      case "is": return wants.includes(v);
      case "is_not": return !wants.includes(v);
      case "contains": return wants.some((w) => v.includes(w));
      case "not_contains": return !wants.some((w) => v.includes(w));
      case "starts_with": return wants.some((w) => v.startsWith(w));
      case "is_empty": return v === "";
      case "not_empty": return v !== "";
      case "gt": return v !== "" && Number(v) > Number(c.value);
      case "lt": return v !== "" && Number(v) < Number(c.value);
      default: return false;
    }
  }
}

/** "A and B, or C" in words. */
export function describeConds(conds: Cond[], labelOf?: (k: string) => string): string {
  return condGroups(conds).map((g) => g.map((c) => describeCond(c, labelOf)).join(" and ")).join(", or ");
}

export function describeCond(c: Cond, labelOf: (k: string) => string = (k) => k): string {
  const f = COND_FIELDS.find((x) => x.key === c.field)?.label ?? labelOf(c.field);
  const o = COND_OPS.find((x) => x.key === c.op)!;
  return `${f} ${o.label}${o.needsValue ? ` “${c.value}”` : ""}`;
}
