"use client";

import { useEffect, useState } from "react";
import { upiPayee } from "@/lib/upi";
import { amountInWords, calcLine, formatINR, stateName } from "@/lib/gst";
import type { InvoiceFull } from "@/lib/invoice-db";
import { cleanUnit } from "@/lib/units";
import type { InvoiceExtras } from "@/lib/packs/hooks";

type Doc = Omit<InvoiceFull, "contactId" | "companyId" | "leadId" | "createdBy"> & Partial<Pick<InvoiceFull, "contactId" | "companyId" | "leadId" | "createdBy">> & { extras?: InvoiceExtras | null };
export type InvoiceAssets = { logo: string; signature: string; upiQr?: string };

const fmt = (s: string | null | undefined) => (s ? new Date(s + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "");
const qty = (n: number) => String(Math.round(n * 1000) / 1000);
/** "Due on receipt" / "Net 15", like the payment terms on the document. */
export function termsLabel(issue: string, due: string | null) {
  if (!due) return "";
  const n = Math.round((Date.parse(due) - Date.parse(issue)) / 864e5);
  return n <= 0 ? "Due on receipt" : `Net ${n}`;
}
/** What the document is called: a registered seller charging GST issues a Tax Invoice; otherwise a Bill of Supply (Rule 49). */
export function docTitle(d: Pick<Doc, "type" | "taxMode" | "seller">) {
  if (d.type === "quote") return "Quotation";
  if (d.type === "proforma") return "Proforma Invoice";
  // Rule 50: a receipt voucher for an advance received
  if (d.type === "receipt") return "Receipt Voucher";
  return d.seller.registered && d.seller.gstin && d.taxMode !== "none" ? "Tax Invoice" : d.seller.gstin ? "Bill of Supply" : "Invoice";
}

const RIBBON: Record<string, [string, string]> = {
  paid: ["Paid", "bg-green-600"], overdue: ["Overdue", "bg-red-600"], partial: ["Partly paid", "bg-amber-500"], sent: ["Sent", "bg-indigo-600"],
  draft: ["Draft", "bg-slate-500"], cancelled: ["Void", "bg-slate-500"], accepted: ["Accepted", "bg-green-600"], rejected: ["Declined", "bg-red-600"], expired: ["Expired", "bg-slate-500"],
};

function useQr(text: string | null | undefined) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    if (!text) { setSrc(""); return; }
    let live = true;
    import("qrcode").then((Q) => Q.toDataURL(text, { margin: 0, width: 240, errorCorrectionLevel: "M" })).then((u) => { if (live) setSrc(u); }).catch(() => {});
    return () => { live = false; };
  }, [text]);
  return src;
}

/**
 * The invoice/quote as the customer sees it, laid out like a classic GST tax invoice: seller and title,
 * bill-to / ship-to with invoice details, items with HSN/SAC and per-line tax, totals, HSN-wise tax
 * summary, payment details, signature. Every Rule 46 particular is on it.
 */
