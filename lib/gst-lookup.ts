/**
 * Look up a business by GSTIN through a GST API provider (set in Core settings → GST lookup).
 * Results are kept for 30 days so the same GSTIN doesn't use up API credits twice.
 *
 * Providers return the GST portal's taxpayer record (lgnm, tradeNam, pradr.addr…) or their own
 * flat names (legal_name_of_business…); `normalize` reads either.
 */
import { getDb, settings } from "@/lib/db";
import { GST_STATES, stateFromGstin, validGstin } from "@/lib/gst";

import { GST_PROVIDERS, type GstProvider } from "@/lib/gst-lookup-providers";
export { GST_PROVIDERS, type GstProvider };

export type GstDetails = {
  gstin: string; legalName: string; tradeName: string; status: string; type: string; constitution: string; registeredOn: string;
  pan: string; address: string; building: string; street: string; locality: string; city: string; district: string; state: string; stateName: string; pincode: string;
};

export function gstConfig() {
  const provider = (settings.get("gst.provider") || "gstincheck") as GstProvider;
  return { provider, apiKey: settings.get("gst.apiKey") || process.env.GST_API_KEY || "", url: settings.get("gst.url") || "", header: settings.get("gst.header") || "" };
}
export const gstConfigured = () => { const c = gstConfig(); return c.provider === "custom" ? !!c.url : !!c.apiKey; };

let ready = false;
function cache() {
  const g = getDb();
  if (!ready) { g.exec("CREATE TABLE IF NOT EXISTS GstCache (gstin TEXT PRIMARY KEY, data TEXT NOT NULL, fetchedAt TEXT NOT NULL)"); ready = true; }
  return g;
}

type Obj = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
/** The first nested object that looks like a taxpayer record. */
function findRecord(v: unknown, depth = 0): Obj | null {
  if (!v || typeof v !== "object" || depth > 5) return null;
  const o = v as Obj;
  if ("lgnm" in o || "tradeNam" in o || "legal_name_of_business" in o || "legalName" in o || "legal_name" in o || "trade_name" in o) return o;
  for (const k of Object.keys(o)) { const r = findRecord(o[k], depth + 1); if (r) return r; }
  return null;
}
const title = (x: string) => (x === x.toUpperCase() && /[A-Z]{3}/.test(x) ? x.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\b(Pvt|Ltd|Llp|Opc|Huf)\b/g, (m) => m.toUpperCase() === "LLP" || m.toUpperCase() === "OPC" || m.toUpperCase() === "HUF" ? m.toUpperCase() : m) : x);

export function normalize(raw: unknown, gstin: string): GstDetails | null {
  const r = findRecord(raw);
  if (!r) return null;
  const pradr = (r.pradr ?? r.principalPlaceOfBusinessFields ?? r.principal_place_of_business) as Obj | undefined;
  const a = ((pradr?.addr ?? pradr?.principalPlaceOfBusinessAddress ?? pradr) || {}) as Obj;
  const pincode = s(a.pncd ?? a.pinCode ?? a.pincode ?? r.pincode).match(/\d{6}/)?.[0] ?? "";
  const building = [s(a.flno ?? a.floorNumber), s(a.bno ?? a.buildingNumber), s(a.bnm ?? a.buildingName)].filter(Boolean).join(", ");
  const street = s(a.st ?? a.streetName), locality = s(a.loc ?? a.location), city = s(a.city), district = s(a.dst ?? a.districtName);
  let address = [building, street, locality].filter(Boolean).join(", ");
  const flat = s(pradr?.adr ?? r.principal_place_address ?? r.address ?? r.pradr_adr);
  if (!address && flat) address = flat;
  const code = stateFromGstin(gstin);
  return {
    gstin,
    legalName: title(s(r.lgnm ?? r.legal_name_of_business ?? r.legalName ?? r.legal_name)),
    tradeName: title(s(r.tradeNam ?? r.trade_name_of_business ?? r.tradeName ?? r.trade_name)),
    status: s(r.sts ?? r.gst_in_status ?? r.status), type: s(r.dty ?? r.taxpayer_type ?? r.taxpayerType),
    constitution: s(r.ctb ?? r.constitution_of_business ?? r.constitution), registeredOn: s(r.rgdt ?? r.date_of_registration ?? r.registrationDate),
    pan: gstin.slice(2, 12), address: title(address), building: title(building), street: title(street), locality: title(locality),
    city: title(city || district), district: title(district), state: code, stateName: GST_STATES.find((x) => x.code === code)?.name ?? s(a.stcd), pincode,
  };
}

function providerUrl(gstin: string): { url: string; headers: Record<string, string> } {
  const c = gstConfig();
  if (c.provider === "appyflow") return { url: `https://appyflow.in/api/verifyGST?gstNo=${gstin}&key_secret=${encodeURIComponent(c.apiKey)}`, headers: {} };
  if (c.provider === "custom") {
    const url = c.url.replace(/\{gstin\}/g, gstin).replace(/\{key\}/g, encodeURIComponent(c.apiKey));
    return { url, headers: c.header && c.apiKey ? { [c.header]: c.apiKey } : {} };
  }
  return { url: `https://sheet.gstincheck.co.in/check/${encodeURIComponent(c.apiKey)}/${gstin}`, headers: {} };
}

