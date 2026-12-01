"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { AccountSelect, btnGhost, CsvButton, Loading, Page, PageHead, Toast, api, btnPrimary, card, csvMoney, defaultMoneyAccount, downloadCsv, field, fmtDate, fyOf, inr, paiseIn, presets, today, useAcMeta, type AccLite, type Msg } from "./shared";

/** Tax is paid from a bank or cash account (not a card). */
const bankOrCash = (a: AccLite) => a.sub === "bank" || a.sub === "cash";
import { SelectField } from "@/components/ui/select-field";

type Heads = { igst: number; cgst: number; sgst: number };
type Gst = {
  month: string; from: string; to: string; invoices: number; taxableOut: number; output: Heads; bills: number; taxableIn: number; input: Heads; blockedItc: number;
  owed: Heads; credit: Heads; setoff: { used: { from: string; to: string; amount: number }[]; cash: Heads; cashTotal: number; carryForward: Heads }; recorded: boolean;
};
type Tds = {
  from: string; to: string; payable: number; receivable: number;
  deducted: { id: string; date: string; amount: number; tds: number; billId: string; number: string; vendorName: string; tdsSection: string | null; pan: string | null; quarter: string }[];
  sections: { section: string; quarter: string; count: number; paid: number; tds: number }[];
  deposits: { id: string; date: string; narration: string | null; amount: number }[];
  byCustomer: { invoiceId: string; number: string; customerName: string; date: string; amount: number; tds: number; quarter: string }[];
};
const H = ["igst", "cgst", "sgst"] as const;
const monthName = (m: string) => new Date(m + "-01T00:00:00").toLocaleDateString("en-IN", { month: "long", year: "numeric" });

