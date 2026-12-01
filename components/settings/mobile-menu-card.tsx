"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Loader2 } from "lucide-react";
import { refreshPublicConfig, usePublicConfig } from "@/components/auth/use-public-config";
import { navFor, PHONE_BAR } from "@/components/layout/sidebar";
import { packMobileBar } from "@/components/packs/registry";
import { enabledApps, type AppId } from "@/lib/apps";
import { moduleOn } from "@/lib/modules";
import { MAX_BAR, arrange, type MobileMenu } from "@/lib/mobile-menu";
import { SelectField } from "@/components/ui/select-field";

type Place = "bar" | "more" | "hidden";
type Row = { href: string; label: string; admin: boolean; place: Place };

/**
 * Settings → Mobile menu: for each app, which pages sit in the phone's bottom bar (and in what order),
 * which go under Apps, and which are hidden on phones. The computer's sidebar doesn't change.
 */
export function MobileMenuCard() {
  const cfg = usePublicConfig();
  const apps = enabledApps(cfg.modules);
  const [app, setApp] = useState<AppId>(apps[0]?.id ?? "crm");
  const [edits, setEdits] = useState<Partial<Record<AppId, Row[]>>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  // The app's pages as arranged now (saved arrangement, or the built-in one)
  const current = useMemo<Row[]>(() => {
    const items = navFor(app).filter((n) => moduleOn(cfg.modules, n.module));
    const packBar = packMobileBar(cfg.modules, app);
    const builtIn = PHONE_BAR[app]?.filter((h) => items.some((n) => n.href === h));
    const m = cfg.mobileMenu?.[app] ?? (packBar ? { bar: packBar, more: [], hidden: [] } : builtIn?.length ? { bar: builtIn, more: [], hidden: [] } : undefined);
    const { bar, more } = arrange(items, m, () => false);
    const hidden = items.filter((n) => m?.hidden.includes(n.href) && !n.admin);
    const row = (n: (typeof items)[number], place: Place): Row => ({ href: n.href, label: n.label, admin: n.admin, place });
    return [...bar.map((n) => row(n, "bar")), ...more.map((n) => row(n, "more")), ...hidden.map((n) => row(n, "hidden"))];
  }, [app, cfg.modules, cfg.mobileMenu]);
  const rows = edits[app] ?? current;
  const setRows = (r: Row[]) => { setEdits((e) => ({ ...e, [app]: r })); setMsg(""); };
  const inBar = rows.filter((r) => r.place === "bar").length;

  const move = (i: number, d: -1 | 1) => { const j = i + d; if (j < 0 || j >= rows.length) return; const n = [...rows]; [n[i], n[j]] = [n[j], n[i]]; setRows(n); };
  async function save(reset = false) {
    setBusy(true); setMsg("");
    const all = { ...(cfg.mobileMenu ?? {}) } as Record<string, MobileMenu | undefined>;
    if (reset) delete all[app];
    else all[app] = { bar: rows.filter((r) => r.place === "bar").map((r) => r.href), more: rows.filter((r) => r.place === "more").map((r) => r.href), hidden: rows.filter((r) => r.place === "hidden").map((r) => r.href) };
    const r = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ "menu.mobile": JSON.stringify(all) }) }).catch(() => null);
    setBusy(false);
    if (!r?.ok) { setMsg("Couldn't save. Try again."); return; }
    setEdits((e) => { const n = { ...e }; delete n[app]; return n; });
    refreshPublicConfig();
    setMsg(reset ? "Back to the standard menu" : "Saved. Phones pick it up on their next page load.");
  }

  return (
    <div className="rounded-xl border bg-card p-6 space-y-4">
      <div><h2 className="text-base font-semibold">Mobile menu</h2>
        <p className="text-sm text-muted-foreground mt-0.5">What your team sees at the bottom of their phone, per app: up to {MAX_BAR} pages in the bar, in your order, next to the + (create) and Apps buttons; the rest under Apps, or hidden on phones. People still only see the pages their role allows. Admin pages can&apos;t be hidden, so settings stay reachable. The sidebar on a computer doesn&apos;t change.</p></div>

      {apps.length > 1 && (
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="App">
          {apps.map((a) => (
            <button key={a.id} role="tab" aria-selected={a.id === app} onClick={() => { setApp(a.id); setMsg(""); }}
              className={`h-8 px-3 rounded-full border text-sm ${a.id === app ? "bg-foreground text-background border-foreground" : "bg-card hover:bg-muted"}`}>{a.short}</button>
          ))}
        </div>
      )}

      {/* What the phone's bar will look like */}
      <div className="rounded-xl border bg-muted/40 p-2 flex gap-1 max-w-md" aria-label="Preview of the bottom bar">
        {rows.filter((r) => r.place === "bar").slice(0, 2).map((r) => <span key={r.href} className="flex-1 min-w-0 truncate text-center text-[10px] rounded-lg bg-background px-0.5 py-2">{r.label}</span>)}
        <span aria-label="Create button" className="flex-1 text-center text-sm font-bold rounded-full bg-indigo-600 text-white px-1 py-1.5">+</span>
        {rows.filter((r) => r.place === "bar").slice(2, 3).map((r) => <span key={r.href} className="flex-1 min-w-0 truncate text-center text-[10px] rounded-lg bg-background px-0.5 py-2">{r.label}</span>)}
        <span className="flex-1 text-center text-[11px] rounded-lg bg-background px-1 py-2 text-muted-foreground">Apps</span>
      </div>

      <ul className="divide-y rounded-lg border">
        {rows.map((r, i) => (
          <li key={r.href} className={`flex items-center gap-1.5 px-3 py-2 ${r.place === "hidden" ? "opacity-60" : ""}`}>
            <span className="min-w-[6rem] flex-1 text-sm break-words">{r.label}{r.admin && <span className="ml-1.5 text-[11px] text-muted-foreground">admins</span>}</span>
            <SelectField aria-label={`Where ${r.label} goes`} value={r.place} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, place: e.target.value as Place } : x)))}
              className="h-8 w-32 shrink-0 rounded-lg border bg-background px-1.5 text-sm">
              <option value="bar">Bottom bar</option>
              <option value="more">Under Apps</option>
              {!r.admin && <option value="hidden">Hidden on phones</option>}
            </SelectField>
            <button type="button" className="p-1.5 rounded hover:bg-muted disabled:opacity-30" aria-label={`Move ${r.label} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="w-3.5 h-3.5" /></button>
            <button type="button" className="p-1.5 rounded hover:bg-muted disabled:opacity-30" aria-label={`Move ${r.label} down`} disabled={i === rows.length - 1} onClick={() => move(i, 1)}><ArrowDown className="w-3.5 h-3.5" /></button>
          </li>
        ))}
      </ul>
      {inBar > MAX_BAR && <p role="alert" className="text-sm text-red-600">The bar fits {MAX_BAR} pages; move {inBar - MAX_BAR} under Apps.</p>}
      <div className="save-bar flex flex-wrap items-center gap-3">
        <button className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-60" disabled={busy || inBar > MAX_BAR || inBar === 0} onClick={() => void save()}>{busy && <Loader2 className="w-4 h-4 animate-spin" />} Save</button>
        {cfg.mobileMenu?.[app] && <button className="h-9 px-3 rounded-lg border text-sm font-medium hover:bg-muted" disabled={busy} onClick={() => void save(true)}>Use the standard menu</button>}
        {msg && <span role="status" className="text-sm text-muted-foreground">{msg}</span>}
      </div>
    </div>
  );
}
