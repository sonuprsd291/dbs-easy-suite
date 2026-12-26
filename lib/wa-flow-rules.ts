/** WhatsApp question flow: types, defaults and answer checks (pure, safe in the browser). */
export type FlowSave = "name" | "email" | "zip" | "city" | "address" | "company" | "note" | `custom:${string}`;
export type FlowKind = "text" | "pin" | "email" | "choice";
/** inArea: a PIN must fall in one of your branches (otherwise it's asked again with `notServed`) */
export type FlowStep = { id: string; ask: string; save: FlowSave; kind: FlowKind; options: string[]; optional: boolean; inArea?: boolean };
export type FlowConfig = {
  on: boolean;
  /** "new": only people messaging for the first time; "unanswered": also known leads with a step still empty */
  who: "new" | "unanswered";
  steps: FlowStep[];
  done: string;
  doneNoBranch: string;
  pinFix: boolean;
  nudge: { on: boolean; after: number; max: number; text: string };
  /** Leads from your website or Meta forms: start the questions with an approved template */
  /** value1: what goes in the template's {{1}} ({{name}}, or a lead field like {{brand}} Service Center); fallback when that field is empty.
   *  answers: the step their reply to the welcome answers (e.g. "what's the problem?"), or "" to ask the first open question */
  invite: { on: boolean; template: string; pinTemplate: string; lang: string; value1: string; fallback: string; answers: string };
  /** Sent when a PIN isn't in any branch's area */
  notServed: string;
};

export const sid = () => Math.random().toString(36).slice(2, 10);

export const DEFAULT_FLOW: FlowConfig = {
  on: false,
  who: "new",
  steps: [
    { id: "pin", ask: "Hi {{name}}, welcome to {{business}}! To connect you with your nearest branch, please share your 6-digit area PIN code.", save: "zip", kind: "pin", options: [], optional: false },
    { id: "email", ask: "Thanks! What's your email address? (Reply SKIP to leave it out)", save: "email", kind: "email", options: [], optional: true },
    { id: "issue", ask: "Briefly, what do you need help with?", save: "note", kind: "text", options: [], optional: false },
  ],
  done: "Thank you {{name}}! Your nearest branch is {{branch}}. {{support_name}} will call you shortly, or you can reach them on {{support_phone}}.",
  doneNoBranch: "Thank you {{name}}! Our team will call you shortly.",
  pinFix: true,
  nudge: { on: true, after: 30, max: 2, text: "Hi {{name}}, just checking in. We need one more detail to help you:" },
  invite: { on: false, template: "", pinTemplate: "", lang: "en", value1: "{{name}}", fallback: "there", answers: "" },
  notServed: "We couldn't match that PIN code to one of our service areas. Could you please check it and send it again?",
};

export function parseFlow(raw: string | null | undefined): FlowConfig {
  try {
    const v = JSON.parse(raw || "") as Partial<FlowConfig>;
    if (!v || typeof v !== "object") return DEFAULT_FLOW;
    return {
      ...DEFAULT_FLOW, ...v,
      // `save` names the lead field the answer goes into: only the known fields or a custom field, never an arbitrary string
      steps: Array.isArray(v.steps) ? v.steps.filter((s) => s && typeof s.ask === "string" && okSaveTarget(s.save)).map((s) => ({ ...s, options: Array.isArray(s.options) ? s.options.map(String) : [], optional: !!s.optional, inArea: !!s.inArea })) : DEFAULT_FLOW.steps,
      notServed: typeof v.notServed === "string" && v.notServed.trim() ? v.notServed : DEFAULT_FLOW.notServed,
      nudge: { ...DEFAULT_FLOW.nudge, ...(v.nudge ?? {}) },
      invite: { ...DEFAULT_FLOW.invite, ...(v.invite ?? {}) },
    };
  } catch { return DEFAULT_FLOW; }
}

export const okSaveTarget = (save: unknown): save is string => typeof save === "string" && (Object.prototype.hasOwnProperty.call(SAVE_LABELS, save) || /^custom:[A-Za-z0-9_-]{1,60}$/.test(save));

export const SAVE_LABELS: Record<string, string> = {
  name: "Name", email: "Email", zip: "PIN code", city: "City", address: "Address", company: "Company", note: "Add as a note",
};

/** The question as sent: choices are listed with numbers. */
export function askText(step: FlowStep) {
  if (step.kind !== "choice" || !step.options.length) return step.ask;
  return `${step.ask}\n${step.options.map((o, i) => `${i + 1}. ${o}`).join("\n")}`;
}

const PIN = /^\d{6}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** A PIN the customer sent on its own (or as "pin 700045"), for corrections after the flow. */
export function loosePin(text: string): string | null {
  const m = text.trim().match(/^(?:my\s+)?(?:new\s+)?(?:pin(?:\s*code)?|pincode)?\s*(?:is|:|-)?\s*(\d{3}\s?\d{3})\s*$/i);
  return m ? m[1].replace(/\s/g, "") : null;
}