export function InvoiceDocument({ doc, assets, upi, ribbon = true, accent = "#2563eb" }: { doc: Doc; assets?: InvoiceAssets; upi?: string | null; ribbon?: boolean; accent?: string }) {
  const s = doc.seller;
  const isQuote = doc.type === "quote";
  const isProforma = doc.type === "proforma", isReceipt = doc.type === "receipt";
  const gstOn = doc.taxMode !== "none" && s.registered;
  const intra = doc.taxMode === "intra";
  const due = Math.max(0, doc.total - doc.paid);
  // Advances set off against this invoice are shown on their own line, with the receipt voucher number
  const advanced = (doc.payments ?? []).reduce((s, p) => s + (p.receiptId ? p.amount : 0), 0);
  const title = docTitle(doc);
  const lines = doc.items.map((it) => ({ it, t: calcLine(it, doc.taxMode) }));
  const hsnRows = [...lines.reduce((m, { it, t }) => {
    const k = `${it.hsn ?? ""}|${it.gstRate}`;
    const r = m.get(k) ?? { hsn: it.hsn ?? "", rate: it.gstRate, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
    r.taxable += t.taxable; r.cgst += t.cgst; r.sgst += t.sgst; r.igst += t.igst; m.set(k, r); return m;
  }, new Map<string, { hsn: string; rate: number; taxable: number; cgst: number; sgst: number; igst: number }>()).values()];
  const upiQr = useQr(!isQuote && !isReceipt && due > 0 ? upi : null);
  // An uploaded QR code (branch, else business) when no payment link could be made from it
  const qrImage = s.upiQr || assets?.upiQr || "";
  const payee = s.upi || (upi ? upiPayee(upi) : "");
  const irnQr = useQr(doc.einvoiceQr || null);
  const rib = RIBBON[doc.displayStatus];
  const meta: [string, string][] = [
    [isQuote ? "Quote date" : isProforma ? "Proforma date" : isReceipt ? "Receipt date" : "Invoice date", fmt(doc.issueDate)],
    ...(doc.dueDate && !isReceipt ? (isQuote || isProforma ? [["Valid until", fmt(doc.dueDate)]] : [["Terms", termsLabel(doc.issueDate, doc.dueDate)], ["Due date", fmt(doc.dueDate)]]) as [string, string][] : []),
    ...(doc.poNumber ? [["P.O. number", doc.poNumber]] as [string, string][] : []),
    ...(doc.placeOfSupply ? [["Place of supply", `${stateName(doc.placeOfSupply)} (${doc.placeOfSupply})`]] as [string, string][] : []),
    ...(!isQuote && !isProforma && gstOn ? [["Reverse charge", doc.reverseCharge ? "Yes" : "No"]] as [string, string][] : []),
    ...(isReceipt && doc.payments[0] ? [["Received on", fmt(doc.payments[0].paidOn)], ...(doc.payments[0].method ? [["Mode", `${doc.payments[0].method}${doc.payments[0].reference ? ` · ${doc.payments[0].reference}` : ""}`]] : [])] as [string, string][] : []),
    ...(!isQuote && !isProforma && !isReceipt && doc.status !== "draft" && doc.status !== "cancelled" ? [["Status", due > 0 ? `Outstanding ${formatINR(due)}` : "Paid"]] as [string, string][] : []),
  ];
  const ex = doc.extras;
  const sign = s.stamp || assets?.signature;
  const th = "px-2 py-2 font-semibold text-[11px] uppercase tracking-wide";
  const party = (label: string, name: string, address: string | null, extra: (string | null | false)[]) => (
    <div className="min-w-0 space-y-0.5">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</p>
      <p className="font-semibold text-slate-900">{name}</p>
      {address && <p className="text-slate-600 whitespace-pre-line">{address}</p>}
      {extra.filter(Boolean).map((x, i) => <p key={i} className="text-slate-600">{x}</p>)}
    </div>
  );

  return (
    <article className="invoice-doc relative overflow-hidden rounded-xl border bg-white text-slate-800 text-[13px] leading-relaxed shadow-sm [color-scheme:light]" aria-label={`${title} ${doc.number}`}>
      {ribbon && rib && (
        <div className="pointer-events-none absolute -left-10 top-5 -rotate-45 z-10" aria-hidden>
          <div className={`${rib[1]} text-white text-[11px] font-semibold uppercase tracking-wider w-40 text-center py-1 shadow`}>{rib[0]}</div>
        </div>
      )}
      <div className="h-1.5" style={{ background: accent }} aria-hidden />
      <div className="p-5 sm:p-8 space-y-6">
        {/* Seller and title */}
        <header className="flex flex-wrap justify-between gap-5">
          <div className="flex gap-4 min-w-0 max-w-full sm:max-w-[60%]">
            {assets?.logo && <img src={assets.logo} alt="" className="h-14 w-auto max-w-[120px] object-contain shrink-0" />}
            <div className="min-w-0 space-y-0.5">
              <p className="text-lg font-bold text-slate-900">{s.name || "Your business"}</p>
              {s.tagline && <p className="text-slate-600">{s.tagline}</p>}
              {s.address && <p className="text-slate-600 whitespace-pre-line">{s.address}</p>}
              {s.state && <p className="text-slate-600">State: {stateName(s.state)} ({s.state})</p>}
              {s.gstin && <p className="text-slate-700">GSTIN <span className="font-semibold">{s.gstin}</span>{s.pan ? ` · PAN ${s.pan}` : ""}</p>}
              {(s.phone || s.email) && <p className="text-slate-600 break-words">{[s.phone, s.email].filter(Boolean).join(" · ")}</p>}
              {s.website && <p className="text-slate-600 break-words">{s.website}</p>}
            </div>
          </div>
          <div className="text-left sm:text-right space-y-1">
            <p className="text-2xl sm:text-[28px] font-light tracking-wide uppercase" style={{ color: accent }}>{title}</p>
            <p className="font-semibold text-slate-900"># {doc.number}</p>
            {!isQuote && doc.status !== "cancelled" && <div className="pt-1"><p className="text-[11px] uppercase tracking-wider text-slate-500">{isReceipt ? "Advance received" : isProforma ? "Amount payable" : "Balance due"}</p><p className="text-lg font-bold text-slate-900 tabular-nums">{formatINR(isReceipt ? doc.total : due)}</p></div>}
          </div>
        </header>

        {/* Parties and details */}
        <div className={`grid gap-5 ${doc.shipTo ? "sm:grid-cols-[1fr_1fr_auto]" : "sm:grid-cols-[1fr_auto]"} border-y border-slate-200 py-4`}>
          {party("Bill to", doc.customerName, doc.customerAddress, [doc.customerGstin && `GSTIN ${doc.customerGstin}`, !doc.customerGstin && !!doc.placeOfSupply && gstOn && `State: ${stateName(doc.placeOfSupply)} (${doc.placeOfSupply})`, [doc.customerPhone, doc.customerEmail].filter(Boolean).join(" · ") || null])}
          {doc.shipTo && party("Ship to", doc.customerName, doc.shipTo, [])}
          <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-1 h-fit text-[12.5px]">
            {meta.map(([k, v]) => <div key={k} className="contents"><dt className="text-slate-500">{k}</dt><dd className="font-medium text-slate-900 sm:text-right">{v}</dd></div>)}
          </dl>
        </div>

        {/* What a pack adds, e.g. the devices repaired */}
        {ex && (
          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{ex.title}</p>
            <div className="overflow-x-auto -mx-1 px-1">
              <table className="w-full min-w-[560px] text-[12.5px] border border-slate-200">
                <thead className="bg-slate-50 text-slate-600"><tr className="text-left">{ex.head.map((h) => <th key={h} className="px-2 py-1.5 font-semibold">{h}</th>)}</tr></thead>
                <tbody>{ex.rows.map((r, i) => <tr key={i} className="border-t border-slate-200 align-top">{r.map((c, j) => <td key={j} className="px-2 py-1.5">{c}</td>)}</tr>)}</tbody>
              </table>
            </div>
            <dl className="grid grid-cols-[auto_1fr] sm:grid-cols-[auto_1fr_auto_1fr] gap-x-4 gap-y-1 text-[12.5px]">
              {ex.facts.map(([k, v]) => <div key={k} className="contents"><dt className="text-slate-500">{k}</dt><dd className="font-medium text-slate-900">{v}</dd></div>)}
            </dl>
          </div>
        )}

        {/* Items */}
        <div className="overflow-x-auto -mx-1 px-1">
          <table className="w-full min-w-[640px] border-collapse">
            <thead>
              <tr className="text-white text-left" style={{ background: "#334155" }}>
                <th className={`${th} w-8`}>#</th><th className={th}>Item &amp; description</th>
                {gstOn && <th className={`${th} text-center`}>HSN/SAC</th>}
                <th className={`${th} text-right`}>Qty</th><th className={`${th} text-right`}>Rate</th>
                {gstOn && (intra ? <><th className={`${th} text-right`}>CGST</th><th className={`${th} text-right`}>SGST</th></> : <th className={`${th} text-right`}>IGST</th>)}
                <th className={`${th} text-right`}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {lines.map(({ it, t }, n) => (
                <tr key={it.id} className="border-b border-slate-200 align-top">
                  <td className="px-2 py-2.5 text-slate-500">{n + 1}</td>
                  <td className="px-2 py-2.5"><span className="font-medium text-slate-900">{it.description}</span>
                    {t.discount > 0 && <span className="block text-[11.5px] text-slate-500">Discount {it.discountPct}% (−{formatINR(t.discount)})</span>}</td>
                  {gstOn && <td className="px-2 py-2.5 text-center text-slate-600">{it.hsn || "–"}</td>}
                  <td className="px-2 py-2.5 text-right whitespace-nowrap tabular-nums">{qty(it.qty)}{cleanUnit(it.unit) ? <span className="text-slate-500"> {it.unit}</span> : null}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{formatINR(it.rate)}</td>
                  {gstOn && (intra
                    ? <><td className="px-2 py-2.5 text-right tabular-nums whitespace-nowrap">{formatINR(t.cgst)}<span className="block text-[11px] text-slate-500">{it.gstRate / 2}%</span></td>
                      <td className="px-2 py-2.5 text-right tabular-nums whitespace-nowrap">{formatINR(t.sgst)}<span className="block text-[11px] text-slate-500">{it.gstRate / 2}%</span></td></>
                    : <td className="px-2 py-2.5 text-right tabular-nums whitespace-nowrap">{formatINR(t.igst)}<span className="block text-[11px] text-slate-500">{it.gstRate}%</span></td>)}
                  <td className="px-2 py-2.5 text-right tabular-nums font-medium">{formatINR(t.taxable)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Words and totals */}
        <div className="grid gap-6 sm:grid-cols-[1fr_minmax(240px,300px)]">
          <div className="space-y-4 min-w-0 order-2 sm:order-1">
            <div><p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Total in words</p><p className="font-medium italic text-slate-900">{amountInWords(doc.total)}</p></div>
            {doc.notes && <div><p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Notes</p><p className="whitespace-pre-line text-slate-700">{doc.notes}</p></div>}
          </div>
          <div className="order-1 sm:order-2 space-y-1.5 text-[13px]">
            <TRow k="Sub total" v={formatINR(doc.subtotal)} />
            {doc.discount > 0 && <TRow k="Discount" v={`−${formatINR(doc.discount)}`} />}
            {gstOn && (doc.discount > 0 || hsnRows.length > 1) && <TRow k="Taxable value" v={formatINR(doc.taxable)} />}
            {gstOn && hsnRows.length > 0 && (intra
              ? [...new Set(hsnRows.map((r) => r.rate))].map((rate) => {
                const c = hsnRows.filter((r) => r.rate === rate);
                return rate ? <div key={rate} className="space-y-1.5"><TRow k={`CGST (${rate / 2}%)`} v={formatINR(c.reduce((x, r) => x + r.cgst, 0))} /><TRow k={`SGST (${rate / 2}%)`} v={formatINR(c.reduce((x, r) => x + r.sgst, 0))} /></div> : null;
              })
              : [...new Set(hsnRows.map((r) => r.rate))].map((rate) => rate ? <TRow key={rate} k={`IGST (${rate}%)`} v={formatINR(hsnRows.filter((r) => r.rate === rate).reduce((x, r) => x + r.igst, 0))} /> : null))}
            {doc.roundOff !== 0 && <TRow k="Rounding" v={`${doc.roundOff < 0 ? "−" : "+"}${formatINR(Math.abs(doc.roundOff))}`} />}
            <div className="flex justify-between border-t border-slate-300 pt-2 text-[15px] font-bold text-slate-900"><span>Total</span><span className="tabular-nums">{formatINR(doc.total)}</span></div>
            {!isQuote && !isReceipt && doc.paid > 0 && <>
              {doc.payments.filter((p) => p.receiptId).map((p) => <TRow key={p.id} k={`Advance received (${p.reference})`} v={`(−) ${formatINR(p.amount)}`} red />)}
              {doc.paid - advanced > 0 && <TRow k="Payment made" v={`(−) ${formatINR(doc.paid - advanced)}`} red />}
              <div className="flex justify-between rounded-md px-2 py-1.5 -mx-2 font-bold text-slate-900" style={{ background: `${accent}14` }}><span>Balance due</span><span className="tabular-nums">{formatINR(due)}</span></div>
            </>}
          </div>
        </div>

        {/* HSN-wise summary */}
        {gstOn && hsnRows.some((r) => r.rate > 0) && (
          <div className="overflow-x-auto -mx-1 px-1">
            <table className="w-full min-w-[520px] text-[12px] border border-slate-200">
              <thead className="bg-slate-50 text-slate-600"><tr className="text-left">
                <th className="px-2 py-1.5 font-semibold">HSN/SAC</th><th className="px-2 py-1.5 font-semibold text-right">Taxable value</th>
                {intra ? <><th className="px-2 py-1.5 font-semibold text-right">CGST</th><th className="px-2 py-1.5 font-semibold text-right">SGST</th></> : <th className="px-2 py-1.5 font-semibold text-right">IGST</th>}
                <th className="px-2 py-1.5 font-semibold text-right">Total tax</th></tr></thead>
              <tbody>{hsnRows.map((r) => (
                <tr key={`${r.hsn}|${r.rate}`} className="border-t border-slate-200">
                  <td className="px-2 py-1.5">{r.hsn || "–"} <span className="text-slate-500">@ {r.rate}%</span></td><td className="px-2 py-1.5 text-right tabular-nums">{formatINR(r.taxable)}</td>
                  {intra ? <><td className="px-2 py-1.5 text-right tabular-nums">{formatINR(r.cgst)}</td><td className="px-2 py-1.5 text-right tabular-nums">{formatINR(r.sgst)}</td></> : <td className="px-2 py-1.5 text-right tabular-nums">{formatINR(r.igst)}</td>}
                  <td className="px-2 py-1.5 text-right tabular-nums">{formatINR(r.cgst + r.sgst + r.igst)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}

        {/* Payment, terms, signature */}
        <div className="grid gap-6 sm:grid-cols-[1fr_auto] items-end border-t border-slate-200 pt-5">
          <div className="space-y-4 min-w-0">
            {isProforma && <p className="text-[12px] text-slate-600">This is a proforma invoice, not a tax invoice. The tax invoice follows on supply, with any advance paid set off.</p>}
            {isReceipt && <p className="text-[12px] text-slate-600">Advance received against a future supply. It will be adjusted in the tax invoice for that supply.</p>}
            {!isQuote && !isReceipt && (s.accountNo || payee || qrImage) && doc.status !== "cancelled" && (
              <div className="flex gap-4 items-start">
                {(upiQr || (due > 0 && qrImage)) && <img src={upiQr || qrImage} alt="UPI QR code to pay" className="w-24 h-24 shrink-0 rounded border border-slate-200 p-1 object-contain" />}
                <div className="min-w-0 space-y-0.5 text-[12.5px]">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Payment details</p>
                  {s.accountNo && <><p className="text-slate-700">{s.accountName || s.name}</p><p className="text-slate-700">{s.bankName} · A/c {s.accountNo}</p><p className="text-slate-700">IFSC {s.ifsc}</p>{s.bankBranch && <p className="text-slate-700">Branch {s.bankBranch}</p>}</>}
                  {payee ? <p className="text-slate-700">UPI {payee}{upiQr || qrImage ? " · scan to pay" : ""}</p> : qrImage && due > 0 ? <p className="text-slate-700">Scan to pay with any UPI app</p> : null}
                </div>
              </div>
            )}
            {doc.terms && <div><p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Terms &amp; conditions</p><p className="whitespace-pre-line text-slate-600 text-[12.5px]">{doc.terms}</p></div>}
          </div>
          {!isQuote && (
            <div className="text-center sm:text-right space-y-1 min-w-[180px]">
              <p className="text-[12px] text-slate-600">For {s.name || "the business"}</p>
              {sign ? <img src={sign} alt="Signature" className="h-14 w-auto max-w-[200px] object-contain inline-block" /> : <div className="h-12" />}
              <p className="border-t border-slate-300 pt-1 text-[12px] font-medium text-slate-800">{s.signatory || "Authorised signatory"}</p>
              {s.designation && <p className="text-[11px] text-slate-500">{s.designation}</p>}
            </div>
          )}
        </div>

        {doc.irn && (
          <div className="flex gap-4 items-center rounded-lg border border-slate-200 p-3">
            {irnQr && <img src={irnQr} alt="E-invoice QR code" className="w-24 h-24 shrink-0" />}
            <div className="min-w-0 text-[11.5px] text-slate-600 space-y-0.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">E-invoice</p>
              <p className="break-all"><span className="text-slate-500">IRN</span> {doc.irn}</p>
              {(doc.ackNo || doc.ackDate) && <p>Ack no. {doc.ackNo} {doc.ackDate ? `· ${doc.ackDate}` : ""}</p>}
            </div>
          </div>
        )}
        {(ex?.note || s.footer || (s.reviewUrl && !isQuote)) && (
          <div className="border-t border-slate-200 pt-4 text-center text-[12px] text-slate-600 space-y-1">
            {ex?.note && <p>{ex.note}</p>}
            {s.reviewUrl && !isQuote && <p>Happy with our service? <a href={s.reviewUrl} target="_blank" rel="noreferrer" className="font-medium underline" style={{ color: accent }}>Rate us on Google</a></p>}
            {s.footer && <p className="text-slate-500 whitespace-pre-line">{s.footer}</p>}
          </div>
        )}
        <p className="text-center text-[11px] text-slate-400">{doc.irn ? "This is a digitally signed e-invoice." : "This is a computer-generated document."}</p>
      </div>
    </article>
  );
}

const TRow = ({ k, v, red }: { k: string; v: string; red?: boolean }) => <div className="flex justify-between gap-4"><span className="text-slate-600">{k}</span><span className={`tabular-nums ${red ? "text-red-600" : "text-slate-900"}`}>{v}</span></div>;
