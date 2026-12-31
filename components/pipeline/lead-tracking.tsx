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

function parse(json: unknown): Record<string, string> | null {
  if (typeof json !== "string" || !json) return null;
  try {
    const v = JSON.parse(json);
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}

/** Collapsible attribution panel for the lead detail drawer. */
export function LeadTracking({ lead, card = false, note }: { lead: Record<string, unknown>; card?: boolean; /** Shown while closed too, e.g. what the lead cost */ note?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const extra = parse(lead.extra);
  const first = parse(lead.firstTouch);

  const groups = GROUPS.map((g) => ({
    ...g,
    rows: g.fields.filter(([k]) => typeof lead[k] === "string" && lead[k]).map(([k, label]) => [label, String(lead[k])]),
  })).filter((g) => g.rows.length);
  if (extra) groups.push({ title: "Other form fields", fields: [], rows: Object.entries(extra).map(([k, v]) => [k, String(v)]) });

  const firstRows = first
    ? Object.entries(first).filter(([k]) => k !== "ts").map(([k, v]) => [k, String(v)])
    : [];

  if (!groups.length && !firstRows.length && !note) return null;

  const summary = [lead.utmSource, lead.utmMedium, lead.utmCampaign].filter(Boolean).join(" / ");

  return (
    <div className={card ? "rounded-2xl border bg-card p-4 space-y-3" : "space-y-2 pt-2 border-t"}>
      <button onClick={() => setOpen((o) => !o)} className="w-full flex items-center justify-between text-left">
        {card ? <span className="text-sm font-semibold inline-flex items-center gap-2"><Megaphone className="w-4 h-4 text-indigo-600" /> Campaign tracking</span> : <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Tracking</span>}
        {(groups.length > 0 || firstRows.length > 0) && <span className="text-xs text-indigo-600">{open ? "Hide" : "Show"}</span>}
      </button>
      {note}
      {!open && !note && summary && <p className="text-xs text-muted-foreground truncate">{summary}</p>}
      {open && (
        <div className="space-y-3">
          {groups.map((g) => (
            <div key={g.title}>
              <p className="text-[11px] font-medium text-muted-foreground mb-1">{g.title}</p>
              <dl className="grid grid-cols-[7.5rem_1fr] gap-x-2 gap-y-1 text-xs">
                {g.rows.map(([label, value]) => (
                  <div key={label} className="contents">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="min-w-0 break-all">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
          {firstRows.length > 0 && (
            <div>
              <p className="text-[11px] font-medium text-muted-foreground mb-1">First visit</p>
              <dl className="grid grid-cols-[7.5rem_1fr] gap-x-2 gap-y-1 text-xs">
                {firstRows.map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd className="min-w-0 break-all">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
