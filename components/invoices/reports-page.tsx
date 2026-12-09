"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Download, FileSpreadsheet, Info } from "lucide-react";
import { formatINR, stateName } from "@/lib/gst";
import type { GstReport } from "@/lib/invoice-reports";
import { api, btnGhost, field, fmtDate, StatusBadge, useInvoiceRole } from "./shared";

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const monthRange = (y: number, m: number) => [iso(new Date(y, m, 1)), iso(new Date(y, m + 1, 0))];
/** GST quarters: Apr–Jun, Jul–Sep, Oct–Dec, Jan–Mar. */
const quarterRange = (y: number, m: number) => { const s = Math.floor(m / 3) * 3; return [iso(new Date(y, s, 1)), iso(new Date(y, s + 3, 0))]; };

function presets() {
  const n = new Date(), y = n.getFullYear(), m = n.getMonth();
  const fy = m >= 3 ? y : y - 1;
  return {
    this_month: { label: "This month", range: monthRange(y, m) },
    last_month: { label: "Last month", range: monthRange(y, m - 1) },
    this_quarter: { label: "This quarter", range: quarterRange(y, m) },
    last_quarter: { label: "Last quarter", range: quarterRange(y, m - 3) },
    this_fy: { label: `FY ${fy}-${String((fy + 1) % 100).padStart(2, "0")}`, range: [iso(new Date(fy, 3, 1)), iso(new Date(fy + 1, 2, 31))] },
  } as Record<string, { label: string; range: string[] }>;
}

const money = (p: number) => formatINR(p);
const pos = (c: string) => (c ? `${stateName(c) || c} (${c})` : "—");