/** Check one answer: the value to save, "skip", or an error to send back with the question. */
export function checkAnswer(step: FlowStep, raw: string): { ok: true; value: string | null } | { ok: false; error: string } {
  const t = raw.trim();
  if (/^skip$/i.test(t)) return step.optional ? { ok: true, value: null } : { ok: false, error: "We need this one to help you." };
  if (!t) return { ok: false, error: "Please reply with text." };
  if (step.kind === "pin") {
    const p = loosePin(t) ?? t.replace(/\s/g, "");
    return PIN.test(p) ? { ok: true, value: p } : { ok: false, error: "That doesn't look like a 6-digit PIN code." };
  }
  if (step.kind === "email") {
    const e = t.toLowerCase();
    return EMAIL.test(e) ? { ok: true, value: e.slice(0, 200) } : { ok: false, error: "That doesn't look like an email address." };
  }
  if (step.kind === "choice" && step.options.length) {
    const n = Number(t.replace(/[^\d]/g, ""));
    if (/^\s*\d+\s*\.?\s*$/.test(t) && n >= 1 && n <= step.options.length) return { ok: true, value: step.options[n - 1] };
    const hit = step.options.find((o) => o.toLowerCase() === t.toLowerCase()) ?? step.options.find((o) => o.toLowerCase().startsWith(t.toLowerCase()) && t.length >= 3);
    return hit ? { ok: true, value: hit } : { ok: false, error: `Please reply with a number from 1 to ${step.options.length}.` };
  }
  return { ok: true, value: t.slice(0, 500) };
}

export function fillFlow(text: string, v: { name?: string | null; business: string; branch?: string | null; supportName?: string | null; supportPhone?: string | null }) {
  return text
    .replace(/\{\{\s*(name|first_name)\s*\}\}/g, (v.name ?? "").trim().split(/\s+/)[0] || "there")
    .replace(/\{\{\s*business\s*\}\}/g, v.business)
    .replace(/\{\{\s*branch\s*\}\}/g, v.branch ?? "")
    .replace(/\{\{\s*support_name\s*\}\}/g, v.supportName ?? "Our team")
    .replace(/\{\{\s*support_phone\s*\}\}/g, v.supportPhone ?? "")
    .replace(/[ \t]{2,}/g, " ").trim();
}

/** The welcome template's {{1}}: "{{name}}" or text with lead fields ("{{brand}} Service Center"). Any empty field → the fallback. */
export function inviteValue(tpl: string, name: string | null | undefined, field: (key: string) => string, fallback: string) {
  let empty = false;
  const out = (tpl || "{{name}}").replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_m, k: string) => {
    const v = k === "name" || k === "first_name" ? (name ?? "").trim().split(/\s+/)[0] : field(k);
    if (!v) empty = true;
    return v ?? "";
  }).trim();
  return empty || !out ? fallback || "there" : out;
}

const BRANDS: [RegExp, string][] = [
  [/lenovo|thinkpad/, "Lenovo"], [/hp|hewlett/, "HP"], [/dell|alienware/, "Dell"], [/asus/, "ASUS"], [/acer/, "Acer"],
  [/apple|macbook|imac/, "Apple"], [/samsung/, "Samsung"], [/msi/, "MSI"], [/sony|vaio/, "Sony"], [/toshiba/, "Toshiba"],
  [/microsoft|surface/, "Microsoft Surface"], [/lg/, "LG"], [/canon/, "Canon"], [/epson/, "Epson"], [/brother/, "Brother"],
  [/xerox/, "Xerox"], [/ricoh/, "Ricoh"], [/kyocera/, "Kyocera"], [/panasonic/, "Panasonic"], [/fujitsu/, "Fujitsu"], [/gigabyte/, "Gigabyte"],
];

/** The brand a website is about, from its address: lenovorepair.in → Lenovo. The name has to start the address (or a part of it). */
export function brandFromSite(site: string | null | undefined): string {
  if (!site) return "";
  let host = String(site).trim().toLowerCase();
  try { host = new URL(/^https?:\/\//.test(host) ? host : `https://${host}`).hostname; } catch { return ""; }
  host = host.replace(/^www\./, "");
  for (const part of host.split(/[.-]/)) for (const [re, name] of BRANDS) if (new RegExp(`^(${re.source})`).test(part)) return name;
  return "";
}

/** A value for the welcome's {{1}}: a lead field, a form field, or {{brand}} from the website the form was on. */
export function flowField(lead: Record<string, unknown>, key: string, fromLead: (k: string) => string): string {
  const v = fromLead(key);
  if (v) return v;
  let extra: Record<string, unknown> = {};
  try { extra = typeof lead.extra === "string" ? JSON.parse(lead.extra) : (lead.extra as Record<string, unknown>) ?? {}; } catch { /* none */ }
  const hit = Object.entries(extra).find(([k]) => k.toLowerCase().replace(/[\s_-]+/g, "") === key.toLowerCase().replace(/[\s_-]+/g, ""));
  if (hit && hit[1] != null && hit[1] !== "") return String(hit[1]);
  if (key.toLowerCase() === "brand") {
    for (const k of ["Source Website", "site", "source_website", "website"]) { const b = brandFromSite(extra[k] as string); if (b) return b; }
    return brandFromSite((lead.landingPage as string) || (lead.formUrl as string) || "");
  }
  return "";
}
