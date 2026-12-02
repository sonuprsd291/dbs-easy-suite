"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, CheckCircle2, ClipboardList, Mail, MessageCircle, PackageCheck, Pencil, Plus, Printer, ReceiptText, Send, ShoppingCart, Trash2, Truck } from "lucide-react";
import { EmptyState } from "@/components/ui/stat-card";
import { SupplierSelect } from "./suppliers";
import {
  ItemPicker, KindChip, LocationSelect, POChip, Page, PageHead, SerialInput, Toast, api, btnGhost, btnPrimary, card, field, fmtDate, inr, qtyText, rupeesIn, toRupees, today,
  useConfirm, useInvMeta, useItems, useSuppliers, withUnit, type Item, type Move, type Msg, type PO,
} from "./shared";
import { SelectField } from "@/components/ui/select-field";

// ── List + reorder ──────────────────────────────────────────────────────────

export function PurchasesPage() {
  const sp = useSearchParams();
  const router = useRouter();
  const { meta } = useInvMeta();
  const [tab, setTab] = useState<"orders" | "reorder">(sp.get("tab") === "reorder" ? "reorder" : "orders");
  const manager = meta?.role === "manager";
  return (
    <Page wide>
      <PageHead title="Purchases" sub="Order stock from suppliers, receive it, and send the bill to Accounts">
        {manager && <button data-phone-action="New order" className={btnPrimary} onClick={() => router.push("/inventory/purchases/new")}><Plus className="w-4 h-4" /> New purchase order</button>}
      </PageHead>
      <div role="tablist" className="flex gap-1.5">
        {([["orders", "Purchase orders"], ["reorder", "Reorder"]] as const).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => { setTab(id); router.replace(`/inventory/purchases${id === "reorder" ? "?tab=reorder" : ""}`); }}
            className={`h-8 px-3 rounded-full border text-sm ${tab === id ? "bg-foreground text-background border-foreground" : "bg-card hover:bg-muted"}`}>{label}</button>
        ))}
      </div>
      {tab === "orders" ? <OrdersList /> : <ReorderList />}
    </Page>
  );
}

