import { Suspense } from "react";
import { getBrand } from "@/lib/config";
import db from "@/lib/db";
import { getBranch } from "@/lib/branches";
import { getInvoice } from "@/lib/invoice-db";
import { publicLink } from "@/lib/invoice-send";
import { repairDb } from "@/lib/packs/repair/db";
import { repairSettings } from "@/lib/packs/repair/settings";
import { SERVICE_TYPES, flowFor, deviceName, statusOf, warrantyLabel } from "@/lib/packs/repair/shared";

export const metadata = { title: "Repair status", robots: { index: false, follow: false } };

/** The customer's repair receipt and live status, from the link we send on WhatsApp. No sign-in; the token is the key. */
export default function RepairReceiptPage({ params }: { params: Promise<{ token: string }> }) {
  return <Suspense><Inner params={params} /></Suspense>;
}

const fmtDate = (s: string | null) => (s ? new Date(s).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");
const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

async function Inner({ params }: { params: Promise<{ token: string }> }) {
  const job = repairDb.byToken((await params).token);
  if (!job) return <main className="min-h-dvh grid place-items-center p-6 text-center"><p className="text-muted-foreground">This link isn&apos;t valid any more. Please contact us.</p></main>;
  const brand = getBrand();
  const lead = db.lead.findById(job.leadId);
  const branch = getBranch(lead?.branchId);
  const inv = job.invoiceId ? getInvoice(job.invoiceId) : null;
  const st = statusOf(job.status);
  const steps = flowFor(job.serviceType).map((id) => statusOf(id));
  const at = steps.findIndex((s) => s.id === job.status);
  const terms = repairSettings().terms;
  const row = (k: string, v: React.ReactNode) => v ? <div className="flex justify-between gap-4 py-1.5 border-b last:border-0"><dt className="text-muted-foreground">{k}</dt><dd className="text-right font-medium min-w-0 break-words">{v}</dd></div> : null;

  return (
    <main className="min-h-dvh bg-muted/40 px-4 py-8">
      <div className="mx-auto max-w-lg space-y-4">
        <header className="flex items-center gap-3">
          {brand.logoUrl ? <img src={brand.logoUrl} alt="" className="h-10 w-10 rounded-lg object-contain bg-white" /> : <div className="h-10 w-10 rounded-lg grid place-items-center text-white font-bold" style={{ background: brand.color }}>{brand.name.slice(0, 1)}</div>}
          <div className="min-w-0"><p className="font-semibold truncate">{brand.name}</p><p className="text-xs text-muted-foreground">Repair receipt {job.code}</p></div>
        </header>

        <section className="rounded-2xl border bg-card p-5 space-y-4">
          <div>
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Status</p>
            <p className="text-xl font-semibold" style={{ color: st.color }}>{st.label}</p>
            <p className="text-sm text-muted-foreground">{st.hint}</p>
          </div>
          {job.status !== "cancelled" && (
            <ol className="flex gap-1" aria-label="Progress">
              {steps.map((s, i) => <li key={s.id} title={s.label} className="h-1.5 flex-1 rounded-full" style={{ background: i <= at ? st.color : "var(--muted, #e5e7eb)" }} />)}
            </ol>
          )}
        </section>

        <section className="rounded-2xl border bg-card p-5">
          <h2 className="font-semibold mb-2">Your {repairSettings().itemLabel.toLowerCase()}</h2>
          <dl className="text-sm">
            {row(repairSettings().itemLabel, deviceName(job))}
            {row("Serial number", job.serial)}
            {row("Problem", job.issue)}
            {row("Error shown", job.errorMsg)}
            {row("Accessories", job.accessories)}
            {row("Condition", [job.condition, job.liquid && "Liquid damage", job.physical && "Physical damage"].filter(Boolean).join(", "))}
            {row("Service", SERVICE_TYPES.find((x) => x.id === job.serviceType)?.label)}
            {row("Received", fmtDate(job.receivedAt))}
            {row("Expected by", fmtDate(job.promisedAt))}
            {row("Estimate", job.estimate ? rupees(job.estimate) : null)}
            {row("Diagnostic charges", job.diagCharge ? rupees(job.diagCharge) : null)}
            {row("Work done", job.work)}
            {row("Delivered", fmtDate(job.deliveredAt))}
            {row("Repair warranty", job.status === "delivered" && job.warrantyDays ? warrantyLabel(job.warrantyDays) : null)}
          </dl>
        </section>

        {inv && (
          <a href={publicLink(inv, "")} className="block rounded-2xl border bg-card p-5 hover:bg-muted/50">
            <p className="font-semibold">Invoice {inv.number}</p>
            <p className="text-sm text-muted-foreground">{rupees(inv.total / 100)} · {inv.paid >= inv.total ? "Paid" : `${rupees((inv.total - inv.paid) / 100)} to pay`} · View and pay</p>
          </a>
        )}

        {(branch?.supportPhone || branch?.name) && (
          <section className="rounded-2xl border bg-card p-5 text-sm">
            <p className="font-semibold">{branch.name} branch</p>
            {branch.supportPhone && <p className="text-muted-foreground">Questions? {branch.supportName ? `${branch.supportName}, ` : ""}<span className="select-all font-medium text-foreground">{branch.supportPhone}</span></p>}
          </section>
        )}

        <p className="text-xs text-muted-foreground px-1">{terms}</p>
      </div>
    </main>
  );
}
