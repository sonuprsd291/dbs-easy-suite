"use client";

import { GstinField, gstAddressText } from "@/components/ui/gst-fetch";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Building2, CalendarClock, Mail, MessageCircle, Pause, Play, Plus, Repeat, Send, Trash2, User, X } from "lucide-react";
import { billingAddressText } from "@/lib/billing";
import { GST_RATES, GST_STATES, calcDoc, formatINR, parseRupees, stateFromGstin, stateName, taxMode } from "@/lib/gst";
import type { InvoiceFull, Seller } from "@/lib/invoice-db";
import { InvoiceDocument, type InvoiceAssets } from "./invoice-document";
import { FREQUENCIES, PERIOD_TAGS, advance, upcoming, fillPeriod, type Frequency } from "@/lib/recurring-dates";
import { EmptyState } from "@/components/ui/stat-card";
import { CustomerPicker, type Customer } from "./invoice-editor";
import { usePhoneAction } from "@/components/mobile/phone-action";
import { api, btnGhost, btnPrimary, field, fmtDate, StatusBadge, Toast, useConfirm, useInvoiceRole } from "./shared";
import { SelectField } from "@/components/ui/select-field";

type Item = { description: string; hsn: string; qty: string; rate: string; gstRate: number };
type Tpl = {
  contactId: string | null; companyId: string | null; customerName: string; customerGstin: string | null; customerAddress: string | null;
  customerPhone: string | null; customerEmail: string | null; placeOfSupply: string | null; notes?: string | null; terms?: string | null;
  items: { description: string; hsn: string | null; qty: number; rate: number; gstRate: number; unit?: string | null; discountPct?: number }[];
};
type Rec = {
  id: string; name: string; active: boolean; template: Tpl; frequency: Frequency; startDate: string; nextDate: string; endDate: string | null;
  maxCount: number | null; count: number; dueDays: number; issueAs: "send" | "draft"; sendEmail: boolean; sendWhatsApp: boolean;
  lastInvoiceId: string | null; lastRunAt: string | null; lastResult: string | null; upcoming: string[];
  invoices?: { id: string; number: string; issueDate: string; total: number; paid: number; status: string }[];
};
type Msg = { ok: boolean; text: string; link?: string } | null;

const freqLabel = (f: Frequency) => FREQUENCIES.find((x) => x.id === f)?.label ?? f;
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const rupees = (p: number) => (p / 100).toString();

/** Money for one run of the template (with GST worked out from the seller and place of supply). */
function totalOf(t: Pick<Tpl, "items" | "placeOfSupply">, seller: Seller | null) {
  const mode = taxMode(seller?.state ?? "", t.placeOfSupply ?? "", seller?.registered ?? true);
  return calcDoc(t.items.map((i) => ({ description: i.description, hsn: i.hsn, qty: i.qty, unit: i.unit ?? null, rate: i.rate, discountPct: i.discountPct ?? 0, gstRate: i.gstRate })), mode).total;
}

// ── List ─────────────────────────────────────────────────────────────────────

