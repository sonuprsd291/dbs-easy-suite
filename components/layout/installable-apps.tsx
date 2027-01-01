"use client";

import { useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { refreshPublicConfig, usePublicConfig } from "@/components/auth/use-public-config";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { MODULES } from "@/lib/modules";

/** Apps in the licence that aren't installed yet (not packs: those are switched on in Settings → Products). */
export function useInstallable() {
  const { modules, licensed } = usePublicConfig();
  return MODULES.filter((m) => !m.core && !m.pack && m.available && (licensed ?? []).includes(m.id) && !modules.includes(m.id));
}

/** Installing an app = switching it on for this workspace (admins). Its data, if any, is already there. */
export async function installApp(modules: string[], id: string) {
  const next = [...new Set([...modules.filter((m) => m !== "core"), id])];
  const r = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ "modules.enabled": JSON.stringify(next) }) }).catch(() => null);
  if (r?.ok) refreshPublicConfig();
  return !!r?.ok;
}

/** Home: "More apps in your plan" with an Add button each (not the same as installing an app on your device) (admins only; nothing shows when every app is installed). */
export function InstallableApps() {
  const { modules } = usePublicConfig();
  const { user } = useCurrentUser();
  const list = useInstallable();
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  if (user?.role !== "admin" || !list.length) return null;
  return (
    <section className="rounded-2xl border bg-card p-4 md:p-5 space-y-3" aria-label="More apps in your plan">
      <div>
        <h2 className="font-semibold">More apps in your plan</h2>
        <p className="text-sm text-muted-foreground">Included in your licence. Add one and it shows in Your apps; same login and customer list.</p>
      </div>
      <ul className="grid gap-2 sm:grid-cols-2">
        {list.map((m) => (
          <li key={m.id} className="flex items-center gap-3 rounded-xl border p-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold truncate">{m.name}</p>
              <p className="text-xs text-muted-foreground line-clamp-2">{m.tagline}</p>
            </div>
            <button type="button" disabled={!!busy} onClick={async () => { setBusy(m.id); setErr(""); if (!(await installApp(modules, m.id))) setErr(`Couldn't add ${m.name}`); setBusy(""); }}
              className="shrink-0 inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60">
              {busy === m.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}{busy === m.id ? "Adding…" : "Add"}
            </button>
          </li>
        ))}
      </ul>
      {err && <p role="alert" className="text-xs text-red-600">{err}</p>}
    </section>
  );
}
