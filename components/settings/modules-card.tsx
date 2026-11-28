"use client";

import { useState } from "react";
import { Check, Lock } from "lucide-react";
import { refreshPublicConfig, usePublicConfig } from "@/components/auth/use-public-config";
import { MODULES } from "@/lib/modules";

/** The DBS Easy Suite products on this install: Core is always on, products can be switched on or off. */
export function ModulesCard() {
  const { modules, licensed } = usePublicConfig();
  const inPlan = (id: string) => !licensed || licensed.includes(id);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const products = MODULES.filter((m) => !m.core && m.available && !m.pack && inPlan(m.id));

  async function toggle(id: string) {
    const on = modules.includes(id);
    // Switching an app off also switches off the packs that plug into it
    const next = on ? modules.filter((m) => m !== id && m !== "core" && MODULES.find((x) => x.id === m)?.pack?.requires !== id) : [...modules.filter((m) => m !== "core"), id];
    setBusy(id); setErr("");
    const r = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ "modules.enabled": JSON.stringify(next) }) }).catch(() => null);
    setBusy("");
    if (r?.ok) refreshPublicConfig(); else setErr("Could not save");
  }

  return (
    <div className="rounded-xl border bg-card p-6 space-y-4">
      <div>
        <h2 className="text-base font-semibold">Products</h2>
        <p className="text-sm text-muted-foreground mt-0.5">Everything runs on one login and one customer list. Turn a product off to hide it from the menu; its data stays safe.</p>
      </div>
      <ul className="divide-y rounded-lg border">
        {MODULES.filter((m) => !m.pack || inPlan(m.id)).map((m) => {
          const on = m.core || (m.available && modules.includes(m.id));
          const needs = m.pack && !modules.includes(m.pack.requires) ? MODULES.find((x) => x.id === m.pack!.requires)?.name.replace(/^DBS Easy ?/, "") : null;
          const locked = m.core || !m.available || (!m.pack && products.length === 1 && on) || (!!needs && !on);
          return (
            <li key={m.id} className={`flex items-center gap-3 px-4 py-3 ${m.pack ? "bg-indigo-50/40 dark:bg-indigo-950/20" : ""}`}>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium flex items-center gap-2 flex-wrap">{m.name}{m.pack && <span className="text-[10px] font-semibold uppercase tracking-wide rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300 px-1.5 py-0.5">Industry pack</span>}</div>
                <div className="text-xs text-muted-foreground">{m.tagline}{m.pack ? ` · for ${m.pack.business}` : ""}{needs ? ` · turn on ${needs} first` : ""}</div>
              </div>
              {m.core ? <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Check className="w-3.5 h-3.5" /> Always on</span>
                : !m.available ? <span className="text-xs rounded-full bg-muted px-2 py-0.5 text-muted-foreground">Coming soon</span>
                : !inPlan(m.id) ? <a href="#licence" className="inline-flex items-center gap-1 text-xs rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200 px-2 py-0.5 hover:underline"><Lock className="w-3 h-3" /> Not in your plan</a>
                : (
                  <button type="button" role="switch" aria-checked={on} aria-label={m.name} disabled={locked || busy === m.id} onClick={() => toggle(m.id)}
                    className={`relative h-6 w-11 rounded-full transition-colors ${on ? "bg-indigo-600" : "bg-muted-foreground/30"} ${locked ? "opacity-50" : ""}`}>
                    <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${on ? "left-[22px]" : "left-0.5"}`} />
                  </button>
                )}
            </li>
          );
        })}
      </ul>
      {err && <p role="alert" className="text-xs text-red-500">{err}</p>}
    </div>
  );
}
