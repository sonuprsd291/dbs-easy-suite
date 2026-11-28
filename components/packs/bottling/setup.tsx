"use client";

import Link from "next/link";
import { useState } from "react";
import { FileSpreadsheet, Sparkles } from "lucide-react";
import { NoAccess, Page, PageHead, ROLE_LABEL, Toast, api, btnGhost, btnPrimary, card, field, inr, rupeesIn, toRupees, usePlantMeta, type Meta } from "./shared";

type Msg = { ok: boolean; text: string } | null;

/** Plant setup: brands, materials, pack formats, products, rules and who works where */
export function PlantSetup() {
  const { meta, refresh } = usePlantMeta();
  const [msg, setMsg] = useState<Msg>(null);
  if (!meta) return <Page><div className="skeleton h-96 rounded-2xl" /></Page>;
  if (!meta.can.setup) return <NoAccess text="Only the owner and the Plant Head set up the plant." />;
  const post = async (body: Record<string, unknown>, ok: string) => {
    const r = await api<{ made?: string[] }>("/api/bottling/setup", { method: "POST", body: JSON.stringify(body) });
    setMsg(r.ok ? { ok: true, text: r.data.made ? (r.data.made.length ? `Added ${r.data.made.length}: ${r.data.made.slice(0, 4).join(", ")}${r.data.made.length > 4 ? "…" : ""}` : "Nothing new to add") : ok } : { ok: false, text: r.data.error ?? "Couldn't save" });
    if (r.ok) await refresh();
    return r.ok;
  };
  return (
    <Page wide>
      <PageHead title="Plant setup" sub="Master data. Every entry picks from these lists, so names are never typed twice."><Link href="/inventory/plant/import" className={btnGhost}><FileSpreadsheet className="w-4 h-4" /> Import from Excel</Link></PageHead>
      <nav className="flex flex-wrap gap-2 text-sm">{["Brands", "Materials", "Pack formats", "Products", ...(meta.role === "owner" ? ["Rules", "People"] : []), "Plants"].map((x) => <a key={x} href={`#${x.toLowerCase().replace(" ", "-")}`} className="rounded-full border px-3 py-1 hover:bg-muted">{x}</a>)}</nav>
      <Brands meta={meta} post={post} />
      <Materials meta={meta} post={post} />
      <Packs meta={meta} post={post} />
      <Products meta={meta} post={post} />
      {meta.role === "owner" && <Rules meta={meta} post={post} />}
      {meta.role === "owner" && <People meta={meta} post={post} />}
      <Plants meta={meta} post={post} />
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}
type P = { meta: Meta; post: (b: Record<string, unknown>, ok: string) => Promise<boolean> };
const Sec = ({ id, title, sub, children }: { id: string; title: string; sub: string; children: React.ReactNode }) => (
  <section id={id} className={`${card} p-4 md:p-5 space-y-3 scroll-mt-4`}><div><h2 className="font-semibold">{title}</h2><p className="text-sm text-muted-foreground">{sub}</p></div>{children}</section>
);
const L = ({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) => <label className={`block text-sm ${className}`}><span className="block text-xs font-medium text-muted-foreground mb-1">{label}</span>{children}</label>;

function Brands({ meta, post }: P) {
  const [f, setF] = useState({ name: "", party: "", kind: "client" });
  return (
    <Sec id="brands" title="Brands" sub="Each brand belongs to a client (party). Event orders get a one-off event brand; house or plain boxes are generic brands.">
      <div className="flex flex-wrap gap-2 items-end">
        <L label="Brand"><input className={field} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></L>
        <L label="Party (client)"><input className={field} value={f.party} onChange={(e) => setF({ ...f, party: e.target.value })} /></L>
        <L label="Type"><select className={field} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="client">Client</option><option value="own">Own</option><option value="event">Event</option><option value="generic">Generic</option></select></L>
        <button className={btnPrimary} disabled={!f.name.trim()} onClick={async () => { if (await post({ action: "brand", ...f }, `${f.name} added`)) setF({ name: "", party: "", kind: "client" }); }}>Add brand</button>
      </div>
      <ul className="flex flex-wrap gap-2 text-sm">{meta.brands.map((b) => <li key={b.id} className={`rounded-full border px-3 py-1 ${b.active ? "" : "opacity-50 line-through"}`}>{b.name}{b.party ? <span className="text-muted-foreground"> · {b.party}</span> : null}<span className="text-[10px] text-muted-foreground ml-1">{b.kind}</span>
        <button className="ml-2 text-xs text-muted-foreground hover:text-foreground" onClick={() => post({ action: "brand", id: b.id, name: b.name, party: b.party, kind: b.kind, active: !b.active }, b.active ? "Hidden" : "Shown")}>{b.active ? "hide" : "show"}</button></li>)}</ul>
    </Sec>
  );
}

function Materials({ meta, post }: P) {
  const [f, setF] = useState({ kind: "sleeve", brandId: "", sizeMl: "", capType: "", name: "", clientSupplied: false });
  const [edit, setEdit] = useState<Record<string, { reorderLevel: string; supplierId: string }>>({});
  const groups = [["sleeve", "Sleeves (brand + size)"], ["cap", "Caps (by cap type)"], ["box", "Boxes"], ["other", "Other materials"]] as const;
  return (
    <Sec id="materials" title="Materials" sub="One SKU per physical material. Sleeves are per brand and size, caps per cap type, boxes per pack format. Set a reorder level and the usual supplier so low stock and shortfalls raise purchase orders. Material a client sends you is their stock: tick “Client supplies it” and it's kept apart, never bought or valued as yours.">
      <div className="flex flex-wrap gap-2 items-end">
        <L label="Kind"><select className={field} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="sleeve">Sleeve</option><option value="cap">Cap</option><option value="box">Box</option><option value="other">Other (preform, shrink film…)</option></select></L>
        {f.kind === "sleeve" && <><L label="Brand"><select className={field} value={f.brandId} onChange={(e) => setF({ ...f, brandId: e.target.value })}><option value="">Choose…</option>{meta.brands.filter((b) => b.active).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></L>
          <L label="Size"><select className={field} value={f.sizeMl} onChange={(e) => setF({ ...f, sizeMl: e.target.value })}><option value="">Choose…</option>{meta.settings.sizes.map((s) => <option key={s} value={s}>{s} ml</option>)}</select></L></>}
        {f.kind !== "sleeve" && f.clientSupplied && <L label="Client's brand"><select className={field} value={f.brandId} onChange={(e) => setF({ ...f, brandId: e.target.value })}><option value="">Choose…</option>{meta.brands.filter((b) => b.active && b.party).map((b) => <option key={b.id} value={b.id}>{b.name} · {b.party}</option>)}</select></L>}
        {f.kind === "cap" && <L label="Cap type"><select className={field} value={f.capType} onChange={(e) => setF({ ...f, capType: e.target.value })}><option value="">Choose…</option>{meta.settings.capTypes.map((c) => <option key={c}>{c}</option>)}</select></L>}
        {(f.kind === "box" || f.kind === "other") && <L label="Name"><input className={field} value={f.name} placeholder={f.kind === "box" ? "Box – Generic 250 ml × 24" : "Preform 12 g"} onChange={(e) => setF({ ...f, name: e.target.value })} /></L>}
        <label className="flex items-center gap-1.5 text-sm pb-2"><input type="checkbox" checked={f.clientSupplied} onChange={(e) => setF({ ...f, clientSupplied: e.target.checked })} /> Client supplies it</label>
        <button className={btnPrimary} onClick={async () => { if (await post({ action: "material", ...f, sizeMl: Number(f.sizeMl) || null }, "Material added")) setF({ ...f, name: "" }); }}>Add</button>
        <button className={btnGhost} onClick={() => post({ action: "generate" }, "Done")}><Sparkles className="w-4 h-4" /> Make all sleeves and caps</button>
      </div>
      {groups.map(([k, label]) => {
        const ms = meta.materials.filter((m) => m.kind === k);
        return ms.length ? (
          <div key={k}><p className="text-xs font-medium text-muted-foreground mb-1">{label}</p>
            <ul className="divide-y rounded-xl border text-sm">
              {ms.map((m) => { const e = edit[m.itemId]; return (
                <li key={m.itemId} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <Link href={`/inventory/items/${m.itemId}`} className="mr-auto hover:underline">{m.name}{m.clientSupplied && <span className="text-[10px] text-amber-700 dark:text-amber-300"> · {meta.brands.find((b) => b.id === m.brandId)?.party ?? "client"}&apos;s</span>}</Link>
                  {e ? <>
                    <input className={`${field} !w-24`} aria-label={`Reorder level for ${m.name}`} placeholder="Reorder at" inputMode="numeric" value={e.reorderLevel} onChange={(x) => setEdit({ ...edit, [m.itemId]: { ...e, reorderLevel: x.target.value } })} />
                    <select className={`${field} !w-40`} aria-label={`Supplier for ${m.name}`} value={e.supplierId} onChange={(x) => setEdit({ ...edit, [m.itemId]: { ...e, supplierId: x.target.value } })}><option value="">Usual supplier…</option>{meta.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
                    <button className="text-indigo-600 text-sm" onClick={async () => { if (await post({ action: "reorder", itemId: m.itemId, reorderLevel: Number(e.reorderLevel) || 0, supplierId: e.supplierId }, "Saved")) setEdit((x) => { const n = { ...x }; delete n[m.itemId]; return n; }); }}>Save</button>
                  </> : <button className="text-xs text-muted-foreground hover:text-foreground" onClick={() => setEdit({ ...edit, [m.itemId]: { reorderLevel: "", supplierId: "" } })}>Reorder level / supplier</button>}
                </li>); })}
            </ul></div>
        ) : null;
      })}
      {!meta.suppliers.length && <p className="text-sm text-muted-foreground">Add your suppliers in <Link href="/inventory/suppliers" className="text-indigo-600 hover:underline">Inventory → Suppliers</Link>.</p>}
    </Sec>
  );
}

function Packs({ meta, post }: P) {
  const [f, setF] = useState({ name: "", perBox: "24", boxItemId: "" });
  return (
    <Sec id="pack-formats" title="Pack formats" sub="Bottles per box, and which box material it uses. A generic box format uses the generic box SKU, not the client's.">
      <div className="flex flex-wrap gap-2 items-end">
        <L label="Name"><input className={field} value={f.name} placeholder="24 bottles / box" onChange={(e) => setF({ ...f, name: e.target.value })} /></L>
        <L label="Bottles per box"><input className={`${field} !w-24`} inputMode="numeric" value={f.perBox} onChange={(e) => setF({ ...f, perBox: e.target.value.replace(/\D/g, "") })} /></L>
        <L label="Box material"><select className={field} value={f.boxItemId} onChange={(e) => setF({ ...f, boxItemId: e.target.value })}><option value="">Make a new box SKU</option>{meta.materials.filter((m) => m.kind === "box").map((m) => <option key={m.itemId} value={m.itemId}>{m.name}</option>)}</select></L>
        <button className={btnPrimary} disabled={!f.perBox} onClick={async () => { if (await post({ action: "pack", ...f, perBox: Number(f.perBox) }, "Pack format added")) setF({ name: "", perBox: "24", boxItemId: "" }); }}>Add</button>
      </div>
      <ul className="divide-y rounded-xl border text-sm">{meta.packs.map((p) => <li key={p.id} className="flex gap-2 px-3 py-2"><span className="mr-auto">{p.name}</span><span className="text-muted-foreground">{p.perBox} per box · {p.boxName}</span></li>)}</ul>
    </Sec>
  );
}

function Products({ meta, post }: P) {
  const [f, setF] = useState({ brandId: "", sizeMl: "", packId: "", capItemId: "", sleeveItemId: "", mrp: "", wastePct: "" });
  const sleeve = meta.materials.find((m) => m.kind === "sleeve" && m.brandId === f.brandId && String(m.sizeMl) === f.sizeMl);
  return (
    <Sec id="products" title="Products" sub="What you pack: brand + size + cap + pack format. Its bill of materials is 1 sleeve and 1 cap per bottle, and 1 box per box. Finished goods are kept in boxes, by batch.">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
        <L label="Brand"><select className={field} value={f.brandId} onChange={(e) => setF({ ...f, brandId: e.target.value })}><option value="">Choose…</option>{meta.brands.filter((b) => b.active).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></L>
        <L label="Size"><select className={field} value={f.sizeMl} onChange={(e) => setF({ ...f, sizeMl: e.target.value })}><option value="">Choose…</option>{meta.settings.sizes.map((s) => <option key={s} value={s}>{s} ml</option>)}</select></L>
        <L label="Pack format"><select className={field} value={f.packId} onChange={(e) => setF({ ...f, packId: e.target.value })}><option value="">Choose…</option>{meta.packs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></L>
        <L label="Cap"><select className={field} value={f.capItemId} onChange={(e) => setF({ ...f, capItemId: e.target.value })}><option value="">Choose…</option>{meta.materials.filter((m) => m.kind === "cap").map((m) => <option key={m.itemId} value={m.itemId}>{m.name}</option>)}</select></L>
        <L label="Sleeve"><select className={field} value={f.sleeveItemId || sleeve?.itemId || ""} onChange={(e) => setF({ ...f, sleeveItemId: e.target.value })}><option value="">None</option>{meta.materials.filter((m) => m.kind === "sleeve").map((m) => <option key={m.itemId} value={m.itemId}>{m.name}</option>)}</select></L>
        {meta.prices && <L label="MRP per bottle ₹"><input className={field} inputMode="decimal" value={f.mrp} onChange={(e) => setF({ ...f, mrp: e.target.value })} /></L>}
        <L label="Wastage allowance % (blank = default)"><input className={field} inputMode="decimal" value={f.wastePct} onChange={(e) => setF({ ...f, wastePct: e.target.value })} /></L>
        <button className={btnPrimary} onClick={async () => { if (await post({ action: "product", ...f, sizeMl: Number(f.sizeMl), sleeveItemId: f.sleeveItemId || sleeve?.itemId || null, mrp: f.mrp ? rupeesIn(f.mrp) : 0 }, "Product added")) setF({ ...f, brandId: "", sleeveItemId: "", mrp: "" }); }}>Add product</button>
      </div>
      <ul className="divide-y rounded-xl border text-sm">{meta.products.map((p) => (
        <li key={p.id} className="flex flex-wrap gap-2 px-3 py-2"><Link href={`/inventory/items/${p.itemId}`} className="mr-auto font-medium hover:underline">{p.name}</Link>
          <span className="text-xs text-muted-foreground">{[meta.materials.find((m) => m.itemId === p.sleeveItemId)?.name ?? "no sleeve", meta.materials.find((m) => m.itemId === p.capItemId)?.name ?? "no cap", meta.materials.find((m) => m.itemId === p.boxItemId)?.name].join(" · ")}{meta.prices && p.mrp ? ` · MRP ${inr(p.mrp, true)}` : ""}{p.wastePct !== null ? ` · allow ${p.wastePct}%` : ""}</span></li>
      ))}</ul>
    </Sec>
  );
}

function Rules({ meta, post }: P) {
  const s = meta.settings;
  const [f, setF] = useState({ wasteAlertPct: String(s.wasteAlertPct), wasteAllowPct: String(s.wasteAllowPct), backdateDays: String(s.backdateDays), editHours: String(s.editHours), batchPrefix: s.batchPrefix, sizes: s.sizes.join(", "), capTypes: s.capTypes.join(", "), lots: s.lots });
  return (
    <Sec id="rules" title="Rules (owner)" sub="Thresholds and lists the owner can change.">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <L label="Wastage alert above %"><input className={field} inputMode="decimal" value={f.wasteAlertPct} onChange={(e) => setF({ ...f, wasteAlertPct: e.target.value })} /></L>
        <L label="Wastage allowance when planning %"><input className={field} inputMode="decimal" value={f.wasteAllowPct} onChange={(e) => setF({ ...f, wasteAllowPct: e.target.value })} /></L>
        <L label="Back-dating needs Plant Head after (days)"><input className={field} inputMode="numeric" value={f.backdateDays} onChange={(e) => setF({ ...f, backdateDays: e.target.value })} /></L>
        <L label="Own entries editable for (hours)"><input className={field} inputMode="numeric" value={f.editHours} onChange={(e) => setF({ ...f, editHours: e.target.value })} /></L>
        <L label="Batch no. starts with"><input className={field} value={f.batchPrefix} maxLength={6} onChange={(e) => setF({ ...f, batchPrefix: e.target.value.toUpperCase() })} /></L>
        <L label="Bottle sizes (ml)" className="col-span-2"><input className={field} value={f.sizes} onChange={(e) => setF({ ...f, sizes: e.target.value })} /></L>
        <L label="Cap types" className="col-span-2 sm:col-span-4"><input className={field} value={f.capTypes} onChange={(e) => setF({ ...f, capTypes: e.target.value })} /></L>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.lots} onChange={(e) => setF({ ...f, lots: e.target.checked })} /> Track lot numbers on new materials (for batch traceability from sleeve and cap lots)</label>
      <button className={btnPrimary} onClick={() => post({ action: "settings", ...f, wasteAlertPct: Number(f.wasteAlertPct), wasteAllowPct: Number(f.wasteAllowPct), backdateDays: Number(f.backdateDays), editHours: Number(f.editHours),
        sizes: f.sizes.split(/[,\s]+/).map(Number).filter(Boolean), capTypes: f.capTypes.split(",").map((x) => x.trim()).filter(Boolean) }, "Rules saved")}>Save rules</button>
    </Sec>
  );
}

function People({ meta, post }: P) {
  const plants = meta.allPlants ?? meta.plants;
  return (
    <Sec id="people" title="People and plants (owner)" sub="Give each person a plant role in Team (Inventory role). Here, choose which plants they work at: they only see those plants' data. None ticked = every plant.">
      {!meta.users?.length ? <p className="text-sm text-muted-foreground">No team members yet. <Link href="/settings/team" className="text-indigo-600 hover:underline">Add people in Team</Link>.</p> : (
        <ul className="divide-y rounded-xl border text-sm">{meta.users.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center gap-3 px-3 py-2"><span className="mr-auto">{u.name}</span>
            {plants.map((p) => <label key={p.id} className="flex items-center gap-1"><input type="checkbox" defaultChecked={u.plants.includes(p.id)} onChange={(e) => post({ action: "userPlants", userId: u.id, plants: e.target.checked ? [...u.plants, p.id] : u.plants.filter((x) => x !== p.id) }, "Saved")} /> {p.name}</label>)}</li>
        ))}</ul>
      )}
      <p className="text-xs text-muted-foreground">Plant roles: {Object.values(ROLE_LABEL).join(", ")}.</p>
    </Sec>
  );
}

function Plants({ meta, post }: P) {
  return (
    <Sec id="plants" title="Plants" sub="Plants are your Inventory locations. The short code goes into every batch number.">
      <ul className="divide-y rounded-xl border text-sm">{(meta.allPlants ?? meta.plants).map((p) => (
        <li key={p.id} className="flex items-center gap-3 px-3 py-2"><span className="mr-auto">{p.name}</span>
          <input aria-label={`Code for ${p.name}`} className={`${field} !w-24 uppercase`} defaultValue={p.code} maxLength={6} onBlur={(e) => e.target.value !== p.code && post({ action: "plantCode", locationId: p.id, code: e.target.value }, "Code saved")} /></li>
      ))}</ul>
      <Link href="/inventory/settings" className="text-sm text-indigo-600 hover:underline">Add a plant (Inventory settings → Locations)</Link>
    </Sec>
  );
}
export { toRupees };
