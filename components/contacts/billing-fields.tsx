"use client";

import { GstinField } from "@/components/ui/gst-fetch";
import { useState } from "react";
import { FileText } from "lucide-react";
import { BILLING_KEYS, panFromGstin, type Billing } from "@/lib/billing";
import { GST_STATES, stateFromGstin } from "@/lib/gst";
import { SelectField } from "@/components/ui/select-field";

export type BillingForm = Record<(typeof BILLING_KEYS)[number], string>;
export const emptyBilling = (): BillingForm => Object.fromEntries(BILLING_KEYS.map((k) => [k, ""])) as BillingForm;
export const billingForm = (x: Billing | null | undefined): BillingForm =>
  Object.fromEntries(BILLING_KEYS.map((k) => [k, (x?.[k] as string | null | undefined) ?? (k === "billingCountry" ? "" : "")])) as BillingForm;

const inp = "w-full rounded-lg border bg-background px-3 py-2 text-sm";

/**
 * Billing details for a person or a business: the same fields either way, so both can be invoiced.
 * A GSTIN fills in the state and PAN.
 */
export function BillingFields({ value, onChange, kind }: { value: BillingForm; onChange: (v: BillingForm) => void; kind: "person" | "business" }) {
  const filled = BILLING_KEYS.some((k) => value[k]);
  const [sameShip, setSameShip] = useState(!value.shippingAddress);
  const set = (p: Partial<BillingForm>) => onChange({ ...value, ...p });
  const L = (label: string, el: React.ReactNode, wide = false, hint?: string) => (
    <label className={`block ${wide ? "col-span-2" : ""}`}>
      <span className="text-xs text-muted-foreground block mb-1">{label}</span>{el}
      {hint && <span className="text-[11px] text-muted-foreground mt-0.5 block">{hint}</span>}
    </label>
  );
  return (
    <details className="rounded-xl border px-3 py-2.5 group" open={filled}>
      <summary className="text-sm font-medium cursor-pointer flex items-center gap-2 list-none">
        <FileText className="w-4 h-4 text-indigo-600" /> Billing details <span className="text-xs font-normal text-muted-foreground">used on invoices and quotes</span>
      </summary>
      <div className="grid grid-cols-2 gap-3 pt-3">
        {L(kind === "business" ? "Registered (legal) name" : "Name on invoices", <input className={inp} value={value.billingName} maxLength={200} placeholder={kind === "business" ? "e.g. Sharma Traders Pvt Ltd" : "Leave empty to use their name"} onChange={(e) => set({ billingName: e.target.value })} />, true)}
        {L("GSTIN", <GstinField inputClassName={inp} value={value.gstin} filled={!!value.billingName.trim() && !!value.billingAddress.trim()} placeholder={kind === "business" ? "15 characters" : "If registered"}
          onChange={(g) => {
            const st = stateFromGstin(g), pan = panFromGstin(g);
            set({ gstin: g, ...(st && !value.billingState ? { billingState: st } : {}), ...(pan && !value.pan ? { pan } : {}) });
          }}
          onFetched={(d) => set({ billingName: d.legalName || value.billingName, pan: d.pan, billingAddress: d.address || value.billingAddress, billingCity: d.city || value.billingCity,
            billingState: d.state || value.billingState, billingPincode: d.pincode || value.billingPincode, billingCountry: value.billingCountry || "India" })} />)}
        {L("PAN", <input className={inp + " uppercase"} value={value.pan} maxLength={10} placeholder="ABCDE1234F" onChange={(e) => set({ pan: e.target.value.toUpperCase().replace(/\s/g, "") })} />)}
        {L("Address", <textarea rows={2} className={inp + " resize-y"} value={value.billingAddress} maxLength={500} placeholder="Building, street, area" onChange={(e) => set({ billingAddress: e.target.value })} />, true)}
        {L("City", <input className={inp} value={value.billingCity} maxLength={80} onChange={(e) => set({ billingCity: e.target.value })} />)}
        {L("PIN code", <input className={inp} value={value.billingPincode} maxLength={10} inputMode="numeric" onChange={(e) => set({ billingPincode: e.target.value })} />)}
        {L("State", (
          <SelectField className={inp} value={value.billingState} onChange={(e) => set({ billingState: e.target.value })}>
            <option value="">Choose state</option>
            {GST_STATES.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
          </SelectField>
        ), false, "Sets the place of supply (CGST+SGST or IGST)")}
        {L("Country", <input className={inp} value={value.billingCountry} maxLength={60} placeholder="India" onChange={(e) => set({ billingCountry: e.target.value })} />)}
        <label className="col-span-2 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={sameShip} onChange={(e) => { setSameShip(e.target.checked); if (e.target.checked) set({ shippingAddress: "" }); }} /> Shipping address is the same
        </label>
        {!sameShip && L("Shipping address", <textarea rows={2} className={inp + " resize-y"} value={value.shippingAddress} maxLength={500} onChange={(e) => set({ shippingAddress: e.target.value })} />, true)}
      </div>
    </details>
  );
}
