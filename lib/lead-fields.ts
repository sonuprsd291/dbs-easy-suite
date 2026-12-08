// Pure helpers shared by the browser (filters, list columns) and the server (assignment rules).
// Keep this file free of imports from db or node modules.

export type FieldType = "text" | "number" | "date" | "select";
export type FieldDef = { key: string; label: string; type: FieldType; options?: { value: string; label: string }[]; custom?: boolean };
export type CustomFieldLike = { key: string; label: string; type: string; options?: string[] };
export type Cond = { field: string; op: string; value: string };
type LeadLike = Record<string, unknown>;

export const SOURCE_OPTIONS = [
  { value: "meta", label: "Meta Ads" },
  { value: "google", label: "Google Ads" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "instagram", label: "Instagram" },
  { value: "facebook", label: "Facebook" },
  { value: "form", label: "Website form" },
  { value: "manual", label: "Manual" },
];

export const BUILTIN_FIELDS: FieldDef[] = [
  { key: "name", label: "Name", type: "text" },
  { key: "company", label: "Company", type: "text" },
  { key: "phone", label: "Phone", type: "text" },
  { key: "email", label: "Email", type: "text" },
  { key: "value", label: "Deal value", type: "number" },
  { key: "source", label: "Source", type: "select", options: SOURCE_OPTIONS },
  { key: "createdAt", label: "Date added", type: "date" },
  { key: "updatedAt", label: "Last updated", type: "date" },
  { key: "utmSource", label: "UTM source", type: "text" },
  { key: "utmMedium", label: "UTM medium", type: "text" },
  { key: "utmCampaign", label: "Campaign", type: "text" },
  { key: "utmContent", label: "UTM content", type: "text" },
  { key: "utmTerm", label: "UTM term / keyword", type: "text" },
  { key: "formName", label: "Form name", type: "text" },
  { key: "landingPage", label: "Landing page", type: "text" },
  { key: "address", label: "Address", type: "text" },
  { key: "city", label: "City", type: "text" },
  { key: "state", label: "State", type: "text" },
  { key: "country", label: "Country", type: "text" },
  { key: "zip", label: "ZIP / PIN", type: "text" },
  { key: "gclid", label: "Google click ID", type: "text" },
  { key: "fbclid", label: "Facebook click ID", type: "text" },
];

export function fieldDefs(custom: CustomFieldLike[] = []): FieldDef[] {
  return [
    ...BUILTIN_FIELDS,
    ...custom.map((c): FieldDef => ({
      key: `custom.${c.key}`,
      label: c.label,
      custom: true,
      type: c.type === "number" ? "number" : c.type === "date" ? "date" : c.type === "select" ? "select" : "text",
      options: c.type === "select" ? (c.options ?? []).map((o) => ({ value: o, label: o })) : undefined,
    })),
  ];
}

export function getValue(lead: LeadLike, key: string): string {
  if (key.startsWith("custom.")) {
    const raw = lead.custom;
    if (!raw) return "";
    try {
      const obj = typeof raw === "string" ? JSON.parse(raw) : raw;
      const v = (obj as Record<string, unknown>)[key.slice(7)];
      return v === undefined || v === null ? "" : String(v);
    } catch { return ""; }
  }
  const v = lead[key];
  return v === undefined || v === null ? "" : String(v);
}

export const OPS: Record<FieldType, { value: string; label: string }[]> = {
  text: [
    { value: "contains", label: "contains" },
    { value: "not_contains", label: "doesn't contain" },
    { value: "is", label: "is" },
    { value: "is_not", label: "is not" },
    { value: "starts", label: "starts with" },
    { value: "empty", label: "is empty" },
    { value: "not_empty", label: "is not empty" },
  ],
  number: [
    { value: "gt", label: "is more than" },
    { value: "lt", label: "is less than" },
    { value: "is", label: "equals" },
    { value: "empty", label: "is empty" },
    { value: "not_empty", label: "is not empty" },
  ],
  date: [
    { value: "last_days", label: "in the last (days)" },
    { value: "after", label: "is after" },
    { value: "before", label: "is before" },
    { value: "empty", label: "is empty" },
    { value: "not_empty", label: "is not empty" },
  ],
  select: [
    { value: "is", label: "is" },
    { value: "is_not", label: "is not" },
    { value: "empty", label: "is empty" },
    { value: "not_empty", label: "is not empty" },
  ],
};

export const needsValue = (op: string) => op !== "empty" && op !== "not_empty";

export function matchCond(lead: LeadLike, cond: Cond, defs: FieldDef[]): boolean {
  const def = defs.find((d) => d.key === cond.field);
  if (!def) return true; // field was deleted — don't block everything
  const raw = getValue(lead, cond.field);
  const want = (cond.value ?? "").trim();
  if (cond.op === "empty") return raw === "";
  if (cond.op === "not_empty") return raw !== "";
  if (!want) return true; // half-filled filter: ignore
  const a = raw.toLowerCase(), b = want.toLowerCase();
  switch (cond.op) {
    case "is": return def.type === "number" ? Number(raw) === Number(want) : a === b;
    case "is_not": return a !== b;
    case "contains": return a.includes(b);
    case "not_contains": return !a.includes(b);
    case "starts": return a.startsWith(b);
    case "gt": return raw !== "" && Number(raw) > Number(want);
    case "lt": return raw !== "" && Number(raw) < Number(want);
    case "after": return raw !== "" && new Date(raw).getTime() >= new Date(want).getTime();
    case "before": return raw !== "" && new Date(raw).getTime() <= new Date(want).getTime() + 86399999;
    case "last_days": return raw !== "" && new Date(raw).getTime() >= Date.now() - Number(want) * 86400000;
    default: return true;
  }
}

export function matchAll(lead: LeadLike, conds: Cond[], defs: FieldDef[]): boolean {
  return conds.every((c) => matchCond(lead, c, defs));
}