function OrdersList() {
  const sp = useSearchParams();
  const { meta } = useInvMeta();
  const { suppliers } = useSuppliers();
  const [rows, setRows] = useState<PO[] | null>(null);
  const [status, setStatus] = useState(sp.get("status") ?? "");
  const [vendor, setVendor] = useState(sp.get("vendorId") ?? "");
  const [q, setQ] = useState("");
  useEffect(() => {
    const p = new URLSearchParams();
    if (status) p.set("status", status); if (vendor) p.set("vendorId", vendor);
    setRows(null);
    void api<{ orders: PO[] }>(`/api/inventory/purchases?${p}`).then((r) => setRows(r.ok ? r.data.orders : []));
  }, [status, vendor]);
  const shown = (rows ?? []).filter((p) => !q.trim() || [p.ref, p.vendorName, p.notes, ...p.lines.map((l) => l.name)].some((x) => x?.toLowerCase().includes(q.trim().toLowerCase())));
  const sel = "rounded-lg border bg-background px-2.5 py-2 text-sm";
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <input aria-label="Search orders" className={`${sel} flex-1 min-w-[180px]`} placeholder="Search PO, supplier or item" value={q} onChange={(e) => setQ(e.target.value)} />
        <SelectField aria-label="Status" className={sel} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All</option><option value="open">Open</option><option value="draft">Draft</option><option value="ordered">Ordered</option><option value="partial">Part received</option><option value="received">Received</option><option value="closed">Closed</option><option value="cancelled">Cancelled</option>
        </SelectField>
        {(suppliers?.length ?? 0) > 1 && <SelectField aria-label="Supplier" className={sel} value={vendor} onChange={(e) => setVendor(e.target.value)}><option value="">All suppliers</option>{suppliers!.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</SelectField>}
      </div>
      {rows === null ? <div className="skeleton h-64 rounded-2xl" /> : shown.length === 0 ? (
        <div className={card}><EmptyState icon={ShoppingCart} title={rows.length ? "No match" : "No purchase orders yet"} text={rows.length ? "Try another search." : "Make a purchase order when you buy stock. When the goods arrive, receive them against it and stock goes up by itself."} /></div>
      ) : (
        <ul className={`${card} divide-y`}>
          {shown.map((p) => {
            const ordered = p.lines.reduce((s, l) => s + l.qty, 0), got = p.lines.reduce((s, l) => s + Math.min(l.received, l.qty), 0);
            return (
              <li key={p.id}><Link href={`/inventory/purchases/${p.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/30">
                <span className="min-w-0 mr-auto">
                  <span className="flex items-center gap-2"><span className="font-semibold tabular-nums">{p.ref}</span><POChip po={p} /></span>
                  <span className="block text-sm truncate">{p.vendorName}</span>
                  <span className="block text-xs text-muted-foreground truncate">{fmtDate(p.date)}{p.expectedDate ? ` · expected ${fmtDate(p.expectedDate)}` : ""} · {p.lines.length} item{p.lines.length === 1 ? "" : "s"}{p.status === "partial" ? ` · ${Math.round((got / ordered) * 100)}% arrived` : ""}</span>
                </span>
                {meta?.seesCost && <span className="font-semibold tabular-nums">{inr(p.total)}</span>}
              </Link></li>
            );
          })}
        </ul>
      )}
    </>
  );
}

type Plan = { id: string; name: string; sku: string | null; unit: string | null; qty: number; reorderLevel: number; onOrder: number; suggest: number; costRate: number; gstRate: number; supplierId: string | null; supplierName: string | null };

function ReorderList() {
  const router = useRouter();
  const { meta } = useInvMeta();
  const [rows, setRows] = useState<Plan[] | null>(null);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [pick, setPick] = useState<Record<string, boolean>>({});
  useEffect(() => { void api<{ items: Plan[] }>("/api/inventory/reorder").then((r) => { const xs = r.ok ? r.data.items : []; setRows(xs); setQty(Object.fromEntries(xs.map((x) => [x.id, x.suggest ? String(x.suggest) : ""]))); setPick(Object.fromEntries(xs.map((x) => [x.id, x.suggest > 0]))); }); }, []);
  const groups = useMemo(() => {
    const m = new Map<string, { supplierId: string | null; name: string; items: Plan[] }>();
    for (const x of rows ?? []) { const k = x.supplierId ?? ""; const g = m.get(k) ?? { supplierId: x.supplierId, name: x.supplierName ?? "No supplier set", items: [] }; g.items.push(x); m.set(k, g); }
    return [...m.values()].sort((a, b) => (a.supplierId ? 0 : 1) - (b.supplierId ? 0 : 1));
  }, [rows]);
  const manager = meta?.role === "manager";
  function order(g: { supplierId: string | null; items: Plan[] }) {
    const lines = g.items.filter((x) => pick[x.id] && Number(qty[x.id]) > 0).map((x) => `${x.id}:${Number(qty[x.id])}`);
    if (!lines.length) return;
    router.push(`/inventory/purchases/new?${g.supplierId ? `supplier=${g.supplierId}&` : ""}lines=${encodeURIComponent(lines.join(","))}`);
  }
  if (rows === null) return <div className="skeleton h-64 rounded-2xl" />;
  if (!rows.length) return <div className={card}><EmptyState icon={CheckCircle2} title="Nothing to reorder" text="Items show here when they fall to their reorder level, less anything already on order. Set a reorder level and a usual supplier on each item." /></div>;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Suggested: enough to get back to twice the reorder level, less what&apos;s already on order.</p>
      {groups.map((g) => (
        <section key={g.supplierId ?? "none"} className={card}>
          <header className="flex flex-wrap items-center gap-2 px-4 pt-3"><Truck className="w-4 h-4 text-muted-foreground" /><h2 className="font-semibold mr-auto">{g.name}</h2>
            {manager && <button className={btnPrimary} onClick={() => order(g)} disabled={!g.items.some((x) => pick[x.id] && Number(qty[x.id]) > 0)}><ClipboardList className="w-4 h-4" /> Make PO</button>}</header>
          <ul className="divide-y mt-2">
            {g.items.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
                {manager && <input type="checkbox" aria-label={`Order ${x.name}`} checked={!!pick[x.id]} onChange={(e) => setPick({ ...pick, [x.id]: e.target.checked })} />}
                <span className="min-w-0 flex-1 basis-40"><Link href={`/inventory/items/${x.id}`} className="block font-medium truncate hover:underline">{x.name}</Link>
                  <span className="block text-xs text-muted-foreground">{withUnit(x.qty, x.unit)} left{x.reorderLevel ? ` · reorder at ${qtyText(x.reorderLevel)}` : ""}{x.onOrder ? ` · ${qtyText(x.onOrder)} on order` : ""}</span></span>
                {manager && <label className="flex items-center gap-1.5 text-xs text-muted-foreground">Order
                  <input inputMode="decimal" aria-label={`Quantity to order for ${x.name}`} className={`${field} !w-20 text-right`} value={qty[x.id] ?? ""} onChange={(e) => { setQty({ ...qty, [x.id]: e.target.value }); setPick({ ...pick, [x.id]: Number(e.target.value) > 0 }); }} /></label>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

// ── Editor ──────────────────────────────────────────────────────────────────

type ELine = { item: Item; qty: string; rate: string; gstRate: string };

export function POEditor({ id }: { id?: string }) {
  const router = useRouter();
  const sp = useSearchParams();
  const { meta } = useInvMeta();
  const { items } = useItems();
  const { suppliers, reload } = useSuppliers();
  const [vendorId, setVendorId] = useState(sp.get("supplier") ?? "");
  const [date, setDate] = useState(today());
  const [expected, setExpected] = useState("");
  const [loc, setLoc] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<ELine[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [loaded, setLoaded] = useState(!id);

  useEffect(() => { if (meta && !loc) setLoc(meta.locations[0]?.id ?? ""); }, [meta, loc]);
  // From Reorder (?lines=id:qty,…) or an existing PO
  useEffect(() => {
    if (!items || lines.length || (id && loaded)) return;
    const line = (it: Item, q: number | string, rate?: number, gst?: number): ELine => ({ item: it, qty: String(q), rate: toRupees(rate ?? it.costRate), gstRate: String(gst ?? it.gstRate) });
    if (id) {
      void api<{ po: PO }>(`/api/inventory/purchases/${id}`).then((r) => {
        if (!r.ok) { setErr(r.data.error ?? "Couldn't load"); return; }
        const p = r.data.po;
        setVendorId(p.vendorId); setDate(p.date); setExpected(p.expectedDate ?? ""); setLoc(p.locationId); setNotes(p.notes ?? "");
        setLines(p.lines.map((l) => { const it = items.find((i) => i.id === l.itemId); return it ? line(it, l.qty, l.rate, l.gstRate) : null; }).filter(Boolean) as ELine[]);
        setLoaded(true);
      });
      return;
    }
    const pre = (sp.get("lines") ?? "").split(",").map((x) => x.split(":")).map(([iid, q]) => ({ it: items.find((i) => i.id === iid), q })).filter((x) => x.it);
    if (pre.length) setLines(pre.map((x) => line(x.it!, x.q)));
  }, [items, id, loaded, lines.length, sp]);

  const add = (it: Item) => setLines([...lines, { item: it, qty: "", rate: toRupees(it.costRate), gstRate: String(it.gstRate) }]);
  const upd = (iid: string, k: "qty" | "rate" | "gstRate", v: string) => setLines(lines.map((l) => (l.item.id === iid ? { ...l, [k]: v } : l)));
  const amount = (l: ELine) => Math.round((Number(l.qty) || 0) * (rupeesIn(l.rate || "0") || 0));
  const sub = lines.reduce((s, l) => s + amount(l), 0), tax = lines.reduce((s, l) => s + Math.round((amount(l) * (Number(l.gstRate) || 0)) / 100), 0);
  // Suggest the supplier's items first
  const sorted = useMemo(() => (items ?? []).slice().sort((a, b) => Number(b.supplierId === vendorId) - Number(a.supplierId === vendorId)), [items, vendorId]);

  async function save(status: "draft" | "ordered") {
    setErr("");
    const bad = lines.find((l) => !(Number(l.qty) > 0) || Number.isNaN(rupeesIn(l.rate || "0")));
    if (bad) { setErr(`Check the quantity and price for ${bad.item.name}`); return; }
    setBusy(true);
    const body = { vendorId, date, expectedDate: expected || null, locationId: loc, notes, status, lines: lines.map((l) => ({ itemId: l.item.id, qty: Number(l.qty), rate: rupeesIn(l.rate || "0"), gstRate: Number(l.gstRate) })) };
    const r = await api<PO>(id ? `/api/inventory/purchases/${id}` : "/api/inventory/purchases", { method: id ? "PATCH" : "POST", body: JSON.stringify(body) });
    setBusy(false);
    if (!r.ok) { setErr(r.data.error ?? "Couldn't save"); return; }
    router.push(`/inventory/purchases/${r.data.id}`);
  }

  if (!meta || !suppliers || !items || !loaded) return <Page><div className="skeleton h-96 rounded-2xl" /></Page>;
  if (meta.role !== "manager") return <Page><p className="text-sm text-muted-foreground">Only an inventory manager can make purchase orders.</p></Page>;
  return (
    <Page>
      <Link href={id ? `/inventory/purchases/${id}` : "/inventory/purchases"} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="w-4 h-4" /> {id ? "Back to the order" : "Purchases"}</Link>
      <PageHead title={id ? "Edit purchase order" : "New purchase order"} />
      <section className={`${card} p-4 md:p-5 space-y-4`}>
        <div className="grid sm:grid-cols-2 gap-3">
          <SupplierSelect value={vendorId} onChange={setVendorId} suppliers={suppliers} canAdd onAdded={() => void reload()} />
          <LocationSelect label="Deliver to" value={loc} onChange={setLoc} locations={meta.locations} />
          <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Order date</span><input type="date" className={field} value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Expected by (optional)</span><input type="date" className={field} value={expected} min={date} onChange={(e) => setExpected(e.target.value)} /></label>
        </div>
        <ItemPicker items={sorted} onPick={add} exclude={lines.map((l) => l.item.id)} placeholder="Add an item" />
        {lines.length > 0 && (
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full text-sm min-w-[560px]">
              <thead><tr className="text-left text-xs text-muted-foreground border-b"><th className="px-3 py-2 font-medium">Item</th><th className="px-2 py-2 font-medium text-right">Qty</th><th className="px-2 py-2 font-medium text-right">Price ₹</th><th className="px-2 py-2 font-medium text-right">GST %</th><th className="px-2 py-2 font-medium text-right">Amount</th><th /></tr></thead>
              <tbody className="divide-y">
                {lines.map((l) => (
                  <tr key={l.item.id}>
                    <td className="px-3 py-2"><span className="block font-medium">{l.item.name}</span><span className="block text-xs text-muted-foreground">{withUnit(l.item.qty, l.item.unit)} in stock</span></td>
                    <td className="px-2 py-2 text-right"><input inputMode="decimal" aria-label={`Quantity of ${l.item.name}`} className={`${field} !w-20 text-right`} value={l.qty} onChange={(e) => upd(l.item.id, "qty", e.target.value)} autoFocus={!l.qty} /></td>
                    <td className="px-2 py-2 text-right"><input inputMode="decimal" aria-label={`Price of ${l.item.name}`} className={`${field} !w-24 text-right`} value={l.rate} onChange={(e) => upd(l.item.id, "rate", e.target.value)} /></td>
                    <td className="px-2 py-2 text-right"><SelectField aria-label={`GST for ${l.item.name}`} className={`${field} !w-20`} value={l.gstRate} onChange={(e) => upd(l.item.id, "gstRate", e.target.value)}>{["0", "0.25", "3", "5", "12", "18", "28", "40"].map((g) => <option key={g}>{g}</option>)}</SelectField></td>
                    <td className="px-2 py-2 text-right tabular-nums">{inr(amount(l), true)}</td>
                    <td className="px-2 py-2"><button aria-label={`Remove ${l.item.name}`} className="p-1.5 rounded hover:bg-muted text-muted-foreground" onClick={() => setLines(lines.filter((x) => x.item.id !== l.item.id))}><Trash2 className="w-4 h-4" /></button></td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="text-sm">
                <tr className="border-t"><td colSpan={4} className="px-3 py-1.5 text-right text-muted-foreground">Before GST</td><td className="px-2 py-1.5 text-right tabular-nums">{inr(sub, true)}</td><td /></tr>
                <tr><td colSpan={4} className="px-3 py-1.5 text-right text-muted-foreground">GST</td><td className="px-2 py-1.5 text-right tabular-nums">{inr(tax, true)}</td><td /></tr>
                <tr className="font-semibold"><td colSpan={4} className="px-3 py-2 text-right">Total</td><td className="px-2 py-2 text-right tabular-nums">{inr(sub + tax, true)}</td><td /></tr>
              </tfoot>
            </table>
          </div>
        )}
        <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Notes for the supplier (optional)</span><textarea className={field} rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Delivery instructions, payment terms…" /></label>
        {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
        <div className="flex flex-wrap gap-2">
          <button className={btnPrimary} disabled={busy || !vendorId || !lines.length} onClick={() => save("ordered")}><Send className="w-4 h-4" /> {id ? "Save" : "Save as ordered"}</button>
          {!id && <button className={btnGhost} disabled={busy || !vendorId || !lines.length} onClick={() => save("draft")}>Save as draft</button>}
        </div>
      </section>
    </Page>
  );
}

// ── One PO ──────────────────────────────────────────────────────────────────

type PODetail = { po: PO; receipts: Move[]; canBill: boolean; bills: { id: string; number: string; billNo: string | null; total: number; status: string }[]; vendor: { phone: string | null; email: string | null; address: string | null; gstin: string | null } | null };

export function POPage({ id }: { id: string }) {
  const { meta } = useInvMeta();
  const [d, setD] = useState<PODetail | null>(null);
  const [err, setErr] = useState("");
  const [panel, setPanel] = useState<"" | "receive" | "bill">("");
  const [msg, setMsg] = useState<Msg>(null);
  const { confirm, dialog } = useConfirm();
  const load = () => api<PODetail>(`/api/inventory/purchases/${id}`).then((r) => (r.ok ? setD(r.data) : setErr(r.data.error ?? "Couldn't load")));
  useEffect(() => { void load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <Page><p role="alert" className="text-sm text-red-500">{err}</p></Page>;
  if (!d || !meta) return <Page><div className="skeleton h-96 rounded-2xl" /></Page>;
  const p = d.po, manager = meta.role === "manager", cost = meta.seesCost;
  const open = p.status === "ordered" || p.status === "partial";
  const nothingIn = p.lines.every((l) => l.received === 0);

  async function sendEmail() {
    const r = await api<{ to: string }>(`/api/inventory/purchases/${id}/send`, { method: "POST", body: JSON.stringify({}) });
    setMsg(r.ok ? { ok: true, text: `Emailed to ${r.data.to}` } : { ok: false, text: r.data.error ?? "Couldn't send" });
  }
  async function status(to: "ordered" | "cancelled" | "closed" | "draft", ask?: { title: string; body: string; action: string; danger?: boolean }) {
    if (ask && !(await confirm(ask))) return;
    const r = await api(`/api/inventory/purchases/${id}`, { method: "PATCH", body: JSON.stringify({ status: to }) });
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't change it" }); return; }
    const st = (r.data as { status?: string }).status;
    setMsg({ ok: true, text: st === "pending" ? "Sent to an admin for approval" : st === "ordered" ? "Ordered" : st === "cancelled" ? "Cancelled" : st === "closed" ? "Closed: nothing more expected" : "Back to draft" });
    void load();
  }

  return (
    <Page wide>
      <Link href="/inventory/purchases" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="w-4 h-4" /> Purchases</Link>
      <div className="flex flex-wrap items-start gap-3">
        <div className="mr-auto min-w-0">
          <h1 className="text-2xl font-bold max-md:font-heading max-md:text-[24px] max-md:font-extrabold max-md:tracking-tight flex items-center gap-2">{p.ref} <POChip po={p} /></h1>
          <p className="text-sm text-muted-foreground">{p.vendorName} · {fmtDate(p.date)}{p.expectedDate ? ` · expected ${fmtDate(p.expectedDate)}` : ""} · to {p.locationName}</p>
        </div>
        {cost && <p className="text-2xl font-bold tabular-nums">{inr(p.total, true)}</p>}
      </div>

      <nav aria-label="Actions" className="flex flex-wrap gap-2">
        {open && meta.role !== "viewer" && <button className={btnPrimary} onClick={() => setPanel(panel === "receive" ? "" : "receive")}><PackageCheck className="w-4 h-4" /> Receive goods</button>}
        {manager && p.status === "draft" && <button className={btnPrimary} onClick={() => status("ordered")}><Send className="w-4 h-4" /> Mark as ordered</button>}
        {meta.admin && p.status === "pending" && <><button className={btnPrimary} onClick={() => status("approve" as "ordered")}><CheckCircle2 className="w-4 h-4" /> Approve</button><button className={btnGhost} onClick={() => status("reject" as "draft")}>Send back</button></>}
        {!meta.admin && p.status === "pending" && <span className="text-sm text-violet-700 dark:text-violet-300 self-center">Waiting for an admin to approve</span>}
        {manager && (p.status === "ordered" || p.status === "partial") && meta.mail && <button className={btnGhost} onClick={sendEmail}><Mail className="w-4 h-4" /> Email supplier</button>}
        {manager && p.status !== "draft" && p.status !== "pending" && d.vendor?.phone && <a className={btnGhost} target="_blank" rel="noreferrer" href={`https://wa.me/${waNumber(d.vendor.phone)}?text=${encodeURIComponent(waText(p))}`}><MessageCircle className="w-4 h-4" /> WhatsApp supplier</a>}
        {manager && d.canBill && p.toBill > 0 && <button className={open ? btnGhost : btnPrimary} onClick={() => setPanel(panel === "bill" ? "" : "bill")}><ReceiptText className="w-4 h-4" /> Make bill · {inr(p.toBill)}</button>}
        <a className={btnGhost} href={`/inventory/purchases/${id}/print`} target="_blank" rel="noreferrer"><Printer className="w-4 h-4" /> Print / PDF</a>
        {manager && (p.status === "draft" || p.status === "ordered") && nothingIn && <Link className={btnGhost} href={`/inventory/purchases/${id}/edit`}><Pencil className="w-4 h-4" /> Edit</Link>}
        {manager && p.status === "ordered" && nothingIn && <button className={btnGhost} onClick={() => status("draft")}>Back to draft</button>}
        {manager && (p.status === "draft" || p.status === "ordered") && nothingIn && <button className={`${btnGhost} text-red-600`} onClick={() => status("cancelled", { title: `Cancel ${p.ref}?`, body: "Nothing has arrived on it. It stays in the list as cancelled.", action: "Cancel order", danger: true })}>Cancel order</button>}
        {manager && p.status === "partial" && <button className={btnGhost} onClick={() => status("closed", { title: `Close ${p.ref}?`, body: "Use this when the rest won't come. What's still to arrive stops counting as on order.", action: "Close order" })}>Close: nothing more coming</button>}
      </nav>

      {panel === "receive" && <ReceivePanel po={p} onDone={(n, st) => { setPanel(""); setMsg({ ok: true, text: `Stock booked as #${n}.${st === "received" ? " Everything has arrived." : ""}` }); void load(); }} onCancel={() => setPanel("")} />}
      {panel === "bill" && <BillPanel po={p} onDone={(num) => { setPanel(""); setMsg({ ok: true, text: `Bill ${num} added in Accounts` }); void load(); }} onCancel={() => setPanel("")} />}

      <section className={card}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[520px]">
            <thead><tr className="text-left text-xs text-muted-foreground border-b"><th className="px-4 py-2 font-medium">Item</th><th className="px-2 py-2 font-medium text-right">Ordered</th><th className="px-2 py-2 font-medium text-right">Arrived</th>{cost && <><th className="px-2 py-2 font-medium text-right">Price</th><th className="px-2 py-2 font-medium text-right">GST</th><th className="px-4 py-2 font-medium text-right">Amount</th></>}</tr></thead>
            <tbody className="divide-y">
              {p.lines.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-2"><Link href={`/inventory/items/${l.itemId}`} className="font-medium hover:underline">{l.name}</Link></td>
                  <td className="px-2 py-2 text-right tabular-nums">{withUnit(l.qty, l.unit)}</td>
                  <td className={`px-2 py-2 text-right tabular-nums ${l.received >= l.qty ? "text-green-700 dark:text-green-400" : l.received > 0 ? "text-amber-600" : "text-muted-foreground"}`}>{qtyText(l.received)}</td>
                  {cost && <><td className="px-2 py-2 text-right tabular-nums">{inr(l.rate, true)}</td><td className="px-2 py-2 text-right">{l.gstRate}%</td><td className="px-4 py-2 text-right tabular-nums">{inr(Math.round(l.qty * l.rate), true)}</td></>}
                </tr>
              ))}
            </tbody>
            {cost && <tfoot className="text-sm"><tr className="border-t"><td colSpan={5} className="px-4 py-1.5 text-right text-muted-foreground">GST</td><td className="px-4 py-1.5 text-right tabular-nums">{inr(p.tax, true)}</td></tr>
              <tr className="font-semibold"><td colSpan={5} className="px-4 py-2 text-right">Total</td><td className="px-4 py-2 text-right tabular-nums">{inr(p.total, true)}</td></tr></tfoot>}
          </table>
        </div>
        {p.notes && <p className="px-4 pb-3 text-sm text-muted-foreground whitespace-pre-wrap">{p.notes}</p>}
      </section>

      <div className="grid lg:grid-cols-2 gap-5 items-start">
        <section className={card}>
          <h2 className="font-semibold px-4 pt-4">Deliveries</h2>
          {d.receipts.length === 0 ? <p className="px-4 py-4 text-sm text-muted-foreground">Nothing has arrived yet.</p> : (
            <ul className="divide-y mt-2 text-sm">
              {groupReceipts(d.receipts).map((g) => (
                <li key={g.groupId} className="px-4 py-2.5">
                  <div className="flex items-center gap-2"><Link href={`/inventory/history?group=${g.groupId}`} className="font-medium tabular-nums hover:underline">#{g.number}</Link><KindChip kind="purchase" /><span className="text-muted-foreground mr-auto">{fmtDate(g.date)} · {g.location}{g.user ? ` · ${g.user}` : ""}</span></div>
                  <p className="text-muted-foreground text-xs mt-0.5">{g.lines.map((l) => `${l.itemName} ×${qtyText(l.qty)}`).join(", ")}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className={`${card} p-4 space-y-2`}>
          <h2 className="font-semibold">Supplier</h2>
          <p className="text-sm font-medium">{p.vendorName}</p>
          {d.vendor && <p className="text-sm text-muted-foreground whitespace-pre-wrap">{[d.vendor.gstin && `GSTIN ${d.vendor.gstin}`, d.vendor.phone, d.vendor.email, d.vendor.address].filter(Boolean).join("\n") || "No contact details"}</p>}
          {d.bills.length > 0 && (
            <div className="pt-2 border-t"><p className="text-xs font-medium text-muted-foreground mb-1">Bills in Accounts</p>
              <ul className="text-sm space-y-1">{d.bills.map((b) => <li key={b.id}><Link className="text-indigo-600 hover:underline" href={`/accounts/expenses/${b.id}`}>{b.number}{b.billNo ? ` · ${b.billNo}` : ""}</Link> <span className="text-muted-foreground">· {inr(b.total, true)} · {b.status}</span></li>)}</ul></div>
          )}
        </section>
      </div>
      {dialog}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

const waNumber = (p: string) => { const d = p.replace(/\D/g, ""); return d.length === 10 ? `91${d}` : d; };
const waText = (p: PO) => `Purchase order ${p.ref}\n${p.lines.map((l) => `• ${l.name} × ${l.qty}${l.unit ? " " + l.unit : ""}`).join("\n")}${p.expectedDate ? `\nPlease deliver by ${fmtDate(p.expectedDate)}` : ""}\nDeliver to: ${p.locationName}`;

function groupReceipts(ms: Move[]) {
  const out: { groupId: string; number: number; date: string; location: string; user: string | null; lines: Move[] }[] = [];
  for (const m of ms) { const g = out.find((x) => x.groupId === m.groupId); if (g) g.lines.push(m); else out.push({ groupId: m.groupId, number: m.number, date: m.date, location: m.locationName, user: m.userName, lines: [m] }); }
  return out;
}

function ReceivePanel({ po, onDone, onCancel }: { po: PO; onDone: (n: number, status: string) => void; onCancel: () => void }) {
  const { meta } = useInvMeta();
  const [loc, setLoc] = useState(po.locationId);
  const [date, setDate] = useState(today());
  const [note, setNote] = useState("");
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(po.lines.map((l) => [l.id, String(Math.max(0, Math.round((l.qty - l.received) * 1000) / 1000) || "")])));
  const { items } = useItems();
  const [sn, setSn] = useState<Record<string, string[]>>({});
  const [bt, setBt] = useState<Record<string, { batchNo: string; expiry: string }>>({});
  const trk = (itemId: string) => items?.find((i) => i.id === itemId)?.tracking ?? "none";
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function go() {
    setBusy(true); setErr("");
    const r = await api<{ number: number; status: string }>(`/api/inventory/purchases/${po.id}/receive`, { method: "POST", body: JSON.stringify({ date, locationId: loc, note, lines: po.lines.map((l) => {
      const t = trk(l.itemId);
      if (t === "serial") return { lineId: l.id, qty: (sn[l.id] ?? []).length, serials: sn[l.id] ?? [] };
      return { lineId: l.id, qty: Number(qty[l.id] || 0), ...(t === "batch" ? { batchNo: bt[l.id]?.batchNo ?? "", expiry: bt[l.id]?.expiry || null } : {}) };
    }) }) });
    setBusy(false);
    if (!r.ok) { setErr(r.data.error ?? "Couldn't save"); return; }
    onDone(r.data.number, r.data.status);
  }
  if (!meta) return null;
  const any = po.lines.some((l) => (trk(l.itemId) === "serial" ? (sn[l.id] ?? []).length > 0 : Number(qty[l.id]) > 0));
  return (
    <section className={`${card} p-4 md:p-5 space-y-4 border-indigo-300 dark:border-indigo-800`}>
      <h2 className="font-semibold">What arrived?</h2>
      <p className="text-sm text-muted-foreground">Filled in with everything still due. Change a number if less came, or set it to 0.</p>
      <div className="grid sm:grid-cols-3 gap-3">
        <LocationSelect label="Into" value={loc} onChange={setLoc} locations={meta.locations} />
        <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Date</span><input type="date" className={field} value={date} max={today()} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Challan / bill no. (optional)</span><input className={field} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></label>
      </div>
      <ul className="divide-y rounded-xl border">
        {po.lines.map((l) => (
          <li key={l.id} className="px-3 py-2.5 text-sm space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <span className="min-w-0 flex-1"><span className="block font-medium truncate">{l.name}</span><span className="block text-xs text-muted-foreground">{qtyText(l.received)} of {withUnit(l.qty, l.unit)} arrived so far</span></span>
              {trk(l.itemId) === "serial" ? <span className="text-xs text-muted-foreground">{(sn[l.id] ?? []).length} scanned</span>
                : <input inputMode="decimal" aria-label={`Arrived now: ${l.name}`} className={`${field} !w-24 text-right`} value={qty[l.id] ?? ""} onChange={(e) => setQty({ ...qty, [l.id]: e.target.value })} />}
            </div>
            {trk(l.itemId) === "serial" && <SerialInput label={`Serial numbers arrived: ${l.name}`} value={sn[l.id] ?? []} onChange={(v) => setSn({ ...sn, [l.id]: v })} />}
            {trk(l.itemId) === "batch" && Number(qty[l.id]) > 0 && (
              <div className="flex flex-wrap gap-2">
                <input aria-label={`Batch number: ${l.name}`} placeholder="Batch number" className={`${field} !w-40`} value={bt[l.id]?.batchNo ?? ""} onChange={(e) => setBt({ ...bt, [l.id]: { batchNo: e.target.value, expiry: bt[l.id]?.expiry ?? "" } })} />
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground">Expiry<input type="date" aria-label={`Expiry: ${l.name}`} className={`${field} !w-40`} value={bt[l.id]?.expiry ?? ""} onChange={(e) => setBt({ ...bt, [l.id]: { batchNo: bt[l.id]?.batchNo ?? "", expiry: e.target.value } })} /></label>
              </div>
            )}
          </li>
        ))}
      </ul>
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
      <div className="flex gap-2"><button className={btnPrimary} disabled={busy || !any} onClick={go}><PackageCheck className="w-4 h-4" /> {busy ? "Saving…" : "Add to stock"}</button><button className={btnGhost} onClick={onCancel}>Cancel</button></div>
    </section>
  );
}

function BillPanel({ po, onDone, onCancel }: { po: PO; onDone: (number: string) => void; onCancel: () => void }) {
  const [billNo, setBillNo] = useState("");
  const [date, setDate] = useState(today());
  const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function go() {
    setBusy(true); setErr("");
    const r = await api<{ number: string }>(`/api/inventory/purchases/${po.id}/bill`, { method: "POST", body: JSON.stringify({ billNo, date, dueDate: due || null }) });
    setBusy(false);
    if (!r.ok) { setErr(r.data.error ?? "Couldn't make the bill"); return; }
    onDone(r.data.number);
  }
  return (
    <section className={`${card} p-4 md:p-5 space-y-4`}>
      <h2 className="font-semibold">Bill for the goods received</h2>
      <p className="text-sm text-muted-foreground">Adds a bill from {po.vendorName} in Accounts for {inr(po.toBill, true)} before GST, booked to your Inventory Asset account. Pay it from Accounts → Bills.</p>
      <div className="grid sm:grid-cols-3 gap-3">
        <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Supplier&apos;s bill number</span><input className={field} value={billNo} maxLength={60} onChange={(e) => setBillNo(e.target.value)} /></label>
        <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Bill date</span><input type="date" className={field} value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="block text-sm"><span className="block text-xs font-medium text-muted-foreground mb-1">Due date (optional)</span><input type="date" className={field} value={due} min={date} onChange={(e) => setDue(e.target.value)} /></label>
      </div>
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
      <div className="flex gap-2"><button className={btnPrimary} disabled={busy} onClick={go}><ReceiptText className="w-4 h-4" /> {busy ? "Adding…" : "Add bill in Accounts"}</button><button className={btnGhost} onClick={onCancel}>Cancel</button></div>
    </section>
  );
}

// ── Printable PO ────────────────────────────────────────────────────────────

type PrintData = PODetail & { seller: { name: string; address: string; gstin: string; phone: string; email: string; signatory: string; designation: string }; terms: string };

export function POPrint({ id }: { id: string }) {
  const [d, setD] = useState<PrintData | null>(null);
  useEffect(() => { void api<PrintData>(`/api/inventory/purchases/${id}`).then((r) => r.ok && setD(r.data)); }, [id]);
  useEffect(() => { if (d) setTimeout(() => window.print(), 300); }, [d]);
  if (!d) return <p className="p-8 text-sm">Loading…</p>;
  const p = d.po, s = d.seller;
  return (
    <div className="min-h-screen bg-white text-slate-900 p-6 print:p-0">
      <style>{"@media print { @page { size: A4; margin: 14mm } body * { visibility: hidden } .po-doc, .po-doc * { visibility: visible } .po-doc { position: absolute; inset: 0 auto auto 0; width: 100% } .noprint { display: none } }"}</style>
      <div className="po-doc max-w-3xl mx-auto space-y-6 text-sm">
        <div className="noprint flex gap-2"><button className={btnPrimary} onClick={() => window.print()}><Printer className="w-4 h-4" /> Print or save as PDF</button></div>
        <header className="flex justify-between gap-6 border-b pb-4">
          <div><p className="text-lg font-bold">{s.name}</p><p className="whitespace-pre-wrap text-slate-600">{s.address}</p><p className="text-slate-600">{[s.gstin && `GSTIN ${s.gstin}`, s.phone, s.email].filter(Boolean).join(" · ")}</p></div>
          <div className="text-right"><p className="text-xl font-bold tracking-wide">PURCHASE ORDER</p><p className="font-semibold">{p.ref}</p><p>Date: {fmtDate(p.date)}</p>{p.expectedDate && <p>Deliver by: {fmtDate(p.expectedDate)}</p>}</div>
        </header>
        <div className="grid grid-cols-2 gap-6">
          <div><p className="text-xs uppercase tracking-wide text-slate-500">Supplier</p><p className="font-semibold">{p.vendorName}</p>{d.vendor && <p className="whitespace-pre-wrap text-slate-600">{[d.vendor.address, d.vendor.gstin && `GSTIN ${d.vendor.gstin}`, d.vendor.phone].filter(Boolean).join("\n")}</p>}</div>
          <div><p className="text-xs uppercase tracking-wide text-slate-500">Deliver to</p><p className="font-semibold">{p.locationName}</p></div>
        </div>
        <table className="w-full border-collapse">
          <thead><tr className="border-y bg-slate-50 text-left"><th className="py-2 px-2">#</th><th className="py-2 px-2">Item</th><th className="py-2 px-2 text-right">Qty</th><th className="py-2 px-2 text-right">Rate</th><th className="py-2 px-2 text-right">GST</th><th className="py-2 px-2 text-right">Amount</th></tr></thead>
          <tbody>{p.lines.map((l, i) => <tr key={l.id} className="border-b"><td className="py-2 px-2">{i + 1}</td><td className="py-2 px-2">{l.name}</td><td className="py-2 px-2 text-right">{withUnit(l.qty, l.unit)}</td><td className="py-2 px-2 text-right">{inr(l.rate, true)}</td><td className="py-2 px-2 text-right">{l.gstRate}%</td><td className="py-2 px-2 text-right">{inr(Math.round(l.qty * l.rate), true)}</td></tr>)}</tbody>
          <tfoot><tr><td colSpan={5} className="py-1 px-2 text-right">Before GST</td><td className="py-1 px-2 text-right">{inr(p.subtotal, true)}</td></tr><tr><td colSpan={5} className="py-1 px-2 text-right">GST</td><td className="py-1 px-2 text-right">{inr(p.tax, true)}</td></tr><tr className="font-bold border-t"><td colSpan={5} className="py-2 px-2 text-right">Total</td><td className="py-2 px-2 text-right">{inr(p.total, true)}</td></tr></tfoot>
        </table>
        {p.notes && <div><p className="text-xs uppercase tracking-wide text-slate-500">Notes</p><p className="whitespace-pre-wrap">{p.notes}</p></div>}
        {d.terms && <div><p className="text-xs uppercase tracking-wide text-slate-500">Terms</p><p className="whitespace-pre-wrap">{d.terms}</p></div>}
        <div className="pt-10 text-right"><p>For {s.name}</p><div className="h-12" /><p className="font-medium border-t inline-block pt-1 min-w-48">{s.signatory || "Authorised signatory"}</p>{s.designation && <p className="text-slate-500">{s.designation}</p>}</div>
      </div>
    </div>
  );
}
