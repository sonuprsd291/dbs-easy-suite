"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Plus, Truck, X } from "lucide-react";
import { GstinField, gstAddressText } from "@/components/ui/gst-fetch";
import { EmptyState } from "@/components/ui/stat-card";
import { stateFromGstin } from "@/lib/gst";
import { Page, PageHead, Toast, api, btnGhost, btnPrimary, card, field, useInvMeta, useSuppliers, type Msg, type Supplier } from "./shared";
import { SelectField } from "@/components/ui/select-field";

export function SuppliersPage() {
  const { meta } = useInvMeta();
  const { suppliers, reload } = useSuppliers();
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [edit, setEdit] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const manager = meta?.role === "manager";
  const shown = useMemo(() => (suppliers ?? []).filter((s) => !q.trim() || [s.name, s.gstin, s.phone, s.email].some((x) => x?.toLowerCase().includes(q.trim().toLowerCase()))), [suppliers, q]);
  return (
    <Page>
      <PageHead title="Suppliers" sub="Who you buy stock from. The same list as Vendors in Accounts.">
        {manager && <button data-phone-action={adding ? undefined : "New supplier"} className={btnPrimary} onClick={() => { setAdding((a) => !a); setEdit(null); }}>{adding ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />} {adding ? "Close" : "New supplier"}</button>}
      </PageHead>
      {adding && <section className={`${card} p-4 md:p-5`}><SupplierForm onSaved={(s) => { setAdding(false); setMsg({ ok: true, text: `${s.name} added` }); void reload(); }} onCancel={() => setAdding(false)} /></section>}
      <input aria-label="Search suppliers" className={`${field} !py-2`} placeholder="Search name, GSTIN or phone" value={q} onChange={(e) => setQ(e.target.value)} />
      {suppliers === null ? <div className="skeleton h-48 rounded-2xl" /> : shown.length === 0 ? (
        <div className={card}><EmptyState icon={Truck} title={suppliers.length ? "No match" : "No suppliers yet"} text={suppliers.length ? "Try another search." : "Add the people and companies you buy stock from, with their GSTIN."} /></div>
      ) : (
        <ul className={`${card} divide-y`}>
          {shown.map((s) => (
            <li key={s.id} className="px-4 py-3">
              {edit === s.id ? <SupplierForm initial={s} onSaved={() => { setEdit(null); setMsg({ ok: true, text: "Saved" }); void reload(); }} onCancel={() => setEdit(null)} /> : (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <span className="tile-icon tone-slate"><Truck className="w-4 h-4" /></span>
                  <span className="min-w-0 flex-1 md:mr-auto md:flex-none"><span className="block font-medium truncate">{s.name}</span>
                    <span className="block text-xs text-muted-foreground truncate">{[s.gstin, s.phone, s.email].filter(Boolean).join(" · ") || "No details yet"}</span></span>
                  <span className="flex items-center gap-4 max-md:basis-full max-md:pl-12">
                  <Link href={`/inventory/purchases?vendorId=${s.id}`} className="text-sm text-muted-foreground hover:text-foreground">{s.openOrders ? `${s.openOrders} open order${s.openOrders === 1 ? "" : "s"}` : "Orders"}</Link>
                  {manager && <Link href={`/inventory/purchases/new?supplier=${s.id}`} className="text-sm text-indigo-600 hover:underline">New PO</Link>}
                  {manager && <button className="text-sm text-muted-foreground hover:text-foreground" onClick={() => { setEdit(s.id); setAdding(false); }}>Edit</button>}
                  </span>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

function L({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return <label className={`block text-sm ${className}`}><span className="block text-xs font-medium text-muted-foreground mb-1">{label}</span>{children}</label>;
}

export function SupplierForm({ initial, onSaved, onCancel }: { initial?: Supplier; onSaved: (s: Supplier) => void; onCancel?: () => void }) {
  const [f, setF] = useState({ name: initial?.name ?? "", gstin: initial?.gstin ?? "", phone: initial?.phone ?? "", email: initial?.email ?? "", address: initial?.address ?? "", state: initial?.state ?? "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function save(e: React.FormEvent) {
    e.preventDefault(); e.stopPropagation(); setBusy(true); setErr("");
    const r = await api<Supplier>(initial ? `/api/inventory/suppliers/${initial.id}` : "/api/inventory/suppliers", { method: initial ? "PATCH" : "POST", body: JSON.stringify({ ...f, gstin: f.gstin || null, state: f.state || null }) });
    setBusy(false);
    if (!r.ok) { setErr(r.data.error ?? "Couldn't save"); return; }
    onSaved({ ...r.data, openOrders: initial?.openOrders ?? 0 });
  }
  return (
    <form onSubmit={save} className="space-y-3">
      <div className="grid sm:grid-cols-2 gap-3">
        <L label="Name"><input className={field} value={f.name} required maxLength={160} autoFocus onChange={(e) => setF({ ...f, name: e.target.value })} /></L>
        <L label="GSTIN (optional)"><GstinField inputClassName={field} value={f.gstin} filled={!!f.name.trim() && !!f.address.trim()} onChange={(v) => setF({ ...f, gstin: v, state: stateFromGstin(v) || f.state })}
          onFetched={(d) => setF((x) => ({ ...x, name: x.name.trim() ? x.name : d.tradeName || d.legalName, state: d.state || x.state, address: gstAddressText(d) || x.address }))} /></L>
        <L label="Phone"><input className={field} type="tel" value={f.phone} maxLength={40} onChange={(e) => setF({ ...f, phone: e.target.value })} /></L>
        <L label="Email"><input className={field} type="email" value={f.email} maxLength={160} onChange={(e) => setF({ ...f, email: e.target.value })} /></L>
        <L label="Address" className="sm:col-span-2"><textarea className={field} rows={2} value={f.address} maxLength={500} onChange={(e) => setF({ ...f, address: e.target.value })} /></L>
      </div>
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
      <div className="flex gap-2"><button className={btnPrimary} disabled={busy}>{busy ? "Saving…" : initial ? "Save" : "Add supplier"}</button>{onCancel && <button type="button" className={btnGhost} onClick={onCancel}>Cancel</button>}</div>
    </form>
  );
}

/** Choose a supplier, or add one without leaving the page */
export function SupplierSelect({ value, onChange, suppliers, onAdded, canAdd, label = "Supplier" }: {
  value: string; onChange: (id: string) => void; suppliers: Supplier[]; onAdded: (s: Supplier) => void; canAdd: boolean; label?: string;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <div className="space-y-2">
      <L label={label}>
        <div className="flex gap-2">
          <SelectField className={field} value={value} onChange={(e) => onChange(e.target.value)}>
            <option value="">Choose…</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </SelectField>
          {canAdd && <button type="button" className={btnGhost} onClick={() => setAdding((a) => !a)} aria-label="New supplier"><Plus className="w-4 h-4" /></button>}
        </div>
      </L>
      {adding && <div className="rounded-xl border p-3"><SupplierForm onSaved={(s) => { setAdding(false); onAdded(s); onChange(s.id); }} onCancel={() => setAdding(false)} /></div>}
    </div>
  );
}