export function ReportsPage() {
  const role = useInvoiceRole();
  // Dates depend on today, so they're worked out in the browser after the page loads
  const [P, setP] = useState<ReturnType<typeof presets>>({});
  const [preset, setPreset] = useState("last_month");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  useEffect(() => { const p = presets(); setP(p); setFrom(p.last_month.range[0]); setTo(p.last_month.range[1]); }, []);
  const [tab, setTab] = useState<"summary" | "register">("summary");
  const [r, setR] = useState<GstReport | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!from || !to || from > to) return;
    setR(null); setErr("");
    api<GstReport>(`/api/invoices/reports?from=${from}&to=${to}`).then((x) => (x.ok ? setR(x.data) : setErr(x.data.error ?? "Couldn't load the report")));
  }, [from, to]);

  const choose = (k: string) => { setPreset(k); if (P[k]) { setFrom(P[k].range[0]); setTo(P[k].range[1]); } };
  const dl = (section: string) => `/api/invoices/reports?from=${from}&to=${to}&format=csv&section=${section}`;

  if (role === "sales" || role === "branch") return <div className="p-8 text-sm text-muted-foreground">Reports are for accountants and admins.</div>;

  return (
    <div className="page flex-1 overflow-y-auto">
      <div className="max-w-6xl mx-auto w-full p-4 md:p-8 space-y-5">
        <div>
          <h1 className="text-2xl font-bold">GST reports</h1>
          <p className="text-sm text-muted-foreground">Sales and GST from your issued invoices, laid out the way GSTR-1 asks for it. Download any part for your CA.</p>
        </div>

        <div className="rounded-xl border bg-card p-3 flex flex-wrap items-end gap-2">
          <div role="tablist" aria-label="Period" className="flex flex-wrap gap-1 mr-auto">
            {Object.entries(P).map(([k, v]) => (
              <button key={k} role="tab" aria-selected={preset === k} onClick={() => choose(k)}
                className={`px-3 py-1.5 rounded-lg text-sm ${preset === k ? "bg-foreground text-background font-medium" : "text-muted-foreground hover:bg-muted"}`}>{v.label}</button>
            ))}
          </div>
          <label className="space-y-0.5"><span className="block text-xs text-muted-foreground">From</span><input type="date" className={field + " !w-auto"} value={from} onChange={(e) => { setFrom(e.target.value); setPreset("custom"); }} /></label>
          <label className="space-y-0.5"><span className="block text-xs text-muted-foreground">To</span><input type="date" className={field + " !w-auto"} value={to} min={from} onChange={(e) => { setTo(e.target.value); setPreset("custom"); }} /></label>
        </div>

        {err && <p role="alert" className="text-sm text-red-500">{err}</p>}
        {!r ? <div className="skeleton h-48 rounded-xl" /> : (
          <>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              <Tile label="Invoices" value={String(r.totals.count)} sub={r.totals.cancelled ? `${r.totals.cancelled} cancelled (not counted)` : undefined} />
              <Tile label="Taxable value" value={money(r.totals.taxable)} />
              <Tile label="CGST + SGST" value={money(r.totals.cgst + r.totals.sgst)} />
              <Tile label="IGST" value={money(r.totals.igst)} />
              <Tile label="Total billed" value={money(r.totals.total)} />
            </div>

            {!r.registered && <Note>Your invoices in this period were issued without GST (not registered), so there is no GST to report.</Note>}

            <div role="tablist" className="inline-flex rounded-lg border p-0.5">
              {([["summary", "GSTR-1 summary"], ["register", "Sales register"]] as const).map(([k, l]) => (
                <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`px-3 py-1 rounded-md text-sm ${tab === k ? "bg-foreground text-background font-medium" : "text-muted-foreground"}`}>{l}</button>
              ))}
            </div>

            {r.totals.count + r.totals.cancelled === 0 && !r.advances.receipts.length && !r.advances.docs ? (
              <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">No issued invoices dated {fmtDate(from)} to {fmtDate(to)}.</div>
            ) : tab === "register" ? (
              <Section title="Sales register" hint="Every issued invoice in the period. Cancelled ones are listed but not counted." href={dl("register")}>
                <Table head={["Invoice", "Date", "Customer", "GSTIN", "Taxable", "Tax", "Total", "Status"]} right={[4, 5, 6]}
                  rows={r.register.map((x) => [
                    <Link key="n" href={`/invoicing/invoices/${x.id}`} className="text-indigo-600 hover:underline whitespace-nowrap">{x.number}</Link>,
                    fmtDate(x.date), x.customer, x.gstin ?? "—", money(x.taxable), money(x.igst + x.cgst + x.sgst), money(x.total), <StatusBadge key="s" status={x.status} />,
                  ])} />
              </Section>
            ) : (
              <div className="space-y-5">
                <Section title={`B2B: sales to registered businesses (${r.b2b.length})`} hint="Invoices where the customer gave a GSTIN. Table 4A of GSTR-1." href={dl("b2b")}>
                  <Table head={["Invoice", "Customer", "GSTIN", "Place of supply", "Taxable", "IGST", "CGST + SGST", "Invoice value"]} right={[4, 5, 6, 7]}
                    rows={r.b2b.map((x) => [x.number, x.customer, x.gstin, pos(x.pos), money(x.taxable), money(x.igst), money(x.cgst + x.sgst), money(x.total)])} />
                </Section>
                <Section title={`B2C Large (${r.b2cl.length})`} hint="Out-of-state sales to unregistered customers over ₹1,00,000 per invoice. Table 5." href={dl("b2cl")}>
                  <Table head={["Invoice", "Date", "Place of supply", "Taxable", "IGST", "Invoice value"]} right={[3, 4, 5]}
                    rows={r.b2cl.map((x) => [x.number, fmtDate(x.date), pos(x.pos), money(x.taxable), money(x.igst), money(x.total)])} />
                </Section>
                <Section title="B2C Small" hint="All other sales to unregistered customers, by state and rate. Table 7." href={dl("b2cs")}>
                  <Table head={["Place of supply", "Supply", "Rate", "Taxable", "IGST", "CGST", "SGST"]} right={[2, 3, 4, 5, 6]}
                    rows={r.b2cs.map((x) => [pos(x.pos), x.supply, `${x.rate}%`, money(x.taxable), money(x.igst), money(x.cgst), money(x.sgst)])} />
                </Section>
                {r.nil.taxable > 0 && <Note>Nil-rated or 0% items: {money(r.nil.taxable)} across {r.nil.count} invoice{r.nil.count > 1 ? "s" : ""}. These go in Table 8; tell your CA if any are exempt or non-GST.</Note>}
                <Section title="HSN / SAC summary" hint="By code and rate, split B2B and B2C. Table 12. Lines with no HSN show as “(no HSN)”: add codes to your items." href={dl("hsn")}>
                  <Table head={["B2B/B2C", "HSN/SAC", "Rate", "Qty", "Taxable", "IGST", "CGST", "SGST"]} right={[3, 4, 5, 6, 7]}
                    rows={r.hsn.map((x) => [x.kind, x.hsn, `${x.rate}%`, `${x.qty}${x.unit ? ` ${x.unit}` : ""}`, money(x.taxable), money(x.igst), money(x.cgst), money(x.sgst)])} />
                </Section>
                {(r.advances.receipts.length > 0 || r.advances.docs) && (
                  <Section title="Advances received and adjusted" hint="Table 11A: advances received in the period and not invoiced in it (GST is due on them now). Table 11B: earlier advances set off by this period's invoices. The same figures go in GSTR-3B." href={dl("advances")}>
                    <div className="grid grid-cols-2 gap-3 text-sm">
                      <div className="rounded-lg bg-muted/40 p-3"><p className="text-xs text-muted-foreground">11A · tax on advances received</p><p className="font-semibold tabular-nums">{money(r.advances.totals.received.igst + r.advances.totals.received.cgst + r.advances.totals.received.sgst)}</p><p className="text-xs text-muted-foreground">on {money(r.advances.totals.received.taxable)}</p></div>
                      <div className="rounded-lg bg-muted/40 p-3"><p className="text-xs text-muted-foreground">11B · tax on advances adjusted</p><p className="font-semibold tabular-nums">{money(r.advances.totals.adjusted.igst + r.advances.totals.adjusted.cgst + r.advances.totals.adjusted.sgst)}</p><p className="text-xs text-muted-foreground">on {money(r.advances.totals.adjusted.taxable)}</p></div>
                    </div>
                    <Table head={["Table", "Place of supply", "Rate", "Advance (excl. GST)", "IGST", "CGST", "SGST"]} right={[3, 4, 5, 6]}
                      rows={[...r.advances.received.map((x) => ["11A", x] as const), ...r.advances.adjusted.map((x) => ["11B", x] as const)].map(([t, x]) => [t, pos(x.pos), `${x.rate}%`, money(x.taxable), money(x.igst), money(x.cgst), money(x.sgst)])} />
                    {r.advances.receipts.length > 0 && <Table head={["Receipt", "Date", "Customer", "Amount", "Received (11A)", "Adjusted (11B)", "Status"]} right={[3, 4, 5]}
                      rows={r.advances.receipts.map((x) => [
                        <Link key="n" href={`/invoicing/invoices/${x.id}`} className="text-indigo-600 hover:underline whitespace-nowrap">{x.number}</Link>,
                        fmtDate(x.date), x.customer, money(x.total), x.received ? money(x.received) : "–", x.adjusted ? money(x.adjusted) : "–", <StatusBadge key="s" status={x.status} />,
                      ])} />}
                  </Section>
                )}
                {(r.docs || r.advances.docs) && (
                  <Section title="Documents issued" hint="Invoice and receipt voucher numbers used in the period. Table 13." href={dl("docs")}>
                    <Table head={["Document", "From", "To", "Issued", "Cancelled", "Net"]} right={[3, 4, 5]} rows={[
                      ...(r.docs ? [["Invoices", r.docs.from, r.docs.to, String(r.docs.issued), String(r.docs.cancelled), String(r.docs.issued - r.docs.cancelled)]] : []),
                      ...(r.advances.docs ? [["Receipt vouchers", r.advances.docs.from, r.advances.docs.to, String(r.advances.docs.issued), String(r.advances.docs.cancelled), String(r.advances.docs.issued - r.advances.docs.cancelled)]] : []),
                    ]} />
                  </Section>
                )}
                <Note>A working summary from your invoices and advance receipts. Credit notes and exports aren&apos;t included. Your CA should check it before filing on the GST portal.</Note>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border bg-card p-3 sm:p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-lg sm:text-xl font-semibold tabular-nums mt-1">{value}</p>
      {sub && <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>}
    </div>
  );
}

function Section({ title, hint, href, children }: { title: string; hint: string; href: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-4 md:p-5 space-y-3">
      <div className="flex flex-wrap items-start gap-3">
        <div className="mr-auto min-w-0"><h2 className="font-semibold">{title}</h2><p className="text-xs text-muted-foreground">{hint}</p></div>
        <a className={btnGhost} href={href} download><FileSpreadsheet className="w-4 h-4" /> <span>Excel (CSV)</span><Download className="w-3.5 h-3.5" /></a>
      </div>
      {children}
    </section>
  );
}

function Table({ head, rows, right = [] }: { head: string[]; rows: React.ReactNode[][]; right?: number[] }) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">Nothing in this period.</p>;
  return (
    <div className="overflow-x-auto -mx-4 md:mx-0 px-4 md:px-0">
      <table className="w-full text-sm min-w-[560px]">
        <thead><tr className="text-left text-xs text-muted-foreground border-b">{head.map((h, i) => <th key={h} className={`py-2 pr-3 font-medium whitespace-nowrap ${right.includes(i) ? "text-right" : ""}`}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((row, ri) => <tr key={ri} className="border-b last:border-0">{row.map((c, i) => <td key={i} className={`py-2 pr-3 ${right.includes(i) ? "text-right tabular-nums whitespace-nowrap" : ""}`}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

const Note = ({ children }: { children: React.ReactNode }) => (
  <p className="flex gap-2 rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground"><Info className="w-4 h-4 shrink-0" />{children}</p>
);
