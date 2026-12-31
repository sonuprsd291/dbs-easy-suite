"use client";

import { useState, type ReactNode } from "react";
import { Megaphone } from "lucide-react";

const GROUPS: { title: string; fields: [string, string][] }[] = [
  {
    title: "Ad details",
    fields: [
      ["utmSource", "Source"], ["utmMedium", "Medium"], ["utmCampaign", "Campaign"], ["utmId", "Campaign ID"],
      ["adGroup", "Ad group / set"], ["adGroupId", "Ad group ID"], ["ad", "Ad"], ["adId", "Ad ID"],
      ["utmTerm", "Keyword"], ["matchType", "Match type"], ["utmContent", "Content"],
      ["placement", "Placement"], ["network", "Network"], ["device", "Device"],
    ],
  },
  {
    title: "Click & browser IDs",
    fields: [
      ["gclid", "gclid"], ["gbraid", "gbraid"], ["wbraid", "wbraid"], ["fbclid", "fbclid"],
      ["fbc", "fbc"], ["fbp", "fbp"], ["ttclid", "ttclid"], ["msclkid", "msclkid"],
      ["gaClientId", "GA client ID"], ["gaSessionId", "GA session ID"],
    ],
  },
  {
    title: "Visit",
    fields: [
      ["formName", "Form"], ["landingPage", "Landing page"], ["referrer", "Referrer"],
      ["clientIp", "IP"], ["userAgent", "Browser"], ["pixelEventId", "Pixel event ID"],
    ],
  },
  {
    title: "Contact details",
    fields: [["firstName", "First name"], ["lastName", "Last name"], ["address", "Address"], ["city", "City"], ["state", "State"], ["zip", "PIN / ZIP"], ["country", "Country"]],
  },
];

/** Meta sends the ad set and the ad in the keyword and content tags, so a lead from its forms gets Meta's own names */
const META_LABELS: Record<string, string> = { utmTerm: "Ad set", utmContent: "Ad", adGroup: "Ad set", adGroupId: "Ad set ID" };
const KEY_LABELS: Record<string, string> = { leadgen_id: "Meta lead ID", meta_form_id: "Meta form ID", campaign_id: "Campaign ID" };
/** "what_is_your_budget?" as people write it: "What is your budget?" */
function readable(key: string) {
  const t = KEY_LABELS[key] ?? key.replace(/_+/g, " ").trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function parse(json: unknown): Record<string, string> | null {
  if (typeof json !== "string" || !json) return null;
  try {
    const v = JSON.parse(json);
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}

/** `stacked`: a form's questions can be long, so each goes above its answer */
function Rows({ title, rows, stacked = false }: { title: string; rows: string[][]; stacked?: boolean }) {
  const wrap = "min-w-0 whitespace-pre-line [overflow-wrap:anywhere]";
  return (
    <div>
      <p className="text-[11px] font-medium text-muted-foreground mb-1">{title}</p>
      <dl className={stacked ? "space-y-2 text-xs" : "grid grid-cols-[7.5rem_1fr] gap-x-2 gap-y-1 text-xs"}>
        {rows.map(([label, value], i) => (
          <div key={i} className={stacked ? undefined : "contents"}>
            <dt className={`${wrap} text-muted-foreground`}>{label}</dt>
            <dd className={stacked ? `${wrap} font-medium` : wrap}>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Collapsible attribution panel for the lead detail drawer. */
export function LeadTracking({ lead, card = false, note }: { lead: Record<string, unknown>; card?: boolean; /** Shown while closed too, e.g. what the lead cost */ note?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const extra = parse(lead.extra);
  const first = parse(lead.firstTouch);
  const meta = lead.utmMedium === "instant-form" || !!extra?.leadgen_id;

  const groups = GROUPS.map((g) => ({
    ...g,
    rows: g.fields.filter(([k]) => typeof lead[k] === "string" && lead[k]).map(([k, label]) => [(meta && META_LABELS[k]) || label, String(lead[k])]),
  })).filter((g) => g.rows.length);
  // The form's name falls back to its ID, so don't show the same number twice
  const answers = Object.entries(extra ?? {}).filter(([k, v]) => !(k === "meta_form_id" && String(v) === lead.formName)).map(([k, v]) => [readable(k), String(v)]);

  const firstRows = first
    ? Object.entries(first).filter(([k]) => k !== "ts").map(([k, v]) => [readable(k), String(v)])
    : [];

  if (!groups.length && !answers.length && !firstRows.length && !note) return null;

  const summary = [lead.utmSource, lead.utmMedium, lead.utmCampaign].filter(Boolean).join(" / ");

  return (
    <div className={card ? "rounded-2xl border bg-card p-4 space-y-3" : "space-y-2 pt-2 border-t"}>
      <button onClick={() => setOpen((o) => !o)} className="w-full flex items-center justify-between text-left">
        {card ? <span className="text-sm font-semibold inline-flex items-center gap-2"><Megaphone className="w-4 h-4 text-indigo-600" /> Campaign tracking</span> : <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Tracking</span>}
        {(groups.length > 0 || answers.length > 0 || firstRows.length > 0) && <span className="text-xs text-indigo-600">{open ? "Hide" : "Show"}</span>}
      </button>
      {note}
      {!open && !note && summary && <p className="text-xs text-muted-foreground truncate">{summary}</p>}
      {open && (
        <div className="space-y-3">
          {groups.map((g) => <Rows key={g.title} title={g.title} rows={g.rows} />)}
          {answers.length > 0 && <Rows title="Other form fields" rows={answers} stacked />}
          {firstRows.length > 0 && <Rows title="First visit" rows={firstRows} />}
        </div>
      )}
    </div>
  );
}
