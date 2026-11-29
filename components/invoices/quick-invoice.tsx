"use client";

import { useEffect, useState } from "react";
import { Loader2, Plus, X } from "lucide-react";
import { InvoicePreview, type PreviewInvoice } from "./invoice-preview";
import { SelectField } from "@/components/ui/select-field";

/** A line in rupees (the invoice API works in paise) */
export type QuickLine = { description: string; qty: number; rate: number; gstRate?: number };
export type QuickLead = { id: string; name: string; company?: string | null; phone?: string | null; email?: string | null; branchId?: string | null; contactId?: string | null };

const inp = "w-full h-9 rounded-lg border border-input bg-background px-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500";
const GST = [0, 5, 12, 18, 28];

/** Save a draft invoice / quote for a lead, link it where it came from, and return what the preview needs. */
export async function createDraft(type: "invoice" | "quote", lead: QuickLead, lines: QuickLine[], extra: { notes?: string; linkUrl?: string } = {}): Promise<{ ok: true; invoice: PreviewInvoice } | { ok: false; error: string }> {
  const items = lines.filter((l) => l.description.trim()).map((l) => ({ description: l.description.trim().slice(0, 500), qty: Number(l.qty) || 1, rate: Math.round((Number(l.rate) || 0) * 100), gstRate: l.gstRate ?? 0, discountPct: 0 }));
  if (!items.length) return { ok: false, error: "Add at least one line" };
  const r = await fetch("/api/invoices", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
    type, leadId: lead.id, branchId: lead.branchId ?? null, contactId: lead.contactId ?? null,
    customerName: lead.company || lead.name || "Customer", customerPhone: lead.phone ?? null, customerEmail: lead.email ?? null,
    items, ...(extra.notes ? { notes: extra.notes } : {}),
  }) }).catch(() => null);
  const d = await r?.json().catch(() => ({}));
  if (!r?.ok) return { ok: false, error: d?.error ?? "Couldn't make the draft" };
  if (extra.linkUrl) await fetch(extra.linkUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ invoiceId: d.id }) }).catch(() => {});
  return { ok: true, invoice: { id: d.id, number: d.number, status: d.status, token: d.publicToken, type } };
}

/**
 * The lead page's Quote / Invoice buttons: when there's something to bill already (an industry pack, e.g. unbilled
 * repairs) the draft is made straight away; otherwise a small form for the lines first. Then the preview popup.
 * Nothing leaves the lead page.
 */