export function RecurringList() {
  usePhoneAction({ label: "New recurring", icon: Plus, href: "/invoicing/recurring/new" });
  const role = useInvoiceRole();
  const [rows, setRows] = useState<Rec[] | null>(null);
  const [seller, setSeller] = useState<Seller | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    api<{ recurring: Rec[] }>("/api/invoices/recurring").then((r) => (r.ok ? setRows(r.data.recurring) : (setErr(r.data.error ?? "Couldn't load"), setRows([]))));
    api<{ seller: Seller }>("/api/invoices/settings").then((r) => r.ok && setSeller(r.data.seller));
  }, []);
  const monthly = useMemo(() => (rows ?? []).filter((r) => r.active).reduce((s, r) => {
    const per = { weekly: 52 / 12, monthly: 1, quarterly: 1 / 3, halfyearly: 1 / 6, yearly: 1 / 12 }[r.frequency];
    return s + totalOf(r.template, seller) * per;
  }, 0), [rows, seller]);

  if (role && role !== "accountant") return <div className="page flex-1 p-8 text-sm text-muted-foreground">Recurring invoices are for accountants and admins.</div>;
  return (
    <div className="page flex-1 overflow-y-auto">
      <div className="max-w-5xl mx-auto w-full p-4 md:p-8 space-y-5">
        <div className="flex flex-wrap items-end gap-3">
          <div className="mr-auto">
            <h1 className="text-2xl font-bold max-md:font-heading max-md:text-[28px] max-md:font-extrabold max-md:tracking-tight">Recurring invoices</h1>
            <p className="text-sm text-muted-foreground">Retainers, rent, subscriptions, AMCs: invoices that make and send themselves on schedule.</p>
          </div>
          <Link href="/invoicing/recurring/new" className={`${btnPrimary} max-md:hidden`}><Plus className="w-4 h-4" /> New recurring invoice</Link>
        </div>
        {err && <p role="alert" className="text-sm text-red-500">{err}</p>}
        {rows === null ? <div className="skeleton h-40 rounded-xl" /> : rows.length === 0 ? (
          <div className="rounded-2xl border bg-card">
            <EmptyState icon={Repeat} title="No recurring invoices yet" text="Set one up once (customer, items, how often) and it's billed every period, by email or WhatsApp if you like.">
              <Link href="/invoicing/recurring/new" className={btnPrimary}><Plus className="w-4 h-4" /> New recurring invoice</Link>
            </EmptyState>
          </div>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">{rows.filter((r) => r.active).length} active · about <span className="font-semibold text-foreground">{formatINR(Math.round(monthly), { decimals: false })}</span> a month</p>
            <ul className="grid grid-cols-[minmax(0,1fr)] gap-3">
              {rows.map((r) => (
                <li key={r.id} className="min-w-0">
                  <Link href={`/invoicing/recurring/${r.id}`} className="m-press flex items-center gap-3 rounded-2xl border bg-card p-3.5 md:p-4">
                    <span className={`tile-icon shrink-0 ${r.active ? "tone-blue" : "tone-slate"}`}><Repeat className="w-[18px] h-[18px]" /></span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <p className="font-semibold truncate flex-1 min-w-0">{r.name}</p>
                        <p className="font-semibold tabular-nums shrink-0">{formatINR(totalOf(r.template, seller), { decimals: false })}</p>
                      </div>
                      <p className="text-xs text-muted-foreground truncate">{r.template.customerName}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                        <span className={`rounded-full px-2 py-0.5 font-medium ${r.active ? "bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300" : "bg-muted"}`}>
                          {r.active ? <>Next {fmtDate(r.nextDate)}</> : r.count && (r.endDate || r.maxCount) ? "Finished" : "Paused"}
                        </span>
                        <span>{freqLabel(r.frequency)} · {r.count} made</span>
                        {r.issueAs === "draft" ? <span className="rounded-full border px-2 py-0.5">Draft to check</span> : <>
                          {r.sendEmail && <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5"><Mail className="w-3 h-3" />Email</span>}
                          {r.sendWhatsApp && <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5"><MessageCircle className="w-3 h-3" />WhatsApp</span>}
                        </>}
                      </div>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}

// ── Editor ───────────────────────────────────────────────────────────────────

const blankItem = (): Item => ({ description: "", hsn: "", qty: "1", rate: "", gstRate: 18 });

export function RecurringEditor({ id }: { id: string | null }) {
  const router = useRouter();
  const sp = useSearchParams();
  const role = useInvoiceRole();
  const { confirm, dialog } = useConfirm();
  const [seller, setSeller] = useState<Seller | null>(null);
  const [rec, setRec] = useState<Rec | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  // form
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"person" | "business">("person");
  const [contactId, setContactId] = useState<string | null>(null);
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [cust, setCust] = useState({ customerName: "", customerGstin: "", customerAddress: "", customerPhone: "", customerEmail: "", placeOfSupply: "" });
  const [items, setItems] = useState<Item[]>([blankItem()]);
  const [notes, setNotes] = useState("");
  const [frequency, setFrequency] = useState<Frequency>("monthly");
  const [startDate, setStartDate] = useState("");
  const [ends, setEnds] = useState<"never" | "date" | "count">("never");
  const [endDate, setEndDate] = useState("");
  const [maxCount, setMaxCount] = useState("12");
  const [dueDays, setDueDays] = useState("7");
  const [issueAs, setIssueAs] = useState<"send" | "draft">("send");
  const [sendEmail, setSendEmail] = useState(true);
  const [sendWhatsApp, setSendWhatsApp] = useState(false);
  const [view, setView] = useState<"edit" | "preview">("edit");
  const [previewAt, setPreviewAt] = useState(0);
  const [docDefaults, setDocDefaults] = useState<{ terms: string; nextNo: string; assets?: InvoiceAssets }>({ terms: "", nextNo: "" });

  function fillTemplate(t: Tpl) {
    setContactId(t.contactId); setCompanyId(t.companyId); setKind(t.companyId ? "business" : "person");
    setCust({ customerName: t.customerName, customerGstin: t.customerGstin ?? "", customerAddress: t.customerAddress ?? "", customerPhone: t.customerPhone ?? "", customerEmail: t.customerEmail ?? "", placeOfSupply: t.placeOfSupply ?? "" });
    setItems(t.items.map((i) => ({ description: i.description, hsn: i.hsn ?? "", qty: String(i.qty), rate: rupees(i.rate), gstRate: i.gstRate })));
    setNotes(t.notes ?? "");
  }

  useEffect(() => {
    (async () => {
      const s = await api<{ seller: Seller; defaults: { dueDays: number; terms?: string; nextInvoicePreview?: string }; assets?: InvoiceAssets }>("/api/invoices/settings");
      if (s.ok) { setSeller(s.data.seller); setDocDefaults({ terms: s.data.defaults.terms ?? "", nextNo: s.data.defaults.nextInvoicePreview ?? "", assets: s.data.assets }); }
      setView("edit"); setPreviewAt(0);
      if (id) {
        const r = await api<Rec>(`/api/invoices/recurring/${id}`);
        if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Not found" }); setReady(true); return; }
        const x = r.data; setRec(x); setName(x.name); fillTemplate(x.template);
        setFrequency(x.frequency); setStartDate(x.startDate); setDueDays(String(x.dueDays)); setIssueAs(x.issueAs); setSendEmail(x.sendEmail); setSendWhatsApp(x.sendWhatsApp);
        setEnds(x.endDate ? "date" : x.maxCount ? "count" : "never"); setEndDate(x.endDate ?? ""); setMaxCount(String(x.maxCount ?? 12));
      } else {
        setRec(null); setName(""); setItems([{ ...blankItem(), description: "Services for {last_month}" }]); setStartDate(localToday());
        setDueDays(String(s.ok ? s.data.defaults.dueDays : 7)); setCust((c) => ({ ...c, placeOfSupply: s.ok ? s.data.seller.state : "" }));
        // "Make recurring" from an existing invoice copies its customer and items
        const from = sp.get("from");
        if (from) {
          const f = await api<InvoiceFull>(`/api/invoices/${from}`);
          if (f.ok) { fillTemplate(f.data as unknown as Tpl); setName(`${f.data.customerName}, ${f.data.items[0]?.description ?? "monthly"}`.slice(0, 80)); }
        }
      }
      setReady(true);
    })();
  }, [id, sp]);

  const template = useMemo(() => ({
    contactId, companyId, customerKind: kind, ...cust,
    customerGstin: cust.customerGstin || null, customerAddress: cust.customerAddress || null, customerPhone: cust.customerPhone || null, customerEmail: cust.customerEmail || null, placeOfSupply: cust.placeOfSupply || null,
    notes: notes || null,
    items: items.filter((i) => i.description.trim()).map((i) => ({ description: i.description.trim(), hsn: i.hsn || null, qty: Number(i.qty) || 0, rate: parseRupees(i.rate) ?? 0, gstRate: i.gstRate })),
  }), [contactId, companyId, kind, cust, notes, items]);
  const total = totalOf(template as unknown as Tpl, seller);
  const preview = useMemo(() => {
    if (!startDate) return [];
    let next = rec?.active ? rec.nextDate : startDate;
    const t = localToday();
    if (!rec) { let guard = 0; while (next < t && guard++ < 1000) next = advance(next, frequency, Number(startDate.slice(8, 10))); }
    return upcoming({ nextDate: next, frequency, startDate, endDate: ends === "date" ? endDate || null : null, maxCount: ends === "count" ? Number(maxCount) || null : null, count: rec?.count ?? 0 }, 4);
  }, [startDate, frequency, ends, endDate, maxCount, rec]);
  // The invoice exactly as it will be made on one of the next dates (period words filled in)
  const previewDoc = useMemo(() => {
    const on = preview[Math.min(previewAt, Math.max(0, preview.length - 1))] ?? startDate ?? localToday();
    const anchor = Number(startDate.slice(8, 10)) || 1;
    const mode = taxMode(seller?.state ?? "", cust.placeOfSupply ?? "", seller?.registered ?? true);
    const lines = items.filter((i) => i.description.trim()).map((i) => ({ description: fillPeriod(i.description.trim(), on, frequency, anchor), hsn: i.hsn || null, qty: Number(i.qty) || 0, unit: null, rate: parseRupees(i.rate) ?? 0, discountPct: 0, gstRate: mode === "none" ? 0 : i.gstRate }));
    const c = calcDoc(lines, mode);
    const due = on ? new Date(Date.parse(on + "T00:00:00Z") + (Number(dueDays) || 0) * 864e5).toISOString().slice(0, 10) : null;
    return {
      id: "preview", type: "invoice", number: docDefaults.nextNo || "(numbered when made)", status: "draft", displayStatus: "draft",
      customerName: cust.customerName || "Customer name", customerGstin: cust.customerGstin || null, customerAddress: cust.customerAddress || null, customerPhone: cust.customerPhone || null, customerEmail: cust.customerEmail || null,
      placeOfSupply: cust.placeOfSupply || seller?.state || null, taxMode: mode, issueDate: on, dueDate: due, notes: notes ? fillPeriod(notes, on, frequency, anchor) : null, terms: docDefaults.terms || null,
      seller: seller ?? ({} as Seller), subtotal: c.subtotal, discount: c.discount, taxable: c.taxable, cgst: c.cgst, sgst: c.sgst, igst: c.igst, roundOff: c.roundOff, total: c.total, paid: 0,
      items: lines.map((l, n) => ({ ...l, id: String(n), invoiceId: "", position: n })),
      payments: [], shipTo: null, poNumber: null, reverseCharge: false, irn: null, ackNo: null, ackDate: null, einvoiceQr: null,
    } as unknown as InvoiceFull;
  }, [preview, previewAt, startDate, seller, cust, items, frequency, dueDays, notes, docDefaults]);

  // The period buttons add their word where the cursor is, in the item last clicked
  const [focusItem, setFocusItem] = useState(0);
  const descRefs = useRef<(HTMLInputElement | null)[]>([]);
  function insertTag(tag: string) {
    const i = Math.min(focusItem, items.length - 1), el = descRefs.current[i];
    const cur = items[i]?.description ?? "";
    const at = el && document.activeElement === el ? el.selectionStart ?? cur.length : cur.length;
    const before = cur.slice(0, at), after = cur.slice(at);
    const text = `${before}${before && !before.endsWith(" ") ? " " : ""}${tag}${after && !after.startsWith(" ") ? " " : ""}${after}`;
    setItem(i, { description: text.slice(0, 500) });
    requestAnimationFrame(() => { if (el) { el.focus(); const p = (before + (before && !before.endsWith(" ") ? " " : "") + tag).length; el.setSelectionRange(p, p); } });
  }

  async function save() {
    setBusy(true); setMsg(null);
    const body = {
      name, template, frequency, startDate, endDate: ends === "date" ? endDate : null, maxCount: ends === "count" ? Number(maxCount) : null,
      dueDays: Number(dueDays), issueAs, sendEmail, sendWhatsApp, active: rec ? rec.active : true,
    };
    const r = await api<Rec>(id ? `/api/invoices/recurring/${id}` : "/api/invoices/recurring", { method: id ? "PATCH" : "POST", body: JSON.stringify(body) });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't save" }); return; }
    if (!id) { router.push(`/invoicing/recurring/${r.data.id}`); return; }
    setRec(r.data); setMsg({ ok: true, text: "Saved" });
  }
  async function setActive(active: boolean) {
    const r = await api<Rec>(`/api/invoices/recurring/${id}`, { method: "PATCH", body: JSON.stringify({ active }) });
    if (r.ok) { setRec(r.data); setMsg({ ok: true, text: active ? "Resumed" : "Paused: no invoices until you resume" }); } else setMsg({ ok: false, text: r.data.error ?? "Couldn't change it" });
  }
  async function runNow() {
    if (!rec || !(await confirm({ title: "Make the next invoice now?", body: `${issueAs === "send" ? `It's issued and ${[sendEmail && "emailed", sendWhatsApp && "sent on WhatsApp"].filter(Boolean).join(" and ") || "not sent anywhere"}` : "It's made as a draft for you to check"}. The schedule then moves on to the date after ${fmtDate(rec.nextDate)}.`, action: "Make it now" }))) return;
    setBusy(true);
    const r = await api<{ invoice: { id: string; number: string }; results: string[]; failed: boolean }>(`/api/invoices/recurring/${id}/run`, { method: "POST" });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't make it" }); return; }
    setMsg({ ok: !r.data.failed, text: `${r.data.invoice.number}: ${r.data.results.join(" · ")}` });
    const x = await api<Rec>(`/api/invoices/recurring/${id}`); if (x.ok) setRec(x.data);
  }
  async function remove() {
    if (!(await confirm({ title: `Delete “${rec?.name}”?`, body: "No more invoices will be made. Invoices already made stay in your list.", action: "Delete schedule", danger: true }))) return;
    const r = await api(`/api/invoices/recurring/${id}`, { method: "DELETE" });
    if (r.ok) router.push("/invoicing/recurring"); else setMsg({ ok: false, text: r.data.error ?? "Couldn't delete" });
  }

  if (role && role !== "accountant") return <div className="page flex-1 p-8 text-sm text-muted-foreground">Recurring invoices are for accountants and admins.</div>;
  if (!ready) return <div className="page flex-1 p-4 md:p-8"><div className="skeleton h-96 rounded-xl" /></div>;

  const L = (label: string, el: React.ReactNode, cls = "", hint?: string) => (
    <label className={`block space-y-1 ${cls}`}><span className="text-xs font-medium text-muted-foreground">{label}</span>{el}{hint && <span className="block text-[11px] text-muted-foreground">{hint}</span>}</label>
  );
  const card = "rounded-2xl border bg-card p-4 md:p-5 space-y-4";
  const setItem = (i: number, p: Partial<Item>) => setItems(items.map((x, j) => (j === i ? { ...x, ...p } : x)));

  return (
    <div className="page flex-1 overflow-y-auto">
      <div className="max-w-6xl mx-auto w-full p-4 md:p-8 space-y-5 pb-28 lg:pb-8">
        <Link href="/invoicing/recurring" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="w-4 h-4" /> Recurring invoices</Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold mr-auto">{id ? rec?.name : "New recurring invoice"}</h1>
          {rec && <span className={`text-xs font-medium rounded-full px-2.5 py-1 ${rec.active ? "bg-green-500/15 text-green-700 dark:text-green-300" : "bg-muted text-muted-foreground"}`}>{rec.active ? "Active" : "Paused"}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div role="tablist" aria-label="View" className="inline-flex rounded-lg border p-0.5">
            {([["edit", "Edit"], ["preview", "Preview"]] as const).map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => setView(k)} className={`px-3 py-1 rounded-md text-sm ${view === k ? "bg-foreground text-background font-medium" : "text-muted-foreground"}`}>{l}</button>
            ))}
          </div>
          {view === "preview" && preview.length > 0 && (
            <label className="flex items-center gap-2 text-sm text-muted-foreground whitespace-nowrap">Invoice made on
              <SelectField className={`${field} w-auto py-1`} value={previewAt} onChange={(e) => setPreviewAt(Number(e.target.value))}>
                {preview.map((d, i) => <option key={d} value={i}>{fmtDate(d)}</option>)}
              </SelectField></label>
          )}
        </div>

        <div className="grid lg:grid-cols-[minmax(0,1fr)_340px] gap-5 items-start">
          {view === "preview" && <div className="min-w-0 space-y-2">
            <InvoiceDocument doc={previewDoc} assets={docDefaults.assets} />
            <p className="text-xs text-muted-foreground">The invoice number is given when it&apos;s made; the one shown is the next in your series today.</p>
          </div>}
          <div className={`space-y-5 min-w-0 ${view === "preview" ? "hidden" : ""}`}>
            <section className={card}>
              {L("Name (for you)", <input className={field} value={name} maxLength={120} placeholder="e.g. Sharma Dental: monthly SEO retainer" onChange={(e) => setName(e.target.value)} />)}
            </section>

            <section className={card}>
              <h2 className="font-semibold">Customer</h2>
              <div role="tablist" aria-label="Bill to" className="inline-flex rounded-lg border p-0.5">
                {([["person", "Individual", User], ["business", "Business", Building2]] as const).map(([k, l, Icon]) => (
                  <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => { if (kind !== k) { setKind(k); setContactId(null); setCompanyId(null); } }}
                    className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-sm ${kind === k ? "bg-foreground text-background font-medium" : "text-muted-foreground"}`}><Icon className="w-3.5 h-3.5" />{l}</button>
                ))}
              </div>
              <CustomerPicker kind={kind} onPick={(c: Customer) => {
                setKind(c.kind); setContactId(c.kind === "person" ? c.id : null); setCompanyId(c.kind === "business" ? c.id : null);
                setCust({ customerName: c.billingName || c.name, customerGstin: c.gstin ?? "", customerAddress: billingAddressText(c), customerPhone: c.phone ?? "", customerEmail: c.email ?? "",
                  placeOfSupply: c.billingState || stateFromGstin(c.gstin) || cust.placeOfSupply });
              }} />
              <div className="grid sm:grid-cols-2 gap-3">
                {L(kind === "business" ? "Business name" : "Customer name", <input className={field} value={cust.customerName} maxLength={200} onChange={(e) => setCust({ ...cust, customerName: e.target.value })} />)}
                {L("GSTIN", <GstinField inputClassName={field} value={cust.customerGstin} filled={!!cust.customerName.trim() && !!cust.customerAddress.trim()} onChange={(v) => { const st = stateFromGstin(v); setCust({ ...cust, customerGstin: v, ...(st ? { placeOfSupply: st } : {}) }); }}
                  onFetched={(d) => setCust((c) => ({ ...c, customerName: c.customerName.trim() ? c.customerName : d.legalName || d.tradeName, customerAddress: gstAddressText(d) || c.customerAddress, placeOfSupply: d.state || c.placeOfSupply }))} />)}
                {L("Email", <input className={field} type="email" value={cust.customerEmail} onChange={(e) => setCust({ ...cust, customerEmail: e.target.value })} />, "", sendEmail && issueAs === "send" && !cust.customerEmail ? "Needed to email it automatically" : undefined)}
                {L("Phone (WhatsApp)", <input className={field} type="tel" value={cust.customerPhone} placeholder="With country code" onChange={(e) => setCust({ ...cust, customerPhone: e.target.value })} />, "", sendWhatsApp && issueAs === "send" && !cust.customerPhone ? "Needed to WhatsApp it automatically" : undefined)}
                {L("Billing address", <textarea className={field + " resize-y"} rows={3} value={cust.customerAddress} maxLength={500} onChange={(e) => setCust({ ...cust, customerAddress: e.target.value })} />, "sm:col-span-2")}
                {L("Place of supply", (
                  <SelectField className={field} value={cust.placeOfSupply} onChange={(e) => setCust({ ...cust, placeOfSupply: e.target.value })}>
                    <option value="">{seller?.state ? `Same as mine (${stateName(seller.state)})` : "Same as mine"}</option>
                    {GST_STATES.map((s) => <option key={s.code} value={s.code}>{s.name} ({s.code})</option>)}
                  </SelectField>
                ))}
              </div>
            </section>

            <section className={card}>
              <div><h2 className="font-semibold">Items</h2>
                <p className="text-xs text-muted-foreground">Words that change each time: click one to add it to the description you&apos;re editing. Use <b>Last month</b> when you bill after the work is done.</p>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {PERIOD_TAGS.map((t) => (
                    <button key={t.tag} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => insertTag(t.tag)}
                      className="rounded-full border px-2.5 py-1 text-xs hover:bg-muted" title={preview[0] ? `Next one: ${fillPeriod(t.tag, preview[0], frequency, Number(startDate.slice(8, 10)))}` : t.tag}>
                      + {t.label}{preview[0] && <span className="text-muted-foreground"> · {fillPeriod(t.tag, preview[0], frequency, Number(startDate.slice(8, 10)))}</span>}</button>
                  ))}
                </div></div>
              <ul className="space-y-3">
                {items.map((it, i) => (
                  <li key={i} className="rounded-xl border p-3 grid grid-cols-2 sm:grid-cols-[1fr_90px_70px_110px_80px_auto] gap-2 items-end">
                    {L("Description", <><input className={field} value={it.description} maxLength={500} onFocus={() => setFocusItem(i)} ref={(el) => { descRefs.current[i] = el; }}
                      onChange={(e) => setItem(i, { description: e.target.value })} /></>, "col-span-2 sm:col-span-1 min-w-0")}
                    {L("HSN/SAC", <input className={field} value={it.hsn} maxLength={20} onChange={(e) => setItem(i, { hsn: e.target.value })} />)}
                    {L("Qty", <input className={field} inputMode="decimal" value={it.qty} onChange={(e) => setItem(i, { qty: e.target.value })} />)}
                    {L("Price (₹)", <input className={field} inputMode="decimal" value={it.rate} placeholder="0" onChange={(e) => setItem(i, { rate: e.target.value })} />)}
                    {L("GST", <SelectField className={field} value={it.gstRate} onChange={(e) => setItem(i, { gstRate: Number(e.target.value) })}>{GST_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}</SelectField>)}
                    <button type="button" aria-label="Remove item" disabled={items.length === 1} onClick={() => setItems(items.filter((_, j) => j !== i))} className="p-2 rounded-lg hover:bg-muted disabled:opacity-30 justify-self-end"><X className="w-4 h-4" /></button>
                    {/\{\w+\}/.test(it.description) && preview[0] && <p className="col-span-full text-xs text-muted-foreground">Next one reads: “{fillPeriod(it.description, preview[0], frequency, Number(startDate.slice(8, 10)))}”</p>}
                  </li>
                ))}
              </ul>
              <button type="button" className={btnGhost} onClick={() => setItems([...items, blankItem()])}><Plus className="w-4 h-4" /> Add item</button>
              {L("Note on each invoice (optional)", <textarea className={field + " resize-y"} rows={2} value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Thank you for your business. Retainer for {last_month}." />)}
            </section>
          </div>

          <aside className="space-y-5 lg:sticky lg:top-4">
            <section className={card}>
              <div className="flex items-baseline justify-between"><h2 className="font-semibold">Each invoice</h2><span className="text-xl font-bold tabular-nums">{formatINR(total)}</span></div>
              <div className="grid grid-cols-2 gap-3">
                {L("How often", <SelectField className={field} value={frequency} onChange={(e) => setFrequency(e.target.value as Frequency)}>{FREQUENCIES.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</SelectField>, "col-span-2")}
                {L("First invoice", <input type="date" className={field} value={startDate} onChange={(e) => setStartDate(e.target.value)} />)}
                {L("Payment due in", <div className="flex items-center gap-1.5"><input className={field} inputMode="numeric" value={dueDays} onChange={(e) => setDueDays(e.target.value)} /><span className="text-sm text-muted-foreground">days</span></div>)}
                {L("Ends", <SelectField className={field} value={ends} onChange={(e) => setEnds(e.target.value as typeof ends)}><option value="never">Never (until paused)</option><option value="date">On a date</option><option value="count">After a number of invoices</option></SelectField>, "col-span-2")}
                {ends === "date" && L("Last date", <input type="date" className={field} value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} />, "col-span-2")}
                {ends === "count" && L("Number of invoices", <input className={field} inputMode="numeric" value={maxCount} onChange={(e) => setMaxCount(e.target.value)} />, "col-span-2")}
              </div>
              {preview.length > 0 && (
                <div className="rounded-xl bg-muted/50 p-3">
                  <p className="text-xs font-medium text-muted-foreground flex items-center gap-1"><CalendarClock className="w-3.5 h-3.5" /> Next invoices (from 9 am)</p>
                  <p className="text-sm mt-1">{preview.map((d) => fmtDate(d)).join(" · ")}</p>
                </div>
              )}
            </section>

            <section className={card}>
              <h2 className="font-semibold">When it&apos;s made</h2>
              <div className="space-y-2">
                {([["send", "Issue it and send to the customer", Send], ["draft", "Make a draft for me to check first", CalendarClock]] as const).map(([k, l, Icon]) => (
                  <label key={k} className={`flex items-center gap-2.5 rounded-xl border p-3 text-sm cursor-pointer ${issueAs === k ? "border-indigo-500 bg-indigo-50/60 dark:bg-indigo-950/30" : ""}`}>
                    <input type="radio" name="issueAs" checked={issueAs === k} onChange={() => setIssueAs(k)} /><Icon className="w-4 h-4 text-muted-foreground" />{l}
                  </label>
                ))}
              </div>
              {issueAs === "send" ? (
                <div className="space-y-2">
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={sendEmail} onChange={(e) => setSendEmail(e.target.checked)} /><Mail className="w-4 h-4 text-muted-foreground" /> Email it with the PDF</label>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={sendWhatsApp} onChange={(e) => setSendWhatsApp(e.target.checked)} /><MessageCircle className="w-4 h-4 text-muted-foreground" /> WhatsApp the link</label>
                  {sendWhatsApp && <p className="text-[11px] text-muted-foreground">WhatsApp only delivers a free-text message if the customer messaged you in the last 24 hours. Otherwise you get a notice to send it yourself.</p>}
                  <p className="text-[11px] text-muted-foreground">If sending fails you get a notification, and the invoice is still made.</p>
                </div>
              ) : <p className="text-xs text-muted-foreground">You get a notification with a link to check and send it.</p>}
            </section>

            <div className="flex flex-wrap gap-2">
              <button className={btnPrimary} disabled={busy} onClick={save}>{busy ? "Saving…" : id ? "Save changes" : "Start schedule"}</button>
              {rec && (rec.active
                ? <button className={btnGhost} onClick={() => setActive(false)}><Pause className="w-4 h-4" /> Pause</button>
                : <button className={btnGhost} onClick={() => setActive(true)}><Play className="w-4 h-4" /> Resume</button>)}
              {rec?.active && <button className={btnGhost} disabled={busy} onClick={runNow}><Send className="w-4 h-4" /> Make next one now</button>}
              {rec && <button className={btnGhost + " text-red-600 dark:text-red-400"} onClick={remove}><Trash2 className="w-4 h-4" /> Delete</button>}
            </div>

            {rec && (
              <section className={card}>
                <h2 className="font-semibold">Made so far · {rec.count}</h2>
                {rec.lastResult && <p className="text-xs text-muted-foreground">Last run: {rec.lastResult}</p>}
                {!rec.invoices?.length ? <p className="text-sm text-muted-foreground">None yet. The first is made on {fmtDate(rec.nextDate)}.</p> : (
                  <ul className="divide-y">
                    {rec.invoices.map((x) => (
                      <li key={x.id}><Link href={`/invoicing/invoices/${x.id}`} className="flex items-center gap-2 py-2 text-sm hover:bg-muted/40 -mx-2 px-2 rounded-lg">
                        <span className="font-medium text-indigo-600 mr-auto">{x.number}</span><span className="text-muted-foreground">{fmtDate(x.issueDate)}</span>
                        <span className="tabular-nums">{formatINR(x.total)}</span><StatusBadge status={x.status} />
                      </Link></li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </aside>
        </div>
      </div>
      {dialog}
      <Toast msg={msg} onClose={() => setMsg(null)} />
    </div>
  );
}