export function TaxPage({ only = "gst" }: { only?: "gst" | "tds" }) {
  const sp = useSearchParams();
  const { meta } = useAcMeta();
  const [tab] = useState<"gst" | "tds">(sp.get("tab") === "tds" ? "tds" : only);
  const [month, setMonth] = useState(today().slice(0, 7));
  const [fy, setFy] = useState(() => fyOf(today()));
  const [d, setD] = useState<{ gst: Gst; tds: Tds; key: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const key = `${month}|${fy[0]}`;
  // Figures for another month never show under this one: a response only counts for the month it was asked for
  const load = () => api<{ gst: Gst; tds: Tds }>(`/api/accounts/tax?month=${month}&from=${fy[0]}&to=${fy[1]}`).then((r) => {
    if (r.ok) { setD({ ...r.data, key }); setErr(null); } else setErr(r.data.error ?? "Couldn't load");
  }).catch(() => setErr("Couldn't reach the server"));
  useEffect(() => { load(); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const cur = d?.key === key ? d : null;
  const canWrite = meta?.role === "accountant";
  const months = Array.from({ length: 18 }, (_, i) => { const t = new Date(); const x = new Date(t.getFullYear(), t.getMonth() - i, 1); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}`; });

  return (
    <Page wide>
      <PageHead title={tab === "gst" ? "GST filing" : "TDS"} sub={tab === "gst" ? "GSTR-3B summary worked out from your invoices, bills and expenses, with the set-off and payment entry." : "TDS held back from vendors (to deposit and report) and TDS customers held back from you."}>
        {tab === "gst" && <Link href="/invoicing/reports" className={btnGhost}>GSTR-1 data</Link>}
      </PageHead>
      {tab === "gst" ? (
        <>
          <SelectField aria-label="Month" className="rounded-lg border bg-background px-2.5 py-2 text-sm" value={month} onChange={(e) => setMonth(e.target.value)}>{months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}</SelectField>
          {!cur ? <Loading error={err} retry={load} h="h-96" /> : <GstView key={cur.gst.month} g={cur.gst} canWrite={!!canWrite} onPaid={() => { load(); setMsg({ ok: true, text: "GST payment recorded" }); }} setMsg={setMsg} />}
        </>
      ) : (
        <>
          <SelectField aria-label="Financial year" className="rounded-lg border bg-background px-2.5 py-2 text-sm" value={fy[0]} onChange={(e) => setFy(fyOf(e.target.value))}>
            {presets().filter((p) => p.id === "fy" || p.id === "lastfy").map((p) => <option key={p.id} value={p.from}>{p.label}</option>)}</SelectField>
          {!cur ? <Loading error={err} retry={load} h="h-96" /> : <TdsView t={cur.tds} canWrite={!!canWrite} onPaid={() => { load(); setMsg({ ok: true, text: "TDS deposit recorded" }); }} setMsg={setMsg} />}
        </>
      )}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

function GstView({ g, canWrite, onPaid, setMsg }: { g: Gst; canWrite: boolean; onPaid: () => void; setMsg: (m: Msg) => void }) {
  const { meta } = useAcMeta();
  const [acc, setAcc] = useState(() => { const id = defaultMoneyAccount(meta); return meta?.accounts.find((a) => a.id === id && bankOrCash(a)) ? id : meta?.accounts.find((a) => a.sysKey === "bank")?.id ?? ""; });
  const [date, setDate] = useState(today());
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const tot = (h: Heads) => h.igst + h.cgst + h.sgst;
  async function pay(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const r = await api("/api/accounts/tax", { method: "POST", body: JSON.stringify({ kind: "gst", month: g.month, accountId: acc, date, reference: ref }) });
      if (r.ok) onPaid(); else setMsg({ ok: false, text: r.data.error ?? "Couldn't record it" });
    } catch { setMsg({ ok: false, text: "Couldn't reach the server" }); } finally { setBusy(false); }
  }
  const csv = () => downloadCsv(`gstr3b-${g.month}.csv`, [["GSTR-3B summary", g.month], [], ["", "Taxable value", "IGST", "CGST", "SGST"],
    ["3.1(a) Outward taxable supplies", csvMoney(g.taxableOut), csvMoney(g.output.igst), csvMoney(g.output.cgst), csvMoney(g.output.sgst)],
    ["4(A) ITC available (inward supplies)", csvMoney(g.taxableIn), csvMoney(g.input.igst), csvMoney(g.input.cgst), csvMoney(g.input.sgst)], [],
    ["Tax to pay in cash", "", csvMoney(g.setoff.cash.igst), csvMoney(g.setoff.cash.cgst), csvMoney(g.setoff.cash.sgst)],
    ["Credit carried forward", "", csvMoney(g.setoff.carryForward.igst), csvMoney(g.setoff.carryForward.cgst), csvMoney(g.setoff.carryForward.sgst)]]);
  const th = "px-3 py-2 font-medium text-right";
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className={`${card} p-4`}><p className="text-xs text-muted-foreground">GST on sales</p><p className="text-xl font-bold tabular-nums">{inr(tot(g.output))}</p><p className="text-xs text-muted-foreground">{g.invoices} invoice{g.invoices === 1 ? "" : "s"}</p></div>
        <div className={`${card} p-4`}><p className="text-xs text-muted-foreground">Input credit</p><p className="text-xl font-bold tabular-nums">{inr(tot(g.input))}</p><p className="text-xs text-muted-foreground">{g.bills} bill{g.bills === 1 ? "" : "s"} & expenses</p></div>
        <div className={`${card} p-4`}><p className="text-xs text-muted-foreground">To pay in cash</p><p className="text-xl font-bold tabular-nums text-indigo-600 dark:text-indigo-400">{inr(g.setoff.cashTotal)}</p><p className="text-xs text-muted-foreground">After using credit</p></div>
        <div className={`${card} p-4`}><p className="text-xs text-muted-foreground">Credit left over</p><p className="text-xl font-bold tabular-nums">{inr(tot(g.setoff.carryForward))}</p><p className="text-xs text-muted-foreground">Carries to next month</p></div>
      </div>
      <section className={`${card} overflow-x-auto`}>
        <div className="flex items-center px-4 pt-4"><h2 className="font-semibold mr-auto">{monthName(g.month)}</h2><CsvButton onClick={csv} /></div>
        <table className="w-full text-sm min-w-[600px]">
          <thead className="text-xs text-muted-foreground"><tr><th className="px-4 py-2 font-medium text-left">Table</th><th className={th}>Taxable value</th><th className={th}>IGST</th><th className={th}>CGST</th><th className={`${th} pr-4`}>SGST</th></tr></thead>
          <tbody className="divide-y">
            <tr><td className="px-4 py-2">3.1(a) Outward taxable supplies</td><td className="px-3 py-2 text-right tabular-nums">{inr(g.taxableOut)}</td>{H.map((h) => <td key={h} className="px-3 py-2 text-right tabular-nums last:pr-4">{inr(g.output[h])}</td>)}</tr>
            <tr><td className="px-4 py-2">4(A)(5) Input tax credit, all other ITC</td><td className="px-3 py-2 text-right tabular-nums">{inr(g.taxableIn)}</td>{H.map((h) => <td key={h} className="px-3 py-2 text-right tabular-nums last:pr-4">{inr(g.input[h])}</td>)}</tr>
            <tr className="bg-muted/30"><td className="px-4 py-2">Tax still to set off (incl. earlier months)</td><td />{H.map((h) => <td key={h} className="px-3 py-2 text-right tabular-nums last:pr-4">{inr(g.owed[h])}</td>)}</tr>
            <tr className="bg-muted/30"><td className="px-4 py-2">Credit available</td><td />{H.map((h) => <td key={h} className="px-3 py-2 text-right tabular-nums last:pr-4">{inr(g.credit[h])}</td>)}</tr>
            <tr className="font-semibold"><td className="px-4 py-2">Pay in cash</td><td />{H.map((h) => <td key={h} className="px-3 py-2 text-right tabular-nums last:pr-4">{inr(g.setoff.cash[h])}</td>)}</tr>
          </tbody>
        </table>
        {g.setoff.used.length > 0 && <p className="px-4 py-3 text-xs text-muted-foreground border-t">Credit used: {g.setoff.used.map((u) => `${u.from.toUpperCase()} → ${u.to.toUpperCase()} ${inr(u.amount)}`).join(" · ")} (IGST credit first, as the law requires).</p>}
        {g.blockedItc > 0 && <p className="px-4 pb-3 text-xs text-muted-foreground">{inr(g.blockedItc)} of GST on purchases wasn&apos;t claimed (no GSTIN, or credit turned off on the bill).</p>}
      </section>
      {g.recorded ? <p className="flex items-center gap-1.5 text-sm text-green-700 dark:text-green-400"><CheckCircle2 className="w-4 h-4" /> This month&apos;s GST is recorded in the books. <Link href="/accounts/journals?kind=gst" className="underline">See the entry</Link></p>
        : canWrite && (tot(g.owed) > 0) && (
          <form onSubmit={pay} className={`${card} p-4 md:p-5 space-y-3`}>
            <h2 className="font-semibold">Record the GST payment</h2>
            <p className="text-sm text-muted-foreground">After you file GSTR-3B and pay, record it here: the credit is set off against the tax and {inr(g.setoff.cashTotal)} comes out of the bank.</p>
            <div className="grid sm:grid-cols-3 gap-3">
              <label className="space-y-1"><span className="text-xs font-medium text-muted-foreground">Paid from</span><AccountSelect accounts={meta?.accounts ?? []} value={acc} onChange={setAcc} filter={bankOrCash} ariaLabel="Paid from" /></label>
              <label className="space-y-1"><span className="text-xs font-medium text-muted-foreground">Date</span><input type="date" className={field} value={date} onChange={(e) => setDate(e.target.value)} /></label>
              <label className="space-y-1"><span className="text-xs font-medium text-muted-foreground">Challan / CPIN</span><input className={field} value={ref} maxLength={100} onChange={(e) => setRef(e.target.value)} /></label>
            </div>
            <button className={btnPrimary} disabled={busy}>{busy ? "Saving…" : `Record payment of ${inr(g.setoff.cashTotal)}`}</button>
          </form>
        )}
      <p className="text-xs text-muted-foreground">A working summary from your books to prepare GSTR-3B. Check it against GSTR-1 and GSTR-2B on the GST portal before filing.</p>
    </div>
  );
}

function TdsView({ t, canWrite, onPaid, setMsg }: { t: Tds; canWrite: boolean; onPaid: () => void; setMsg: (m: Msg) => void }) {
  const { meta } = useAcMeta();
  const [acc, setAcc] = useState(() => { const id = defaultMoneyAccount(meta); return meta?.accounts.find((a) => a.id === id && bankOrCash(a)) ? id : meta?.accounts.find((a) => a.sysKey === "bank")?.id ?? ""; });
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today());
  const [ref, setRef] = useState("");
  const [section, setSection] = useState("");
  const [busy, setBusy] = useState(false);
  async function pay(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const amt = amount.trim() ? paiseIn(amount) : t.payable;
    if (!amt) { setMsg({ ok: false, text: "Enter the amount as a number, e.g. 12500" }); return; }
    setBusy(true);
    try {
      const r = await api("/api/accounts/tax", { method: "POST", body: JSON.stringify({ kind: "tds", accountId: acc, amount: amt, date, reference: ref, section }) });
      if (r.ok) { setAmount(""); setRef(""); onPaid(); } else setMsg({ ok: false, text: r.data.error ?? "Couldn't record it" });
    } catch { setMsg({ ok: false, text: "Couldn't reach the server" }); } finally { setBusy(false); }
  }
  const csv = () => downloadCsv(`tds-deducted-${t.from}.csv`, [["Date", "Quarter", "Vendor", "PAN", "Section", "Bill", "Paid to vendor", "TDS"], ...t.deducted.map((x) => [x.date, x.quarter, x.vendorName, x.pan, x.tdsSection, x.number, csvMoney(x.amount), csvMoney(x.tds)])]);
  const csv2 = () => downloadCsv(`tds-by-customers-${t.from}.csv`, [["Date", "Quarter", "Customer", "Invoice", "Received", "TDS"], ...t.byCustomer.map((x) => [x.date, x.quarter, x.customerName, x.number, csvMoney(x.amount), csvMoney(x.tds)])]);
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3">
        <div className={`${card} p-4`}><p className="text-xs text-muted-foreground">TDS to deposit</p><p className="text-xl font-bold tabular-nums">{inr(t.payable)}</p><p className="text-xs text-muted-foreground">Deducted from vendors; deposit by the 7th of next month (30 April for March)</p></div>
        <div className={`${card} p-4`}><p className="text-xs text-muted-foreground">TDS customers deducted</p><p className="text-xl font-bold tabular-nums">{inr(t.receivable)}</p><p className="text-xs text-muted-foreground">Claim it against your income tax (check 26AS)</p></div>
      </div>
      <section className={`${card} overflow-x-auto`}>
        <div className="flex items-center px-4 pt-4"><h2 className="font-semibold mr-auto">Deducted from vendors (quarterly return: Form 140, was 26Q)</h2><CsvButton onClick={csv} /></div>
        {!t.sections.length ? <p className="px-4 py-4 text-sm text-muted-foreground">No TDS deducted this year. Set a TDS section on a vendor or bill and it&apos;s held back when you pay.</p> : (
          <table className="w-full text-sm min-w-[520px]">
            <thead className="text-xs text-muted-foreground"><tr className="text-left"><th className="px-4 py-2 font-medium">Quarter</th><th className="px-3 py-2 font-medium">Section</th><th className="px-3 py-2 font-medium text-right">Payments</th><th className="px-3 py-2 font-medium text-right">Amount paid/credited</th><th className="px-4 py-2 font-medium text-right">TDS</th></tr></thead>
            <tbody className="divide-y">{t.sections.map((s) => <tr key={s.section + s.quarter}><td className="px-4 py-2">{s.quarter}</td><td className="px-3 py-2">{s.section.replace(/-.*/, "")}</td><td className="px-3 py-2 text-right">{s.count}</td><td className="px-3 py-2 text-right tabular-nums">{inr(s.paid)}</td><td className="px-4 py-2 text-right tabular-nums font-medium">{inr(s.tds)}</td></tr>)}</tbody>
          </table>
        )}
        {t.deducted.length > 0 && <details className="px-4 pb-4"><summary className="text-sm text-indigo-600 cursor-pointer py-2">Each deduction</summary>
          <ul className="divide-y text-sm">{t.deducted.map((x) => <li key={x.id} className="py-2 flex gap-3"><span className="w-24 text-muted-foreground">{fmtDate(x.date)}</span><Link href={`/accounts/expenses/${x.billId}`} className="mr-auto hover:underline">{x.vendorName}{x.pan ? ` · ${x.pan}` : <span className="text-amber-600"> · no PAN</span>}</Link><span className="tabular-nums">{inr(x.tds)}</span></li>)}</ul></details>}
      </section>
      {canWrite && t.payable > 0 && (
        <form onSubmit={pay} className={`${card} p-4 md:p-5 space-y-3`}>
          <h2 className="font-semibold">Record a TDS deposit</h2>
          <div className="grid sm:grid-cols-5 gap-3">
            <label className="space-y-1 sm:col-span-2"><span className="text-xs font-medium text-muted-foreground">Paid from</span><AccountSelect accounts={meta?.accounts ?? []} value={acc} onChange={setAcc} filter={bankOrCash} ariaLabel="Paid from" /></label>
            <label className="space-y-1"><span className="text-xs font-medium text-muted-foreground">Amount (₹)</span><input className={field} inputMode="decimal" value={amount} placeholder={String(t.payable / 100)} onChange={(e) => setAmount(e.target.value)} /></label>
            <label className="space-y-1"><span className="text-xs font-medium text-muted-foreground">Date</span><input type="date" className={field} value={date} onChange={(e) => setDate(e.target.value)} /></label>
            <label className="space-y-1"><span className="text-xs font-medium text-muted-foreground">Section</span><SelectField className={field} value={section} onChange={(e) => setSection(e.target.value)}><option value="">Any</option>{[...new Set(meta?.tdsSections.map((s) => s.id.replace(/-.*/, "")))].map((s) => <option key={s}>{s}</option>)}</SelectField></label>
            <label className="space-y-1 sm:col-span-2"><span className="text-xs font-medium text-muted-foreground">Challan no. (CIN)</span><input className={field} value={ref} maxLength={100} onChange={(e) => setRef(e.target.value)} /></label>
          </div>
          <button className={btnPrimary} disabled={busy}>{busy ? "Saving…" : "Record deposit"}</button>
        </form>
      )}
      {t.deposits.length > 0 && <section className={`${card} p-4 space-y-2`}><h2 className="font-semibold">Deposits</h2>
        <ul className="divide-y text-sm">{t.deposits.map((x) => <li key={x.id} className="py-2 flex gap-3"><span className="w-24 text-muted-foreground">{fmtDate(x.date)}</span><Link href={`/accounts/journals/${x.id}`} className="mr-auto hover:underline">{x.narration}</Link><span className="tabular-nums">{inr(x.amount)}</span></li>)}</ul></section>}
      <section className={`${card} overflow-x-auto`}>
        <div className="flex items-center px-4 pt-4"><h2 className="font-semibold mr-auto">Deducted by customers</h2><CsvButton onClick={csv2} /></div>
        {!t.byCustomer.length ? <p className="px-4 py-4 text-sm text-muted-foreground">None. When a customer pays less because they held back TDS, enter it in the payment on the invoice.</p> : (
          <ul className="divide-y text-sm">{t.byCustomer.map((x, i) => <li key={i} className="px-4 py-2 flex gap-3"><span className="w-24 text-muted-foreground">{fmtDate(x.date)}</span><Link href={`/invoicing/invoices/${x.invoiceId}`} className="mr-auto hover:underline">{x.customerName} · {x.number}</Link><span className="tabular-nums">{inr(x.tds)}</span></li>)}</ul>
        )}
      </section>
    </div>
  );
}
