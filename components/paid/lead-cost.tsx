"use client";

/** On a lead: the campaign that brought it and about what it cost. Admins only; nothing shows when ads didn't bring it. */
import { useEffect, useState } from "react";
import { fmtDay } from "@/components/calendar/shared";
import type { LeadCost } from "@/lib/paid-rules";

export function useLeadAdCost(leadId: string, on: boolean): LeadCost | null {
  const [got, setGot] = useState<{ id: string; cost: LeadCost } | null>(null);
  useEffect(() => {
    if (!on) return;
    let old = false;
    void fetch(`/api/paid/lead?id=${encodeURIComponent(leadId)}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      .then((d: { cost: LeadCost | null } | null) => { if (!old && d?.cost) setGot({ id: leadId, cost: d.cost }); });
    return () => { old = true; };
  }, [leadId, on]);
  return got?.id === leadId ? got.cost : null;
}

export function LeadAdCost({ cost: c }: { cost: LeadCost }) {
  const day = (d: string) => fmtDay(d, { day: "numeric", month: "short" });
  return (
    <div className="flex items-start justify-between gap-3 text-sm">
      <span className="min-w-0"><span className="line-clamp-2 break-words font-medium">{c.campaign ?? c.platform}</span>{c.campaign && <span className="text-xs text-muted-foreground">{c.platform}</span>}</span>
      {c.amount !== null && (
        <span className="shrink-0 text-right" title={`${day(c.range.start)} to ${day(c.range.end)}`}>
          <span className="block font-semibold tabular-nums">about {new Intl.NumberFormat("en-IN", { style: "currency", currency: c.currency, maximumFractionDigits: 0 }).format(c.amount)}</span>
          <span className="block text-xs text-muted-foreground">{c.per === "campaign" ? "campaign average" : `${c.platform} average`}</span>
        </span>
      )}
    </div>
  );
}
