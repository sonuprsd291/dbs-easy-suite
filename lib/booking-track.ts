/**
 * Where a booking came from: the campaign tags on the booking link, or the last campaign visit that
 * crm-track.js remembered on the business's website. Pure functions, used by the booking page and its API.
 */
const PARAMS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "utm_id", "utm_adgroup", "utm_ad", "adgroup_id", "ad_id",
  "placement", "network", "device", "matchtype", "gclid", "gbraid", "wbraid", "fbclid", "ttclid", "msclkid"];
const KEYS = new Set([...PARAMS, "landing_page", "referrer", "fbc", "fbp", "ga_client_id"]);

/** Reads it in the browser */
export function trackFrom(href: string, cookies: string, referrer: string): Record<string, string> {
  const out: Record<string, string> = {};
  const cookie = (n: string) => { const m = cookies.split("; ").find((c) => c.startsWith(`${n}=`)); try { return m ? decodeURIComponent(m.slice(n.length + 1)) : ""; } catch { return ""; } };
  const url = new URL(href);
  // Inside a website, book.js passes on what that website knows
  for (const k of url.searchParams.has("embed") ? KEYS : PARAMS) { const v = url.searchParams.get(k); if (v) out[k] = v; }
  if (!Object.keys(out).length) {
    // No tags on this link: the campaign that brought them to the website, when the site has crm-track.js
    try { for (const [k, v] of Object.entries(JSON.parse(cookie("_crm_lt") || "{}") ?? {})) if (KEYS.has(k) && typeof v === "string") out[k] = v; } catch { /* not ours */ }
  }
  out.landing_page ||= `${url.origin}${url.pathname}${url.search}`;
  try { if (referrer && new URL(referrer).host !== url.host) out.referrer ||= referrer; } catch { /* no referrer */ }
  for (const [k, n] of [["fbc", "_fbc"], ["fbp", "_fbp"], ["ga_client_id", "_ga"]]) { const v = cookie(n); if (v) out[k] = v; }
  return out;
}

/** Keeps only known tracking fields, as short text: the page is public, so nothing else may reach the lead */
export function cleanTrack(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!v || typeof v !== "object" || Array.isArray(v)) return out;
  for (const [k, x] of Object.entries(v)) if (KEYS.has(k) && typeof x === "string" && x.trim()) out[k] = x.trim().slice(0, k === "landing_page" ? 1000 : 500);
  if (out.landing_page && !/^https?:\/\//i.test(out.landing_page)) delete out.landing_page;
  if (out.referrer && !/^https?:\/\//i.test(out.referrer)) delete out.referrer;
  return out;
}
