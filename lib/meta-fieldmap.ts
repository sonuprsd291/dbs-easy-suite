/**
 * Maps Meta Instant Form questions to CRM fields.
 * Saved in Settings key `meta.fieldMap` as JSON: { "<question key from Meta>": "<target>" }
 * target = "custom:<field key>" | "name" | "phone" | "email" | "company" | "ignore"
 * Questions with no saved choice are matched automatically (see matchCustomField).
 */
import db from "./db";
import { getSetting } from "./config";
import { getLeadAdsConfig } from "./meta-leads";
import { matchCustomField } from "./tracking";

export const BUILTIN_TARGETS = [
  { value: "name", label: "Name" }, { value: "phone", label: "Phone" }, { value: "email", label: "Email" }, { value: "company", label: "Company" },
  { value: "address", label: "Address" }, { value: "city", label: "City" }, { value: "state", label: "State" }, { value: "zip", label: "PIN / ZIP" }, { value: "country", label: "Country" },
] as const;

export function getFieldMap(): Record<string, string> {
  try { const m = JSON.parse(db.settings.get("meta.fieldMap") || "{}"); return m && typeof m === "object" ? m : {}; } catch { return {}; }
}

export function cleanFieldMap(input: unknown): Record<string, string> {
  const keys = new Set(db.customField.findAll().map((f) => f.key));
  const out: Record<string, string> = {};
  if (!input || typeof input !== "object") return out;
  for (const [q, t] of Object.entries(input as Record<string, unknown>)) {
    if (typeof t !== "string" || !q.trim() || q.length > 200) continue;
    if (t === "ignore" || BUILTIN_TARGETS.some((b) => b.value === t) || (t.startsWith("custom:") && keys.has(t.slice(7)))) out[q] = t;
  }
  return out;
}

/** Where an incoming answer should go, or null to leave it for automatic handling. */
export function targetFor(question: string, map = getFieldMap()): string | null {
  return map[question] ?? null;
}

export type MappingRow = { name: string; label: string; sample: string; count: number; saved: string | null; auto: string | null };

/** Every question we know about: saved choices, answers that didn't match anything, and the questions on the Page's forms. */
export async function listQuestions(): Promise<MappingRow[]> {
  const map = getFieldMap();
  const fields = db.customField.findAll();
  const rows = new Map<string, MappingRow>();
  const autoOf = (n: string) => { const k = matchCustomField(n, fields); return k ? `custom:${k}` : null; };
  const add = (name: string, label?: string, sample?: string) => {
    const r = rows.get(name) ?? { name, label: label || name, sample: "", count: 0, saved: map[name] ?? null, auto: autoOf(name) };
    if (label && r.label === name) r.label = label;
    if (sample && !r.sample) r.sample = sample;
    rows.set(name, r);
    return r;
  };
  for (const k of Object.keys(map)) add(k);
  for (const l of db.query<{ extra: string }>("SELECT extra FROM Lead WHERE source = 'meta' AND extra IS NOT NULL ORDER BY createdAt DESC LIMIT 800")) {
    try { for (const [k, v] of Object.entries(JSON.parse(l.extra) as Record<string, unknown>)) { if (/^(ad_|adset_|campaign_|form_|leadgen_|meta_)/.test(k)) continue; add(k, undefined, String(v)).count++; } } catch { /* skip */ }
  }
  const { token } = getLeadAdsConfig(); const pageId = getSetting("meta.pageId", "META_PAGE_ID");
  if (token && pageId) {
    try {
      const url = `${process.env.META_GRAPH_BASE || "https://graph.facebook.com"}/v21.0/${encodeURIComponent(pageId)}/leadgen_forms?fields=questions&limit=50&access_token=${encodeURIComponent(token)}`;
      const d = await (await fetch(url, { signal: AbortSignal.timeout(15000) })).json() as { data?: { questions?: { key: string; label?: string; type?: string }[] }[] };
      for (const f of d.data ?? []) for (const q of f.questions ?? []) {
        if (!q.key) continue;
        add(q.key, q.label);
      }
    } catch { /* optional */ }
  }
  return [...rows.values()].filter((r) => !/^(full_name|first_name|last_name|phone_number|phone|email|work_email|company_name|street_address|address|city|state|zip_code|country)$/i.test(r.name)).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** Move answers that were stored in "Other form fields" into the fields they belong to (using saved choices and automatic matching). */
export function applyToExistingLeads(): { leads: number; moved: number; ignored: number } {
  const map = getFieldMap();
  const fields = db.customField.findAll();
  let leads = 0, moved = 0, ignored = 0;
  for (const l of db.query<{ id: string; extra: string; name: string; phone: string | null; email: string | null; company: string | null }>("SELECT id, extra, name, phone, email, company FROM Lead WHERE source = 'meta' AND extra IS NOT NULL")) {
    let extra: Record<string, string>;
    try { extra = JSON.parse(l.extra); } catch { continue; }
    const custom: Record<string, string> = {}; const patch: Record<string, string> = {}; const contact: Record<string, string> = {};
    let touched = false;
    for (const [q, v] of Object.entries({ ...extra })) {
      const t = targetFor(q, map) ?? (matchCustomField(q, fields) ? `custom:${matchCustomField(q, fields)}` : null);
      if (!t) continue;
      if (t === "ignore") { delete extra[q]; ignored++; touched = true; continue; }
      if (t.startsWith("custom:")) custom[t.slice(7)] = String(v);
      else if ((t === "phone" && !l.phone) || (t === "email" && !l.email) || (t === "company" && !l.company) || t === "name") patch[t] = String(v);
      else if (t === "address" || t === "city" || t === "state" || t === "zip" || t === "country") contact[t] = String(v);
      else continue;
      delete extra[q]; moved++; touched = true;
    }
    if (!touched) continue;
    leads++;
    if (Object.keys(custom).length) db.lead.setCustom(l.id, custom);
    if (Object.keys(patch).length) db.lead.update(l.id, patch);
    if (Object.keys(contact).length) db.lead.fillContact(l.id, contact);
    db.lead.setExtra(l.id, Object.keys(extra).length ? JSON.stringify(extra) : null);
  }
  return { leads, moved, ignored };
}
