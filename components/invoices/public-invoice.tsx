"use client";

import { useEffect, useState } from "react";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { Download } from "lucide-react";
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
  const open = isQuote ? d.status === "sent" : due > 0 && d.status !== "cancelled";
  return (
    <main className="min-h-screen bg-muted/30 p-4 md:p-8">
      <div className="max-w-3xl mx-auto space-y-4">
        {!isQuote && open && d.upi && (
          <div className="rounded-xl border bg-card p-4 flex flex-wrap items-center gap-3">
            <p className="text-sm mr-auto"><span className="text-muted-foreground">Balance due</span> <b className="tabular-nums">{formatINR(due)}</b>{d.dueDate ? <span className="text-muted-foreground"> · due {fmtDate(d.dueDate)}</span> : null}</p>
            <a className={btnPrimary} href={d.upi}>Pay with UPI</a>
          </div>
        )}
        <InvoiceDocument doc={d} assets={d.assets} upi={d.upi} accent={brandColor || undefined} />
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

