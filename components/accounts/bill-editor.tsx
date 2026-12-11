"use client";

import { rememberRecordOrder, useShortcutActions } from "@/components/shortcuts/shortcuts";
import { GstinField, gstAddressText, type GstDetails } from "@/components/ui/gst-fetch";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Ban, FileText, Loader2, Paperclip, Plus, Receipt, Sparkles, Trash2, Upload, X } from "lucide-react";
import { GST_RATES, GST_STATES, stateFromGstin } from "@/lib/gst";
import { BillStatus } from "./expenses";
import {
  AccountSelect, Page, Toast, api, btnGhost, btnPrimary, card, field, fmtDate, inr, isMoney, rupeesIn, toRupees, today, useAcMeta, useConfirm,
  type AccLite, type Msg, type VendorLite,
} from "./shared";
import { SelectField } from "@/components/ui/select-field";

type Line = { description: string; accountId: string; amount: string; gstRate: number };
type Payment = { id: string; date: string; accountId: string; accountName: string; amount: number; tds: number; reference: string | null };
type Bill = {
  id: string; kind: "bill" | "expense"; number: string; vendorId: string | null; vendorName: string; vendorGstin: string | null; billNo: string | null;
  date: string; dueDate: string | null; placeOfSupply: string | null; items: { description: string; accountId: string; amount: number; gstRate: number }[];
  taxable: number; cgst: number; sgst: number; igst: number; total: number; claimItc: boolean; tdsSection: string | null; tdsRate: number;
  paid: number; due: number; overdue: boolean; status: "open" | "partial" | "paid" | "void"; paidFromAccountId: string | null; notes: string | null;
  attachments: { id: string; name: string; mime: string; size: number }[]; payments: Payment[]; canEdit: boolean; createdBy: string | null;
};

const blank = (): Line => ({ description: "", accountId: "", amount: "", gstRate: 0 });
/** Accounts a purchase line can go to: expenses and assets you buy (not money, receivables or payables). */
const lineAccount = (a: AccLite) => a.type === "expense" || (a.type === "asset" && ["fixed", "current"].includes(a.sub));
const paidFrom = (a: AccLite) => isMoney(a) || a.sysKey === "reimb" || (a.type === "liability" && a.sub === "current") || a.sysKey === "capital";

/**
 * Pages stay mounted (hidden) after you leave them, so a "New expense" page would come back with
 * the last entry still filled in. Opening it from a link or after saving starts it fresh; Back/Forward
 * still restores what was there.
 */
export function BillEditor({ id }: { id: string | null }) {
  const { bfcacheId } = useRouter();
  const kind = useSearchParams().get("kind") ?? "";
  return <BillForm key={`${bfcacheId}:${kind}`} id={id} />;
}