/** Fetch (or reuse a recent copy of) a GSTIN's registered details. */
export async function lookupGstin(input: string, opts: { fresh?: boolean } = {}): Promise<{ ok: true; data: GstDetails; cached: boolean } | { ok: false; error: string; status: number }> {
  const gstin = input.trim().toUpperCase();
  if (!validGstin(gstin)) return { ok: false, error: "That GSTIN doesn't look right. It's 15 characters, like 27ABCDE1234F1Z5.", status: 400 };
  const g = cache();
  if (!opts.fresh) {
    const hit = g.prepare("SELECT data, fetchedAt FROM GstCache WHERE gstin = ?").get(gstin) as { data: string; fetchedAt: string } | undefined;
    if (hit && Date.now() - Date.parse(hit.fetchedAt) < 30 * 864e5) return { ok: true, data: JSON.parse(hit.data), cached: true };
  }
  if (!gstConfigured()) return { ok: false, error: "GST lookup isn't set up yet. An admin can add a GST API key in Core settings → GST lookup.", status: 400 };
  const { url, headers } = providerUrl(gstin);
  let raw: unknown;
  try {
    const r = await fetch(url, { headers: { Accept: "application/json", ...headers }, signal: AbortSignal.timeout(12_000), cache: "no-store" });
    raw = await r.json().catch(() => null);
    if (!r.ok && !findRecord(raw)) return { ok: false, error: providerError(raw) || `The GST service answered ${r.status}. Check the API key in Core settings → GST lookup.`, status: 502 };
  } catch (e) {
    return { ok: false, error: e instanceof Error && e.name === "TimeoutError" ? "The GST service didn't answer in time. Try again." : "Couldn't reach the GST service. Try again.", status: 502 };
  }
  const data = normalize(raw, gstin);
  if (!data || (!data.legalName && !data.tradeName)) return { ok: false, error: providerError(raw) || "No business found for this GSTIN.", status: 404 };
  g.prepare("INSERT INTO GstCache (gstin, data, fetchedAt) VALUES (?,?,?) ON CONFLICT(gstin) DO UPDATE SET data = excluded.data, fetchedAt = excluded.fetchedAt").run(gstin, JSON.stringify(data), new Date().toISOString());
  return { ok: true, data, cached: false };
}

/**
 * Free: a GSTIN already saved somewhere in the suite (a business, person, vendor, past invoice or an
 * earlier lookup), turned into the same shape as an API result.
 */
export function findInRecords(input: string): (GstDetails & { source: string }) | null {
  const gstin = input.trim().toUpperCase();
  if (!validGstin(gstin)) return null;
  const g = cache();
  const code = stateFromGstin(gstin), stateName = GST_STATES.find((x) => x.code === code)?.name ?? "";
  const blank: GstDetails = { gstin, legalName: "", tradeName: "", status: "", type: "", constitution: "", registeredOn: "", pan: gstin.slice(2, 12), address: "", building: "", street: "", locality: "", city: "", district: "", state: code, stateName, pincode: "" };
  const q = <T,>(sql: string): T | undefined => { try { return g.prepare(sql).get(gstin) as T | undefined; } catch { return undefined; } };
  const hit = q<{ data: string }>("SELECT data FROM GstCache WHERE gstin = ?");
  if (hit) return { ...JSON.parse(hit.data), source: "an earlier lookup" };
  type B = { name: string; billingName: string | null; billingAddress: string | null; billingCity: string | null; billingPincode: string | null };
  for (const [t, label] of [["Company", "your businesses"], ["Contact", "your contacts"]] as const) {
    const r = q<B>(`SELECT name, billingName, billingAddress, billingCity, billingPincode FROM ${t} WHERE UPPER(gstin) = ? ORDER BY (billingAddress IS NULL), rowid DESC LIMIT 1`);
    if (r) return { ...blank, legalName: r.billingName || r.name, tradeName: r.billingName && r.billingName !== r.name ? r.name : "", address: r.billingAddress ?? "", city: r.billingCity ?? "", pincode: r.billingPincode ?? "", source: label };
  }
  const v = q<{ name: string; address: string | null }>("SELECT name, address FROM AcVendor WHERE UPPER(gstin) = ? ORDER BY (address IS NULL), rowid DESC LIMIT 1");
  if (v) return { ...blank, legalName: v.name, address: v.address ?? "", source: "your vendors" };
  const i = q<{ customerName: string; customerAddress: string | null }>("SELECT customerName, customerAddress FROM Invoice WHERE UPPER(customerGstin) = ? ORDER BY (customerAddress IS NULL), createdAt DESC LIMIT 1");
  if (i) return { ...blank, legalName: i.customerName, address: i.customerAddress ?? "", source: "your past invoices" };
  return null;
}

/** Keep details read from the GST portal text, so the next form with this GSTIN fills itself. */
export function saveToCache(d: GstDetails) {
  cache().prepare("INSERT INTO GstCache (gstin, data, fetchedAt) VALUES (?,?,?) ON CONFLICT(gstin) DO UPDATE SET data = excluded.data, fetchedAt = excluded.fetchedAt").run(d.gstin, JSON.stringify(d), new Date().toISOString());
}

/** A provider's own error text, if it sent one (wrong key, credits used up, invalid GSTIN…). */
function providerError(raw: unknown): string {
  if (!raw || typeof raw !== "object") return "";
  const o = raw as Obj;
  const m = s(o.message ?? o.error ?? o.msg ?? (o.error as Obj | undefined)?.message);
  if (!m || /^success/i.test(m)) return "";
  return `GST service: ${m.slice(0, 200)}`;
}
