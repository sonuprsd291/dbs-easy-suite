/**
 * Core fields on people (Contact) and businesses (Company), beyond name, phone, email, labels, notes and billing.
 * Pure: shared by the API and the screens.
 */
export type FieldDef = { key: string; label: string; type: "text" | "email" | "tel" | "url" | "date" | "select" | "user"; max: number; options?: string[]; suggest?: string[]; hint?: string };

export const SOURCES = ["Website", "Referral", "Walk-in", "WhatsApp", "Phone call", "Social media", "Ads", "Event", "Existing customer", "Other"];
export const INDUSTRIES = ["Manufacturing", "Retail", "Wholesale / distribution", "Food & beverage", "Healthcare", "Education", "IT & software", "Real estate", "Construction", "Hospitality", "Logistics", "Professional services", "Finance", "Media & marketing", "Agriculture", "Other"];
export const SIZES = ["1–10", "11–50", "51–200", "201–1000", "1000+"];
export const CHANNELS = ["Phone", "WhatsApp", "Email"];

export const PERSON_FIELDS: FieldDef[] = [
  { key: "jobTitle", label: "Job title", type: "text", max: 120 },
  { key: "department", label: "Department", type: "text", max: 120 },
  { key: "altPhone", label: "Other phone", type: "tel", max: 40 },
  { key: "altEmail", label: "Other email", type: "email", max: 200 },
  { key: "preferredChannel", label: "Prefers", type: "select", max: 20, options: CHANNELS },
  { key: "linkedin", label: "LinkedIn / website", type: "url", max: 300 },
  { key: "birthday", label: "Birthday", type: "date", max: 10 },
  { key: "source", label: "Source", type: "text", max: 80, suggest: SOURCES },
  { key: "ownerId", label: "Owner", type: "user", max: 40, hint: "Who looks after this person" },
];
export const COMPANY_FIELDS: FieldDef[] = [
  { key: "industry", label: "Industry", type: "text", max: 80, suggest: INDUSTRIES },
  { key: "size", label: "Employees", type: "select", max: 20, options: SIZES },
  { key: "altPhone", label: "Other phone", type: "tel", max: 40 },
  { key: "linkedin", label: "LinkedIn", type: "url", max: 300 },
  { key: "source", label: "Source", type: "text", max: 80, suggest: SOURCES },
  { key: "ownerId", label: "Account owner", type: "user", max: 40, hint: "Who looks after this business" },
];
export const PERSON_KEYS = PERSON_FIELDS.map((f) => f.key);
export const COMPANY_KEYS = COMPANY_FIELDS.map((f) => f.key);

/** Tidy the given core fields from a form/API body. Only keys present are returned (null clears). */
export function cleanCore(b: Record<string, unknown>, defs: FieldDef[], userOk: (id: string) => boolean): { value: Record<string, string | null> } | { error: string } {
  const v: Record<string, string | null> = {};
  for (const f of defs) {
    if (b[f.key] === undefined) continue;
    const raw = typeof b[f.key] === "string" ? (b[f.key] as string).trim().slice(0, f.max) : "";
    if (!raw) { v[f.key] = null; continue; }
    if (f.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) return { error: `${f.label} doesn't look like an email` };
    if (f.type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return { error: `${f.label} must be a date` };
    if (f.type === "select" && f.options && !f.options.includes(raw)) return { error: `Pick a ${f.label.toLowerCase()} from the list` };
    if (f.type === "user" && !userOk(raw)) return { error: `Pick the ${f.label.toLowerCase()} from your team` };
    if (f.type === "url") { v[f.key] = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`; continue; }
    v[f.key] = raw;
  }
  return { value: v };
}
