/** WhatsApp marketing rules: quiet hours, how many broadcasts one person gets a week, and when to stop a broadcast that's failing. */
import db, { getDb } from "./db";

export type WaSettings = { quiet: boolean; /** "21:00", Indian time */ quietFrom: string; quietTo: string; /** 0 = no limit */ maxPerWeek: number; /** What Meta charges for one message to an Indian number, in rupees before GST */ rates: WaRates };
export type WaRates = { marketing: number; utility: number; service: number };
export const WA_DEFAULTS: WaSettings = { quiet: true, quietFrom: "21:00", quietTo: "09:00", maxPerWeek: 0, rates: { marketing: 0.8631, utility: 0.115, service: 0.115 } }; // Meta's India rates from October 2026
const KEY = "wa.marketing";
const time = (v: unknown, d: string) => (typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : d);

export function waSettings(): WaSettings {
  try { return cleanWaSettings(JSON.parse(db.settings.get(KEY) || "{}")); } catch { return WA_DEFAULTS; }
}
export function cleanWaSettings(b: Partial<Record<keyof WaSettings, unknown>>): WaSettings {
  const n = Math.round(Number(b.maxPerWeek)), r = (b.rates && typeof b.rates === "object" ? b.rates : {}) as Partial<Record<keyof WaRates, unknown>>;
  const rate = (k: keyof WaRates) => { const v = r[k] == null || r[k] === "" ? NaN : Number(r[k]); return v >= 0 && v <= 1000 ? v : WA_DEFAULTS.rates[k]; };
  return { quiet: typeof b.quiet === "boolean" ? b.quiet : WA_DEFAULTS.quiet, quietFrom: time(b.quietFrom, WA_DEFAULTS.quietFrom), quietTo: time(b.quietTo, WA_DEFAULTS.quietTo), maxPerWeek: n > 0 ? Math.min(n, 50) : 0, rates: { marketing: rate("marketing"), utility: rate("utility"), service: rate("service") } };
}
export const saveWaSettings = (s: WaSettings) => db.settings.set(KEY, JSON.stringify(s));

/** Is it quiet time in India now? The hours may run past midnight (21:00 to 09:00). */
export function quietNow(s: WaSettings, now = Date.now()): boolean {
  if (!s.quiet || s.quietFrom === s.quietTo) return false;
  const t = new Date(now + 330 * 60_000).toISOString().slice(11, 16);
  return s.quietFrom < s.quietTo ? t >= s.quietFrom && t < s.quietTo : t >= s.quietFrom || t < s.quietTo;
}

const WEEK = 7 * 864e5;
/** Numbers that already got `max` broadcasts in the last seven days */
export function cappedSet(max: number): Set<string> {
  if (!max) return new Set();
  return new Set((getDb().prepare("SELECT phone FROM BroadcastRecipient WHERE sentAt > ? AND enrollmentId IS NULL AND status IN ('sent', 'delivered', 'read') GROUP BY phone HAVING COUNT(*) >= ?").all(new Date(Date.now() - WEEK).toISOString(), max) as { phone: string }[]).map((r) => r.phone));
}
export function overCap(phone: string, max: number): boolean {
  if (!max) return false;
  return (getDb().prepare("SELECT COUNT(*) AS n FROM BroadcastRecipient WHERE phone = ? AND sentAt > ? AND enrollmentId IS NULL AND status IN ('sent', 'delivered', 'read')").get(phone, new Date(Date.now() - WEEK).toISOString()) as { n: number }).n >= max;
}
/** What a message cost, from what Meta says it billed. Null = charged, but at a rate we don't have (another country, another kind). */
export function costOf(phone: string, category: string, charged: boolean, rates: WaRates): number | null {
  if (!charged) return 0;
  const kind = category === "marketing_lite" ? "marketing" : category;
  return /^91\d{10}$/.test(phone) && Object.hasOwn(rates, kind) ? rates[kind as keyof WaRates] : null;
}
/** Ten failures in a row means something is wrong with the account or the template, not with ten people. */
export const stopHere = (failedInRow: number) => failedInRow >= 10;
