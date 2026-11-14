"use client";

import { useEffect, useState } from "react";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { Download } from "lucide-react";
import { formatINR, amountInWords, stateName } from "@/lib/gst";
import type { InvoiceFull } from "@/lib/invoice-db";
import { StatusBadge, fmtDate, api, btnGhost, btnPrimary } from "./shared";

type Pub = Omit<InvoiceFull, "contactId" | "companyId" | "leadId" | "createdBy"> & { upi: string | null };

export function PublicInvoice({ token }: { token: string }) {
  const { brandName } = usePublicConfig();
  const [d, setD] = useState<Pub | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Pub>(`/api/pub-invoice/${token}`).then((r) => (r.ok ? setD(r.data) : setErr("This link isn't valid any more.")));
  }, [token]);

  async function respond(accept: boolean) {
    setBusy(true);
    const r = await api<Pub>(`/api/pub-invoice/${token}`, { method: "POST", body: JSON.stringify({ accept }) });
    setBusy(false);
    if (r.ok) setD(r.data); else setErr(r.data.error ?? "Could not save your answer");
  }

  if (err && !d) return <main className="min-h-screen grid place-items-center p-6"><p className="text-muted-foreground">{err}</p></main>;
  if (!d) return <main className="min-h-screen p-6"><div className="skeleton h-96 max-w-3xl mx-auto rounded-xl" /></main>;

  const isQuote = d.type === "quote";
  const due = Math.max(0, d.total - d.paid);
  const s = d.seller;
  const open = isQuote ? d.status === "sent" : due > 0 && d.status !== "cancelled";
  return (
    <main className="min-h-screen bg-muted/30 p-4 md:p-8">
      <div className="max-w-3xl mx-auto space-y-4">
        <div className="rounded-xl border bg-card p-5 md:p-8 space-y-6">
          <header className="flex flex-wrap justify-between gap-4">
            <div className="min-w-0">
              <h1 className="text-xl font-bold">{s.name || brandName}</h1>
              {s.address && <p className="text-sm text-muted-foreground whitespace-pre-line">{s.address}</p>}
              {s.gstin && <p className="text-sm text-muted-foreground">GSTIN {s.gstin}</p>}
            </div>
            <div className="text-right">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">{isQuote ? "Quotation" : d.taxMode === "none" ? "Invoice" : "Tax invoice"}</p>
              <p className="font-semibold">{d.number}</p>
              <StatusBadge status={d.displayStatus} />
              <p className="text-sm text-muted-foreground mt-1">Date {fmtDate(d.issueDate)}{d.dueDate ? ` · ${isQuote ? "Valid until" : "Due"} ${fmtDate(d.dueDate)}` : ""}</p>
            </div>
          </header>

          <section>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Billed to</p>
            <p className="font-medium">{d.customerName}</p>
            {d.customerAddress && <p className="text-sm text-muted-foreground whitespace-pre-line">{d.customerAddress}</p>}
            {d.customerGstin && <p className="text-sm text-muted-foreground">GSTIN {d.customerGstin}</p>}
            {d.placeOfSupply && <p className="text-sm text-muted-foreground">Place of supply: {stateName(d.placeOfSupply)}</p>}
          </section>

          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[520px]">
              <thead><tr className="text-left text-xs text-muted-foreground border-b"><th className="py-2 pr-2">Item</th><th className="pr-2">Qty</th><th className="pr-2 text-right">Rate</th>{d.taxMode !== "none" && <th className="pr-2 text-right">GST</th>}<th className="text-right">Amount</th></tr></thead>
              <tbody>
                {d.items.map((i) => {
                  const amt = Math.round(i.qty * i.rate); const disc = Math.round(amt * i.discountPct / 100);
                  return (
                    <tr key={i.id} className="border-b align-top">
                      <td className="py-2 pr-2">{i.description}{i.hsn && <span className="block text-xs text-muted-foreground">HSN/SAC {i.hsn}</span>}</td>
                      <td className="pr-2 whitespace-nowrap">{i.qty}{i.unit ? ` ${i.unit}` : ""}</td>
                      <td className="pr-2 text-right tabular-nums">{formatINR(i.rate)}</td>
                      {d.taxMode !== "none" && <td className="pr-2 text-right">{i.gstRate}%</td>}
                      <td className="text-right tabular-nums">{formatINR(amt - disc)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <section className="ml-auto max-w-xs space-y-1 text-sm">
            <Row k="Subtotal" v={formatINR(d.subtotal)} />
            {d.discount > 0 && <Row k="Discount" v={"−" + formatINR(d.discount)} />}
            {d.cgst > 0 && <Row k="CGST" v={formatINR(d.cgst)} />}
            {d.sgst > 0 && <Row k="SGST" v={formatINR(d.sgst)} />}
            {d.igst > 0 && <Row k="IGST" v={formatINR(d.igst)} />}
            {d.roundOff !== 0 && <Row k="Round off" v={(d.roundOff < 0 ? "−" : "") + formatINR(Math.abs(d.roundOff))} />}
            <div className="flex justify-between font-semibold text-base border-t pt-2"><span>Total</span><span className="tabular-nums">{formatINR(d.total)}</span></div>
            {!isQuote && d.paid > 0 && <><Row k="Paid" v={"−" + formatINR(d.paid)} /><div className="flex justify-between font-semibold"><span>Balance due</span><span className="tabular-nums">{formatINR(due)}</span></div></>}
            <p className="text-xs text-muted-foreground pt-1">{amountInWords(d.total)}</p>
          </section>

          {!isQuote && open && (s.upi || s.accountNo) && (
            <section className="rounded-lg border p-4 text-sm space-y-1">
              <p className="font-medium">How to pay</p>
              {s.upi && <p>UPI: <b>{s.upi}</b></p>}
              {d.upi && <a className={btnPrimary + " mt-1"} href={d.upi}>Pay {formatINR(due)} with UPI</a>}
              {s.accountNo && <p className="text-muted-foreground">Bank: {s.bankName} · A/c {s.accountNo} · IFSC {s.ifsc}{s.accountName ? ` · ${s.accountName}` : ""}</p>}
            </section>
          )}

          {(d.notes || d.terms) && (
            <section className="text-sm text-muted-foreground space-y-2">
              {d.notes && <p className="whitespace-pre-line">{d.notes}</p>}
              {d.terms && <><p className="font-medium text-foreground">Terms</p><p className="whitespace-pre-line">{d.terms}</p></>}
            </section>
          )}
        </div>

        {err && <p role="alert" className="text-sm text-red-500">{err}</p>}
        <div className="flex flex-wrap gap-2 justify-end">
          <a className={btnGhost} href={`/api/pub-invoice/${token}/pdf`}><Download className="w-4 h-4" /> Download PDF</a>
          {isQuote && d.status === "sent" && <>
            <button className={btnGhost} disabled={busy} onClick={() => respond(false)}>Decline</button>
            <button className={btnPrimary} disabled={busy} onClick={() => respond(true)}>Accept quote</button>
          </>}
        </div>
        {isQuote && d.status === "accepted" && <p className="text-sm text-green-600 text-right">You accepted this quote. Thank you!</p>}
      </div>
    </main>
  );
}

const Row = ({ k, v }: { k: string; v: string }) => <div className="flex justify-between text-muted-foreground"><span>{k}</span><span className="tabular-nums text-foreground">{v}</span></div>;
