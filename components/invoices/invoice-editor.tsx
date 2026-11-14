"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Download, Loader2, Mail, MessageCircle, Link2, Plus, Trash2, Receipt, CheckCircle2, Ban, ArrowRightCircle } from "lucide-react";
import { GST_RATES, GST_STATES, amountInWords, calcDoc, formatINR, parseRupees, stateFromGstin, stateName, taxMode } from "@/lib/gst";
import type { Seller } from "@/lib/invoice-db";
import { StatusBadge, fmtDate, api, btnGhost, btnPrimary, field, useInvoiceRole, type Doc } from "./shared";

type Item = { description: string; hsn: string; qty: string; unit: string; rate: string; discountPct: string; gstRate: string };
const blankItem = (): Item => ({ description: "", hsn: "", qty: "1", unit: "", rate: "", discountPct: "", gstRate: "18" });
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const METHODS = ["UPI", "Bank transfer", "Cash", "Cheque", "Card", "Other"];

type Contact = { id: string; name: string; phone: string | null; email: string | null; company: string | null };

export function InvoiceEditor({ id }: { id?: string }) {
  const router = useRouter();
  const sp = useSearchParams();
  const [seller, setSeller] = useState<(Seller & { }) | null>(null);
  const [defaults, setDefaults] = useState({ dueDays: 15, quoteDays: 15, terms: "", notes: "" });
  const [doc, setDoc] = useState<Doc | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [ready, setReady] = useState(false);

  // form state
  const [type, setType] = useState<"invoice" | "quote">(sp.get("type") === "quote" ? "quote" : "invoice");
  const [customerName, setCustomerName] = useState("");
  const [customerGstin, setCustomerGstin] = useState("");
  const [customerAddress, setCustomerAddress] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [contactId, setContactId] = useState<string | null>(null);
  const [leadId, setLeadId] = useState<string | null>(sp.get("leadId"));
  const [placeOfSupply, setPlace] = useState("");
  const [issueDate, setIssueDate] = useState(today());
  const [dueDate, setDueDate] = useState("");
  const [items, setItems] = useState<Item[]>([blankItem()]);
  const [notes, setNotes] = useState("");
  const [terms, setTerms] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const fill = useCallback((d: Doc) => {
    setType(d.type); setCustomerName(d.customerName); setCustomerGstin(d.customerGstin ?? ""); setCustomerAddress(d.customerAddress ?? "");
    setCustomerPhone(d.customerPhone ?? ""); setCustomerEmail(d.customerEmail ?? ""); setContactId(d.contactId); setLeadId(d.leadId);
    setPlace(d.placeOfSupply ?? ""); setIssueDate(d.issueDate); setDueDate(d.dueDate ?? ""); setNotes(d.notes ?? ""); setTerms(d.terms ?? "");
    setItems(d.items.map((i) => ({ description: i.description, hsn: i.hsn ?? "", qty: String(i.qty), unit: i.unit ?? "", rate: String(i.rate / 100), discountPct: i.discountPct ? String(i.discountPct) : "", gstRate: String(i.gstRate) })));
  }, []);

  useEffect(() => {
    (async () => {
      const s = await api<{ seller: Seller; defaults: typeof defaults }>("/api/invoices/settings");
      if (!s.ok) { setLoadErr(s.data.error ?? "Could not load"); setReady(true); return; }
      setSeller(s.data.seller); setDefaults(s.data.defaults);
      if (id) {
        const d = await api<Doc>(`/api/invoices/${id}`);
        if (!d.ok) setLoadErr(d.data.error ?? "Not found"); else { setDoc(d.data); fill(d.data); }
      } else {
        setPlace(s.data.seller.state); setTerms(s.data.defaults.terms); setNotes(s.data.defaults.notes);
        const t = sp.get("type") === "quote" ? "quote" : "invoice";
        setDueDate(addDays(today(), t === "quote" ? s.data.defaults.quoteDays : s.data.defaults.dueDays));
        const lid = sp.get("leadId");
        if (lid) {
          const l = await api<{ name: string; company: string | null; phone: string | null; email: string | null; contactId?: string | null }>(`/api/leads/${lid}`);
          if (l.ok) { setCustomerName(l.data.company || l.data.name); setCustomerPhone(l.data.phone ?? ""); setCustomerEmail(l.data.email ?? ""); setContactId(l.data.contactId ?? null); }
        }
      }
      setReady(true);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const role = useInvoiceRole();
  const viewer = role === "viewer";
  // Sales make quotes only
  useEffect(() => { if (role === "sales" && !id) setType("quote"); }, [role, id]);
  const locked = viewer || (!!doc && doc.status !== "draft");
  const mode = taxMode(seller?.state ?? "", placeOfSupply, seller?.registered ?? true);
  const totals = useMemo(() => calcDoc(items.map((i) => ({
    description: i.description, hsn: i.hsn, qty: Number(i.qty) || 0, unit: i.unit, rate: parseRupees(i.rate) ?? 0,
    discountPct: Number(i.discountPct) || 0, gstRate: Number(i.gstRate) || 0,
  })), mode), [items, mode]);

  const setItem = (i: number, patch: Partial<Item>) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  function body() {
    return {
      type, contactId, leadId, customerName, customerGstin, customerAddress, customerPhone, customerEmail, placeOfSupply, issueDate, dueDate: dueDate || null, notes, terms,
      items: items.map((i) => ({ description: i.description, hsn: i.hsn, qty: Number(i.qty), unit: i.unit, rate: parseRupees(i.rate) ?? 0, discountPct: Number(i.discountPct) || 0, gstRate: Number(i.gstRate) || 0 })),
    };
  }

  async function save() {
    setBusy(true); setMsg(null);
    const r = await api<Doc>(id ? `/api/invoices/${id}` : "/api/invoices", { method: id ? "PATCH" : "POST", body: JSON.stringify(body()) });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Could not save" }); return; }
    if (!id) { router.replace(`/invoicing/invoices/${r.data.id}`); return; }
    setDoc(r.data); fill(r.data); setMsg({ ok: true, text: "Saved" });
  }

  async function act(path: string, init: RequestInit, okText?: string) {
    setBusy(true); setMsg(null);
    const r = await api<Doc & { invoice?: Doc }>(`/api/invoices/${id}${path}`, init);
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Something went wrong" }); return null; }
    const next = (r.data.invoice ?? r.data) as Doc;
    if (next?.id === id) { setDoc(next); fill(next); }
    if (okText) setMsg({ ok: true, text: okText });
    return r.data;
  }

  async function convert() {
    const r = await act("/convert", { method: "POST" });
    if (r && (r as Doc).id) router.push(`/invoicing/invoices/${(r as Doc).id}`);
  }
  async function remove() {
    if (!confirm(`Delete ${doc?.number}? This can't be undone.`)) return;
    setBusy(true);
    const r = await api(`/api/invoices/${id}`, { method: "DELETE" });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: (r.data as { error?: string }).error ?? "Could not delete" }); return; }
    router.push("/invoicing/invoices");
  }

  if (!ready) return <div className="p-8"><div className="skeleton h-64 rounded-xl max-w-4xl mx-auto" /></div>;
  if (loadErr) return <div className="p-8 max-w-4xl mx-auto"><p role="alert" className="text-sm text-red-500">{loadErr}</p><Link href="/invoicing/invoices" className="text-sm text-indigo-600 hover:underline">Back to invoices</Link></div>;

  const label = type === "quote" ? "Quote" : "Invoice";
  const due = doc ? Math.max(0, doc.total - doc.paid) : 0;
  const readOnly = locked;

  return (
    <div className="page flex-1 overflow-y-auto">
      <div className="max-w-4xl mx-auto w-full p-4 md:p-8 space-y-5">
        <Link href="/invoicing/invoices" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="w-4 h-4" /> All invoices</Link>

        <div className="flex flex-wrap items-center gap-3">
          <div className="mr-auto min-w-0">
            <h1 className="text-2xl font-bold flex items-center gap-2 flex-wrap">
              {doc ? doc.number : `New ${label.toLowerCase()}`} {doc && <StatusBadge status={doc.displayStatus} />}
            </h1>
            {doc?.convertedToId && <p className="text-sm text-muted-foreground">Converted to an invoice. <Link className="text-indigo-600 hover:underline" href={`/invoicing/invoices/${doc.convertedToId}`}>Open it</Link></p>}
            {doc?.convertedFromId && <p className="text-sm text-muted-foreground">Made from a quote. <Link className="text-indigo-600 hover:underline" href={`/invoicing/invoices/${doc.convertedFromId}`}>Open it</Link></p>}
          </div>
          {doc && (
            <a className={btnGhost} href={`/api/invoices/${doc.id}/pdf`} target="_blank" rel="noreferrer"><Download className="w-4 h-4" /> PDF</a>
          )}
        </div>

        {!seller?.name && (
          <div role="alert" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
            Your business name and GSTIN aren&apos;t set yet, so documents will print without them. <Link href="/settings#invoice" className="font-medium text-indigo-600 hover:underline">Add them in Settings → Invoicing</Link>.
          </div>
        )}

        {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-green-600" : "text-red-500"}`}>{msg.text}</p>}

        {doc && !viewer && <Actions doc={doc} busy={busy} due={due} act={act} convert={convert} remove={remove} canConvert={role === "accountant"} />}

        <fieldset disabled={readOnly} className="space-y-5 min-w-0">
          <section className="rounded-xl border bg-card p-4 md:p-5 space-y-4">
            <h2 className="font-semibold">Customer</h2>
            {!readOnly && <ContactPicker onPick={(c) => { setCustomerName(c.company || c.name); setCustomerPhone(c.phone ?? ""); setCustomerEmail(c.email ?? ""); setContactId(c.id); }} />}
            <div className="grid sm:grid-cols-2 gap-3">
              <L label="Customer name *"><input className={field} value={customerName} onChange={(e) => setCustomerName(e.target.value)} maxLength={200} /></L>
              <L label="Customer GSTIN (optional)"><input className={field} value={customerGstin} placeholder="27AAPFU0939F1ZV"
                onChange={(e) => { const v = e.target.value.toUpperCase(); setCustomerGstin(v); const st = stateFromGstin(v); if (st) setPlace(st); }} maxLength={15} /></L>
              <L label="Phone"><input className={field} value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="+91 …" /></L>
              <L label="Email"><input className={field} type="email" value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} /></L>
              <L label="Billing address" wide><textarea className={field + " resize-y"} rows={2} value={customerAddress} onChange={(e) => setCustomerAddress(e.target.value)} maxLength={500} /></L>
            </div>
          </section>

          <section className="rounded-xl border bg-card p-4 md:p-5 space-y-4">
            <h2 className="font-semibold">{label} details</h2>
            <div className="grid sm:grid-cols-4 gap-3">
              <L label="Type"><select className={field} value={type} onChange={(e) => setType(e.target.value as "invoice" | "quote")} disabled={!!doc}>{role !== "sales" && <option value="invoice">Tax invoice</option>}<option value="quote">Quote</option></select></L>
              <L label="Date"><input type="date" className={field} value={issueDate} onChange={(e) => setIssueDate(e.target.value)} /></L>
              <L label={type === "quote" ? "Valid until" : "Due date"}><input type="date" className={field} value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></L>
              <L label="Place of supply">
                <select className={field} value={placeOfSupply} onChange={(e) => setPlace(e.target.value)}>
                  <option value="">Same as mine</option>
                  {GST_STATES.map((s) => <option key={s.code} value={s.code}>{s.name} ({s.code})</option>)}
                </select>
              </L>
            </div>
            {seller?.registered !== false && (
              <p className="text-xs text-muted-foreground">
                {mode === "inter" ? `Supply to ${stateName(placeOfSupply)}: IGST applies.` : seller?.state ? `Within ${stateName(seller.state)}: CGST + SGST apply.` : "Set your state in Settings → Invoicing to switch between CGST/SGST and IGST."}
              </p>
            )}
          </section>

          <section className="rounded-xl border bg-card p-4 md:p-5 space-y-3">
            <h2 className="font-semibold">Items</h2>
            <ul className="space-y-3">
              {items.map((it, i) => {
                const line = totals.lines[i];
                return (
                  <li key={i} className="rounded-lg border p-3 space-y-2 bg-background/50">
                    <div className="grid grid-cols-12 gap-2">
                      <div className="col-span-12 md:col-span-7"><L label="Description *"><input className={field} value={it.description} onChange={(e) => setItem(i, { description: e.target.value })} maxLength={500} /></L></div>
                      <div className="col-span-6 md:col-span-3"><L label="HSN / SAC"><input className={field} value={it.hsn} onChange={(e) => setItem(i, { hsn: e.target.value })} maxLength={20} /></L></div>
                      <div className="col-span-6 md:col-span-2"><L label="GST %"><select className={field} value={it.gstRate} onChange={(e) => setItem(i, { gstRate: e.target.value })} disabled={mode === "none"}>
                        {[...new Set([...GST_RATES, Number(it.gstRate)])].sort((a, b) => a - b).map((r) => <option key={r} value={r}>{r}%</option>)}</select></L></div>
                      <div className="col-span-4 md:col-span-2"><L label="Qty"><input className={field} inputMode="decimal" value={it.qty} onChange={(e) => setItem(i, { qty: e.target.value })} /></L></div>
                      <div className="col-span-4 md:col-span-2"><L label="Unit"><input className={field} value={it.unit} placeholder="nos, hrs" onChange={(e) => setItem(i, { unit: e.target.value })} maxLength={20} /></L></div>
                      <div className="col-span-4 md:col-span-3"><L label="Price (₹)"><input className={field} inputMode="decimal" value={it.rate} onChange={(e) => setItem(i, { rate: e.target.value })} /></L></div>
                      <div className="col-span-6 md:col-span-2"><L label="Discount %"><input className={field} inputMode="decimal" value={it.discountPct} onChange={(e) => setItem(i, { discountPct: e.target.value })} /></L></div>
                      <div className="col-span-6 md:col-span-3 flex items-end justify-between gap-2">
                        <div><p className="text-xs text-muted-foreground">Line total</p><p className="font-medium tabular-nums">{formatINR(line?.total ?? 0)}</p></div>
                        {!readOnly && items.length > 1 && <button type="button" aria-label="Remove item" className="p-2 rounded-lg text-muted-foreground hover:text-red-500 hover:bg-muted" onClick={() => setItems((xs) => xs.filter((_, j) => j !== i))}><Trash2 className="w-4 h-4" /></button>}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
            {!readOnly && <button type="button" className={btnGhost} onClick={() => setItems((xs) => [...xs, blankItem()])}><Plus className="w-4 h-4" /> Add item</button>}
          </section>
        </fieldset>

        <div className="grid md:grid-cols-2 gap-5">
          <section className="space-y-3">
            <L label="Notes (shown to the customer)"><textarea className={field + " resize-y"} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} /></L>
            <L label="Terms & conditions"><textarea className={field + " resize-y"} rows={3} value={terms} onChange={(e) => setTerms(e.target.value)} maxLength={2000} /></L>
            {locked && !viewer && <button className={btnGhost} disabled={busy} onClick={save}>Save notes &amp; terms</button>}
          </section>
          <section className="rounded-xl border bg-card p-4 space-y-1.5 text-sm h-fit">
            <Row k="Subtotal" v={formatINR(totals.subtotal)} />
            {totals.discount > 0 && <Row k="Discount" v={"−" + formatINR(totals.discount)} />}
            {mode !== "none" && <Row k="Taxable value" v={formatINR(totals.taxable)} />}
            {mode === "intra" && <><Row k="CGST" v={formatINR(totals.cgst)} /><Row k="SGST" v={formatINR(totals.sgst)} /></>}
            {mode === "inter" && <Row k="IGST" v={formatINR(totals.igst)} />}
            {totals.roundOff !== 0 && <Row k="Round off" v={(totals.roundOff < 0 ? "−" : "") + formatINR(Math.abs(totals.roundOff))} />}
            <div className="border-t pt-2 mt-1 flex justify-between font-semibold text-base"><span>Total</span><span className="tabular-nums">{formatINR(totals.total)}</span></div>
            <p className="text-xs text-muted-foreground">{amountInWords(totals.total)}</p>
            {doc && doc.type === "invoice" && doc.paid > 0 && <><Row k="Paid" v={"−" + formatINR(doc.paid)} /><div className="flex justify-between font-semibold"><span>Balance due</span><span className="tabular-nums">{formatINR(due)}</span></div></>}
          </section>
        </div>

        {doc && doc.type === "invoice" && doc.status !== "draft" && !viewer && <Payments doc={doc} act={act} busy={busy} />}

        {!readOnly && (
          <div className="flex flex-wrap gap-2 sticky bottom-0 bg-background/90 backdrop-blur py-3 border-t">
            <button className={btnPrimary} disabled={busy} onClick={save}>{busy && <Loader2 className="w-4 h-4 animate-spin" />} {id ? "Save changes" : `Create ${label.toLowerCase()}`}</button>
            {doc && <button className={btnGhost + " text-red-500 ml-auto"} disabled={busy} onClick={remove}><Trash2 className="w-4 h-4" /> Delete draft</button>}
          </div>
        )}
        {doc && <p className="text-xs text-muted-foreground">Created {fmtDate(doc.createdAt.slice(0, 10))}{doc.sentAt ? ` · first sent ${fmtDate(doc.sentAt.slice(0, 10))}` : ""}. Once a document is sent its items and amounts are locked; cancel it and make a new one to change them.</p>}
      </div>
    </div>
  );
}

const L = ({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) => (
  <label className={`block space-y-1 ${wide ? "sm:col-span-2" : ""}`}><span className="text-xs font-medium text-muted-foreground">{label}</span>{children}</label>
);
const Row = ({ k, v }: { k: string; v: string }) => <div className="flex justify-between text-muted-foreground"><span>{k}</span><span className="tabular-nums text-foreground">{v}</span></div>;

function ContactPicker({ onPick }: { onPick: (c: Contact) => void }) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Contact[]>([]);
  useEffect(() => {
    if (q.trim().length < 2) { setRows([]); return; }
    const t = setTimeout(async () => {
      const r = await api<{ contacts: Contact[] }>(`/api/contacts?q=${encodeURIComponent(q.trim())}&limit=6`);
      setRows(r.ok ? r.data.contacts : []);
    }, 200);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <div className="relative">
      <input className={field} placeholder="Search your contacts to fill the customer in…" value={q} onChange={(e) => setQ(e.target.value)} />
      {rows.length > 0 && (
        <ul className="absolute z-10 mt-1 w-full rounded-lg border bg-popover shadow-lg overflow-hidden">
          {rows.map((c) => (
            <li key={c.id}><button type="button" className="w-full text-left px-3 py-2 text-sm hover:bg-muted" onClick={() => { onPick(c); setQ(""); setRows([]); }}>
              <span className="font-medium">{c.name}</span><span className="text-muted-foreground">{c.company ? ` · ${c.company}` : ""}{c.phone ? ` · ${c.phone}` : ""}</span>
            </button></li>
          ))}
        </ul>
      )}
    </div>
  );
}

type Act = (path: string, init: RequestInit, okText?: string) => Promise<(Doc & { link?: string; waLink?: string }) | null>;

function Actions({ doc, busy, due, act, convert, remove, canConvert }: { doc: Doc; busy: boolean; due: number; act: Act; convert: () => void; remove: () => void; canConvert: boolean }) {
  const [panel, setPanel] = useState<"" | "send">("");
  const isQuote = doc.type === "quote";
  const post = (path: string, payload: unknown, ok?: string) => act(path, { method: "POST", body: JSON.stringify(payload) }, ok);
  void remove;
  return (
    <section className="rounded-xl border bg-card p-3 flex flex-wrap items-center gap-2">
      <button className={btnPrimary} disabled={busy || doc.status === "cancelled"} onClick={() => setPanel(panel === "send" ? "" : "send")}><Mail className="w-4 h-4" /> Send</button>
      {isQuote && canConvert && !doc.convertedToId && doc.status !== "rejected" && doc.status !== "draft" && <button className={btnGhost} disabled={busy} onClick={convert}><ArrowRightCircle className="w-4 h-4" /> Convert to invoice</button>}
      {isQuote && doc.status === "sent" && <>
        <button className={btnGhost} disabled={busy} onClick={() => post("/status", { status: "accepted" }, "Marked accepted")}><CheckCircle2 className="w-4 h-4" /> Mark accepted</button>
        <button className={btnGhost} disabled={busy} onClick={() => post("/status", { status: "rejected" }, "Marked declined")}><Ban className="w-4 h-4" /> Declined</button>
      </>}
      {!isQuote && doc.status === "draft" && <button className={btnGhost} disabled={busy} onClick={() => post("/status", { status: "sent" }, "Marked as sent")}>Mark as sent</button>}
      {!isQuote && doc.status === "sent" && doc.payments.length === 0 && <button className={btnGhost} disabled={busy} onClick={() => post("/status", { status: "draft" }, "Back to draft. You can edit it again.")}>Edit again</button>}
      {!isQuote && doc.status !== "cancelled" && doc.status !== "paid" && doc.status !== "draft" && <button className={btnGhost + " text-red-500"} disabled={busy} onClick={() => confirm(`Cancel ${doc.number}?`) && post("/status", { status: "cancelled" }, "Cancelled")}><Ban className="w-4 h-4" /> Cancel invoice</button>}
      {!isQuote && due > 0 && doc.status !== "draft" && doc.status !== "cancelled" && <span className="ml-auto text-sm text-muted-foreground">Balance due <b className="text-foreground tabular-nums">{formatINR(due)}</b></span>}
      {panel === "send" && <SendPanel doc={doc} act={act} busy={busy} />}
    </section>
  );
}

function SendPanel({ doc, act, busy }: { doc: Doc; act: Act; busy: boolean }) {
  const [email, setEmail] = useState(doc.customerEmail ?? "");
  const [phone, setPhone] = useState(doc.customerPhone ?? "");
  const [out, setOut] = useState<{ link?: string; waLink?: string; note?: string } | null>(null);
  async function send(channel: "email" | "whatsapp" | "link") {
    const r = await act("/send", { method: "POST", body: JSON.stringify({ channel, to: channel === "email" ? email : channel === "whatsapp" ? phone : undefined }) }, channel === "email" ? "Email sent" : channel === "whatsapp" ? "WhatsApp message sent" : "Marked as sent");
    if (r) { setOut({ link: r.link, waLink: r.waLink }); if (channel === "link" && r.link) navigator.clipboard?.writeText(r.link).then(() => setOut({ link: r.link, note: "Link copied" })).catch(() => {}); }
  }
  return (
    <div className="basis-full border-t pt-3 mt-1 grid md:grid-cols-2 gap-3">
      <div className="space-y-2">
        <p className="text-sm font-medium flex items-center gap-1.5"><Mail className="w-4 h-4" /> Email the PDF</p>
        <input className={field} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="customer@example.com" />
        <button className={btnPrimary} disabled={busy || !email} onClick={() => send("email")}>Send email</button>
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium flex items-center gap-1.5"><MessageCircle className="w-4 h-4" /> WhatsApp the link</p>
        <input className={field} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98765 43210" />
        <div className="flex flex-wrap gap-2">
          <button className={btnPrimary} disabled={busy || !phone} onClick={() => send("whatsapp")}>Send on WhatsApp</button>
          {out?.waLink && <a className={btnGhost} href={out.waLink} target="_blank" rel="noreferrer">Open in WhatsApp</a>}
        </div>
        <p className="text-xs text-muted-foreground">Sends from your WhatsApp Business number. It only delivers within 24 hours of their last message; otherwise use “Open in WhatsApp”.</p>
      </div>
      <div className="md:col-span-2 flex flex-wrap items-center gap-2">
        <button className={btnGhost} disabled={busy} onClick={() => send("link")}><Link2 className="w-4 h-4" /> Copy customer link</button>
        {out?.link && <input readOnly className={field + " flex-1 min-w-[220px]"} value={out.link} onFocus={(e) => e.currentTarget.select()} />}
        {out?.note && <span className="text-sm text-green-600">{out.note}</span>}
      </div>
    </div>
  );
}

function Payments({ doc, act, busy }: { doc: Doc; act: Act; busy: boolean }) {
  const due = Math.max(0, doc.total - doc.paid);
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(today());
  const [method, setMethod] = useState("UPI");
  const [reference, setReference] = useState("");
  const canPay = doc.status !== "cancelled" && due > 0;
  async function add() {
    const p = amount.trim() ? parseRupees(amount) : due;
    if (!p || p <= 0) return;
    const r = await act("/payments", { method: "POST", body: JSON.stringify({ amount: p, paidOn, method, reference }) }, "Payment recorded");
    if (r) { setAmount(""); setReference(""); }
  }
  return (
    <section className="rounded-xl border bg-card p-4 md:p-5 space-y-3">
      <h2 className="font-semibold flex items-center gap-2"><Receipt className="w-4 h-4" /> Payments</h2>
      {doc.payments.length === 0 ? <p className="text-sm text-muted-foreground">No payments recorded yet.</p> : (
        <ul className="divide-y text-sm">
          {doc.payments.map((p) => (
            <li key={p.id} className="py-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-medium tabular-nums">{formatINR(p.amount)}</span>
              <span className="text-muted-foreground">{fmtDate(p.paidOn)}{p.method ? ` · ${p.method}` : ""}{p.reference ? ` · ${p.reference}` : ""}</span>
              <button className="ml-auto text-xs text-muted-foreground hover:text-red-500" disabled={busy}
                onClick={() => confirm("Remove this payment?") && act(`/payments?paymentId=${p.id}`, { method: "DELETE" }, "Payment removed")}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      {canPay && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2 items-end">
          <L label={`Amount (₹) — blank = ${formatINR(due)}`}><input className={field} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={String(due / 100)} /></L>
          <L label="Received on"><input type="date" className={field} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} /></L>
          <L label="Method"><select className={field} value={method} onChange={(e) => setMethod(e.target.value)}>{METHODS.map((m) => <option key={m}>{m}</option>)}</select></L>
          <L label="Reference"><input className={field} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UTR / cheque no." maxLength={100} /></L>
          <button className={btnPrimary} disabled={busy} onClick={add}>Record payment</button>
        </div>
      )}
    </section>
  );
}
