/**
 * Meta Instant Forms (Lead Ads) → CRM leads.
 *
 * Meta POSTs a small "leadgen" notification to our webhook; we then fetch the full answers
 * from the Graph API and create the lead (with campaign / ad / ad set attribution).
 */
import db from "./db";
import { getSetting, META_GRAPH_VERSION } from "./config";
import { createLeadFromRaw } from "./inbound";
import { getFieldMap, targetFor } from "./meta-fieldmap";

const GRAPH = `${process.env.META_GRAPH_BASE || "https://graph.facebook.com"}/${META_GRAPH_VERSION}`;

export function getLeadAdsConfig() {
  return {
    appSecret: getSetting("meta.appSecret", "META_APP_SECRET"),
    verifyToken: getSetting("meta.leadVerifyToken", "META_LEAD_VERIFY_TOKEN"),
    // A dedicated token with leads_retrieval; falls back to the Conversions API token
    token: getSetting("meta.leadsToken", "META_LEADS_TOKEN") || getSetting("meta.accessToken", "META_ACCESS_TOKEN"),
  };
}

interface GraphLead {
  id: string; created_time?: string; ad_id?: string; ad_name?: string; adset_id?: string; adset_name?: string;
  campaign_id?: string; campaign_name?: string; form_id?: string; is_organic?: boolean; platform?: string;
  field_data?: { name: string; values?: string[] }[];
}

