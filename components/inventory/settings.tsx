"use client";

import { useState } from "react";
import { Plus, Star, Warehouse } from "lucide-react";
import { Page, PageHead, Toast, api, btnGhost, btnPrimary, card, field, useConfirm, useInvMeta, type Location, type Msg } from "./shared";
import { SelectField } from "@/components/ui/select-field";
import { FeatureSwitch } from "@/components/settings/features-card";

export function InventorySettings() {
  const { meta, refresh } = useInvMeta();
  const [msg, setMsg] = useState<Msg>(null);
  if (!meta) return <Page><div className="skeleton h-96 rounded-2xl" /></Page>;
  if (meta.role !== "manager") return <Page><p className="text-sm text-muted-foreground">Only an inventory manager can change these settings.</p></Page>;
  const say = (m: Msg) => { setMsg(m); void refresh(); };

  async function link(k: "invoices" | "jobs" | "accounts", v: boolean) {
    const r = await api("/api/inventory/settings", { method: "POST", body: JSON.stringify({ links: { [k]: v } }) });
    say(r.ok ? { ok: true, text: "Saved" } : { ok: false, text: r.data.error ?? "Couldn't save" });
  }
  async function toggle(k: "allowNegative" | "lowAlerts", v: boolean) {
    const r = await api("/api/inventory/settings", { method: "POST", body: JSON.stringify({ [k]: v }) });
    say(r.ok ? { ok: true, text: "Saved" } : { ok: false, text: r.data.error ?? "Couldn't save" });
  }

  return (
    <Page>
      <PageHead title="Inventory settings" sub="Where you keep stock, and how stock is checked" />
      <LocationsCard onMsg={say} />
      <section className={`${card} p-5 space-y-4`}>
        <h2 className="font-semibold">Stock rules</h2>
        <Switch id="inv-low" label="Low-stock alerts" hint="Tell inventory managers (bell and phone) when an item falls to its reorder level." checked={meta.settings.lowAlerts} onChange={(v) => toggle("lowAlerts", v)} />
        {meta.uses.batch > 0 && (
          <div className="flex items-start gap-3">
            <div className="flex-1"><label htmlFor="inv-exp" className="text-sm font-medium">Warn about expiry</label><p className="text-xs text-muted-foreground mt-0.5">Batches expiring within this many days show on Overview and Home, and managers get one alert per batch.</p></div>
            <input id="inv-exp" type="number" min={0} max={365} className="w-20 rounded-lg border bg-background px-2 py-1.5 text-sm text-right" defaultValue={meta.settings.expiryDays}
              onBlur={(e) => { const n = Math.round(Number(e.target.value)); if (Number.isFinite(n) && n >= 0 && n <= 365 && n !== meta.settings.expiryDays) void api("/api/inventory/settings", { method: "POST", body: JSON.stringify({ expiryDays: n }) }).then((r) => say(r.ok ? { ok: true, text: "Saved" } : { ok: false, text: "Couldn't save" })); }} />
          </div>
        )}
        <Switch id="inv-neg" label="Allow stock below zero" hint="Off: you can't take out more than you have, which catches typing mistakes. Turn on only if goods sometimes go out before they're booked in." checked={meta.settings.allowNegative} onChange={(v) => toggle("allowNegative", v)} />
      </section>
      {(meta.apps.invoice || meta.apps.repair || meta.apps.accounts) && (
        <section className={`${card} p-5 space-y-4`}>
          <div><h2 className="font-semibold">Connected apps</h2><p className="text-sm text-muted-foreground">Stock moves by itself when your other apps sell or use it. Items are matched by name. Each link starts from the day it&apos;s first on, so older documents aren&apos;t touched.</p></div>
          {meta.apps.invoice && <Switch id="ln-inv" label="Invoices take stock out" hint="An issued invoice takes its items out of stock (from the branch's location, else the main one). Cancelling it or changing a line puts the difference back. Items with serial numbers are picked by hand in Record stock." checked={meta.settings.links.invoices} onChange={(v) => link("invoices", v)} />}
          {meta.apps.repair && <Switch id="ln-job" label="Repair jobs use parts from stock" hint="Parts on a repair job come out of stock when the job is saved; a cancelled job puts them back. Invoices made from repair jobs don't take stock again." checked={meta.settings.links.jobs} onChange={(v) => link("jobs", v)} />}
          {meta.apps.accounts && <Switch id="ln-acc" label="Post stock value to Accounts" hint="Sales and use post Cost of Goods Sold against Inventory Asset at cost; counts and manual stock in adjust Inventory Asset; opening stock goes to Opening Balance Offset. Goods received on a PO are booked by its supplier bill." checked={meta.settings.links.accounts} onChange={(v) => link("accounts", v)} />}
        </section>
      )}
      <section className={`${card} p-5 space-y-3`}>
        <div><h2 className="font-semibold">Purchase order approval</h2><p className="text-sm text-muted-foreground">Orders above this total need an admin&apos;s approval before they can go to the supplier. Admins&apos; own orders don&apos;t. 0 = no approval.</p></div>
        <label className="flex items-center gap-2 text-sm">Above ₹<input type="number" min={0} aria-label="Approval limit in rupees" className="w-32 rounded-lg border bg-background px-2 py-1.5 text-sm text-right" defaultValue={meta.settings.poApproveAbove ? meta.settings.poApproveAbove / 100 : 0}
          onBlur={(e) => { const n = Math.max(0, Math.round(Number(e.target.value) * 100)); if (Number.isFinite(n) && n !== meta.settings.poApproveAbove) void api("/api/inventory/settings", { method: "POST", body: JSON.stringify({ poApproveAbove: n }) }).then((r) => say(r.ok ? { ok: true, text: "Saved" } : { ok: false, text: "Couldn't save" })); }} /></label>
      </section>
      <TermsCard initial={meta.settings.poTerms} onMsg={say} />
      {meta.admin && <FeatureSwitch id="manufacturing" onSaved={() => void refresh()} />}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

function TermsCard({ initial, onMsg }: { initial: string; onMsg: (m: Msg) => void }) {
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    const r = await api("/api/inventory/settings", { method: "POST", body: JSON.stringify({ poTerms: v }) });
    setBusy(false);
    onMsg(r.ok ? { ok: true, text: "Saved" } : { ok: false, text: r.data.error ?? "Couldn't save" });
  }
  return (
    <section className={`${card} p-5 space-y-3`}>
      <div><h2 className="font-semibold">Purchase order terms</h2><p className="text-sm text-muted-foreground">Printed at the bottom of every purchase order.</p></div>
      <textarea className={field} rows={4} maxLength={2000} value={v} onChange={(e) => setV(e.target.value)} placeholder={"e.g. Deliver between 10am and 6pm.\nGoods not matching the order will be returned.\nPayment 30 days from the bill date."} />
      <button className={btnPrimary} disabled={busy || v === initial} onClick={save}>{busy ? "Saving…" : "Save terms"}</button>
    </section>
  );
}

function Switch({ id, label, hint, checked, onChange }: { id: string; label: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start gap-3">
      <div className="flex-1"><label htmlFor={id} className="text-sm font-medium cursor-pointer">{label}</label><p className="text-xs text-muted-foreground mt-0.5">{hint}</p></div>
      <input id={id} type="checkbox" role="switch" className="mt-1 w-5 h-5 accent-indigo-600" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </div>
  );
}

function LocationsCard({ onMsg }: { onMsg: (m: Msg) => void }) {
  const { meta } = useInvMeta();
  const [adding, setAdding] = useState(false);
  const [edit, setEdit] = useState<string | null>(null);
  const { confirm, dialog } = useConfirm();
  if (!meta) return null;
  const branches = meta.branches;
  const unlinked = branches?.filter((b) => !meta.locations.some((l) => l.branchId === b.id)) ?? [];

  async function close(l: Location) {
    if (!(await confirm({ title: `Close ${l.name}?`, body: "Only an empty location can be closed. Its history stays.", action: "Close location", danger: true }))) return;
    const r = await api(`/api/inventory/locations/${l.id}`, { method: "DELETE" });
    onMsg(r.ok ? { ok: true, text: `${l.name} closed` } : { ok: false, text: r.data.error ?? "Couldn't close" });
  }
  async function makeDefault(l: Location) {
    const r = await api(`/api/inventory/locations/${l.id}`, { method: "PATCH", body: JSON.stringify({ isDefault: true }) });
    onMsg(r.ok ? { ok: true, text: `${l.name} is now the main location` } : { ok: false, text: r.data.error ?? "Couldn't save" });
  }
  async function perBranch() {
    const r = await api<{ created: string[] }>("/api/inventory/locations/branches", { method: "POST" });
    onMsg(r.ok ? { ok: true, text: r.data.created.length ? `Added ${r.data.created.join(", ")}` : "Every branch already has a location" } : { ok: false, text: r.data.error ?? "Couldn't add" });
  }

  return (
    <section className={`${card} p-5 space-y-4`}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto"><h2 className="font-semibold">Locations</h2><p className="text-sm text-muted-foreground">Shops, stores, warehouses or vans. The main one comes first everywhere.</p></div>
        {unlinked.length > 0 && <button className={btnGhost} onClick={perBranch}>Add one for each branch</button>}
        <button className={btnPrimary} onClick={() => { setAdding(true); setEdit(null); }}><Plus className="w-4 h-4" /> Location</button>
      </div>
      {adding && <LocationForm onDone={(m) => { setAdding(false); if (m) onMsg(m); }} />}
      <ul className="divide-y rounded-xl border">
        {meta.locations.map((l) => (
          <li key={l.id} className="px-4 py-3">
            {edit === l.id ? <LocationForm initial={l} onDone={(m) => { setEdit(null); if (m) onMsg(m); }} /> : (
              <div className="flex flex-wrap items-center gap-2">
                <Warehouse className="w-4 h-4 text-muted-foreground" />
                <span className="mr-auto min-w-0"><span className="font-medium">{l.name}</span>{l.isDefault && <span className="ml-2 text-[11px] rounded-full bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 px-2 py-0.5">Main</span>}
                  <span className="block text-xs text-muted-foreground truncate">{[branches?.find((b) => b.id === l.branchId)?.name ? `Branch: ${branches.find((b) => b.id === l.branchId)!.name}` : null, l.address].filter(Boolean).join(" · ")}</span></span>
                {!l.isDefault && <button className="text-sm text-muted-foreground hover:text-foreground inline-flex items-center gap-1" onClick={() => makeDefault(l)}><Star className="w-3.5 h-3.5" /> Make main</button>}
                <button className="text-sm text-indigo-600 hover:underline" onClick={() => { setEdit(l.id); setAdding(false); }}>Edit</button>
                {meta.locations.length > 1 && <button className="text-sm text-red-600 hover:underline" onClick={() => close(l)}>Close</button>}
              </div>
            )}
          </li>
        ))}
      </ul>
      {dialog}
    </section>
  );
}

function LocationForm({ initial, onDone }: { initial?: Location; onDone: (m: Msg) => void }) {
  const { meta } = useInvMeta();
  const [f, setF] = useState({ name: initial?.name ?? "", address: initial?.address ?? "", branchId: initial?.branchId ?? "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr("");
    const r = await api(initial ? `/api/inventory/locations/${initial.id}` : "/api/inventory/locations", { method: initial ? "PATCH" : "POST", body: JSON.stringify(f) });
    setBusy(false);
    if (!r.ok) { setErr(r.data.error ?? "Couldn't save"); return; }
    onDone({ ok: true, text: initial ? "Saved" : `${f.name} added` });
  }
  return (
    <form onSubmit={save} className="grid sm:grid-cols-3 gap-3 items-end">
      <label className="text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Name</span><input className={field} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required maxLength={80} autoFocus placeholder="e.g. Godown, Shop floor, Van 1" /></label>
      <label className="text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Address (optional)</span><input className={field} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} maxLength={300} /></label>
      {meta?.branches ? (
        <label className="text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Branch (optional)</span>
          <SelectField className={field} value={f.branchId} onChange={(e) => setF({ ...f, branchId: e.target.value })}><option value="">None</option>{meta.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</SelectField></label>
      ) : <span />}
      {err && <p role="alert" className="sm:col-span-3 text-sm text-red-600">{err}</p>}
      <div className="sm:col-span-3 flex gap-2"><button className={btnPrimary} disabled={busy}>{busy ? "Saving…" : "Save"}</button><button type="button" className={btnGhost} onClick={() => onDone(null)}>Cancel</button></div>
    </form>
  );
}
