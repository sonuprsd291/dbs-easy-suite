"use client";

import { GstinField, gstAddressText } from "@/components/ui/gst-fetch";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { GST_STATES, stateFromGstin } from "@/lib/gst";
import { api, btnPrimary, field } from "./shared";

type Form = Record<string, string | boolean | number>;
const L = ({ label, hint, children, wide }: { label: string; hint?: string; children: React.ReactNode; wide?: boolean }) => (
  <label className={`block space-y-1 ${wide ? "sm:col-span-2" : ""}`}>
    <span className="text-xs font-medium text-muted-foreground">{label}</span>{children}
    {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
  </label>
);

export function InvoiceSettings() {
  const [f, setF] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    (async () => {
      const r = await api<{ seller: Form; defaults: Form }>("/api/invoices/settings");
      if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Could not load" }); return; }
      setF({ ...r.data.seller, ...r.data.defaults });
    })();
  }, []);

  if (!f) return msg ? <p role="alert" className="text-sm text-red-500">{msg.text}</p> : <div className="skeleton h-64 rounded-xl" />;
  const s = (k: string) => String(f[k] ?? "");
  const set = (k: string, v: string | boolean) => setF((x) => ({ ...(x as Form), [k]: v }));

  async function save() {
    setBusy(true); setMsg(null);
    const r = await api<{ seller: Form; defaults: Form }>("/api/invoices/settings", { method: "PUT", body: JSON.stringify(f) });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Could not save" }); return; }
    setF({ ...r.data.seller, ...r.data.defaults }); setMsg({ ok: true, text: "Saved" });
  }

  return (
    <div className="space-y-6">
      <section className="rounded-xl border bg-card p-6 space-y-4">
        <div><h2 className="text-base font-semibold">Business details</h2><p className="text-sm text-muted-foreground">Printed on every quote and invoice. Each document keeps a copy, so changing these later doesn&apos;t alter old ones.</p></div>
        <div className="grid sm:grid-cols-2 gap-3">
          <L label="Business name *"><input className={field} value={s("name")} onChange={(e) => set("name", e.target.value)} /></L>
          <L label="GSTIN" hint="Leave blank if you're not GST registered; documents then show no tax.">
            <GstinField inputClassName={field} value={s("gstin")} placeholder="27AAPFU0939F1ZV"
              onChange={(v) => { set("gstin", v); const st = stateFromGstin(v); if (st) set("state", st); }}
              onFetched={(d) => setF((x) => ({ ...(x as Form), name: String(x?.name ?? "").trim() ? x!.name : d.tradeName || d.legalName, address: gstAddressText(d) || String(x?.address ?? ""), state: d.state || String(x?.state ?? ""), pan: d.pan }))} />
          </L>
          <L label="Address" wide><textarea className={field + " resize-y"} rows={2} value={s("address")} onChange={(e) => set("address", e.target.value)} /></L>
          <L label="State (for CGST/SGST vs IGST)"><select className={field} value={s("state")} onChange={(e) => set("state", e.target.value)}>
            <option value="">Select state</option>{GST_STATES.map((x) => <option key={x.code} value={x.code}>{x.name} ({x.code})</option>)}</select></L>
          <L label="PAN"><input className={field} value={s("pan")} onChange={(e) => set("pan", e.target.value.toUpperCase())} maxLength={10} /></L>
          <L label="Phone"><input className={field} value={s("phone")} onChange={(e) => set("phone", e.target.value)} /></L>
          <L label="Email"><input className={field} type="email" value={s("email")} onChange={(e) => set("email", e.target.value)} /></L>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={f.registered !== false} onChange={(e) => set("registered", e.target.checked)} /> Charge GST (I&apos;m GST registered)</label>
        </div>
      </section>

      <section className="rounded-xl border bg-card p-6 space-y-4">
        <div><h2 className="text-base font-semibold">Payment details</h2><p className="text-sm text-muted-foreground">Shown on the invoice. A UPI ID adds a scan-to-pay QR code.</p></div>
        <div className="grid sm:grid-cols-2 gap-3">
          <L label="UPI ID"><input className={field} value={s("upi")} placeholder="name@bank" onChange={(e) => set("upi", e.target.value.trim())} /></L>
          <L label="Bank name"><input className={field} value={s("bankName")} onChange={(e) => set("bankName", e.target.value)} /></L>
          <L label="Account holder"><input className={field} value={s("accountName")} onChange={(e) => set("accountName", e.target.value)} /></L>
          <L label="Account number"><input className={field} value={s("accountNo")} onChange={(e) => set("accountNo", e.target.value)} /></L>
          <L label="IFSC"><input className={field} value={s("ifsc")} onChange={(e) => set("ifsc", e.target.value.toUpperCase())} maxLength={11} /></L>
        </div>
      </section>

      <section className="rounded-xl border bg-card p-6 space-y-4">
        <div><h2 className="text-base font-semibold">Numbering &amp; defaults</h2><p className="text-sm text-muted-foreground">Numbers look like INV/2026-27/0001 and restart every April.</p></div>
        <div className="grid sm:grid-cols-4 gap-3">
          <L label="Invoice prefix"><input className={field} value={s("prefixInvoice")} onChange={(e) => set("prefixInvoice", e.target.value)} maxLength={12} /></L>
          <L label="Quote prefix"><input className={field} value={s("prefixQuote")} onChange={(e) => set("prefixQuote", e.target.value)} maxLength={12} /></L>
          <L label="Due in (days)"><input className={field} inputMode="numeric" value={s("dueDays")} onChange={(e) => set("dueDays", e.target.value)} /></L>
          <L label="Quote valid (days)"><input className={field} inputMode="numeric" value={s("quoteDays")} onChange={(e) => set("quoteDays", e.target.value)} /></L>
          <L label="Default terms" wide><textarea className={field + " resize-y"} rows={3} value={s("terms")} onChange={(e) => set("terms", e.target.value)} /></L>
          <L label="Default note" wide><textarea className={field + " resize-y"} rows={2} value={s("notes")} onChange={(e) => set("notes", e.target.value)} /></L>
        </div>
      </section>

      <div className="flex items-center gap-3">
        <button className={btnPrimary} disabled={busy} onClick={save}>{busy && <Loader2 className="w-4 h-4 animate-spin" />} Save</button>
        {msg && <span role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-green-600" : "text-red-500"}`}>{msg.text}</span>}
      </div>
    </div>
  );
}
