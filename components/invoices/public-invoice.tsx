"use client";

import { useEffect, useState } from "react";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { Check, Copy, Download } from "lucide-react";
import { UPI_APPS, upiAppLink, upiPayee } from "@/lib/upi";
import { formatINR } from "@/lib/gst";
import { InvoiceDocument, type InvoiceAssets } from "./invoice-document";
import type { InvoiceFull } from "@/lib/invoice-db";
import { fmtDate, api, btnGhost, btnPrimary } from "./shared";

type Pub = Omit<InvoiceFull, "contactId" | "companyId" | "leadId" | "createdBy"> & { upi: string | null; assets?: InvoiceAssets };

export function PublicInvoice({ token }: { token: string }) {
  const { brandColor } = usePublicConfig();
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
  // A proforma takes payment until it's turned into the tax invoice (that one is paid instead)
  const open = isQuote ? d.status === "sent" : d.type === "proforma" ? !d.convertedToId && ["sent", "accepted"].includes(d.displayStatus)
    : due > 0 && d.status !== "cancelled";
  return (
    <main className="min-h-screen bg-muted/30 p-4 md:p-8">
      <div className="max-w-3xl mx-auto space-y-4">
        {!isQuote && open && d.upi && <PayBox link={d.upi} upiId={d.seller.upi || upiPayee(d.upi)} due={due} dueDate={d.dueDate} />}
        {/* A QR image the app couldn't read: show it big so it can be scanned */}
        {!isQuote && open && !d.upi && (d.seller.upiQr || d.assets?.upiQr) && (
          <section aria-label="Pay this invoice" className="rounded-xl border bg-card p-4 flex flex-wrap items-center gap-4">
            <img src={d.seller.upiQr || d.assets?.upiQr} alt="UPI QR code to pay" className="w-40 h-40 rounded border bg-white p-1 object-contain" />
            <p className="text-sm"><span className="text-muted-foreground">Balance due</span> <b className="tabular-nums">{formatINR(due)}</b><br /><span className="text-muted-foreground">Scan with any UPI app and enter the amount.</span></p>
          </section>
        )}
        <InvoiceDocument doc={d} assets={d.assets} upi={d.upi} accent={brandColor || undefined} />
        {err && <p role="alert" className="text-sm text-red-500">{err}</p>}
        <div className="flex flex-wrap gap-2 justify-end">
          <a className={btnGhost} href={`/api/pub-invoice/${token}/pdf?download=1`} download><Download className="w-4 h-4" /> Download PDF</a>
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


/**
 * Paying by UPI. The "Pay with UPI" link only opens an app on a phone, so a computer gets the QR code to scan;
 * iPhones also get one button per app (they have no app chooser); and the UPI ID and amount can always be
 * copied to pay by hand when an app turns the link down.
 */
function PayBox({ link, upiId, due, dueDate }: { link: string; upiId: string; due: number; dueDate: string | null }) {
  // Only rendered after the invoice loads in the browser, so the user agent is there to read
  const [device] = useState<"android" | "ios" | "desktop">(() => {
    const ua = navigator.userAgent;
    // iPadOS reports itself as a Mac, but has a touch screen
    const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    return ios ? "ios" : /Android/i.test(ua) ? "android" : "desktop";
  });
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState("");
  useEffect(() => {
    if (device !== "desktop") return;
    let live = true;
    import("qrcode").then((Q) => Q.toDataURL(link, { margin: 1, width: 360, errorCorrectionLevel: "M" })).then((u) => { if (live) setQr(u); }).catch(() => {});
    return () => { live = false; };
  }, [device, link]);
  async function copy(what: string, value: string) {
    try { await navigator.clipboard.writeText(value); setCopied(what); setTimeout(() => setCopied(""), 2000); } catch { /* shown on screen to copy by hand */ }
  }
  const amount = (due / 100).toFixed(2);
  const copyBtn = (what: string, value: string, label: string) => (
    <button type="button" className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium hover:bg-muted" onClick={() => copy(what, value)}>
      {copied === what ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {copied === what ? "Copied" : label}
    </button>
  );
  return (
    <section aria-label="Pay this invoice" className="rounded-xl border bg-card p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm mr-auto"><span className="text-muted-foreground">Balance due</span> <b className="tabular-nums">{formatINR(due)}</b>{dueDate ? <span className="text-muted-foreground"> · due {fmtDate(dueDate)}</span> : null}</p>
        {device !== "desktop" && <a className={btnPrimary} href={link}>Pay with UPI</a>}
      </div>
      {device === "desktop" && qr && (
        <div className="flex flex-wrap items-center gap-4">
          <img src={qr} alt="UPI QR code to pay" className="w-36 h-36 rounded border bg-white p-1" />
          <p className="text-sm text-muted-foreground max-w-xs">Scan with Google Pay, PhonePe, Paytm or any UPI app on your phone. The amount is filled in for you.</p>
        </div>
      )}
      {device === "ios" && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Or open in</span>
          {UPI_APPS.map((a) => <a key={a.name} className={btnGhost} href={upiAppLink(link, a.scheme)}>{a.name}</a>)}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t pt-3 text-sm">
        <span className="text-muted-foreground">App didn&apos;t open or refused? Pay by hand to</span>
        <b className="break-all">{upiId}</b>{copyBtn("id", upiId, "Copy UPI ID")}
        <span className="text-muted-foreground">amount</span> <b className="tabular-nums">₹{amount}</b>{copyBtn("amt", amount, "Copy amount")}
      </div>
    </section>
  );
}