async function graph<T>(path: string, token: string): Promise<T> {
  const res = await fetch(`${GRAPH}/${path}${path.includes("?") ? "&" : "?"}access_token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(20000) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message ?? `Meta API error ${res.status}`);
  return data as T;
}

const formNames = new Map<string, string>();

/** Fetch one lead from Meta and store it. Safe to call twice for the same id. */
export async function importLeadgen(leadgenId: string, opts: { revive?: boolean } = {}): Promise<"created" | "duplicate"> {
  const { token } = getLeadAdsConfig();
  if (!token) throw new Error("No Meta access token saved (Core settings → Meta)");
  if (!db.metaLead.claim(leadgenId, opts.revive)) return "duplicate";
  try {
    const l = await graph<GraphLead>(
      `${encodeURIComponent(leadgenId)}?fields=id,created_time,ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,form_id,is_organic,platform,field_data`, token);

    let formName = l.form_id ? formNames.get(l.form_id) : undefined;
    if (l.form_id && !formName) {
      try { formName = (await graph<{ name?: string }>(`${encodeURIComponent(l.form_id)}?fields=name`, token)).name; } catch { /* form name is optional */ }
      if (formName) formNames.set(l.form_id, formName);
    }

    const raw: Record<string, unknown> = {};
    const map = getFieldMap();
    const customRaw: Record<string, string> = {};
    for (const f of l.field_data ?? []) {
      const v = (f.values ?? []).join(", ").trim();
      if (!v) continue;
      const k = f.name.toLowerCase();
      const t = targetFor(f.name, map);
      if (t === "ignore") continue;
      if (t?.startsWith("custom:")) customRaw[t.slice(7)] = v;
      else if (t === "name" || t === "phone" || t === "email" || t === "company" || t === "address" || t === "city" || t === "state" || t === "zip" || t === "country") raw[t] = t === "phone" ? v.replace(/^p:/i, "") : v;
      else if (k === "full_name") raw.name = v;
      else if (k === "phone_number" || k === "phone") raw.phone = v.replace(/^p:/i, "");
      else if (k === "work_email" || k === "email") raw.email = v;
      else if (k === "company_name") raw.company = v;
      else raw[f.name] = v;
    }
    if (Object.keys(customRaw).length) raw.custom = customRaw;
    Object.assign(raw, {
      source: "meta",
      utm_source: l.platform === "ig" ? "instagram" : "facebook",
      utm_medium: l.is_organic ? "organic-lead-form" : "instant-form",
      utm_campaign: l.campaign_name, utm_term: l.adset_name, utm_content: l.ad_name,
      ad_id: l.ad_id, adset_id: l.adset_id, form_name: formName ?? l.form_id,
      leadgen_id: leadgenId, campaign_id: l.campaign_id, meta_form_id: l.form_id,
    });
    // Meta's own lead already counts as the "Lead" event; qualified/won are still sent when the stage changes
    const r = await createLeadFromRaw(raw, {}, { skipLeadEvent: true, createdAt: l.created_time });
    if (!r.ok) throw new Error(r.error);
    db.metaLead.link(leadgenId, r.id);
    db.leadNote.add(r.id, null, `Came in through the Meta Instant Form${formName ? ` “${formName}”` : ""}${l.campaign_name ? ` · campaign “${l.campaign_name}”` : ""}`, "system");
    return "created";
  } catch (e) {
    db.metaLead.release(leadgenId);
    throw e;
  }
}

/**
 * Safety net: asks Meta for recent leads on every form of the Page and imports any the webhook missed.
 * Needs the Page ID (Settings → Meta Instant Forms) and a token with leads_retrieval.
 */
export async function syncMissedLeads(days = 7, from?: string, revive = false): Promise<{ checked: number; created: number; errors: number; fixed: number }> {
  const { token } = getLeadAdsConfig();
  const pageId = getSetting("meta.pageId", "META_PAGE_ID");
  if (!token || !pageId) throw new Error("Add your Facebook Page ID and the leads token in Settings → Meta Instant Forms first");
  // Listing forms needs a Page token; system-user tokens can mint one
  let pageToken = token;
  try { const t = await graph<{ access_token?: string }>(`${encodeURIComponent(pageId)}?fields=access_token`, token); if (t.access_token) pageToken = t.access_token; } catch { /* use the saved token as is */ }

  // Either a start date (YYYY-MM-DD, at most a year back) or the last N days
  const fromMs = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? Date.parse(`${from}T00:00:00Z`) : NaN;
  const since = Math.floor((Number.isFinite(fromMs) ? Math.max(fromMs, Date.now() - 366 * 864e5) : Date.now() - Math.min(Math.max(days, 1), 90) * 864e5) / 1000);
  type Page<T> = { data?: T[]; paging?: { cursors?: { after?: string }; next?: string } };
  const all = async <T,>(path: string): Promise<T[]> => {
    const out: T[] = [];
    let after = "";
    for (let i = 0; i < 20; i++) {
      const r = await graph<Page<T>>(`${path}${after ? `&after=${encodeURIComponent(after)}` : ""}`, pageToken);
      out.push(...(r.data ?? []));
      if (!r.paging?.next || !r.paging.cursors?.after) break;
      after = r.paging.cursors.after;
    }
    return out;
  };

  const forms = await all<{ id: string }>(`${encodeURIComponent(pageId)}/leadgen_forms?fields=id&limit=100`);
  let checked = 0, created = 0, errors = 0, fixed = 0;
  const filtering = encodeURIComponent(JSON.stringify([{ field: "time_created", operator: "GREATER_THAN", value: since }]));
  for (const f of forms) {
    const leads = await all<{ id: string; created_time?: string }>(`${encodeURIComponent(f.id)}/leads?fields=id,created_time&limit=100&filtering=${filtering}`);
    for (const l of leads) {
      // Don't rely on Meta honouring the filter: skip anything older than the start date
      const t = l.created_time ? Date.parse(l.created_time) : NaN;
      if (Number.isFinite(t) && t < since * 1000) continue;
      checked++;
      try {
        if ((await importLeadgen(l.id, { revive })) === "created") created++;
        else if (l.created_time && db.metaLead.fixDate(l.id, l.created_time)) fixed++; // already here: correct a wrong "added" date
      } catch (e) { errors++; console.warn("[meta-sync]", e instanceof Error ? e.message : e); }
    }
  }
  return { checked, created, errors, fixed };
}
