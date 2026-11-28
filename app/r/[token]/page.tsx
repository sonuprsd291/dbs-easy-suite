import { Suspense } from "react";
import { connection } from "next/server";
import { getBrand } from "@/lib/config";
import db from "@/lib/db";
import { getBranch } from "@/lib/branches";
import { getInvoice } from "@/lib/invoice-db";
import { publicLink } from "@/lib/invoice-send";
import { repairDb } from "@/lib/packs/repair/db";
import { repairSettings } from "@/lib/packs/repair/settings";
import { SERVICE_TYPES, flowFor, deviceName, isOpen, statusOf, warrantyLabel } from "@/lib/packs/repair/shared";

export const metadata = { title: "Repair status", robots: { index: false, follow: false } };

/** The customer's repair receipt and live status, from the link we send on WhatsApp. No sign-in; the token is the key. */
export default function RepairReceiptPage({ params }: { params: Promise<{ token: string }> }) {
  return <Suspense><Inner params={params} /></Suspense>;
}

const fmtDate = (s: string | null) => (s ? new Date(s).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");
const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

async function Inner({ params }: { params: Promise<{ token: string }> }) {
  const token = (await params).token;
  await connection(); // live status: always read at request time
  // A job's own link, or the customer's link (all their items: still with us first, then the last 60 days)
  const one = repairDb.byToken(token);
  const leadId = one?.leadId ?? repairDb.leadByToken(token);
  const since = Date.now() - 60 * 864e5;
  const L = repairSettings().statuses;
  const jobs = one ? [one] : leadId ? repairDb.list({ leadId }).filter((j) => isOpen(j.status, L) || Date.parse(j.deliveredAt ?? j.updatedAt) > since)
    .sort((x, y) => Number(isOpen(y.status, L)) - Number(isOpen(x.status, L))) : [];
  if (!jobs.length) return <main className="min-h-dvh grid place-items-center p-6 text-center"><p className="text-muted-foreground">This link isn&apos;t valid any more. Please contact us.</p></main>;
  const brand = getBrand();
  const cfg = repairSettings();
  const lead = db.lead.findById(jobs[0].leadId);
  const branch = getBranch(lead?.branchId);
  const invs = [...new Set(jobs.map((j) => j.invoiceId).filter((x): x is string => !!x))].map((id) => getInvoice(id)).filter((x): x is NonNullable<typeof x> => !!x);
  const terms = branch?.details.terms || cfg.terms;
  const item = cfg.itemLabel.toLowerCase();
  const row = (k: string, v: React.ReactNode) => v ? <div className="flex justify-between gap-4 py-1.5 border-b last:border-0"><dt className="text-muted-foreground">{k}</dt><dd className="text-right font-medium min-w-0 break-words">{v}</dd></div> : null;

  return (
    <main className="min-h-dvh bg-muted/40 px-4 py-8">
      <div className="mx-auto max-w-lg space-y-4">
        <header className="flex items-center gap-3">
          {brand.logoUrl ? <img src={brand.logoUrl} alt="" className="h-10 w-10 rounded-lg object-contain bg-white" /> : <div className="h-10 w-10 rounded-lg grid place-items-center text-white font-bold" style={{ background: brand.color }}>{brand.name.slice(0, 1)}</div>}
          <div className="min-w-0"><p className="font-semibold truncate">{branch?.details.displayName || brand.name}</p>
            <p className="text-xs text-muted-foreground">{jobs.length > 1 ? `Your ${jobs.length} ${item}s` : `Repair receipt ${jobs[0].code}`}</p></div>
        </header>

        {jobs.map((job) => {
          const st = statusOf(job.status, L);
          const steps = flowFor(job.serviceType, L, job.status).map((id) => statusOf(id, L));
          const at = steps.findIndex((x) => x.id === job.status);
          return (
            <section key={job.id} className="rounded-2xl border bg-card overflow-hidden">
              <div className="p-5 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0"><p className="font-semibold">{deviceName(job)}</p><p className="text-xs text-muted-foreground font-mono">{job.code}</p></div>
                  <span className="text-sm font-semibold shrink-0" style={{ color: st.color }}>{st.label}</span>
                </div>
                {job.status !== "cancelled" && (
                  <ol className="flex gap-1" aria-label="Progress">
                    {steps.map((x, i) => <li key={x.id} title={x.label} className="h-1.5 flex-1 rounded-full" style={{ background: i <= at ? st.color : "var(--muted, #e5e7eb)" }} />)}
                  </ol>
                )}
                <p className="text-sm text-muted-foreground">{st.hint}</p>
              </div>
              <details className="border-t px-5 py-3 text-sm" open={jobs.length === 1}>
                <summary className="cursor-pointer text-muted-foreground">Details</summary>
                <dl className="pt-2">
                  {row(cfg.itemLabel, `${job.deviceType}: ${deviceName(job)}`)}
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
              </details>
            </section>
          );
        })}

        {invs.map((inv) => (
          <a key={inv.id} href={publicLink(inv, "")} className="block rounded-2xl border bg-card p-5 hover:bg-muted/50">
            <p className="font-semibold">Invoice {inv.number}</p>
            <p className="text-sm text-muted-foreground">{rupees(inv.total / 100)} · {inv.paid >= inv.total ? "Paid" : `${rupees((inv.total - inv.paid) / 100)} to pay`} · View and pay</p>
          </a>
        ))}

        {(branch?.supportPhone || branch?.name) && (
          <section className="rounded-2xl border bg-card p-5 text-sm">
            <p className="font-semibold">{branch.name} branch</p>
            {branch.details.address && <p className="text-muted-foreground">{branch.details.address}</p>}
            {branch.supportPhone && <p className="text-muted-foreground">Questions? {branch.supportName ? `${branch.supportName}, ` : ""}<span className="select-all font-medium text-foreground">{branch.supportPhone}</span></p>}
          </section>
        )}

        <p className="text-xs text-muted-foreground px-1 whitespace-pre-wrap">{terms}</p>
      </div>
    </main>
  );
}
