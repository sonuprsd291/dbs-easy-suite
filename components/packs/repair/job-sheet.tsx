"use client";

import { useEffect, useState } from "react";
import { Printer } from "lucide-react";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { POWER, SERVICE_TYPES, WARRANTY, deviceName, partLabel, partsTotal, warrantyLabel } from "@/lib/packs/repair/shared";
import { api, rupees, type JobView, useRepairConfig } from "./common";

/** Printable job sheet: what the customer signs when handing the device over (and on collection). */
export function JobSheet({ id }: { id: string }) {
  const { itemLabel } = useRepairConfig();
  const { brandName, logoUrl } = usePublicConfig();
  const [job, setJob] = useState<JobView | null>(null);
  const [terms, setTerms] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => {
    void api<{ job: JobView }>(`/api/repair/jobs/${id}`).then((r) => (r.ok ? setJob(r.data.job) : setErr(r.error)));
    void api<{ terms: string }>("/api/repair/settings").then((r) => r.ok && setTerms(r.data.terms));
  }, [id]);
  if (err) return <p className="p-8 text-red-600">{err}</p>;
  if (!job) return <p className="p-8 text-muted-foreground">Loading…</p>;
  const row = (k: string, v: React.ReactNode) => (v ? <tr><th className="text-left font-medium text-gray-500 pr-4 py-1 align-top w-40">{k}</th><td className="py-1">{v}</td></tr> : null);
  const lines = job.parts.filter((p) => p.name);
  return (
    <div className="min-h-screen bg-white text-gray-900">
      <div className="print:hidden sticky top-0 bg-gray-100 border-b px-4 py-2 flex items-center gap-3">
        <span className="text-sm text-gray-600 mr-auto">Job sheet {job.code}</span>
        <button onClick={() => window.print()} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-indigo-600 text-white text-sm font-medium"><Printer className="w-4 h-4" /> Print</button>
      </div>
      <div className="max-w-[760px] mx-auto p-8 print:p-0 text-[13px] leading-relaxed">
        <header className="flex items-start gap-4 border-b pb-4">
          {logoUrl && <img src={logoUrl} alt="" className="h-12 w-auto" />}
          <div className="mr-auto"><p className="text-lg font-bold">{brandName}</p><p className="text-gray-500">Repair job sheet</p></div>
          <div className="text-right"><p className="font-mono text-lg font-bold">{job.code}</p><p className="text-gray-500">{new Date(job.receivedAt).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })}</p></div>
        </header>
        <div className="grid grid-cols-2 gap-6 py-4 border-b">
          <section><h2 className="font-semibold mb-1">Customer</h2><table><tbody>
            {row("Name", job.customer?.name)}{row("Company", job.customer?.company)}{row("Phone", job.customer?.phone)}{row("Email", job.customer?.email)}
          </tbody></table></section>
          <section><h2 className="font-semibold mb-1">{itemLabel}</h2><table><tbody>
            {row(itemLabel, `${job.deviceType}: ${deviceName(job)}`)}{row("Serial", job.serial)}{row("Warranty", WARRANTY.find((w) => w.id === job.warranty)?.label)}{row("Received with", job.accessories)}{row("Condition", [job.condition, job.liquid && "Liquid damage", job.physical && "Physical damage"].filter(Boolean).join(", "))}{row("Power", POWER.find((p) => p.id === job.power && p.id)?.label)}{row("Service", job.serviceType !== "store" ? `${SERVICE_TYPES.find((x) => x.id === job.serviceType)?.label}${job.slotDate ? `, ${job.slotDate}${job.slot ? ` ${job.slot}` : ""}` : ""}` : null)}
          </tbody></table></section>
        </div>
        <section className="py-4 border-b"><h2 className="font-semibold mb-1">Problem reported</h2><p className="whitespace-pre-wrap">{job.issue}</p>
          {job.diagnosis && <><h2 className="font-semibold mt-3 mb-1">Diagnosis</h2><p className="whitespace-pre-wrap">{job.diagnosis}</p></>}
          {job.work && <><h2 className="font-semibold mt-3 mb-1">Work done</h2><p className="whitespace-pre-wrap">{job.work}</p></>}</section>
        {(job.diagCharge > 0 || job.onsiteAgreed) && <p className="py-2 border-b">{job.diagCharge > 0 && <><b>Diagnostic charges:</b> {rupees(job.diagCharge)}. </>}{job.onsiteAgreed && "Customer agreed to onsite checking charges."}</p>}
        {lines.length > 0 ? (
          <table className="w-full my-4"><thead><tr className="border-b text-left text-gray-500"><th className="py-1 font-medium">Item</th><th className="py-1 font-medium text-right">Qty</th><th className="py-1 font-medium text-right">Rate</th><th className="py-1 font-medium text-right">Amount</th></tr></thead>
            <tbody>{lines.map((p) => <tr key={p.id} className="border-b"><td className="py-1">{partLabel(p)}</td><td className="py-1 text-right">{p.qty}</td><td className="py-1 text-right">{rupees(p.rate)}</td><td className="py-1 text-right">{rupees(p.qty * p.rate)}</td></tr>)}
              <tr><td colSpan={3} className="py-2 text-right font-semibold">Total</td><td className="py-2 text-right font-semibold">{rupees(partsTotal(lines))}</td></tr></tbody></table>
        ) : job.estimate ? <p className="py-4 border-b"><b>Estimate:</b> {rupees(job.estimate)} (final amount after diagnosis)</p> : null}
        {job.status === "delivered" && job.warrantyDays > 0 && <p className="py-2"><b>Repair warranty:</b> {warrantyLabel(job.warrantyDays)} from delivery</p>}
        {job.promisedAt && <p className="py-2"><b>Expected ready by:</b> {new Date(job.promisedAt).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}</p>}
        {terms && <section className="py-3 text-[11px] text-gray-600 whitespace-pre-wrap"><b>Terms: </b>{terms}</section>}
        <div className="grid grid-cols-2 gap-10 pt-12">
          <div className="border-t pt-1 text-gray-500">Customer signature (handed over)</div>
          <div className="border-t pt-1 text-gray-500">Customer signature (collected)</div>
        </div>
      </div>
    </div>
  );
}
