"use client";

import Link from "next/link";
import { useState } from "react";
import { FileSpreadsheet, Plus, Sparkles, Trash2 } from "lucide-react";
import { PRESETS, TERM_KEYS, type Terms } from "@/lib/packs/bottling/terms";
import { NoAccess, Page, PageHead, ROLE_LABEL, Toast, api, btnGhost, btnPrimary, card, field, inr, plural, rupeesIn, termsOf, toRupees, up, usePlantMeta, type Meta } from "./shared";
import { SelectField } from "@/components/ui/select-field";
import { refreshPublicConfig } from "@/components/auth/use-public-config";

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
    if (r.ok && "simple" in body) refreshPublicConfig(); // the menu hides or shows the stock pages
    return r.ok;
  };
  if (meta.settings.simple) return <SimpleSetup meta={meta} post={post} msg={msg} setMsg={setMsg} />;
  return (
    <Page wide>
      {meta.role === "owner" && <button className={`${btnGhost} self-start`} onClick={() => post({ action: "settings", simple: true }, "Simple setup")}>Back to simple setup</button>}
      <PageHead title="Plant setup" sub="Master data. Every entry picks from these lists, so names are never typed twice."><Link href="/inventory/plant/import" className={btnGhost}><FileSpreadsheet className="w-4 h-4" /> Import from Excel</Link></PageHead>
      <nav className="flex flex-wrap gap-2 text-sm">{[...(meta.role === "owner" ? ["Business"] : []), "Brands", "Materials", "Pack formats", "Products", ...(meta.role === "owner" ? ["Rules", "People"] : []), "Plants"].map((x) => <a key={x} href={`#${x.toLowerCase().replace(" ", "-")}`} className="rounded-full border px-3 py-1 hover:bg-muted">{x}</a>)}</nav>
      {meta.role === "owner" && <Business meta={meta} post={post} />}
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

/** Simple setup (the production-sheet way): plants, the lists, brands, and the stock items the plant has used.
 *  Sleeves, caps, boxes and products are made automatically the first time an entry uses them. */
function SimpleSetup({ meta, post, msg, setMsg }: P & { msg: Msg; setMsg: (m: Msg) => void }) {
  const T = termsOf(meta);
  return (
    <Page wide>
      <PageHead title="Plant setup" sub={`Add your brands and lists once. ${plural(T.sleeve)}, ${plural(T.cap).toLowerCase()} and ${plural(T.box).toLowerCase()} are added to stock by themselves the first time you receive or use them.`}><Link href="/inventory/plant/import" className={btnGhost}><FileSpreadsheet className="w-4 h-4" /> Import from Excel</Link></PageHead>
      <SimpleBrands meta={meta} post={post} />
      {meta.role === "owner" && <SimpleLists meta={meta} post={post} />}
      <Plants meta={meta} post={post} />
      <StockItems meta={meta} post={post} />
      {meta.role === "owner" && <p className="text-sm text-muted-foreground">Need pack formats, recipes, quality check or lot numbers? <button className="text-indigo-600 hover:underline" onClick={() => post({ action: "settings", simple: false }, "Advanced options shown")}>Show advanced options</button></p>}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

function SimpleBrands({ meta, post }: P) {
  const [f, setF] = useState({ name: "", party: "" });
  return (
    <Sec id="brands" title="Brands" sub="Each brand you bottle for. The party (who you bill) is the brand itself unless you type another name, e.g. for a wedding or event.">
      <div className="flex flex-wrap gap-2 items-end">
        <L label="Brand"><input className={field} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></L>
        <L label="Party (optional)"><input className={field} value={f.party} placeholder={f.name || "Same as brand"} onChange={(e) => setF({ ...f, party: e.target.value })} /></L>
        <button className={btnPrimary} disabled={!f.name.trim()} onClick={async () => { if (await post({ action: "brand", name: f.name, party: f.party.trim() || f.name.trim(), kind: "client" }, `${f.name} added`)) setF({ name: "", party: "" }); }}>Add brand</button>
      </div>
      <ul className="flex flex-wrap gap-2 text-sm">{meta.brands.map((b) => <li key={b.id} className={`rounded-full border px-3 py-1 ${b.active ? "" : "opacity-50 line-through"}`}>{b.name}{b.party && b.party !== b.name ? <span className="text-muted-foreground"> · {b.party}</span> : null}
        <button className="ml-2 text-xs text-muted-foreground hover:text-foreground" onClick={() => post({ action: "brand", id: b.id, name: b.name, party: b.party, kind: b.kind, active: !b.active }, b.active ? "Hidden" : "Shown")}>{b.active ? "hide" : "show"}</button></li>)}</ul>
    </Sec>
  );
}

function SimpleLists({ meta, post }: P) {
  const s = meta.settings, T = termsOf(meta);
  const plants = meta.allPlants ?? meta.plants;
  const [plant, setPlant] = useState("");
  const of = (id: string) => { const o = id ? s.plantRules?.[id] ?? {} : null; return o
    ? { sizes: o.sizes?.join(", ") ?? "", capTypes: o.capTypes?.join(", ") ?? "", perBox: o.perBoxes?.join(", ") ?? "", wasteAlertPct: o.wasteAlertPct !== undefined ? String(o.wasteAlertPct) : "" }
    : { sizes: s.sizes.join(", "), capTypes: s.capTypes.join(", "), perBox: (s.perBoxes ?? [s.perBox]).join(", "), wasteAlertPct: String(s.wasteAlertPct) }; };
  const [f, setF] = useState(() => of(""));
  const ph = plant ? { sizes: s.sizes.join(", "), capTypes: s.capTypes.join(", "), perBox: (s.perBoxes ?? [s.perBox]).join(", "), wasteAlertPct: String(s.wasteAlertPct) } : null;
  const nums = (x: string) => x.split(/[,\s]+/).map(Number).filter(Boolean), words = (x: string) => x.split(",").map((y) => y.trim()).filter(Boolean);
  const save = () => plant
    ? post({ action: "plantRules", locationId: plant, sizes: nums(f.sizes), capTypes: words(f.capTypes), perBoxes: nums(f.perBox), wasteAlertPct: f.wasteAlertPct }, `Saved for ${plants.find((p) => p.id === plant)?.name}`)
    : post({ action: "settings", perBoxes: nums(f.perBox), wasteAlertPct: Number(f.wasteAlertPct), sizes: nums(f.sizes), capTypes: words(f.capTypes) }, "Saved for all plants");
  return (
    <Sec id="lists" title="Sizes, caps and boxes" sub={plant ? "This plant's own rules. Leave a box empty to use the all-plants rule (shown in grey)." : "The choices every entry picks from. If a plant works differently, pick it and set its own."}>
      {plants.length > 1 && <div role="tablist" aria-label="Rules for" className="flex flex-wrap gap-1.5">
        {[{ id: "", name: "All plants" }, ...plants].map((p) => <button key={p.id} role="tab" aria-selected={plant === p.id} onClick={() => { setPlant(p.id); setF(of(p.id)); }} className={`h-8 px-3 rounded-full border text-sm ${plant === p.id ? "bg-foreground text-background border-foreground" : "bg-card hover:bg-muted"}`}>{p.name}{p.id && s.plantRules?.[p.id] ? " •" : ""}</button>)}
      </div>}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <L label={`Sizes (${T.sizeUnit})`} className="col-span-2"><input className={field} value={f.sizes} placeholder={ph?.sizes} onChange={(e) => setF({ ...f, sizes: e.target.value })} /></L>
        <L label={`${T.capType}s`} className="col-span-2"><input className={field} value={f.capTypes} placeholder={ph?.capTypes} onChange={(e) => setF({ ...f, capTypes: e.target.value })} /></L>
        <L label={`${up(T.units)} per ${T.pack} (usual first)`}><input className={field} value={f.perBox} placeholder={ph?.perBox ?? "24, 12"} onChange={(e) => setF({ ...f, perBox: e.target.value.replace(/[^\d,\s]/g, "") })} /></L>
        <L label="Wastage alert above %"><input className={field} inputMode="decimal" value={f.wasteAlertPct} placeholder={ph?.wasteAlertPct} onChange={(e) => setF({ ...f, wasteAlertPct: e.target.value })} /></L>
      </div>
      <button className={btnPrimary} onClick={save}>{plant ? `Save for ${plants.find((p) => p.id === plant)?.name}` : "Save"}</button>
    </Sec>
  );
}

/** The sleeves, caps and boxes in stock: set when to reorder and from whom */
function StockItems({ meta, post }: P) {
  const T = termsOf(meta);
  const [edit, setEdit] = useState<Record<string, { reorderLevel: string; supplierId: string }>>({});
  const groups = [["sleeve", plural(T.sleeve)], ["cap", plural(T.cap)], ["box", plural(T.box)]] as const;
  const any = meta.materials.some((m) => m.kind !== "other");
  return (
    <Sec id="stock-items" title="Stock items" sub={`Added automatically the first time a ${T.sleeve.toLowerCase()}, ${T.cap.toLowerCase()} or ${T.box.toLowerCase()} is received or used. Set a reorder level and the usual supplier to get low-stock alerts and purchase orders.`}>
      {!any && <p className="text-sm text-muted-foreground">Nothing yet. Enter a goods receipt or a production entry and they appear here.</p>}
      {groups.map(([k, label]) => {
        const ms = meta.materials.filter((m) => m.kind === k);
        return ms.length ? (
          <div key={k}><p className="text-xs font-medium text-muted-foreground mb-1">{label}</p>
            <ul className="divide-y rounded-xl border text-sm">
              {ms.map((m) => { const e = edit[m.itemId]; return (
                <li key={m.itemId} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <Link href={`/inventory/items/${m.itemId}`} className="mr-auto hover:underline">{m.name}</Link>
                  {e ? <>
                    <input className={`${field} !w-24`} aria-label={`Reorder level for ${m.name}`} placeholder="Reorder at" inputMode="numeric" value={e.reorderLevel} onChange={(x) => setEdit({ ...edit, [m.itemId]: { ...e, reorderLevel: x.target.value } })} />
                    <SelectField className={`${field} !w-40`} aria-label={`Supplier for ${m.name}`} value={e.supplierId} onChange={(x) => setEdit({ ...edit, [m.itemId]: { ...e, supplierId: x.target.value } })}><option value="">Usual supplier…</option>{meta.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</SelectField>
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
const Sec = ({ id, title, sub, children }: { id: string; title: string; sub: string; children: React.ReactNode }) => (
  <section id={id} className={`${card} p-4 md:p-5 space-y-3 scroll-mt-4`}><div><h2 className="font-semibold">{title}</h2><p className="text-sm text-muted-foreground">{sub}</p></div>{children}</section>
);
const L = ({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) => <label className={`block text-sm ${className}`}><span className="block text-xs font-medium text-muted-foreground mb-1">{label}</span>{children}</label>;

function Brands({ meta, post }: P) {
  const [f, setF] = useState({ name: "", party: "", kind: "client" });
  return (
    <Sec id="brands" title="Brands" sub={`Each brand belongs to a client (party). Event orders get a one-off event brand; your own house or plain ${plural(termsOf(meta).box).toLowerCase()} are generic brands.`}>
      <div className="flex flex-wrap gap-2 items-end">
        <L label="Brand"><input className={field} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></L>
        <L label="Party (client)"><input className={field} value={f.party} onChange={(e) => setF({ ...f, party: e.target.value })} /></L>
        <L label="Type"><SelectField className={field} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="client">Client</option><option value="own">Own</option><option value="event">Event</option><option value="generic">Generic</option></SelectField></L>
        <button className={btnPrimary} disabled={!f.name.trim()} onClick={async () => { if (await post({ action: "brand", ...f }, `${f.name} added`)) setF({ name: "", party: "", kind: "client" }); }}>Add brand</button>
      </div>
      <ul className="flex flex-wrap gap-2 text-sm">{meta.brands.map((b) => <li key={b.id} className={`rounded-full border px-3 py-1 ${b.active ? "" : "opacity-50 line-through"}`}>{b.name}{b.party ? <span className="text-muted-foreground"> · {b.party}</span> : null}<span className="text-[10px] text-muted-foreground ml-1">{b.kind}</span>
        <button className="ml-2 text-xs text-muted-foreground hover:text-foreground" onClick={() => post({ action: "brand", id: b.id, name: b.name, party: b.party, kind: b.kind, active: !b.active }, b.active ? "Hidden" : "Shown")}>{b.active ? "hide" : "show"}</button></li>)}</ul>
    </Sec>
  );
}

function Materials({ meta, post }: P) {
  const T = termsOf(meta);
  const [f, setF] = useState({ kind: "sleeve", brandId: "", sizeMl: "", capType: "", name: "", clientSupplied: false, unit: "pcs" });
  const [edit, setEdit] = useState<Record<string, { reorderLevel: string; supplierId: string }>>({});
  const groups = [["sleeve", `${plural(T.sleeve)} (brand + size)`], ["cap", `${plural(T.cap)} (by ${T.capType.toLowerCase()})`], ["box", plural(T.box)], ["other", "Other materials (used through a product's recipe)"]] as const;
  return (
    <Sec id="materials" title="Materials" sub={`One SKU per physical material. ${plural(T.sleeve)} are per brand and size, ${plural(T.cap).toLowerCase()} per ${T.capType.toLowerCase()}, ${plural(T.box).toLowerCase()} per pack format; anything else (preforms, liquid, film…) is an other material. Set a reorder level and the usual supplier so low stock and shortfalls raise purchase orders. Material a client sends you is their stock: tick “Client supplies it” and it's kept apart, never bought or valued as yours.`}>
      <div className="flex flex-wrap gap-2 items-end">
        <L label="Kind"><SelectField className={field} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="sleeve">{T.sleeve}</option><option value="cap">{T.cap}</option><option value="box">{T.box}</option><option value="other">Other (preform, liquid, film…)</option></SelectField></L>
        {f.kind === "sleeve" && <><L label="Brand"><SelectField className={field} value={f.brandId} onChange={(e) => setF({ ...f, brandId: e.target.value })}><option value="">Choose…</option>{meta.brands.filter((b) => b.active).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</SelectField></L>
          <L label="Size"><SelectField className={field} value={f.sizeMl} onChange={(e) => setF({ ...f, sizeMl: e.target.value })}><option value="">Choose…</option>{meta.settings.sizes.map((s) => <option key={s} value={s}>{s} {T.sizeUnit}</option>)}</SelectField></L></>}
        {f.kind !== "sleeve" && f.clientSupplied && <L label="Client's brand"><SelectField className={field} value={f.brandId} onChange={(e) => setF({ ...f, brandId: e.target.value })}><option value="">Choose…</option>{meta.brands.filter((b) => b.active && b.party).map((b) => <option key={b.id} value={b.id}>{b.name} · {b.party}</option>)}</SelectField></L>}
        {f.kind === "cap" && <L label={T.capType}><SelectField className={field} value={f.capType} onChange={(e) => setF({ ...f, capType: e.target.value })}><option value="">Choose…</option>{meta.settings.capTypes.map((c) => <option key={c}>{c}</option>)}</SelectField></L>}
        {(f.kind === "box" || f.kind === "other") && <L label="Name"><input className={field} value={f.name} placeholder={f.kind === "box" ? `${T.box} – Generic × 24` : "Preform 12 g / Oil (bulk)"} onChange={(e) => setF({ ...f, name: e.target.value })} /></L>}
        {f.kind === "other" && <L label="Counted in"><SelectField className={field} value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })}>{["pcs", "kg", "g", "litre", "ml", "m", "roll", "sheet"].map((u) => <option key={u}>{u}</option>)}</SelectField></L>}
        <label className="flex items-center gap-1.5 text-sm pb-2"><input type="checkbox" role="switch" className="switch" checked={f.clientSupplied} onChange={(e) => setF({ ...f, clientSupplied: e.target.checked })} /> Client supplies it</label>
        <button className={btnPrimary} onClick={async () => { if (await post({ action: "material", ...f, unit: f.kind === "other" ? f.unit : null, sizeMl: Number(f.sizeMl) || null }, "Material added")) setF({ ...f, name: "" }); }}>Add</button>
        <button className={btnGhost} onClick={() => post({ action: "generate" }, "Done")}><Sparkles className="w-4 h-4" /> Make all {plural(T.sleeve).toLowerCase()} and {plural(T.cap).toLowerCase()}</button>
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
                    <SelectField className={`${field} !w-40`} aria-label={`Supplier for ${m.name}`} value={e.supplierId} onChange={(x) => setEdit({ ...edit, [m.itemId]: { ...e, supplierId: x.target.value } })}><option value="">Usual supplier…</option>{meta.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</SelectField>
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
  const T = termsOf(meta);
  const [f, setF] = useState({ name: "", perBox: "24", boxItemId: "" });
  return (
    <Sec id="pack-formats" title="Pack formats" sub={`${T.units[0].toUpperCase() + T.units.slice(1)} per ${T.pack}, and which ${T.box.toLowerCase()} material it uses. A generic format uses the generic ${T.box.toLowerCase()} SKU, not the client's.`}>
      <div className="flex flex-wrap gap-2 items-end">
        <L label="Name"><input className={field} value={f.name} placeholder={`24 ${T.units} / ${T.pack}`} onChange={(e) => setF({ ...f, name: e.target.value })} /></L>
        <L label={`${T.units[0].toUpperCase() + T.units.slice(1)} per ${T.pack}`}><input className={`${field} !w-24`} inputMode="numeric" value={f.perBox} onChange={(e) => setF({ ...f, perBox: e.target.value.replace(/\D/g, "") })} /></L>
        <L label={`${T.box} material`}><SelectField className={field} value={f.boxItemId} onChange={(e) => setF({ ...f, boxItemId: e.target.value })}><option value="">Make a new {T.box.toLowerCase()} SKU</option>{meta.materials.filter((m) => m.kind === "box").map((m) => <option key={m.itemId} value={m.itemId}>{m.name}</option>)}</SelectField></L>
        <button className={btnPrimary} disabled={!f.perBox} onClick={async () => { if (await post({ action: "pack", ...f, perBox: Number(f.perBox) }, "Pack format added")) setF({ name: "", perBox: "24", boxItemId: "" }); }}>Add</button>
      </div>
      <ul className="divide-y rounded-xl border text-sm">{meta.packs.map((p) => <li key={p.id} className="flex gap-2 px-3 py-2"><span className="mr-auto">{p.name}</span><span className="text-muted-foreground">{p.perBox} per {T.pack} · {p.boxName}</span></li>)}</ul>
    </Sec>
  );
}

function Products({ meta, post }: P) {
  const T = termsOf(meta);
  const [recipe, setRecipe] = useState<string | null>(null);
  const [f, setF] = useState({ brandId: "", sizeMl: "", packId: "", capItemId: "", sleeveItemId: "", mrp: "", wastePct: "" });
  const sleeve = meta.materials.find((m) => m.kind === "sleeve" && m.brandId === f.brandId && String(m.sizeMl) === f.sizeMl);
  return (
    <Sec id="products" title="Products" sub={`What you make: brand + size + ${T.cap.toLowerCase()} + pack format. Its recipe is 1 ${T.sleeve.toLowerCase()} and 1 ${T.cap.toLowerCase()} per ${T.unit}, 1 ${T.box.toLowerCase()} per ${T.pack}, plus any other materials you add (preform, liquid, film…). Finished goods are kept in ${T.packs}, by batch.`}>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
        <L label="Brand"><SelectField className={field} value={f.brandId} onChange={(e) => setF({ ...f, brandId: e.target.value })}><option value="">Choose…</option>{meta.brands.filter((b) => b.active).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</SelectField></L>
        <L label="Size"><SelectField className={field} value={f.sizeMl} onChange={(e) => setF({ ...f, sizeMl: e.target.value })}><option value="">Choose…</option>{meta.settings.sizes.map((s) => <option key={s} value={s}>{s} {T.sizeUnit}</option>)}</SelectField></L>
        <L label="Pack format"><SelectField className={field} value={f.packId} onChange={(e) => setF({ ...f, packId: e.target.value })}><option value="">Choose…</option>{meta.packs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</SelectField></L>
        <L label={T.cap}><SelectField className={field} value={f.capItemId} onChange={(e) => setF({ ...f, capItemId: e.target.value })}><option value="">Choose…</option>{meta.materials.filter((m) => m.kind === "cap").map((m) => <option key={m.itemId} value={m.itemId}>{m.name}</option>)}</SelectField></L>
        <L label={T.sleeve}><SelectField className={field} value={f.sleeveItemId || sleeve?.itemId || ""} onChange={(e) => setF({ ...f, sleeveItemId: e.target.value })}><option value="">None</option>{meta.materials.filter((m) => m.kind === "sleeve").map((m) => <option key={m.itemId} value={m.itemId}>{m.name}</option>)}</SelectField></L>
        {meta.prices && <L label={`MRP per ${T.unit} ₹`}><input className={field} inputMode="decimal" value={f.mrp} onChange={(e) => setF({ ...f, mrp: e.target.value })} /></L>}
        <L label="Wastage allowance % (blank = default)"><input className={field} inputMode="decimal" value={f.wastePct} onChange={(e) => setF({ ...f, wastePct: e.target.value })} /></L>
        <button className={btnPrimary} onClick={async () => { if (await post({ action: "product", ...f, sizeMl: Number(f.sizeMl), sleeveItemId: f.sleeveItemId || sleeve?.itemId || null, mrp: f.mrp ? rupeesIn(f.mrp) : 0 }, "Product added")) setF({ ...f, brandId: "", sleeveItemId: "", mrp: "" }); }}>Add product</button>
      </div>
      <ul className="divide-y rounded-xl border text-sm">{meta.products.map((p) => (
        <li key={p.id} className="flex flex-wrap gap-2 px-3 py-2"><Link href={`/inventory/items/${p.itemId}`} className="mr-auto font-medium hover:underline">{p.name}</Link>
          <span className="text-xs text-muted-foreground">{[meta.materials.find((m) => m.itemId === p.sleeveItemId)?.name ?? `no ${T.sleeve.toLowerCase()}`, meta.materials.find((m) => m.itemId === p.capItemId)?.name ?? `no ${T.cap.toLowerCase()}`, meta.materials.find((m) => m.itemId === p.boxItemId)?.name, ...p.extras.map((x) => `${x.qty} ${meta.materials.find((m) => m.itemId === x.itemId)?.unit ?? ""} ${meta.materials.find((m) => m.itemId === x.itemId)?.name ?? ""} per ${x.per === "pack" ? T.pack : T.unit}`)].join(" · ")}{meta.prices && p.mrp ? ` · MRP ${inr(p.mrp, true)}` : ""}{p.wastePct !== null ? ` · allow ${p.wastePct}%` : ""}</span>
          <button className="text-xs text-indigo-600 hover:underline" onClick={() => setRecipe(recipe === p.id ? null : p.id)}>{recipe === p.id ? "Close" : "Other materials"}</button>
          {recipe === p.id && <Recipe meta={meta} productId={p.id} post={post} onDone={() => setRecipe(null)} />}</li>
      ))}</ul>
    </Sec>
  );
}

/** A product's extra materials: how much of each goes into one unit or one pack */
function Recipe({ meta, productId, post, onDone }: P & { productId: string; onDone: () => void }) {
  const T = termsOf(meta);
  const p = meta.products.find((x) => x.id === productId)!;
  const fixed = new Set([p.sleeveItemId, p.capItemId, p.boxItemId]);
  const [lines, setLines] = useState(p.extras.map((x) => ({ itemId: x.itemId, qty: String(x.qty), per: x.per })));
  const opts = meta.materials.filter((m) => !fixed.has(m.itemId));
  return (
    <div className="basis-full rounded-xl bg-muted/40 p-3 space-y-2">
      <p className="text-xs text-muted-foreground">Everything else this product uses, e.g. 1 preform per {T.unit}, 0.5 litre of oil per {T.unit}, 1 m of shrink film per {T.pack}. Production takes these out of stock too, and the material check counts them.</p>
      {lines.map((l, i) => (
        <div key={i} className="flex flex-wrap gap-2 items-center">
          <SelectField aria-label="Material" className={`${field} !w-56`} value={l.itemId} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, itemId: e.target.value } : x)))}><option value="">Choose material…</option>{opts.map((m) => <option key={m.itemId} value={m.itemId}>{m.name}</option>)}</SelectField>
          <input aria-label="Quantity" inputMode="decimal" className={`${field} !w-24`} value={l.qty} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, qty: e.target.value.replace(/[^\d.]/g, "") } : x)))} />
          <span className="text-xs text-muted-foreground">{meta.materials.find((m) => m.itemId === l.itemId)?.unit ?? ""}</span>
          <SelectField aria-label="Per" className={`${field} !w-32`} value={l.per} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, per: e.target.value as "unit" | "pack" } : x)))}><option value="unit">per {T.unit}</option><option value="pack">per {T.pack}</option></SelectField>
          <button aria-label="Remove" className="p-1 text-muted-foreground hover:text-red-600" onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 className="w-4 h-4" /></button>
        </div>
      ))}
      {!opts.length && <p className="text-xs text-muted-foreground">Add the material first (Materials → Other).</p>}
      <div className="flex gap-2">
        <button className={btnGhost} onClick={() => setLines([...lines, { itemId: "", qty: "1", per: "unit" }])}><Plus className="w-4 h-4" /> Material</button>
        <button className={btnPrimary} onClick={async () => { if (await post({ action: "recipe", productId, lines: lines.filter((l) => l.itemId).map((l) => ({ ...l, qty: Number(l.qty) })) }, "Recipe saved")) onDone(); }}>Save</button>
      </div>
    </div>
  );
}

/** Kind of business: the words every screen uses, and the optional quality check */
function Business({ meta, post }: P) {
  const s = meta.settings;
  const [preset, setPreset] = useState(s.preset);
  const [t, setT] = useState<Terms>(s.terms);
  const [qc, setQc] = useState(s.qc);
  const LABELS: Record<keyof Terms, string> = { unit: "One unit is a…", units: "Many units", pack: "Outer pack", packs: "Outer packs", sizeUnit: "Size in", sleeve: "Label / sleeve is called", cap: "Closure is called", capType: "Closure kinds are called", box: "Outer pack material", filled: "Production verb (filled, packed, made)" };
  return (
    <Sec id="business" title="Your business (owner)" sub="Pick what you make: every screen, report and the client portal then uses your words. The workflow is the same for any private-label or contract packing plant.">
      <div className="flex flex-wrap gap-2 items-end">
        <L label="Kind of business"><SelectField className={field} value={preset} onChange={(e) => { setPreset(e.target.value); const pr = PRESETS.find((x) => x.id === e.target.value); if (pr) setT(pr.terms); }}>{PRESETS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</SelectField></L>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {TERM_KEYS.map((k) => <L key={k} label={LABELS[k]}><input className={field} value={t[k]} maxLength={30} onChange={(e) => setT({ ...t, [k]: e.target.value })} /></L>)}
      </div>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" role="switch" className="switch mt-0.5" checked={qc} onChange={(e) => setQc(e.target.checked)} /> <span>Quality check every batch before approval <span className="block text-xs text-muted-foreground">Quality control (a Team role) passes or fails each production entry; only passed batches can be approved into stock.</span></span></label>
      <button className={btnPrimary} onClick={() => post({ action: "settings", preset, terms: t, qc }, "Saved: screens now use your words")}>Save</button>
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
        <L label={`Sizes (${s.terms.sizeUnit})`} className="col-span-2"><input className={field} value={f.sizes} onChange={(e) => setF({ ...f, sizes: e.target.value })} /></L>
        <L label={`${s.terms.capType}s`} className="col-span-2 sm:col-span-4"><input className={field} value={f.capTypes} onChange={(e) => setF({ ...f, capTypes: e.target.value })} /></L>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" role="switch" className="switch" checked={f.lots} onChange={(e) => setF({ ...f, lots: e.target.checked })} /> Track lot numbers on new materials (for batch traceability from material lots)</label>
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
