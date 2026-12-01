"use client";

import { useShortcutActions } from "@/components/shortcuts/shortcuts";
import { GstinField, gstAddressText } from "@/components/ui/gst-fetch";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Plus, Search, Truck, X } from "lucide-react";
import { GST_STATES, stateFromGstin } from "@/lib/gst";
import { EmptyState } from "@/components/ui/stat-card";
import { BillStatus, type BillRow } from "./expenses";
import { Loading, Page, PageHead, Toast, api, btnGhost, btnPrimary, card, field, fmtDate, inr, useAcMeta, useConfirm, type Msg } from "./shared";
import { SelectField } from "@/components/ui/select-field";

type Vendor = {
  id: string; name: string; gstin: string | null; pan: string | null; state: string | null; email: string | null; phone: string | null; address: string | null;
  tdsSection: string | null; tdsRate: number; archived: boolean; payable?: number; billCount?: number;
};

export function VendorsList() {
  const router = useRouter();
  const { meta, refresh } = useAcMeta();
  const [rows, setRows] = useState<Vendor[] | null>(null);
  const [q, setQ] = useState("");
  const sp = useSearchParams();
  const [adding, setAdding] = useState(sp.get("new") === "1");
  useEffect(() => { if (sp.get("new") === "1") setAdding(true); }, [sp]);
  useShortcutActions({ new: () => setAdding(true) });
  const [showArchived, setShowArchived] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = () => api<{ vendors: Vendor[] }>("/api/accounts/vendors").then((r) => { if (r.ok) { setRows(r.data.vendors); setErr(null); } else setErr(r.data.error ?? "Couldn't load vendors"); });
  useEffect(() => { load(); }, []);
  const shown = useMemo(() => (rows ?? []).filter((v) => (showArchived || !v.archived) && (!q.trim() || [v.name, v.gstin, v.pan, v.phone].some((x) => (x ?? "").toLowerCase().includes(q.trim().toLowerCase())))), [rows, q, showArchived]);
  const owed = shown.reduce((s, v) => s + (v.payable ?? 0), 0);
  const canWrite = meta?.role === "accountant";
  return (
    <Page>
      <PageHead title="Vendors" sub="Suppliers, landlords, freelancers: who you buy from and what you owe them.">
        {canWrite && <button className={btnPrimary} onClick={() => setAdding((a) => !a)}>{adding ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />} {adding ? "Close" : "New vendor"}</button>}
      </PageHead>
      {adding && <section className={`${card} p-4 md:p-5`}><VendorForm onSaved={(v) => { refresh(); router.push(`/accounts/vendors/${v.id}`); }} onCancel={() => setAdding(false)} /></section>}
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative flex-1 min-w-[200px]"><span className="sr-only">Search vendors</span><Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <input aria-label="Search name, GSTIN, PAN or phone" className={field + " !py-2 pl-9"} placeholder="Search name, GSTIN, PAN or phone" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <label className="flex items-center gap-2 text-sm text-muted-foreground"><input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Show archived</label>
      </div>
      {rows === null ? <Loading error={err} retry={load} h="h-48" /> : shown.length === 0 ? (
        <div className={card}><EmptyState icon={Truck} title={rows.length ? "No match" : "No vendors yet"} text={rows.length ? "Try another search." : "Vendors are added when you save a bill, or add one here with their GSTIN, PAN and TDS section."} /></div>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{shown.length} vendor{shown.length === 1 ? "" : "s"}{owed ? <> · <span className="text-foreground font-medium">{inr(owed)}</span> to pay</> : null}</p>
          <ul className={`${card} divide-y`}>
            {shown.map((v) => (
              <li key={v.id}><Link href={`/accounts/vendors/${v.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/30">
                <span className="tile-icon tone-slate"><Truck className="w-4 h-4" /></span>
                <span className="min-w-0 mr-auto"><span className="block font-medium truncate">{v.name}{v.archived && <span className="text-xs text-muted-foreground"> · archived</span>}</span>
                  <span className="block text-xs text-muted-foreground truncate">{[v.gstin ?? (v.pan ? `PAN ${v.pan}` : null), v.tdsSection ? `TDS ${v.tdsSection.replace(/-.*/, "")} @ ${v.tdsRate}%` : null, `${v.billCount ?? 0} bill${v.billCount === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}</span></span>
                <span className="text-right"><span className="block font-semibold tabular-nums">{v.payable ? inr(v.payable) : "–"}</span><span className="block text-xs text-muted-foreground">to pay</span></span>
              </Link></li>
            ))}
          </ul>
        </>
      )}
    </Page>
  );
}

export function VendorForm({ initial, onSaved, onCancel }: { initial?: Vendor; onSaved: (v: Vendor) => void; onCancel?: () => void }) {
  const { meta } = useAcMeta();
  const [f, setF] = useState({
    name: initial?.name ?? "", gstin: initial?.gstin ?? "", pan: initial?.pan ?? "", state: initial?.state ?? "", email: initial?.email ?? "", phone: initial?.phone ?? "",
    address: initial?.address ?? "", tdsSection: initial?.tdsSection ?? "", tdsRate: String(initial?.tdsRate ?? 0),
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr("");
    const r = await api<Vendor>(initial ? `/api/accounts/vendors/${initial.id}` : "/api/accounts/vendors", { method: initial ? "PATCH" : "POST",
      body: JSON.stringify({ ...f, tdsRate: Number(f.tdsRate) || 0, gstin: f.gstin || null, pan: f.pan || null, state: f.state || null }) });
    setBusy(false);
    if (!r.ok) { setErr(r.data.error ?? "Couldn't save"); return; }
    onSaved(r.data);
  }
  const L = (label: string, el: React.ReactNode, cls = "") => <label className={`block space-y-1 ${cls}`}><span className="text-xs font-medium text-muted-foreground">{label}</span>{el}</label>;
  return (
    <form onSubmit={save} className="space-y-3">
      <div className="grid sm:grid-cols-2 gap-3">
        {L("Name", <input className={field} required maxLength={160} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />, "sm:col-span-2")}
        {L("GSTIN", <GstinField inputClassName={field} value={f.gstin} filled={!!f.name.trim() && !!(f.address ?? "").trim()} onChange={(v) => setF({ ...f, gstin: v, state: stateFromGstin(v) || f.state, pan: v.length >= 12 ? v.slice(2, 12) : f.pan })}
          onFetched={(d) => setF((x) => ({ ...x, name: x.name.trim() ? x.name : d.tradeName || d.legalName, pan: d.pan, state: d.state || x.state, address: gstAddressText(d) || x.address }))} />)}
        {L("PAN", <input className={field + " uppercase"} maxLength={10} value={f.pan} onChange={(e) => setF({ ...f, pan: e.target.value.toUpperCase() })} />)}
        {L("State", <SelectField className={field} value={f.state} onChange={(e) => setF({ ...f, state: e.target.value })}><option value="">Not set</option>{GST_STATES.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}</SelectField>)}
        {L("Phone", <input className={field} type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />)}
        {L("Email", <input className={field} type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />)}
        {L("Usual TDS", <SelectField className={field} value={f.tdsSection} onChange={(e) => setF({ ...f, tdsSection: e.target.value, tdsRate: String(meta?.tdsSections.find((s) => s.id === e.target.value)?.rate ?? 0) })}>
          <option value="">No TDS</option>{meta?.tdsSections.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</SelectField>)}
        {f.tdsSection && L("TDS rate %", <input className={field} inputMode="decimal" value={f.tdsRate} onChange={(e) => setF({ ...f, tdsRate: e.target.value })} />)}
        {L("Address", <textarea className={field + " resize-y"} rows={2} maxLength={500} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />, "sm:col-span-2")}
      </div>
      {err && <p role="alert" className="text-sm text-red-500">{err}</p>}
      <div className="flex gap-2"><button className={btnPrimary} disabled={busy}>{busy ? "Saving…" : initial ? "Save vendor" : "Add vendor"}</button>{onCancel && <button type="button" className={btnGhost} onClick={onCancel}>Cancel</button>}</div>
    </form>
  );
}

export function VendorPage({ id }: { id: string }) {
  const router = useRouter();
  const { meta, refresh } = useAcMeta();
  const { confirm, dialog } = useConfirm();
  const [d, setD] = useState<{ vendor: Vendor; bills: BillRow[]; payable: number; spent: number; more?: boolean } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const load = () => api<{ vendor: Vendor; bills: BillRow[]; payable: number; spent: number; more?: boolean }>(`/api/accounts/vendors/${id}`).then((r) => { if (r.ok) { setD(r.data); setErr(null); } else setErr(r.data.error ?? "Not found"); });
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const canWrite = meta?.role === "accountant";
  async function archive() {
    if (!d) return;
    const r = await api<Vendor>(`/api/accounts/vendors/${id}`, { method: "PATCH", body: JSON.stringify({ archived: !d.vendor.archived }) });
    if (r.ok) { setD({ ...d, vendor: r.data }); refresh(); }
  }
  async function remove() {
    if (!d || !(await confirm({ title: `Delete ${d.vendor.name}?`, action: "Delete", danger: true }))) return;
    const r = await api(`/api/accounts/vendors/${id}`, { method: "DELETE" });
    if (r.ok) { refresh(); router.push("/accounts/vendors"); } else setMsg({ ok: false, text: r.data.error ?? "Couldn't delete" });
  }
  if (!d) return <Page><Loading error={err} retry={load} /><Toast msg={msg} onClose={() => setMsg(null)} /></Page>;
  const v = d.vendor;
  return (
    <Page>
      <Link href="/accounts/vendors" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="w-4 h-4" /> Vendors</Link>
      <PageHead title={v.name} sub={[v.gstin, v.pan && `PAN ${v.pan}`, v.phone, v.email].filter(Boolean).join(" · ") || "No GSTIN or contact details yet"}>
        {canWrite && <Link href={`/accounts/expenses/new?kind=bill&vendor=${v.id}`} className={btnPrimary}><Plus className="w-4 h-4" /> Bill</Link>}
      </PageHead>
      <div className="grid grid-cols-2 gap-3">
        <div className={`${card} p-4`}><p className="text-xs text-muted-foreground">To pay</p><p className="text-xl font-bold tabular-nums">{inr(d.payable)}</p></div>
        <div className={`${card} p-4`}><p className="text-xs text-muted-foreground">Billed, all time</p><p className="text-xl font-bold tabular-nums">{inr(d.spent)}</p></div>
      </div>
      {editing ? <section className={`${card} p-4 md:p-5`}><VendorForm initial={v} onSaved={(nv) => { setD({ ...d, vendor: nv }); setEditing(false); refresh(); setMsg({ ok: true, text: "Saved" }); }} onCancel={() => setEditing(false)} /></section>
        : canWrite && <div className="flex flex-wrap gap-2">
          <button className={btnGhost} onClick={() => setEditing(true)}>Edit details</button>
          <button className={btnGhost} onClick={archive}>{v.archived ? "Unarchive" : "Archive"}</button>
          {!d.bills.length && <button className={btnGhost + " text-red-600"} onClick={remove}>Delete</button>}
        </div>}
      <section className={`${card} overflow-hidden`}>
        <h2 className="font-semibold px-4 pt-4 pb-2">Bills and expenses</h2>
        {d.more && <p className="px-4 pb-2 text-xs text-muted-foreground">Showing the latest 500 bills. The totals above include all of them.</p>}
        {!d.bills.length ? <p className="px-4 pb-4 text-sm text-muted-foreground">None yet.</p> : (
          <ul className="divide-y">{d.bills.map((b) => (
            <li key={b.id}><Link href={`/accounts/expenses/${b.id}`} className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-muted/30">
              <span className="w-24 shrink-0 text-muted-foreground">{fmtDate(b.date)}</span>
              <span className="min-w-0 mr-auto truncate">{b.billNo || b.number}{b.items[0]?.description ? ` · ${b.items[0].description}` : ""}</span>
              <BillStatus b={b} /><span className="w-24 text-right tabular-nums">{inr(b.total)}</span>
            </Link></li>
          ))}</ul>
        )}
      </section>
      {dialog}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}