export function QuickInvoice({ type, lead, onClose, onChanged, prefill }: {
  type: "invoice" | "quote"; lead: QuickLead; onClose: () => void; onChanged?: () => void;
  prefill?: () => Promise<{ lines: QuickLine[]; notes?: string; linkUrl?: string } | null>;
}) {
  const [lines, setLines] = useState<QuickLine[]>([{ description: "", qty: 1, rate: 0, gstRate: 0 }]);
  const [stage, setStage] = useState<"loading" | "form" | "saving">("loading");
  const [err, setErr] = useState("");
  const [preview, setPreview] = useState<PreviewInvoice | null>(null);

  useEffect(() => {
    let on = true;
    void (async () => {
      const pre = prefill ? await prefill().catch(() => null) : null;
      if (!on) return;
      if (pre?.lines.length) {
        // Something to bill already: make the draft now and show it
        const r = await createDraft(type, lead, pre.lines, { notes: pre.notes, linkUrl: type === "invoice" ? pre.linkUrl : undefined }); // a quote never marks repairs as billed
        if (!on) return;
        if (r.ok) { setPreview(r.invoice); onChanged?.(); return; }
        setErr(r.error); setLines(pre.lines);
      }
      setStage("form");
    })();
    return () => { on = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function save() {
    setStage("saving"); setErr("");
    const r = await createDraft(type, lead, lines);
    if (r.ok) { setPreview(r.invoice); onChanged?.(); } else { setErr(r.error); setStage("form"); }
  }
  const set = (i: number, p: Partial<QuickLine>) => setLines((l) => l.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const total = lines.reduce((t, l) => t + (Number(l.qty) || 0) * (Number(l.rate) || 0) * (1 + (l.gstRate ?? 0) / 100), 0);
  const label = type === "quote" ? "quote" : "invoice";

  if (preview) return <InvoicePreview invoice={preview} onClose={onClose} onChanged={() => onChanged?.()} />;
  return (
    <div className="fixed inset-0 z-50 bg-black/50 grid place-items-center p-3" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="qi-title" onClick={(e) => e.stopPropagation()} className="pop-in w-full max-w-2xl rounded-2xl bg-card shadow-xl p-5 space-y-4">
        <div className="flex items-center"><h2 id="qi-title" className="font-semibold mr-auto">New {label} for {lead.company || lead.name}</h2>
          <button className="p-1.5 rounded hover:bg-muted" onClick={onClose} aria-label="Close"><X className="w-4 h-4" /></button></div>
        {stage === "loading" ? <div className="flex items-center gap-2 text-sm text-muted-foreground py-8 justify-center"><Loader2 className="w-4 h-4 animate-spin" /> Making the draft…</div> : (<>
          <div className="space-y-2">
            <div className="hidden sm:grid grid-cols-[minmax(0,1fr)_4rem_6rem_5rem_2rem] gap-2 text-xs text-muted-foreground"><span>Item</span><span>Qty</span><span>Rate (₹)</span><span>GST</span><span /></div>
            {lines.map((l, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,1fr)_4rem_6rem_5rem_2rem] gap-2">
                <input aria-label="Item" autoFocus={i === 0} value={l.description} onChange={(e) => set(i, { description: e.target.value })} placeholder="What you're billing for" className={inp} />
                <input aria-label="Qty" inputMode="decimal" value={l.qty || ""} onChange={(e) => set(i, { qty: Number(e.target.value.replace(/[^\d.]/g, "")) })} className={`${inp} tabular-nums`} />
                <input aria-label="Rate" inputMode="decimal" value={l.rate || ""} onChange={(e) => set(i, { rate: Number(e.target.value.replace(/[^\d.]/g, "")) })} placeholder="0" className={`${inp} tabular-nums`} />
                <SelectField aria-label="GST" value={l.gstRate ?? 0} onChange={(e) => set(i, { gstRate: Number(e.target.value) })} className={inp}>{GST.map((g) => <option key={g} value={g}>{g}%</option>)}</SelectField>
                <button aria-label="Remove line" disabled={lines.length === 1} onClick={() => setLines((x) => x.filter((_, j) => j !== i))} className="p-1.5 rounded text-muted-foreground hover:text-red-500 hover:bg-muted disabled:opacity-30"><X className="w-4 h-4" /></button>
              </div>
            ))}
            <button onClick={() => setLines((x) => [...x, { description: "", qty: 1, rate: 0, gstRate: x.at(-1)?.gstRate ?? 0 }])} className="inline-flex items-center gap-1 text-sm text-indigo-600 hover:underline"><Plus className="w-4 h-4" /> Add line</button>
          </div>
          {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
          <div className="flex flex-wrap items-center gap-3 border-t pt-4">
            <p className="text-sm mr-auto">Total <b className="tabular-nums">₹{total.toLocaleString("en-IN", { maximumFractionDigits: 2 })}</b> <span className="text-muted-foreground">incl. GST</span></p>
            <button onClick={onClose} className="h-9 px-3 rounded-lg border text-sm font-medium hover:bg-muted">Cancel</button>
            <button onClick={() => void save()} disabled={stage === "saving"} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-60">{stage === "saving" && <Loader2 className="w-4 h-4 animate-spin" />} Create draft and preview</button>
          </div>
        </>)}
      </div>
    </div>
  );
}
