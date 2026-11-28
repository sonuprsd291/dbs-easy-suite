"use client";

import { useState } from "react";
import { refreshPublicConfig, usePublicConfig } from "@/components/auth/use-public-config";
import { FEATURES, PACK_FEATURES } from "@/lib/features-shared";
import { MODULES } from "@/lib/modules";

/**
 * Core settings → Features: extras the suite keeps out of the way until you want them.
 * Off = the app works exactly as before; nothing about them shows anywhere.
 */
export function FeaturesCard() {
  const { features, modules } = usePublicConfig();
  const [err, setErr] = useState("");
  // Shown straight away; the saved value comes back with the config
  const [mine, setMine] = useState<Record<string, boolean>>({});
  async function set(id: string, on: boolean) {
    setErr(""); setMine((m) => ({ ...m, [id]: on }));
    const r = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ [`features.${id}`]: on ? "1" : "0" }) }).catch(() => null);
    if (!r?.ok) { setErr("Couldn't save. Try again."); setMine((m) => { const n = { ...m }; delete n[id]; return n; }); }
    refreshPublicConfig();
  }
  const packName = (id: string) => MODULES.find((m) => m.id === id)?.name ?? id;
  return (
    <div className="rounded-xl border bg-card p-6 space-y-4">
      <div><h2 className="text-base font-semibold">Features</h2>
        <p className="text-sm text-muted-foreground mt-0.5">Extras you can switch on when your business needs them. While one is off, nothing about it shows and the app works as before. An industry pack may switch some on for you; you can still turn them off here.</p></div>
      <ul className="divide-y rounded-lg border">
        {FEATURES.map((f) => {
          const by = Object.entries(PACK_FEATURES).filter(([p, ids]) => modules.includes(p) && (ids as readonly string[]).includes(f.id)).map(([p]) => packName(p));
          return (
            <li key={f.id} className="flex items-start gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <label htmlFor={`feat-${f.id}`} className="text-sm font-medium cursor-pointer">{f.label}</label>
                <p className="text-xs text-muted-foreground mt-0.5">{f.blurb}</p>
                {by.length > 0 && <p className="text-[11px] text-indigo-600 mt-1">On by default with the {by.join(", ")}</p>}
              </div>
              <input id={`feat-${f.id}`} type="checkbox" role="switch" className="mt-1 w-5 h-5 accent-indigo-600 shrink-0" checked={mine[f.id] ?? !!features?.[f.id]} disabled={!features} onChange={(e) => void set(f.id, e.target.checked)} />
            </li>
          );
        })}
      </ul>
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
    </div>
  );
}
