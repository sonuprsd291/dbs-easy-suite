"use client";

import { AiHsnButton } from "@/components/ui/ai-box";
import { useShortcutActions } from "@/components/shortcuts/shortcuts";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Package, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { GST_RATES, formatINR, parseRupees } from "@/lib/gst";
import { usePhoneAction } from "@/components/mobile/phone-action";
import { api, btnGhost, btnPrimary, field, useConfirm, useInvoiceRole, Toast } from "./shared";
import { UNITS } from "@/lib/units";
import { SelectField } from "@/components/ui/select-field";

export type SavedItem = { id: string; name: string; description: string | null; hsn: string | null; unit: string | null; rate: number; gstRate: number; uses: number };
type Form = { id?: string; name: string; hsn: string; unit: string; rate: string; gstRate: string; description: string };
const blank: Form = { name: "", hsn: "", unit: "", rate: "", gstRate: "18", description: "" };

export function ItemsPage() {
  const role = useInvoiceRole();
  const canEdit = role === "accountant";
  const { confirm, dialog } = useConfirm();
  const [rows, setRows] = useState<SavedItem[] | null>(null);
  const [q, setQ] = useState("");
  const [form, setForm] = useState<Form | null>(null);
  usePhoneAction(canEdit ? { label: "New item", icon: Plus, onClick: () => { setForm({ ...blank }); document.querySelector(".page")?.scrollTo({ top: 0, behavior: "smooth" }); } } : null);
  const sp = useSearchParams();
  useEffect(() => { if (sp.get("new") === "1") setForm({ ...blank }); }, [sp]);
  useShortcutActions({ new: () => setForm({ ...blank }) });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const clearMsg = useCallback(() => setMsg(null), []);

  const load = useCallback(async () => {
    const r = await api<{ items: SavedItem[] }>("/api/invoices/items");
    setRows(r.ok ? r.data.items : []);
  }, []);
  useEffect(() => { load(); }, [load]);

  const shown = (rows ?? []).filter((r) => { const t = q.trim().toLowerCase(); return !t || r.name.toLowerCase().includes(t) || (r.hsn ?? "").includes(t); });

  async function save() {
    if (!form) return;
    setBusy(true);
    const body = { name: form.name, hsn: form.hsn, unit: form.unit, description: form.description, rate: parseRupees(form.rate || "0") ?? -1, gstRate: Number(form.gstRate) };
    const r = await api<SavedItem>(form.id ? `/api/invoices/items/${form.id}` : "/api/invoices/items", { method: form.id ? "PATCH" : "POST", body: JSON.stringify(body) });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't save" }); return; }
    setMsg({ ok: true, text: form.id ? "Item updated" : "Item saved" });
    setForm(null); load();
  }
  async function remove(it: SavedItem) {
    if (!(await confirm({ title: `Remove “${it.name}”?`, body: "It disappears from the picker. Invoices that already use it don't change.", action: "Remove", danger: true }))) return;
    const r = await api(`/api/invoices/items/${it.id}`, { method: "DELETE" });
    setMsg(r.ok ? { ok: true, text: "Item removed" } : { ok: false, text: "Couldn't remove it" });
    load();
  }

  return (
    <div className="page flex-1 overflow-y-auto">
      {dialog}
      <div className="max-w-4xl mx-auto w-full p-4 md:p-8 space-y-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="mr-auto">
            <h1 className="text-2xl font-bold max-md:font-heading max-md:text-[28px] max-md:font-extrabold max-md:tracking-tight">Items</h1>
            <p className="text-sm text-muted-foreground">Products and services you bill often. Pick them while writing a quote or invoice.</p>
          </div>
          {canEdit && <button className={`${btnPrimary} max-md:hidden`} onClick={() => setForm({ ...blank })}><Plus className="w-4 h-4" /> New item</button>}
        </div>

        {form && (
          <section className="rounded-xl border bg-card p-4 md:p-5 space-y-3">
            <div className="flex items-center"><h2 className="font-semibold mr-auto">{form.id ? "Edit item" : "New item"}</h2>
              <button type="button" aria-label="Close" className="p-1.5 rounded-lg hover:bg-muted" onClick={() => setForm(null)}><X className="w-4 h-4" /></button></div>
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
              <L label="Name" wide={4}><input className={field} autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={200} placeholder="Website redesign" /></L>
              <L label="HSN / SAC" wide={2}><input className={field} value={form.hsn} onChange={(e) => setForm({ ...form, hsn: e.target.value })} maxLength={20} placeholder="Optional" /></L>
              <L label="Price (₹)" wide={2}><input className={field + " text-right"} inputMode="decimal" value={form.rate} onChange={(e) => setForm({ ...form, rate: e.target.value })} placeholder="0" /></L>
              <L label="Unit" wide={2}><input className={field} value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} maxLength={20} placeholder="nos, hrs, months" list="item-units" /><datalist id="item-units">{UNITS.map((u) => <option key={u} value={u} />)}</datalist></L>
              <L label="GST" wide={2}><SelectField className={field} value={form.gstRate} onChange={(e) => setForm({ ...form, gstRate: e.target.value })}>{GST_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}</SelectField></L>
            </div>
            <AiHsnButton name={form.name} onPick={(x) => setForm((cur) => cur && ({ ...cur, hsn: x.hsn, ...(x.gstRate != null && GST_RATES.map(String).includes(String(x.gstRate)) && { gstRate: String(x.gstRate) }), ...(x.unit && !cur.unit && { unit: x.unit }) }))} />
            <div className="flex gap-2"><button className={btnPrimary} disabled={busy || !form.name.trim()} onClick={save}>{form.id ? "Save changes" : "Save item"}</button><button className={btnGhost} onClick={() => setForm(null)}>Cancel</button></div>
          </section>
        )}

        <label className="relative block">
          <span className="sr-only">Search items</span>
          <Search className="w-4 h-4 absolute left-2.5 top-2.5 text-muted-foreground pointer-events-none" />
          <input aria-label="Search by name or HSN" className={field + " pl-8"} placeholder="Search by name or HSN" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>

        {rows === null ? <div className="skeleton h-32 rounded-xl" /> : shown.length === 0 ? (
          <div className="rounded-xl border border-dashed p-10 text-center space-y-2">
            <Package className="w-8 h-8 mx-auto text-muted-foreground" />
            <p className="font-medium">{q ? "No items match" : "No saved items yet"}</p>
            {!q && <p className="text-sm text-muted-foreground">{canEdit ? "Add the things you sell, or save a line straight from an invoice with the bookmark button." : "An accountant or admin can add them."}</p>}
          </div>
        ) : (
          <ul className="rounded-xl border bg-card divide-y">
            {shown.map((it) => (
              <li key={it.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium truncate">{it.name}</p>
                  <p className="text-xs text-muted-foreground">{[it.hsn && `HSN/SAC ${it.hsn}`, `GST ${it.gstRate}%`, it.uses ? `used ${it.uses}×` : null].filter(Boolean).join(" · ")}</p>
                </div>
                <p className="tabular-nums text-sm font-medium text-right shrink-0">{formatINR(it.rate)}{it.unit && <span className="block text-xs font-normal text-muted-foreground">per {it.unit}</span>}</p>
                {canEdit && (
                  <div className="flex shrink-0">
                    <button type="button" aria-label={`Edit ${it.name}`} className="p-2 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                      onClick={() => setForm({ id: it.id, name: it.name, hsn: it.hsn ?? "", unit: it.unit ?? "", rate: String(it.rate / 100), gstRate: String(it.gstRate), description: it.description ?? "" })}><Pencil className="w-4 h-4" /></button>
                    <button type="button" aria-label={`Remove ${it.name}`} className="p-2 rounded-lg text-muted-foreground hover:bg-muted hover:text-red-500" onClick={() => remove(it)}><Trash2 className="w-4 h-4" /></button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <Toast msg={msg} onClose={clearMsg} />
    </div>
  );
}

const L = ({ label, children, wide }: { label: string; children: React.ReactNode; wide: number }) => (
  <label className={`block space-y-1 ${wide === 4 ? "col-span-2 sm:col-span-4" : "col-span-1 sm:col-span-2"}`}><span className="text-xs font-medium text-muted-foreground">{label}</span>{children}</label>
);
