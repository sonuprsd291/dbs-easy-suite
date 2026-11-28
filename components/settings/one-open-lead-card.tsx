"use client";

import { useEffect, useState } from "react";

/** CRM settings → Fields & rules: one open lead per phone number. */
export function OneOpenLeadCard() {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => { fetch("/api/settings", { cache: "no-store" }).then((r) => (r.ok ? r.json() : {})).then((s: Record<string, string>) => setOn(s["leads.oneOpen"] === "1")).catch(() => setOn(false)); }, []);
  async function toggle(v: boolean) {
    setOn(v);
    await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ "leads.oneOpen": v ? "1" : "0" }) }).catch(() => {});
  }
  if (on === null) return <div className="skeleton h-20 rounded-xl" />;
  return (
    <div className="rounded-xl border bg-card p-5">
      <label className="flex items-start gap-3">
        <input type="checkbox" className="w-4 h-4 mt-1 accent-indigo-600" checked={on} onChange={(e) => void toggle(e.target.checked)} />
        <span><span className="font-semibold block">One open lead per phone number</span>
          <span className="text-sm text-muted-foreground">A repeat enquiry from a number with an open lead goes onto that lead (with a note of what they asked), and nobody can add a second one by hand. Once the lead is won or lost, a new enquiry starts a new lead.</span></span>
      </label>
    </div>
  );
}