function BillForm({ id }: { id: string | null }) {
  const router = useRouter();
  const sp = useSearchParams();
  const { meta, refresh } = useAcMeta();
  const { confirm, dialog } = useConfirm();
  const [bill, setBill] = useState<Bill | null>(null);
  const [ready, setReady] = useState(!id);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [kind, setKind] = useState<"bill" | "expense">(sp.get("kind") === "bill" ? "bill" : "expense");
  const [vendorId, setVendorId] = useState<string | null>(null);
  const [vendorName, setVendorName] = useState("");
  const [gstin, setGstin] = useState("");
  const [billNo, setBillNo] = useState("");
  const [date, setDate] = useState(today());
  const [dueDate, setDueDate] = useState("");
  const [pos, setPos] = useState("");
  const [lines, setLines] = useState<Line[]>([blank()]);
  const [claimItc, setClaimItc] = useState(true);
  const [tdsSection, setTdsSection] = useState("");
  const [tdsRate, setTdsRate] = useState("0");
  const [paidFromId, setPaidFromId] = useState("");
  const [notes, setNotes] = useState("");
  const [saveVendor, setSaveVendor] = useState(true);
  const [files, setFiles] = useState<File[]>([]);
  const [fetched, setFetched] = useState<GstDetails | null>(null);
  // Reading a bill with AI: shown only once an AI key is set in Settings → AI
  const [scanOn, setScanOn] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanNote, setScanNote] = useState<string | null>(null);

  const role = meta?.role;
  const isNew = !id;
  const editable = isNew ? role !== "viewer" : !!bill?.canEdit && bill.status !== "void";

  useEffect(() => {
    if (!id) return;
    api<Bill>(`/api/accounts/bills/${id}`).then((r) => {
      if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Not found" }); setReady(true); return; }
      const b = r.data; setBill(b); setKind(b.kind); setVendorId(b.vendorId); setVendorName(b.vendorName === "Expense" && !b.vendorId ? "" : b.vendorName); setGstin(b.vendorGstin ?? "");
      setBillNo(b.billNo ?? ""); setDate(b.date); setDueDate(b.dueDate ?? ""); setPos(b.placeOfSupply ?? ""); setClaimItc(b.claimItc);
      setLines(b.items.map((i) => ({ description: i.description, accountId: i.accountId, amount: toRupees(i.amount), gstRate: i.gstRate })));
      setTdsSection(b.tdsSection ?? ""); setTdsRate(String(b.tdsRate || 0)); setPaidFromId(b.paidFromAccountId ?? ""); setNotes(b.notes ?? ""); setReady(true);
    });
  }, [id]);
  useEffect(() => { api<{ enabled: boolean }>("/api/accounts/bills/scan").then((r) => setScanOn(r.ok && r.data.enabled)); }, []);
  // New entries: sensible defaults once the chart is loaded
  useEffect(() => {
    if (!meta || !isNew) return;
    const def = role === "staff" ? meta.accounts.find((a) => a.sysKey === "reimb") : meta.accounts.find((a) => a.sysKey === "bank");
    setPaidFromId((p) => p || def?.id || "");
    if (kind === "bill") setDueDate((d) => d || new Date(Date.now() + 15 * 864e5).toISOString().slice(0, 10));
    const v = meta.vendors.find((x) => x.id === sp.get("vendor"));
    if (v && !vendorName) pickVendor(v, v.name);
  }, [meta, isNew, role, kind]); // eslint-disable-line react-hooks/exhaustive-deps

  // GST like the server works it out
  const seller = meta?.sellerState ?? "";
  const place = pos || stateFromGstin(gstin) || seller;
  const inter = !!seller && !!place && seller !== place;
  const calc = useMemo(() => {
    let taxable = 0, tax = 0;
    for (const l of lines) { const a = rupeesIn(l.amount || "0"); if (Number.isFinite(a)) { taxable += a; tax += Math.round((a * l.gstRate) / 100); } }
    const cgst = inter ? 0 : Math.floor(tax / 2), sgst = inter ? 0 : tax - cgst, igst = inter ? tax : 0;
    return { taxable, cgst, sgst, igst, tax, total: taxable + tax };
  }, [lines, inter]);
  const tdsAmt = Math.round((calc.taxable * (Number(tdsRate) || 0)) / 100);
  const itcPossible = !!gstin && calc.tax > 0;

  function pickVendor(v: VendorLite | null, name: string) {
    setVendorName(name); setVendorId(v?.id ?? null);
    if (v) { setGstin(v.gstin ?? ""); setPos(v.state ?? ""); if (v.tdsSection) { setTdsSection(v.tdsSection); setTdsRate(String(v.tdsRate)); } }
  }
  const setLine = (i: number, p: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));

  async function save() {
    if (!meta) return;
    setBusy(true); setMsg(null);
    let vid = vendorId;
    // A new vendor name on a bill becomes a vendor (accountants), so their bills and TDS add up
    if (!vid && vendorName.trim() && role === "accountant" && (kind === "bill" || saveVendor)) {
      const existing = meta.vendors.find((v) => v.name.toLowerCase() === vendorName.trim().toLowerCase());
      if (existing) vid = existing.id;
      else {
        const v = await api<{ id: string }>("/api/accounts/vendors", { method: "POST", body: JSON.stringify({ name: vendorName.trim(), gstin: gstin || null, state: pos || null, tdsSection: tdsSection || null, tdsRate: Number(tdsRate) || 0,
          ...(fetched && fetched.gstin === gstin ? { address: gstAddressText(fetched), pan: fetched.pan } : {}) }) });
        if (!v.ok) { setBusy(false); setMsg({ ok: false, text: v.data.error ?? "Couldn't add the vendor" }); return; }
        vid = v.data.id; refresh();
      }
    }
    const body = {
      kind, vendorId: vid, vendorName: vendorName.trim(), vendorGstin: gstin || null, billNo: billNo || null, date, dueDate: kind === "bill" ? dueDate || null : null,
      placeOfSupply: pos || null, claimItc: itcPossible && claimItc, tdsSection: tdsSection || null, tdsRate: Number(tdsRate) || 0,
      paidFromAccountId: kind === "expense" ? paidFromId : null, notes: notes || null,
      items: lines.filter((l) => l.amount.trim() || l.description.trim()).map((l) => ({ description: l.description, accountId: l.accountId, amount: rupeesIn(l.amount || "0"), gstRate: l.gstRate })),
    };
    const r = await api<Bill>(id ? `/api/accounts/bills/${id}` : "/api/accounts/bills", { method: id ? "PATCH" : "POST", body: JSON.stringify(body) });
    if (!r.ok) { setBusy(false); setMsg({ ok: false, text: r.data.error ?? "Couldn't save" }); return; }
    // Receipts chosen before the first save go up now
    for (const f of files) await upload(r.data.id, f);
    setBusy(false);
    if (!id) { router.push(`/accounts/expenses/${r.data.id}`); return; }
    const fresh = await api<Bill>(`/api/accounts/bills/${id}`);
    if (fresh.ok) setBill(fresh.data);
    setMsg({ ok: true, text: "Saved" });
  }
  async function upload(billId: string, f: File) {
    const fd = new FormData(); fd.append("file", f);
    const r = await fetch(`/api/accounts/bills/${billId}/attachments`, { method: "POST", body: fd });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { setMsg({ ok: false, text: `${f.name}: ${d.error ?? "upload failed"}` }); return null; }
    return d as Bill;
  }
  async function addFiles(list: FileList | null) {
    if (!list?.length) return;
    if (!bill) { setFiles([...files, ...Array.from(list)].slice(0, 10)); return; }
    for (const f of Array.from(list)) { const b = await upload(bill.id, f); if (b) setBill({ ...bill, ...b, canEdit: bill.canEdit }); }
  }
  async function removeFile(fid: string) {
    if (!bill || !(await confirm({ title: "Remove this receipt?", action: "Remove", danger: true }))) return;
    const r = await api<Bill>(`/api/accounts/bills/${bill.id}/attachments?file=${fid}`, { method: "DELETE" });
    if (r.ok) setBill({ ...bill, ...r.data, canEdit: bill.canEdit });
  }
  /** Read a bill's photo or PDF and fill the form; the file is kept as a receipt. */
  async function scan(f: File) {
    if (!meta) return;
    setScanning(true); setScanNote(null); setMsg(null);
    const fd = new FormData(); fd.append("file", f);
    const r = await fetch("/api/accounts/bills/scan", { method: "POST", body: fd }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    setScanning(false);
    if (!r?.ok) { setMsg({ ok: false, text: d.error ?? "Couldn't read the bill" }); return; }
    const v = d.vendorId ? meta.vendors.find((x) => x.id === d.vendorId) : null;
    if (v) pickVendor(v, v.name);
    else { pickVendor(null, d.vendorName || vendorName); if (d.vendorGstin) setGstin(d.vendorGstin); }
    if (d.placeOfSupply) setPos(d.placeOfSupply);
    if (d.billNo) setBillNo(d.billNo);
    if (d.date) setDate(d.date);
    if (kind === "bill" && d.dueDate) setDueDate(d.dueDate);
    type SL = { description: string; amount: number; gstRate: number; accountId: string };
    const got: SL[] = d.lines ?? [];
    if (got.length) setLines(got.map((l) => ({ description: l.description, accountId: l.accountId, amount: l.amount ? String(l.amount) : "", gstRate: l.gstRate })));
    // Keep the bill itself as the receipt
    if (bill) { const b = await upload(bill.id, f); if (b) setBill({ ...bill, ...b, canEdit: bill.canEdit }); } else setFiles((fs) => [...fs, f].slice(0, 10));
    // Check the lines add up to the bill's total (as the form will work out GST)
    const sellerSt = meta.sellerState ?? "", placeSt = d.placeOfSupply || (d.vendorGstin ? stateFromGstin(d.vendorGstin) : "") || v?.state || sellerSt;
    const isInter = !!sellerSt && !!placeSt && sellerSt !== placeSt;
    let sum = 0;
    for (const l of got) { const a = Math.round(l.amount * 100); const t = Math.round((a * l.gstRate) / 100); sum += a + (isInter ? t : Math.floor(t / 2) + (t - Math.floor(t / 2))); }
    const billTotal = Math.round((d.total || 0) * 100);
    const off = billTotal > 0 && Math.abs(billTotal - sum) > 100;
    setScanNote(off ? `Filled in from ${f.name}. The bill says ${inr(billTotal)} but the lines come to ${inr(sum)}: check the amounts and GST before saving.`
      : `Filled in from ${f.name}. Check the details before saving.`);
  }
  async function voidIt() {
    if (!bill || !(await confirm({ title: `Void ${bill.number}?`, body: bill.kind === "expense" ? "It stays on record, marked void, and comes out of the books (including its payment)." : "It stays on record, marked void, and comes out of the books.", action: "Void", danger: true }))) return;
    const r = await api<Bill>(`/api/accounts/bills/${bill.id}?mode=void`, { method: "DELETE" });
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't void" }); return; }
    setBill({ ...bill, ...r.data }); setMsg({ ok: true, text: "Voided" });
  }
  async function remove() {
    if (!bill || !(await confirm({ title: `Delete ${bill.number}?`, body: "It's removed for good, with its receipts.", action: "Delete", danger: true }))) return;
    const r = await api(`/api/accounts/bills/${bill.id}`, { method: "DELETE" });
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't delete" }); return; }
    router.push(bill.kind === "bill" ? "/accounts/bills" : "/accounts/expenses");
  }

  useShortcutActions({
    save: () => { if (editable && !busy) void save(); },
    new: () => router.push(kind === "bill" ? "/accounts/expenses/new?kind=bill" : "/accounts/expenses/new"),
    list: () => router.push(kind === "bill" ? "/accounts/bills" : "/accounts/expenses"),
    delete: () => { if (bill && editable && (bill.kind === "expense" || !bill.payments.length)) void remove(); },
    cancel: () => { if (bill && editable) void voidIt(); },
    print: () => window.print(),
    changeType: () => { if (isNew && role === "accountant") setKind((k) => (k === "bill" ? "expense" : "bill")); },
  });
  if (!meta || !ready) return <Page><div className="skeleton h-96 rounded-2xl" /></Page>;
  if (id && !bill) return <Page><Link href="/accounts/expenses" className="text-sm text-indigo-600">← Expenses</Link><p className="text-sm text-muted-foreground">{msg?.text}</p></Page>;

  const L = (label: string, el: React.ReactNode, cls = "", hint?: React.ReactNode) => (
    <label className={`block space-y-1 min-w-0 ${cls}`}><span className="text-xs font-medium text-muted-foreground">{label}</span>{el}{hint && <span className="block text-[11px] text-muted-foreground">{hint}</span>}</label>
  );
  const ro = !editable;
  const title = isNew ? (kind === "bill" ? "New bill" : "New expense") : `${bill!.kind === "bill" ? "Bill" : "Expense"} ${bill!.number}`;
  const suggestions = meta.vendors.filter((v) => vendorName.trim() && v.name.toLowerCase().includes(vendorName.trim().toLowerCase()) && v.id !== vendorId).slice(0, 6);
  const knownName = meta.vendors.some((v) => v.name.toLowerCase() === vendorName.trim().toLowerCase());

  return (
    <Page wide>
      <Link href={kind === "bill" ? "/accounts/bills" : "/accounts/expenses"} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="w-4 h-4" /> {kind === "bill" ? "Bills" : "Expenses"}</Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold max-md:font-heading max-md:text-[24px] max-md:font-extrabold max-md:tracking-tight mr-auto">{title}</h1>
        {bill && <BillStatus b={bill} />}
      </div>
      {isNew && role === "accountant" && (
        <div role="tablist" aria-label="Type" className="inline-flex rounded-lg border p-0.5">
          {([["expense", "Expense (paid already)"], ["bill", "Bill (pay later)"]] as const).map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => setKind(k)} className={`px-3 py-1.5 rounded-md text-sm ${kind === k ? "bg-foreground text-background font-medium" : "text-muted-foreground"}`}>{l}</button>
          ))}
        </div>
      )}

      {scanOn && editable && (
        <ScanBar busy={scanning} note={scanNote} onFile={scan} />
      )}

      <div className="grid lg:grid-cols-[minmax(0,1fr)_340px] gap-5 items-start">
        <div className="space-y-5 min-w-0">
          <section className={`${card} p-4 md:p-5 space-y-4`}>
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="relative sm:col-span-2">
                {L(kind === "bill" ? "Vendor" : "Paid to (shop, vendor or person)", <input className={field} value={vendorName} disabled={ro} maxLength={160} placeholder={kind === "bill" ? "Who sent the bill" : "e.g. Airtel, Amazon, landlord"}
                  role="combobox" aria-expanded={suggestions.length > 0} aria-controls="vendor-list" autoComplete="off" onChange={(e) => pickVendor(null, e.target.value)} />)}
                {suggestions.length > 0 && !ro && (
                  <ul id="vendor-list" role="listbox" className="absolute z-20 left-0 right-0 mt-1 rounded-xl border bg-popover shadow-lg p-1 max-h-60 overflow-auto">
                    {suggestions.map((v) => <li key={v.id}><button type="button" role="option" aria-selected={false} className="w-full text-left rounded-lg px-3 py-2 text-sm hover:bg-accent" onClick={() => pickVendor(v, v.name)}>
                      <span className="font-medium">{v.name}</span>{v.gstin && <span className="text-xs text-muted-foreground"> · {v.gstin}</span>}</button></li>)}
                  </ul>
                )}
                {role === "accountant" && kind === "expense" && !vendorId && vendorName.trim() && !knownName && !ro && (
                  <label className="mt-1.5 flex items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={saveVendor} onChange={(e) => setSaveVendor(e.target.checked)} /> Add “{vendorName.trim()}” to vendors</label>
                )}
              </div>
              {L("Their GSTIN (if on the bill)", <GstinField inputClassName={field} value={gstin} disabled={ro || !!vendorId} filled={!!vendorName.trim()} placeholder="Optional"
                onChange={(v) => { setGstin(v); const st = stateFromGstin(v); if (st) setPos(st); }}
                onFetched={(d) => {
                  // A vendor already saved with this GSTIN is picked; otherwise its registered name fills in
                  const known = meta.vendors.find((x) => x.gstin === d.gstin);
                  if (known) { pickVendor(known, known.name); return; }
                  if (!vendorName.trim()) setVendorName(d.tradeName || d.legalName);
                  if (d.state) setPos(d.state);
                  setFetched(d);
                }} />)}
              {L(kind === "bill" ? "Their bill number" : "Receipt / bill number", <input className={field} value={billNo} disabled={ro} maxLength={60} placeholder="Optional" onChange={(e) => setBillNo(e.target.value)} />)}
              {L(kind === "bill" ? "Bill date" : "Date", <input type="date" className={field} value={date} disabled={ro} onChange={(e) => setDate(e.target.value)} />)}
              {kind === "bill" ? L("Due date", <input type="date" className={field} value={dueDate} disabled={ro} min={date} onChange={(e) => setDueDate(e.target.value)} />)
                : L("Paid from", <AccountSelect accounts={meta.accounts} value={paidFromId} onChange={setPaidFromId} filter={paidFrom} placeholder="Choose" ariaLabel="Paid from" disabled={ro} />, "",
                  meta.accounts.find((a) => a.id === paidFromId)?.sysKey === "reimb" ? "Paid from your own pocket: the business owes it back to you." : undefined)}
            </div>
          </section>

          <section className={`${card} p-4 md:p-5 space-y-3`}>
            <h2 className="font-semibold">What it was for</h2>
            <ul className="space-y-3">
              {lines.map((l, i) => (
                <li key={i} className="rounded-xl border p-3 grid grid-cols-2 sm:grid-cols-[1.3fr_1fr_110px_84px_auto] gap-2 items-end">
                  {L("Account", <AccountSelect accounts={meta.accounts} value={l.accountId} onChange={(v) => setLine(i, { accountId: v })} filter={lineAccount} placeholder="Choose" ariaLabel={`Line ${i + 1} account`} disabled={ro} />, "col-span-2 sm:col-span-1")}
                  {L("Description", <input className={field} value={l.description} disabled={ro} maxLength={300} placeholder="Optional" onChange={(e) => setLine(i, { description: e.target.value })} />, "col-span-2 sm:col-span-1")}
                  {L("Amount (₹)", <input className={field} inputMode="decimal" value={l.amount} disabled={ro} placeholder="Before GST" onChange={(e) => setLine(i, { amount: e.target.value })} />)}
                  {L("GST", <SelectField className={field} value={l.gstRate} disabled={ro} onChange={(e) => setLine(i, { gstRate: Number(e.target.value) })}>{GST_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}</SelectField>)}
                  {!ro && <button type="button" aria-label="Remove line" disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, j) => j !== i))} className="p-2 rounded-lg hover:bg-muted disabled:opacity-30 justify-self-end"><X className="w-4 h-4" /></button>}
                </li>
              ))}
            </ul>
            {!ro && <button type="button" className={btnGhost} onClick={() => setLines([...lines, blank()])}><Plus className="w-4 h-4" /> Add line</button>}
            <div className="grid sm:grid-cols-2 gap-3 pt-1">
              {L("Place of supply", <SelectField className={field} value={pos} disabled={ro} onChange={(e) => setPos(e.target.value)}>
                <option value="">{stateFromGstin(gstin) ? `From GSTIN (${GST_STATES.find((s) => s.code === stateFromGstin(gstin))?.name})` : "Same as mine"}</option>
                {GST_STATES.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}</SelectField>)}
              {itcPossible && <label className="flex items-center gap-2 text-sm self-end pb-2"><input type="checkbox" checked={claimItc} disabled={ro} onChange={(e) => setClaimItc(e.target.checked)} /> Claim input tax credit on this GST</label>}
            </div>
            {role === "accountant" && (
              <div className="grid grid-cols-2 sm:grid-cols-[1fr_120px] gap-3">
                {L("TDS to deduct", <SelectField className={field} value={tdsSection} disabled={ro} onChange={(e) => { setTdsSection(e.target.value); setTdsRate(String(meta.tdsSections.find((s) => s.id === e.target.value)?.rate ?? 0)); }}>
                  <option value="">No TDS</option>{meta.tdsSections.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</SelectField>, "col-span-2 sm:col-span-1")}
                {tdsSection && L("Rate %", <input className={field} inputMode="decimal" value={tdsRate} disabled={ro} onChange={(e) => setTdsRate(e.target.value)} />)}
              </div>
            )}
            {L("Notes", <textarea className={field + " resize-y"} rows={2} value={notes} disabled={ro} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />)}
          </section>
        </div>

        <aside className="space-y-5 lg:sticky lg:top-4">
          <section className={`${card} p-4 md:p-5 space-y-2 text-sm`}>
            <div className="flex justify-between text-muted-foreground"><span>Amount</span><span className="tabular-nums text-foreground">{inr(calc.taxable)}</span></div>
            {calc.tax > 0 && (inter ? <div className="flex justify-between text-muted-foreground"><span>IGST</span><span className="tabular-nums text-foreground">{inr(calc.igst)}</span></div>
              : <><div className="flex justify-between text-muted-foreground"><span>CGST</span><span className="tabular-nums text-foreground">{inr(calc.cgst)}</span></div>
                <div className="flex justify-between text-muted-foreground"><span>SGST</span><span className="tabular-nums text-foreground">{inr(calc.sgst)}</span></div></>)}
            <div className="flex justify-between items-baseline border-t pt-2"><span className="font-semibold">Total</span><span className="text-xl font-bold tabular-nums">{inr(calc.total)}</span></div>
            {tdsSection && tdsAmt > 0 && <p className="text-xs text-muted-foreground">TDS {inr(tdsAmt)} is held back when paying, so {inr(calc.total - tdsAmt)} goes to the vendor.</p>}
            {calc.tax > 0 && (itcPossible && claimItc ? <p className="text-xs text-muted-foreground">GST {inr(calc.tax)} counts as input credit against the GST you collect.</p>
              : <p className="text-xs text-muted-foreground">No input credit claimed{!gstin ? " (needs their GSTIN)" : ""}: the GST is part of the cost.</p>)}
          </section>

          <section className={`${card} p-4 md:p-5 space-y-3`}>
            <h2 className="font-semibold flex items-center gap-2"><Paperclip className="w-4 h-4" /> Receipts</h2>
            <ul className="space-y-1.5">
              {(bill?.attachments ?? []).map((f) => (
                <li key={f.id} className="flex items-center gap-2 text-sm">
                  <a className="flex items-center gap-1.5 min-w-0 mr-auto text-indigo-600 hover:underline" href={`/api/accounts/bills/${bill!.id}/attachments?file=${f.id}`} target="_blank" rel="noreferrer">
                    <FileText className="w-4 h-4 shrink-0" /><span className="truncate">{f.name}</span></a>
                  {editable && <button type="button" aria-label={`Remove ${f.name}`} className="p-1 rounded hover:bg-muted" onClick={() => removeFile(f.id)}><X className="w-3.5 h-3.5" /></button>}
                </li>
              ))}
              {files.map((f, i) => <li key={i} className="flex items-center gap-2 text-sm text-muted-foreground"><FileText className="w-4 h-4" /><span className="truncate mr-auto">{f.name}</span>
                <button type="button" aria-label={`Remove ${f.name}`} className="p-1 rounded hover:bg-muted" onClick={() => setFiles(files.filter((_, j) => j !== i))}><X className="w-3.5 h-3.5" /></button></li>)}
            </ul>
            {editable && <UploadButton onFiles={addFiles} />}
            {!bill?.attachments.length && !files.length && !editable && <p className="text-sm text-muted-foreground">None.</p>}
          </section>

          {editable && (
            <div className="flex flex-wrap gap-2">
              <button className={btnPrimary} disabled={busy} onClick={save}>{busy ? "Saving…" : isNew ? `Save ${kind}` : "Save changes"}</button>
              {bill && <button className={btnGhost} onClick={voidIt}><Ban className="w-4 h-4" /> Void</button>}
              {bill && (bill.kind === "expense" || !bill.payments.length) && <button className={btnGhost + " text-red-600 dark:text-red-400"} onClick={remove}><Trash2 className="w-4 h-4" /> Delete</button>}
            </div>
          )}
          {bill && bill.kind === "bill" && bill.status !== "void" && <Payments bill={bill} accounts={meta.accounts} canPay={role === "accountant"} onChange={setBill} setMsg={setMsg} confirm={confirm} />}
          {bill?.kind === "expense" && bill.payments[0] && (
            <p className="text-xs text-muted-foreground">Paid {fmtDate(bill.payments[0].date)} from {bill.payments[0].accountName}{bill.payments[0].tds ? `, TDS ${inr(bill.payments[0].tds)} held back` : ""}.</p>
          )}
        </aside>
      </div>
      {dialog}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

function ScanBar({ busy, note, onFile }: { busy: boolean; note: string | null; onFile: (f: File) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <section className={`${card} p-3 md:p-4 flex flex-wrap items-center gap-3`}>
      <input ref={ref} type="file" accept="image/*,application/pdf" className="hidden" aria-label="Bill to read" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ""; }} />
      <button type="button" className={btnGhost} disabled={busy} onClick={() => ref.current?.click()}>
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} {busy ? "Reading the bill…" : "Fill from bill"}
      </button>
      <p role="status" className="text-sm text-muted-foreground flex-1 min-w-[200px]">{note ?? "Upload a photo or PDF of the bill and the vendor, GSTIN, number, date and lines fill in."}</p>
    </section>
  );
}

