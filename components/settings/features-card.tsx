"use client";

import { useState } from "react";
import { refreshPublicConfig, usePublicConfig } from "@/components/auth/use-public-config";
import { FEATURES, PACK_FEATURES, type FeatureId } from "@/lib/features-shared";
import { MODULES } from "@/lib/modules";

/**
 * The on/off switch for one optional feature, shown in the settings page it belongs to
 * (e.g. WhatsApp question flow on the WhatsApp tab). Off = the app works exactly as before.
 * Saving needs an admin.
 */
export function FeatureSwitch({ id, onSaved }: { id: FeatureId; onSaved?: () => void }) {
  const { features, modules } = usePublicConfig();
  const [err, setErr] = useState("");
  // Shown straight away; the saved value comes back with the config
  const [mine, setMine] = useState<boolean | null>(null);
  const f = FEATURES.find((x) => x.id === id)!;
  async function set(on: boolean) {
    setErr(""); setMine(on);
    const r = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ [`features.${id}`]: on ? "1" : "0" }) }).catch(() => null);
    if (!r?.ok) { setErr("Couldn't save. Try again."); setMine(null); } else onSaved?.();
    refreshPublicConfig();
  }
  const by = Object.entries(PACK_FEATURES).filter(([p, ids]) => modules.includes(p) && (ids as readonly string[]).includes(id)).map(([p]) => MODULES.find((m) => m.id === p)?.name ?? p);
  return (
    <div className="rounded-xl border bg-card px-5 py-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <label htmlFor={`feat-${id}`} className="text-sm font-medium cursor-pointer">{f.label}</label>
          <p className="text-xs text-muted-foreground mt-0.5">{f.blurb}</p>
          {by.length > 0 && <p className="text-[11px] text-indigo-600 mt-1">On by default with the {by.join(", ")}</p>}
        </div>
        <input id={`feat-${id}`} type="checkbox" role="switch" className="mt-1 w-5 h-5 accent-indigo-600 shrink-0" checked={mine ?? !!features?.[id]} disabled={!features} onChange={(e) => void set(e.target.checked)} />
      </div>
      {err && <p role="alert" className="text-sm text-red-600 mt-2">{err}</p>}
    </div>
  );
}