function UploadButton({ onFiles }: { onFiles: (f: FileList | null) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={ref} type="file" accept="image/*,application/pdf" multiple className="hidden" onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} />
      <button type="button" className={btnGhost} onClick={() => ref.current?.click()}><Upload className="w-4 h-4" /> Add photo or PDF</button>
    </>
  );
}

function Payments({ bill, accounts, canPay, onChange, setMsg, confirm }: {
  bill: Bill; accounts: AccLite[]; canPay: boolean; onChange: (b: Bill) => void; setMsg: (m: Msg) => void;
  confirm: (o: { title: string; body?: string; action: string; danger?: boolean }) => Promise<boolean>;
}) {
  const tdsLeft = Math.max(0, Math.round((bill.taxable * bill.tdsRate) / 100) - bill.payments.reduce((s, p) => s + p.tds, 0));
  const [date, setDate] = useState(today());
  const [from, setFrom] = useState(accounts.find((a) => a.sysKey === "bank")?.id ?? "");
  const [amount, setAmount] = useState("");
  const [tds, setTds] = useState(toRupees(Math.min(tdsLeft, bill.due)));
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  async function pay() {
    const t = rupeesIn(tds || "0"), a = amount.trim() ? rupeesIn(amount) : bill.due - (Number.isFinite(t) ? t : 0);
    setBusy(true);
    const r = await api<Bill>(`/api/accounts/bills/${bill.id}/payments`, { method: "POST", body: JSON.stringify({ date, accountId: from, amount: a, tds: t, reference: ref }) });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't record it" }); return; }
    onChange({ ...bill, ...r.data }); setAmount(""); setRef(""); setTds("0"); setMsg({ ok: true, text: "Payment recorded" });
  }
  async function unpay(p: Payment) {
    if (!(await confirm({ title: `Remove the ${inr(p.amount)} payment?`, action: "Remove", danger: true }))) return;
    const r = await api<Bill>(`/api/accounts/bills/${bill.id}/payments?paymentId=${p.id}`, { method: "DELETE" });
    if (r.ok) onChange({ ...bill, ...r.data }); else setMsg({ ok: false, text: r.data.error ?? "Couldn't remove it" });
  }
  return (
    <section className={`${card} p-4 md:p-5 space-y-3`}>
      <div className="flex items-baseline"><h2 className="font-semibold flex items-center gap-2 mr-auto"><Receipt className="w-4 h-4" /> Payments</h2><span className="text-sm">{bill.due ? <><span className="font-semibold tabular-nums">{inr(bill.due)}</span> due</> : "Settled"}</span></div>
      {bill.payments.length === 0 ? <p className="text-sm text-muted-foreground">Nothing paid yet.</p> : (
        <ul className="divide-y text-sm rounded-lg border">
          {bill.payments.map((p) => (
            <li key={p.id} className="px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-0.5">
              <span className="font-medium tabular-nums">{inr(p.amount)}{p.tds ? <span className="text-muted-foreground font-normal"> + {inr(p.tds)} TDS</span> : null}</span>
              <span className="text-muted-foreground text-xs w-full">{fmtDate(p.date)} · {p.accountName}{p.reference ? ` · ${p.reference}` : ""}</span>
              {canPay && <button type="button" className="ml-auto -mt-5 text-xs text-muted-foreground hover:text-red-500" onClick={() => unpay(p)}>Remove</button>}
            </li>
          ))}
        </ul>
      )}
      {canPay && bill.due > 0 && (
        <div className="rounded-xl bg-muted/40 p-3 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1 col-span-2"><span className="text-xs font-medium text-muted-foreground">Paid from</span><AccountSelect accounts={accounts} value={from} onChange={setFrom} filter={(a) => isMoney(a) || a.sysKey === "reimb" || a.sysKey === "capital"} ariaLabel="Paid from" /></label>
            <label className="space-y-1"><span className="text-xs font-medium text-muted-foreground">Date</span><input type="date" className={field} value={date} onChange={(e) => setDate(e.target.value)} /></label>
            <label className="space-y-1"><span className="text-xs font-medium text-muted-foreground">TDS held (₹)</span><input className={field} inputMode="decimal" value={tds} onChange={(e) => setTds(e.target.value)} /></label>
            <label className="space-y-1"><span className="text-xs font-medium text-muted-foreground">Amount paid (₹)</span><input className={field} inputMode="decimal" value={amount} placeholder={toRupees(bill.due - (rupeesIn(tds || "0") || 0))} onChange={(e) => setAmount(e.target.value)} /></label>
            <label className="space-y-1"><span className="text-xs font-medium text-muted-foreground">Reference</span><input className={field} value={ref} maxLength={100} placeholder="UTR / cheque" onChange={(e) => setRef(e.target.value)} /></label>
          </div>
          <button type="button" className={btnPrimary} disabled={busy} onClick={pay}><Receipt className="w-4 h-4" /> {amount.trim() ? "Record payment" : "Pay in full"}</button>
        </div>
      )}
    </section>
  );
}
