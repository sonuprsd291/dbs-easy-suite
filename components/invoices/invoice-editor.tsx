"use client";

import { InvoiceAi } from "@/components/invoices/invoice-ai";
import { rememberRecordOrder, useShortcutActions } from "@/components/shortcuts/shortcuts";
import { localToday } from "@/lib/business-date";
import { GstinField, gstAddressText } from "@/components/ui/gst-fetch";
import { checkInvoice } from "@/lib/invoice-compliance";
import { upiLink } from "@/lib/upi";
import { InvoiceDocument, type InvoiceAssets } from "./invoice-document";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { billingAddressText, type Billing } from "@/lib/billing";
import Link from "next/link";
import { MAX_INVOICE_RECIPIENTS, parseInvoiceRecipients } from "@/lib/invoice-recipients";
import { ShareInChat } from "@/components/team-chat/share-in-chat";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft, ArrowRightCircle, Ban, Bookmark, CheckCircle2, Copy, Download, Link2, Loader2, Mail, MessageCircle, MoreHorizontal, Plus, Receipt, Send, Trash2, Undo2, X, User, Building2, Archive, ArchiveRestore, Repeat, ShieldAlert, ShieldCheck,
} from "lucide-react";
import { GST_STATES, OLD_GST_RATES, rateChoices, amountInWords, calcDoc, formatINR, parseRupees, stateFromGstin, stateName, taxMode, type TaxMode } from "@/lib/gst";
import type { Seller } from "@/lib/invoice-db";
import { docLabel, gstNumbered, isDocType, isEstimate, takesPayment, type DocType } from "@/lib/invoice-types";
import { StatusBadge, fmtDate, api, btnGhost, btnPrimary, field, useInvoiceRole, useConfirm, Toast, Portal, type Doc } from "./shared";
import { UNITS, cleanUnit } from "@/lib/units";
import { SelectField } from "@/components/ui/select-field";

type Item = { description: string; hsn: string; qty: string; unit: string; rate: string; discountPct: string; gstRate: string };
const blankItem = (gst = "18"): Item => ({ description: "", hsn: "", qty: "1", unit: "", rate: "", discountPct: "", gstRate: gst });
const today = () => localToday();
const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const METHODS = ["UPI", "Bank transfer", "Cash", "Cheque", "Card", "Other"];
/** Payment terms as in Zoho, so moved-over customers keep the same choices. */
const PAY_TERMS: [string, string][] = [["0", "Due on receipt"], ["15", "Net 15"], ["30", "Net 30"], ["45", "Net 45"], ["60", "Net 60"], ["eom", "Due end of the month"], ["eonm", "Due end of next month"]];
const endOfMonth = (d: string, add: number) => { const t = new Date(d + "T00:00:00Z"); return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1 + add, 0)).toISOString().slice(0, 10); };
function dueFor(issue: string, term: string): string | null {
  if (term === "eom") return endOfMonth(issue, 0);
  if (term === "eonm") return endOfMonth(issue, 1);
  return /^\d+$/.test(term) ? addDays(issue, Number(term)) : null;
}
function termsFor(issue: string, due: string): string {
  if (!due) return "custom";
  return PAY_TERMS.find(([v]) => dueFor(issue, v) === due)?.[0] ?? "custom";
}
const toItems = (d: Doc): Item[] => d.items.map((i) => ({ description: i.description, hsn: i.hsn ?? "", qty: String(i.qty), unit: cleanUnit(i.unit) ?? "", rate: String(i.rate / 100), discountPct: i.discountPct ? String(i.discountPct) : "", gstRate: String(i.gstRate) }));

/** A person (Contact) or a business (Company): same billing details either way. */
export type Customer = Billing & { kind: "person" | "business"; id: string; name: string; phone: string | null; email: string | null; company?: string | null };
type SavedItem = { id: string; name: string; hsn: string | null; unit: string | null; rate: number; gstRate: number };
type Msg = { ok: boolean; text: string; link?: string } | null;

export function InvoiceEditor({ id }: { id?: string }) {
  const router = useRouter();
  const sp = useSearchParams();
  const role = useInvoiceRole();
  const { user: me } = useCurrentUser();
  const isAdmin = me?.role === "admin";
  const viewer = role === "viewer";
  const { confirm, dialog } = useConfirm();
  const [seller, setSeller] = useState<Seller | null>(null);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [ready, setReady] = useState(false);

  // form state
  const typeParam = (): DocType => { const t = sp.get("type"); return isDocType(t) ? t : "invoice"; };
  const [type, setType] = useState<DocType>(typeParam);
  // Advance receipt made against a proforma or quote (?type=receipt&from=…)
  const [againstId, setAgainstId] = useState<string | null>(null);
  const [advOn, setAdvOn] = useState(false);
  // Advance receipt: what the customer paid, GST included; the line's price is worked out from it
  const [received, setReceived] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerGstin, setCustomerGstin] = useState("");
  const [customerAddress, setCustomerAddress] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [contactId, setContactId] = useState<string | null>(null);
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [kind, setKind] = useState<"person" | "business">("person");
  const [leadId, setLeadId] = useState<string | null>(sp.get("leadId"));
  const linkUrl = useRef<string | null>(null);
  const [placeOfSupply, setPlace] = useState("");
  const [issueDate, setIssueDate] = useState(today());
  const [dueDate, setDueDate] = useState("");
  const [items, setItems] = useState<Item[]>([blankItem()]);
  const [notes, setNotes] = useState("");
  const [terms, setTerms] = useState("");
  const [shipTo, setShipTo] = useState("");
  const [otherShip, setOtherShip] = useState(false);
  const [poNumber, setPoNumber] = useState("");
  // Branch issuing the invoice (its own name, address, bank, UPI and stamp print on it)
  const [branchId, setBranchId] = useState<string>("");
  const [branches, setBranches] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => { fetch("/api/branches").then((r) => (r.ok ? r.json() : { branches: [] })).then((d) => setBranches(d.branches ?? [])).catch(() => {}); }, []);
  const [number, setNumber] = useState("");
  const [discOn, setDiscOn] = useState(false);
  const [nextNo, setNextNo] = useState<Record<DocType, string>>({ invoice: "", quote: "", proforma: "", receipt: "" });
  const [reverseCharge, setReverseCharge] = useState(false);
  const [einv, setEinv] = useState({ irn: "", ackNo: "", ackDate: "", einvoiceQr: "" });
  const [assets, setAssets] = useState<InvoiceAssets>({ logo: "", signature: "" });
  const [view, setView] = useState<"edit" | "preview">("edit");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [sendOpen, setSendOpen] = useState(false);
  const [editNotes, setEditNotes] = useState(false);
  const [catalog, setCatalog] = useState<SavedItem[]>([]);
  const loadCatalog = useCallback(() => { api<{ items: SavedItem[] }>("/api/invoices/items").then((r) => { if (r.ok) setCatalog(r.data.items); }); }, []);
  useEffect(() => { loadCatalog(); }, [loadCatalog]);
  const [saved, setSaved] = useState("");
  const payRef = useRef<HTMLDivElement>(null);

  const fill = useCallback((d: Doc) => {
    setType(d.type); setCustomerName(d.customerName); setCustomerGstin(d.customerGstin ?? ""); setCustomerAddress(d.customerAddress ?? "");
    setCustomerPhone(d.customerPhone ?? ""); setCustomerEmail(d.customerEmail ?? ""); setContactId(d.contactId); setCompanyId(d.companyId); setKind(d.companyId ? "business" : "person"); setLeadId(d.leadId);
    setPlace(d.placeOfSupply ?? ""); setIssueDate(d.issueDate); setDueDate(d.dueDate ?? ""); setNotes(d.notes ?? ""); setTerms(d.terms ?? "");
    setItems(toItems(d));
    setShipTo(d.shipTo ?? ""); setOtherShip(!!d.shipTo); setPoNumber(d.poNumber ?? ""); setReverseCharge(!!d.reverseCharge); setNumber(d.number); setBranchId((d as { branchId?: string | null }).branchId ?? "");
    setEinv({ irn: d.irn ?? "", ackNo: d.ackNo ?? "", ackDate: d.ackDate ?? "", einvoiceQr: d.einvoiceQr ?? "" });
  }, []);

  useEffect(() => {
    setReady(false); // don't snapshot "saved" until the form is filled again
    (async () => {
      const s = await api<{ seller: Seller; defaults: { dueDays: number; quoteDays: number; terms: string; notes: string; nextInvoicePreview?: string; nextQuotePreview?: string; nextProformaPreview?: string; nextReceiptPreview?: string; advances?: boolean }; assets: InvoiceAssets }>("/api/invoices/settings");
      if (!s.ok) { setLoadErr(s.data.error ?? "Could not load"); setReady(true); return; }
      setSeller(s.data.seller); if (s.data.assets) setAssets(s.data.assets); setView("edit");
      setNextNo({ invoice: s.data.defaults.nextInvoicePreview ?? "", quote: s.data.defaults.nextQuotePreview ?? "", proforma: s.data.defaults.nextProformaPreview ?? "", receipt: s.data.defaults.nextReceiptPreview ?? "" });
      setAdvOn(!!s.data.defaults.advances); setReceived(""); setAgainstId(null);
      setSaved(""); setMsg(null); setSendOpen(false); setEditNotes(false);
      if (id) {
        const d = await api<Doc>(`/api/invoices/${id}`);
        if (!d.ok) setLoadErr(d.data.error ?? "Not found"); else { setLoadErr(""); setDoc(d.data); fill(d.data); }
      } else {
        // Next keeps visited pages alive, so a "new" form must start clean every time it's opened
        const t = typeParam();
        const dueFrom = (base: string) => (t === "receipt" ? "" : addDays(base, isEstimate(t) ? s.data.defaults.quoteDays : s.data.defaults.dueDays));
        setDoc(null); setType(t); setCustomerName(""); setCustomerGstin(""); setCustomerAddress(""); setCustomerPhone(""); setCustomerEmail("");
        setContactId(null); setCompanyId(null); setKind("person"); setLeadId(sp.get("leadId")); setIssueDate(today()); setItems([blankItem()]);
        setShipTo(""); setOtherShip(false); setPoNumber(""); setNumber(""); setReverseCharge(false); setEinv({ irn: "", ackNo: "", ackDate: "", einvoiceQr: "" });
        setPlace(s.data.seller.state); setTerms(s.data.defaults.terms); setNotes(s.data.defaults.notes);
        setDueDate(dueFrom(today()));
        const from = sp.get("from");
        if (from) {
          // Duplicate: same customer and items, fresh dates
          const d = await api<Doc>(`/api/invoices/${from}`);
          if (d.ok) {
            fill(d.data); setType(t); setIssueDate(today());
            setDueDate(dueFrom(today()));
            if (t === "receipt" && isEstimate(d.data.type)) {
              // Advance against a proforma / quote: one line for the advance, at the first item's SAC and GST rate
              setAgainstId(d.data.id); setNumber("");
              const first = d.data.items[0];
              setItems([{ ...blankItem(String(first?.gstRate ?? 18)), description: `Advance against ${d.data.type === "proforma" ? "proforma invoice" : "quote"} ${d.data.number}`, hsn: first?.hsn ?? "" }]);
            }
          }
        }
        const pid = sp.get("project");
        if (pid) {
          // From a finished project: the client and one line named after the project; the price is filled in by hand
          const r = await api<{ project: { name: string; clientName: string | null }; client: (Billing & { id: string; name: string; company: string | null; phone: string | null; email: string | null }) | null }>(`/api/projects/${pid}`);
          if (r.ok) {
            const c = r.data.client;
            setCustomerName(c ? c.billingName || c.company || c.name : r.data.project.clientName ?? "");
            if (c) {
              setContactId(c.id); setCustomerPhone(c.phone ?? ""); setCustomerEmail(c.email ?? ""); setCustomerGstin(c.gstin ?? ""); setCustomerAddress(billingAddressText(c));
              const st = c.billingState || stateFromGstin(c.gstin); if (st) setPlace(st);
            }
            setItems([{ ...blankItem(), description: r.data.project.name }]);
          }
        }
        // Lines handed over by another screen (e.g. a repair job's parts), used once
        if (sp.get("prefill")) {
          try {
            const raw = sessionStorage.getItem("invoice.prefill");
            sessionStorage.removeItem("invoice.prefill");
            const pre = raw ? JSON.parse(raw) as { lines?: { description: string; qty: number; rate: number; hsn?: string }[]; notes?: string; linkUrl?: string } : null;
            // The screen that sent these lines wants to know the new invoice's id once it's saved
            linkUrl.current = typeof pre?.linkUrl === "string" && pre.linkUrl.startsWith("/api/") ? pre.linkUrl : null;
            if (pre?.lines?.length) setItems(pre.lines.slice(0, 100).map((l) => ({ ...blankItem(), description: String(l.description).slice(0, 500), qty: String(Number(l.qty) || 1), rate: l.rate ? String(l.rate) : "", hsn: l.hsn ?? "" })));
            if (pre?.notes) setNotes(String(pre.notes).slice(0, 1000));
          } catch { /* nothing to pre-fill */ }
        }
        const lid = sp.get("leadId");
        if (lid) {
          const l = await api<{ name: string; company: string | null; phone: string | null; email: string | null; contactId?: string | null; branchId?: string | null }>(`/api/leads/${lid}`);
          if (l.ok) { setCustomerName(l.data.company || l.data.name); setCustomerPhone(l.data.phone ?? ""); setCustomerEmail(l.data.email ?? ""); setContactId(l.data.contactId ?? null); if (l.data.branchId) setBranchId(l.data.branchId); }
        }
        // From a person's or business's page in Contacts
        const pc = sp.get("contact"), pco = sp.get("company");
        if (pc || pco) {
          const r = await api<{ contact?: Billing & { id: string; name: string; company: string | null; phone: string | null; email: string | null }; company?: Billing & { id: string; name: string; phone: string | null; email: string | null } }>(pc ? `/api/contacts/${pc}` : `/api/companies/${pco}`);
          const c = r.ok ? (pc ? r.data.contact : r.data.company) : null;
          if (c) {
            setKind(pc ? "person" : "business"); setContactId(pc ? c.id : null); setCompanyId(pco ? c.id : null);
            setCustomerName(String(c.billingName || ("company" in c ? c.company : "") || c.name)); setCustomerPhone(c.phone ?? ""); setCustomerEmail(c.email ?? ""); setCustomerGstin(c.gstin ?? ""); setCustomerAddress(billingAddressText(c));
            const st = c.billingState || stateFromGstin(c.gstin); if (st) setPlace(st);
          }
        }
      }
      setReady(true);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, sp.toString()]);

  // Sales make quotes only
  useEffect(() => { if (role === "sales" && !id) setType("quote"); }, [role, id]);
  const locked = viewer || (!!doc && doc.status !== "draft");
  const liveMode = taxMode(seller?.state ?? "", placeOfSupply, seller?.registered ?? true);
  // Issued documents keep the tax they were issued with; drafts follow today's settings
  const mode: TaxMode = locked && doc ? doc.taxMode : liveMode;
  const calc = useMemo(() => calcDoc(items.map((i) => ({
    description: i.description, hsn: i.hsn, qty: Number(i.qty) || 0, unit: i.unit, rate: parseRupees(i.rate) ?? 0,
    discountPct: Number(i.discountPct) || 0, gstRate: Number(i.gstRate) || 0,
  })), mode), [items, mode]);
  const totals = locked && doc ? { ...calc, subtotal: doc.subtotal, discount: doc.discount, taxable: doc.taxable, cgst: doc.cgst, sgst: doc.sgst, igst: doc.igst, roundOff: doc.roundOff, total: doc.total } : calc;

  const showDisc = discOn || items.some((i) => Number(i.discountPct) > 0);
  // The draft as it will print, for the Preview tab
  const previewDoc = useMemo(() => ({
    ...(doc ?? {}), id: doc?.id ?? "new", type, number: number.trim() || doc?.number || nextNo[type] || "(number on save)", status: "draft", displayStatus: "draft",
    customerName: customerName || "Customer name", customerGstin: customerGstin || null, customerAddress: customerAddress || null, customerPhone: customerPhone || null, customerEmail: customerEmail || null,
    placeOfSupply: placeOfSupply || seller?.state || null, taxMode: mode, issueDate, dueDate: dueDate || null, notes: notes || null, terms: terms || null,
    seller: seller ?? ({} as Seller), subtotal: calc.subtotal, discount: calc.discount, taxable: calc.taxable, cgst: calc.cgst, sgst: calc.sgst, igst: calc.igst, roundOff: calc.roundOff, total: calc.total, paid: 0,
    items: items.map((i, n) => ({ id: String(n), invoiceId: "", position: n, description: i.description || "Item", hsn: i.hsn || null, qty: Number(i.qty) || 0, unit: i.unit || null, rate: parseRupees(i.rate) ?? 0, discountPct: Number(i.discountPct) || 0, gstRate: mode === "none" ? 0 : Number(i.gstRate) || 0 })),
    payments: [], shipTo: otherShip ? shipTo || null : null, poNumber: poNumber || null, reverseCharge, irn: einv.irn || null, ackNo: einv.ackNo || null, ackDate: einv.ackDate || null, einvoiceQr: einv.einvoiceQr || null,
  }) as unknown as Doc, [doc, type, customerName, customerGstin, customerAddress, customerPhone, customerEmail, placeOfSupply, seller, mode, issueDate, dueDate, notes, terms, calc, items, otherShip, shipTo, poNumber, reverseCharge, einv, number, nextNo]);
  // GST invoice rules, checked as you type (the server checks the same before issuing)
  const check = useMemo(() => seller ? checkInvoice({
    type, number: number.trim() || doc?.number || nextNo[type], issueDate, customerName, customerGstin, customerAddress, placeOfSupply, irn: einv.irn, total: totals.total, taxable: totals.taxable,
    items: (locked && doc ? doc.items : previewDoc.items).map((i) => ({ description: i.description, hsn: i.hsn, gstRate: i.gstRate, qty: i.qty, unit: i.unit })),
  }, { ...seller, ...(locked && doc ? { name: doc.seller.name, gstin: doc.seller.gstin, state: doc.seller.state, address: doc.seller.address, registered: doc.seller.registered } : {}) }) : { errors: [], warnings: [] },
  [seller, type, doc, issueDate, customerName, customerGstin, customerAddress, placeOfSupply, einv.irn, totals.total, totals.taxable, locked, previewDoc.items]);

  const setItem = (i: number, patch: Partial<Item>) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const body = useCallback(() => ({
    type, contactId, companyId, customerKind: kind, leadId, customerName, customerGstin, customerAddress, customerPhone, customerEmail, placeOfSupply, issueDate, dueDate: dueDate || null, notes, terms,
    items: items.map((i) => ({ description: i.description, hsn: i.hsn, qty: Number(i.qty), unit: i.unit, rate: parseRupees(i.rate) ?? 0, discountPct: Number(i.discountPct) || 0, gstRate: Number(i.gstRate) || 0 })),
    shipTo: otherShip ? shipTo : "", poNumber, reverseCharge, ...einv, number: number.trim(), branchId: branchId || null,
    ...(againstId && !id ? { againstId } : {}),
  }), [id, againstId, branchId, number, type, contactId, companyId, kind, leadId, customerName, customerGstin, customerAddress, customerPhone, customerEmail, placeOfSupply, issueDate, dueDate, notes, terms, items, otherShip, shipTo, poNumber, reverseCharge, einv]);

  // Unsaved changes: compare with what was last loaded or saved
  const snapshot = JSON.stringify(body());
  useEffect(() => { if (ready && !saved) setSaved(snapshot); }, [ready, saved, snapshot]);
  const dirty = ready && !!saved && snapshot !== saved && !viewer;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const flash = (m: Msg) => setMsg(m);
  const clearMsg = useCallback(() => setMsg(null), []);

  async function save(): Promise<Doc | null> {
    setBusy(true); setMsg(null);
    const r = await api<Doc>(id ? `/api/invoices/${id}` : "/api/invoices", { method: id ? "PATCH" : "POST", body: JSON.stringify(id ? body() : { ...body(), projectId: sp.get("project") || undefined }) });
    setBusy(false);
    if (!r.ok) { flash({ ok: false, text: r.data.error ?? "Could not save" }); return null; }
    if (!id) {
      if (linkUrl.current) { await fetch(linkUrl.current, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ invoiceId: r.data.id }) }).catch(() => {}); linkUrl.current = null; }
      setSaved(snapshot); router.replace(`/invoicing/invoices/${r.data.id}`); return r.data;
    }
    setDoc(r.data); fill(r.data); setSaved(""); flash({ ok: true, text: "Saved" });
    return r.data;
  }

  /** POST/DELETE to a document sub-route; refreshes the page state. Returns the response even when it failed. */
  async function act(path: string, init: RequestInit, okText?: string) {
    setBusy(true); setMsg(null);
    const r = await api<Doc & { invoice?: Doc; link?: string; waLink?: string; sentRecipients?: string[]; failedRecipients?: string[]; delivery?: "delivered" | "pending"; viaTemplate?: boolean }>(`/api/invoices/${id}${path}`, init);
    setBusy(false);
    if (!r.ok) { flash({ ok: false, text: r.data.error ?? "Something went wrong", link: r.data.waLink }); return r; }
    const next = (r.data.invoice ?? r.data) as Doc;
    if (next?.id === id) { setDoc(next); fill(next); setSaved(""); }
    if (okText) flash({ ok: true, text: okText });
    return r;
  }
  const post = (path: string, payload: unknown, ok?: string) => act(path, { method: "POST", body: JSON.stringify(payload) }, ok);

  async function convert() {
    const r = await act("/convert", { method: "POST" });
    if (r.ok && r.data.id) router.push(`/invoicing/invoices/${r.data.id}`);
  }
  async function remove() {
    const draft = doc?.status === "draft";
    const body = draft ? "This draft will be gone for good."
      : doc?.type === "invoice" ? "This cancelled invoice will be gone for good, and its number will be missing from your GST records. Archiving keeps it on record instead."
      : "This quote will be gone for good. Archiving hides it but keeps it on record.";
    if (!(await confirm({ title: `Delete ${doc?.number}?`, body, action: draft ? "Delete draft" : "Delete for good", danger: true }))) return;
    setBusy(true);
    const r = await api(`/api/invoices/${id}`, { method: "DELETE" });
    setBusy(false);
    if (!r.ok) { flash({ ok: false, text: (r.data as { error?: string }).error ?? "Could not delete" }); return; }
    setSaved(snapshot);
    router.push("/invoicing/invoices");
  }
  async function cancelDoc() {
    const rv = doc?.type === "receipt";
    if (!(await confirm({ title: `Cancel ${doc?.number}?`, body: rv ? "It stays on record as cancelled. If you return the advance, record the refund in your books." : "It stays on record as cancelled and can't be paid. To bill again, duplicate it.", action: rv ? "Cancel receipt" : "Cancel invoice", danger: true }))) return;
    await post("/status", { status: "cancelled" }, rv ? "Receipt cancelled" : "Invoice cancelled");
  }
  // BUSY keys: F2 save, F8 delete, Alt+X cancel, F12 duplicate, Alt+P print, Alt+M edit, F6 invoice ↔ quote, F11 quote → invoice
  useShortcutActions({
    save: () => { if (viewer) return; if (!locked || editNotes || dirty) void save(); },
    new: () => router.push(`/invoicing/invoices/new?type=${type}`),
    list: () => router.push("/invoicing/invoices"),
    delete: () => { if (doc && (doc.status === "draft" || isAdmin)) void remove(); },
    cancel: () => { if (doc && takesPayment(doc.type) && !["draft", "cancelled"].includes(doc.status) && !doc.adjustments?.length) void cancelDoc(); },
    duplicate: () => { if (doc) router.push(`/invoicing/invoices/new?type=${doc.type}&from=${doc.id}`); },
    print: () => { if (doc) window.open(`/api/invoices/${doc.id}/pdf`, "_blank"); else setView("preview"); },
    edit: () => { if (doc?.status === "sent" && doc.type === "invoice" && !doc.payments.length) void post("/status", { status: "draft" }, "Back to draft. You can edit it again."); else if (locked) setEditNotes(true); else setView("edit"); },
    changeType: () => { if (!doc && role !== "sales") setType((t) => (t === "invoice" ? "quote" : "invoice")); },
    pick: () => { if (doc?.type === "quote" && !doc.convertedToId && (role === "accountant" || role === "branch")) void convert(); else router.push("/invoicing/invoices?type=quote&status=accepted"); },
  });
  // Opened from "Remind" on the Billing overview: go straight to sending
  const autoSend = useRef(false);
  useEffect(() => { if (doc && !autoSend.current && sp.get("send") === "1") { autoSend.current = true; setSendOpen(true); } }, [doc, sp]);
  /** Save a dirty draft first, then open the Send dialog. */
  async function openSend() {
    if (dirty && !locked) { const d = await save(); if (!d) return; }
    setSendOpen(true);
  }

  if (!ready) return <div className="p-8"><div className="skeleton h-64 rounded-xl max-w-6xl mx-auto" /></div>;
  if (loadErr) return <div className="p-8 max-w-4xl mx-auto space-y-2"><p role="alert" className="text-sm text-red-500">{loadErr}</p><Link href="/invoicing/invoices" className="text-sm text-indigo-600 hover:underline">Back to invoices</Link></div>;

  const label = docLabel(type);
  const due = doc ? Math.max(0, doc.total - doc.paid) : 0;
  const isQuote = isEstimate(type);
  const isReceipt = type === "receipt";
  const canEdit = !locked;
  const canConvert = role === "accountant" || role === "branch";
  const showBalance = !!doc && doc.type === "invoice" && doc.paid > 0 && doc.status !== "cancelled";
  /** Advance receipt: set the line's price so that price + GST = the amount received */
  const setReceivedAmount = (v: string) => {
    setReceived(v);
    const paise = parseRupees(v);
    if (paise == null) return;
    setItems((xs) => {
      const it = xs[0] ?? blankItem();
      const rate = mode === "none" ? 0 : Number(it.gstRate) || 0;
      return [{ ...it, qty: "1", discountPct: "", rate: String(Math.round((paise * 100) / (100 + rate)) / 100) }];
    });
  };

  return (
    <div className="page flex-1 overflow-y-auto [&_input:disabled::placeholder]:text-transparent [&_textarea:disabled::placeholder]:text-transparent">
      {dialog}
      <div className="max-w-6xl mx-auto w-full p-4 md:p-8 space-y-5 pb-28 lg:pb-8">
        <Link href="/invoicing/invoices" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="w-4 h-4" /> All invoices</Link>

        <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="text-2xl font-bold mr-1">{doc ? doc.number : sp.get("from") ? `Copy as new ${label.toLowerCase()}` : `New ${label.toLowerCase()}`}</h1>
          {doc && <StatusBadge status={doc.displayStatus} />}
          {doc && <ShareInChat kind="invoice" id={doc.id} />}
          {dirty && <span className="text-xs rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 px-2 py-0.5">Unsaved changes</span>}
          {doc?.convertedToId && <p className="basis-full text-sm text-muted-foreground">Turned into an invoice. <Link className="text-indigo-600 hover:underline" href={`/invoicing/invoices/${doc.convertedToId}`}>Open the invoice</Link></p>}
          {doc?.convertedFromId && <p className="basis-full text-sm text-muted-foreground">{doc.type === "receipt" ? "Advance against a proforma or quote." : "Made from a quote or proforma."} <Link className="text-indigo-600 hover:underline" href={`/invoicing/invoices/${doc.convertedFromId}`}>Open it</Link></p>}
          {doc?.type === "receipt" && doc.status === "paid" && <p className="basis-full text-sm text-muted-foreground">
            {doc.adjustments?.length ? <>Adjusted against {doc.adjustments.map((a, i) => <span key={a.paymentId}>{i ? ", " : ""}<Link className="text-indigo-600 hover:underline" href={`/invoicing/invoices/${a.invoiceId}`}>{a.number}</Link> ({formatINR(a.amount)})</span>)}. </> : null}
            {doc.total - (doc.adjusted ?? 0) > 0 ? `${formatINR(doc.total - (doc.adjusted ?? 0))} not adjusted yet: it's set off when you issue the tax invoice${doc.convertedFromId ? " made from the proforma" : ", from the invoice's Payments"}.` : "Fully adjusted."}
          </p>}
        </header>

        {/* Phones, issued documents: who, how much, and the next step before the printed copy */}
        {doc && locked && (
          <section className="md:hidden rounded-3xl bg-[#0b1b3a] p-4 text-white dark:border dark:border-white/10 dark:bg-[#0f2147]">
            <p className="truncate text-[15px] font-semibold">{doc.customerName}</p>
            <p className="text-[13px] text-[#b6c3df]">{fmtShortDate(doc.issueDate)}{doc.dueDate && !isQuote ? ` · due ${fmtShortDate(doc.dueDate)}` : ""}</p>
            <div className="mt-3 flex items-end justify-between gap-3">
              <div>
                <p className="text-[13px] text-[#b6c3df]">{doc.type === "receipt" ? (doc.status === "paid" ? "Advance received" : "Advance") : doc.status === "paid" ? "Paid in full" : showBalance ? "Balance due" : isQuote ? `${label} total` : "Total"}</p>
                <p className={`font-heading text-[32px] font-extrabold leading-tight tabular-nums ${doc.displayStatus === "overdue" ? "text-red-300" : doc.status === "paid" ? "text-emerald-300" : ""}`}>{formatINR(showBalance && doc.status !== "paid" ? due : doc.total)}</p>
              </div>
              {showBalance && <p className="pb-1 text-right text-xs text-[#b6c3df]">of {formatINR(doc.total)}<br />{formatINR(doc.paid)} received</p>}
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {!viewer && doc.status !== "cancelled" && <button type="button" onClick={() => void openSend()} className="m-press flex h-14 flex-col items-center justify-center gap-0.5 rounded-2xl bg-white/[.08] text-xs font-semibold"><Send className="w-4 h-4" />{doc.displayStatus === "overdue" ? "Remind" : "Send"}</button>}
              <a href={`/api/invoices/${doc.id}/pdf?download=1`} download className="m-press flex h-14 flex-col items-center justify-center gap-0.5 rounded-2xl bg-white/[.08] text-xs font-semibold"><Download className="w-4 h-4" />PDF</a>
              {!viewer && !isQuote && due > 0 && doc.status !== "cancelled" && <button type="button" onClick={() => payRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })} className="m-press flex h-14 flex-col items-center justify-center gap-0.5 rounded-2xl bg-white text-[#0b1b3a] text-xs font-bold"><Receipt className="w-4 h-4" />{isReceipt ? "Record money" : "Record payment"}</button>}
              {isQuote && !doc.convertedToId && (role === "accountant" || role === "branch") && doc.status !== "rejected" && <button type="button" onClick={() => void convert()} className="m-press flex h-14 flex-col items-center justify-center gap-0.5 rounded-2xl bg-white text-[#0b1b3a] text-xs font-bold"><Receipt className="w-4 h-4" />Make invoice</button>}
            </div>
          </section>
        )}

        {!seller?.name && !viewer && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
            Your business name and GSTIN aren&apos;t set yet, so documents print without them. <Link href="/invoicing/settings" className="font-medium text-indigo-600 hover:underline">Add them in Invoicing settings</Link>.
          </div>
        )}
        {doc?.archivedAt && (
          <p className="flex items-center gap-2 rounded-lg border bg-muted/60 px-3 py-2 text-sm"><Archive className="w-4 h-4 text-muted-foreground" /> Archived on {fmtDate(doc.archivedAt.slice(0, 10))}. It&apos;s hidden from the lists but still counts in reports.</p>
        )}
        {locked && doc && !viewer && doc.status !== "cancelled" && (
          <p className="text-sm text-muted-foreground">Issued {label.toLowerCase()}: the customer and items can&apos;t be changed.{doc.type === "invoice" && doc.payments.length === 0 && doc.status === "sent" ? " Use “Edit again” to change it, or cancel it and make a new one." : doc.status === "paid" ? " It's fully paid; use Duplicate to bill again." : doc.type === "quote" ? " Use Duplicate to make a revised quote." : " To bill differently, cancel it and duplicate."}</p>
        )}

        <div className="grid lg:grid-cols-[minmax(0,1fr)_320px] gap-6 items-start">
          {/* ── Left: the document ── */}
          <div className="space-y-5 min-w-0">
            {locked && doc && <InvoiceDocument doc={doc} assets={assets} upi={upiLink(doc)} />}
            {!(locked && doc) && (
              <div role="tablist" aria-label="Edit or preview" className="inline-flex rounded-lg border p-0.5">
                {([["edit", "Edit"], ["preview", "Preview"]] as const).map(([k, l]) => (
                  <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => setView(k)} className={`px-3 py-1 rounded-md text-sm ${view === k ? "bg-foreground text-background font-medium" : "text-muted-foreground"}`}>{l}</button>
                ))}
              </div>
            )}
            {!(locked && doc) && view === "preview" && <InvoiceDocument doc={previewDoc} assets={assets} />}
            {!(locked && doc) && view === "edit" && <fieldset disabled={!canEdit} className="flex flex-col gap-5 min-w-0">
              <Card title="Customer">
                {canEdit && (
                  <div role="tablist" aria-label="Bill to" className="inline-flex rounded-lg border p-0.5">
                    {([["person", "Individual", User], ["business", "Business", Building2]] as const).map(([k, l, Icon]) => (
                      <button key={k} type="button" role="tab" aria-selected={kind === k}
                        onClick={() => { if (kind !== k) { setKind(k); setContactId(null); setCompanyId(null); } }}
                        className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-sm ${kind === k ? "bg-foreground text-background font-medium" : "text-muted-foreground"}`}><Icon className="w-3.5 h-3.5" />{l}</button>
                    ))}
                  </div>
                )}
                {canEdit && <CustomerPicker kind={kind} onPick={(c) => {
                  setKind(c.kind);
                  setContactId(c.kind === "person" ? c.id : null); setCompanyId(c.kind === "business" ? c.id : null);
                  setCustomerName(c.billingName || c.name); setCustomerPhone(c.phone ?? ""); setCustomerEmail(c.email ?? "");
                  setCustomerGstin(c.gstin ?? ""); setCustomerAddress(billingAddressText(c));
                  const st = c.billingState || stateFromGstin(c.gstin); if (st) setPlace(st);
                  setShipTo(c.shippingAddress ?? ""); setOtherShip(!!c.shippingAddress);
                }} />}
                {(contactId || companyId) && canEdit && (
                  <p className="text-xs text-muted-foreground">Saved in Contacts · changes here update it there too</p>
                )}
                <div className="grid sm:grid-cols-2 gap-3">
                  <L label={kind === "business" ? "Business name" : "Customer name"} required><input className={field} value={customerName} onChange={(e) => setCustomerName(e.target.value)} maxLength={200} placeholder={kind === "business" ? "Registered name, e.g. Sharma Traders Pvt Ltd" : "Full name"} /></L>
                  <L label="GSTIN" hint={customerGstin.trim().length === 15 ? undefined : kind === "business" ? "Needed for the buyer to claim GST" : "Optional. Most individuals don't have one"}><GstinField inputClassName={field} value={customerGstin} filled={!!customerName.trim() && !!customerAddress.trim()}
                    onChange={(v) => { setCustomerGstin(v); const st = stateFromGstin(v); if (st) setPlace(st); }}
                    onFetched={(d) => { if (!customerName.trim()) setCustomerName(d.legalName || d.tradeName); setCustomerAddress(gstAddressText(d) || customerAddress); if (d.state) setPlace(d.state); }} /></L>
                  <L label="Phone"><input className={field} type="tel" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="Mobile, with country code" /></L>
                  <L label="Email"><input className={field} type="email" value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} placeholder="Where to email invoices" /></L>
                  <L label="Billing address" wide><textarea className={field + " resize-y"} rows={3} value={customerAddress} onChange={(e) => setCustomerAddress(e.target.value)} maxLength={500} /></L>
                  {!isQuote && !isReceipt && <label className="sm:col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={otherShip} onChange={(e) => setOtherShip(e.target.checked)} /> Deliver to a different address (ship to)</label>}
                  {!isQuote && otherShip && <L label="Ship-to (delivery) address" wide><textarea className={field + " resize-y"} rows={2} value={shipTo} onChange={(e) => setShipTo(e.target.value)} maxLength={500} placeholder="Where the goods or services are delivered" /></L>}
                </div>
              </Card>

              {/* Phones: customer, then items, then the paperwork details */}
              <div className="max-md:order-last"><Card title={`${label} details`}>
                {!doc && role !== "sales" && (
                  <div role="tablist" aria-label="Document type" className="inline-flex rounded-lg border p-0.5">
                    {([["invoice", "Tax invoice"], ["quote", "Quote"], ...(advOn ? [["proforma", "Proforma"], ["receipt", "Advance receipt"]] : [])] as [DocType, string][]).map(([t, l]) => (
                      <button key={t} type="button" role="tab" aria-selected={type === t} onClick={() => setType(t)}
                        className={`px-3 py-1 rounded-md text-sm ${type === t ? "bg-foreground text-background font-medium" : "text-muted-foreground"}`}>{l}</button>
                    ))}
                  </div>
                )}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <L label={`${label} number`}><input className={field} value={number} onChange={(e) => setNumber(e.target.value.replace(/\s/g, ""))} maxLength={gstNumbered(type) ? 16 : 40}
                    placeholder={nextNo[type] || "Automatic"} aria-label={`${label} number`} title={doc ? undefined : "Leave blank to use the next number"} /></L>
                  <L label={isReceipt ? "Receipt date" : `${label} date`}><input type="date" className={field} value={issueDate} onChange={(e) => setIssueDate(e.target.value)} /></L>
                  {!isQuote && !isReceipt && <L label="Terms">
                    <SelectField className={field} value={termsFor(issueDate, dueDate)} onChange={(e) => { const d = dueFor(issueDate, e.target.value); if (d) setDueDate(d); }}>
                      {PAY_TERMS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}<option value="custom">Custom</option>
                    </SelectField></L>}
                  {!isReceipt && <L label={isQuote ? "Valid until" : "Due date"}><input type="date" className={field} value={dueDate} min={issueDate} onChange={(e) => setDueDate(e.target.value)} /></L>}
                  <L label="Place of supply">
                    <SelectField className={field} value={placeOfSupply} onChange={(e) => setPlace(e.target.value)}>
                      <option value="">{seller?.state ? `Same as mine (${stateName(seller.state)})` : "Same as mine"}</option>
                      {GST_STATES.map((s) => <option key={s.code} value={s.code}>{s.name} ({s.code})</option>)}
                    </SelectField>
                  </L>
                  <L label="Order / PO number"><input className={field} value={poNumber} onChange={(e) => setPoNumber(e.target.value)} maxLength={60} placeholder="Optional" /></L>
                  {branches.length > 0 && (
                    <L label="Branch"><SelectField className={field} value={branchId} onChange={(e) => setBranchId(e.target.value)} aria-label="Branch">
                      <option value="">Main business</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                    </SelectField></L>
                  )}
                </div>
                {canEdit && seller?.registered !== false && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
                    <span>{mode === "inter" ? `Out-of-state supply to ${stateName(placeOfSupply)}: IGST applies.` : seller?.state ? `Within ${stateName(seller.state)}: CGST + SGST apply.` : <>Set your state in <Link className="text-indigo-600 hover:underline" href="/invoicing/settings">Invoicing settings</Link> so the right tax (CGST/SGST or IGST) is used.</>}</span>
                    {!isQuote && <label className="inline-flex items-center gap-1.5 cursor-pointer" title="Tick only if the buyer pays the GST to the government (e.g. goods transport, legal services)">
                      <input type="checkbox" checked={reverseCharge} onChange={(e) => setReverseCharge(e.target.checked)} /> Reverse charge (buyer pays the GST)</label>}
                  </div>
                )}
              </Card></div>

              <Card title={isReceipt ? "Advance received" : "Items"}>
                {isReceipt && canEdit && <div className="grid sm:grid-cols-2 gap-3 rounded-lg bg-muted/40 p-3">
                  <L label="Amount received, GST included (₹)" hint="The price below is worked out so that price + GST = this amount"><input className={field} inputMode="decimal" value={received} onChange={(e) => setReceivedAmount(e.target.value)} placeholder="e.g. 11800" aria-label="Amount received, GST included" /></L>
                  <p className="text-xs text-muted-foreground self-center">A GST receipt voucher: GST is due on an advance for services when it&apos;s received. Use the SAC and GST rate of the work it&apos;s for. The tax invoice later shows the full bill, with this advance set off.</p>
                </div>}
                <ul className="space-y-3">
                  {items.map((it, i) => {
                    const line = calc.lines[i];
                    return (
                      <li key={i} className="relative rounded-lg border bg-background/60 p-3 grid grid-cols-6 gap-2 items-end">
                        {items.length > 1 && <span className="absolute -top-2.5 left-3 bg-card px-1.5 text-[11px] font-medium text-muted-foreground">Item {i + 1}</span>}
                        {canEdit && (
                          <div className="absolute top-1.5 right-1.5 flex">
                            {role === "accountant" && it.description.trim() && !catalog.some((c) => c.name.toLowerCase() === it.description.trim().toLowerCase()) && (
                              <button type="button" aria-label={`Save item ${i + 1} to your item list`} title="Save to Items, to pick it next time" className="p-1.5 rounded-lg text-muted-foreground hover:text-indigo-600 hover:bg-muted"
                                onClick={async () => {
                                  const r = await api("/api/invoices/items", { method: "POST", body: JSON.stringify({ name: it.description, hsn: it.hsn, unit: it.unit, rate: parseRupees(it.rate || "0") ?? 0, gstRate: Number(it.gstRate) || 0 }) });
                                  flash(r.ok ? { ok: true, text: `“${it.description.trim()}” saved to Items` } : { ok: false, text: (r.data as { error?: string }).error ?? "Couldn't save the item" });
                                  if (r.ok) loadCatalog();
                                }}><Bookmark className="w-4 h-4" /></button>
                            )}
                            {items.length > 1 && (
                              <button type="button" aria-label={`Remove item ${i + 1}`} title="Remove item" className="p-1.5 rounded-lg text-muted-foreground hover:text-red-500 hover:bg-muted"
                                onClick={() => setItems((xs) => xs.filter((_, j) => j !== i))}><Trash2 className="w-4 h-4" /></button>
                            )}
                          </div>
                        )}
                        <div className="col-span-6 sm:col-span-4 pr-16 sm:pr-8"><L label="Description" required>
                          <ItemInput value={it.description} catalog={catalog} onChange={(v) => setItem(i, { description: v })}
                            onPick={(c) => setItem(i, { description: c.name, hsn: c.hsn ?? "", unit: c.unit ?? "", rate: String(c.rate / 100), gstRate: String(c.gstRate) })} />
                        </L></div>
                        <div className="col-span-6 sm:col-span-2 sm:mr-16"><L label="HSN / SAC"><input className={field} value={it.hsn} onChange={(e) => setItem(i, { hsn: e.target.value })} maxLength={20} placeholder="Optional" /></L></div>
                        <div className="col-span-2 sm:col-span-1"><L label="Qty"><input className={field} inputMode="decimal" value={it.qty} onChange={(e) => setItem(i, { qty: e.target.value })} /></L></div>
                        <div className="col-span-2 sm:col-span-1"><L label="Unit"><input className={field} value={it.unit} placeholder="nos" list="invoice-units" onChange={(e) => setItem(i, { unit: e.target.value })} maxLength={20} /></L></div>
                        <div className={`col-span-2 ${showDisc ? "sm:col-span-1" : "sm:col-span-2"}`}><L label="Price (₹)"><input className={field + " text-right"} inputMode="decimal" value={it.rate} onChange={(e) => setItem(i, { rate: e.target.value })} placeholder="0" /></L></div>
                        {showDisc && <div className="col-span-2 sm:col-span-1"><L label="Disc %"><input className={field} inputMode="decimal" value={it.discountPct} onChange={(e) => setItem(i, { discountPct: e.target.value })} placeholder="0" /></L></div>}
                        <div className="col-span-2 sm:col-span-1"><L label="GST">
                          <SelectField className={field} value={mode === "none" ? "0" : it.gstRate} onChange={(e) => setItem(i, { gstRate: e.target.value })} disabled={mode === "none"} title={mode === "none" ? "You're not GST registered (Invoicing settings)" : undefined}>
                            {rateChoices(Number(it.gstRate)).map((r) => <option key={r} value={r}>{r}%{OLD_GST_RATES.includes(r) ? " (old)" : ""}</option>)}
                          </SelectField></L></div>
                        <div className={`${showDisc ? "col-span-2" : "col-span-4"} sm:col-span-1 text-right pb-2`}>
                          <span className="text-xs text-muted-foreground block">Amount</span>
                          <span className="font-semibold tabular-nums text-sm">{formatINR(line?.total ?? 0)}</span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
                {canEdit && <div className="flex flex-wrap items-center gap-3">
                  {!isReceipt && <button type="button" className={btnGhost} onClick={() => setItems((xs) => [...xs, blankItem(xs[xs.length - 1]?.gstRate ?? "18")])}><Plus className="w-4 h-4" /> Add item</button>}
                  {!showDisc && !isReceipt && <button type="button" className="text-sm text-indigo-600 hover:underline" onClick={() => setDiscOn(true)}>+ Give a discount</button>}
                </div>}
                <datalist id="invoice-units">{UNITS.map((u) => <option key={u} value={u} />)}</datalist>
              </Card>
            </fieldset>}

            {(!locked || (!viewer && editNotes)) && <Card title="Customer notes and terms">
              <div className="grid md:grid-cols-2 gap-3">
                <L label="Customer notes"><textarea className={field + " resize-y"} rows={3} value={notes} disabled={viewer} onChange={(e) => setNotes(e.target.value)} maxLength={2000} placeholder="Thank you for your business!" /></L>
                <L label="Terms & conditions"><textarea className={field + " resize-y"} rows={3} value={terms} disabled={viewer} onChange={(e) => setTerms(e.target.value)} maxLength={2000} placeholder="Payment due within 15 days." /></L>
              </div>
              {locked && !viewer && (
                <div className="flex gap-2">
                  <button className={btnPrimary} disabled={busy || !dirty} onClick={async () => { if (await save()) setEditNotes(false); }}>Save notes &amp; terms</button>
                  <button className={btnGhost} onClick={() => { if (doc) fill(doc); setEditNotes(false); }}>Cancel</button>
                </div>
              )}
            </Card>}
            {locked && doc && !viewer && !editNotes && doc.status !== "cancelled" && (
              <button type="button" className="text-sm text-indigo-600 hover:underline" onClick={() => setEditNotes(true)}>Edit the note or terms</button>
            )}

            {type === "invoice" && seller?.einvoice && customerGstin && seller.registered && (
              <Card title="E-invoice (IRN)">
                <p className="text-xs text-muted-foreground">E-invoicing applies to you, so this B2B invoice needs an IRN. Upload it on the e-invoice portal (einvoice1.gst.gov.in) or through your GSP, then paste what it returns. The signed QR code prints on the invoice.</p>
                <div className="grid sm:grid-cols-3 gap-3">
                  <L label="IRN (64 characters)" wide><input className={field + " font-mono text-xs"} value={einv.irn} disabled={viewer} maxLength={64} onChange={(e) => setEinv({ ...einv, irn: e.target.value.trim() })} /></L>
                  <L label="Ack no."><input className={field} value={einv.ackNo} disabled={viewer} maxLength={30} onChange={(e) => setEinv({ ...einv, ackNo: e.target.value })} /></L>
                  <L label="Ack date"><input className={field} value={einv.ackDate} disabled={viewer} maxLength={30} placeholder="e.g. 15-11-2026 10:42" onChange={(e) => setEinv({ ...einv, ackDate: e.target.value })} /></L>
                  <L label="Signed QR code (text)" wide><textarea className={field + " resize-y font-mono text-xs"} rows={2} value={einv.einvoiceQr} disabled={viewer} maxLength={4000} onChange={(e) => setEinv({ ...einv, einvoiceQr: e.target.value.trim() })} /></L>
                </div>
                {locked && !viewer && dirty && <button className={btnPrimary} disabled={busy} onClick={() => save()}>Save e-invoice details</button>}
              </Card>
            )}

            {doc && takesPayment(doc.type) && (doc.status !== "draft" || doc.type === "receipt") && (
              <div ref={payRef}><Payments doc={doc} act={act} busy={busy} readOnly={viewer} confirm={confirm} /></div>
            )}
            {doc && !viewer && ((doc.type === "invoice" && (doc.status === "sent" || doc.status === "partial") && due > 0) || (doc.type === "quote" && doc.status === "sent")) && (
              <InvoiceAi id={doc.id} quote={doc.type === "quote"} overdue={doc.displayStatus === "overdue"} phone={doc.customerPhone} />
            )}
            {doc && <p className="text-xs text-muted-foreground">Created {fmtDate(doc.createdAt.slice(0, 10))}{doc.sentAt ? ` · first sent ${fmtDate(doc.sentAt.slice(0, 10))}` : ""}.</p>}
          </div>

          {/* ── Right: totals and actions (sticky on desktop) ── */}
          <aside className="space-y-4 lg:sticky lg:top-4">
            <div className={`rounded-xl border bg-card p-4 space-y-1.5 text-sm ${locked && doc ? "hidden lg:block" : ""}`}>
              {totals.subtotal > 0 && <Row k="Subtotal" v={formatINR(totals.subtotal)} />}
              {totals.discount > 0 && <Row k="Discount" v={"−" + formatINR(totals.discount)} />}
              {mode !== "none" && totals.discount > 0 && <Row k="Taxable value" v={formatINR(totals.taxable)} />}
              {mode === "intra" && totals.cgst + totals.sgst > 0 && <><Row k="CGST" v={formatINR(totals.cgst)} /><Row k="SGST" v={formatINR(totals.sgst)} /></>}
              {mode === "inter" && totals.igst > 0 && <Row k="IGST" v={formatINR(totals.igst)} />}
              {totals.roundOff !== 0 && <Row k="Round off" v={(totals.roundOff < 0 ? "−" : "+") + formatINR(Math.abs(totals.roundOff))} />}
              <div className={`flex justify-between items-baseline font-semibold ${totals.subtotal > 0 ? "border-t pt-2 mt-1" : ""}`}><span>Total</span><span className="text-xl tabular-nums">{formatINR(totals.total)}</span></div>
              {totals.total > 0 && <p className="text-xs text-muted-foreground">{amountInWords(totals.total)}</p>}
              {doc && doc.type === "receipt" && doc.paid > 0 && <Row k="Received" v={formatINR(doc.paid)} />}
              {doc && doc.type === "invoice" && doc.paid > 0 && (
                <>
                  <Row k="Paid" v={"−" + formatINR(doc.paid)} />
                  <div className="flex justify-between font-semibold"><span>Balance due</span><span className={`tabular-nums ${due > 0 ? "text-red-600 dark:text-red-400" : "text-green-600"}`}>{formatINR(due)}</span></div>
                </>
              )}
            </div>

            {type === "invoice" && doc?.status !== "cancelled" && (doc || customerName.trim() || items.some((i) => i.description.trim())) && <Compliance check={check} issued={locked && !!doc} />}
            {!viewer && (
              <div className="rounded-xl border bg-card p-3 space-y-2 hidden lg:block">
                <ActionList
                  doc={doc} isNew={!id} label={label} busy={busy} dirty={dirty} due={due} canConvert={canConvert}
                  onSave={save} onSend={openSend} post={post} onConvert={convert} onDelete={remove} onCancel={cancelDoc} isAdmin={isAdmin} advOn={advOn}
                  onPay={() => payRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })}
                  onDuplicate={() => router.push(`/invoicing/invoices/new?type=${doc?.type}&from=${doc?.id}`)} onRecur={role === "accountant" ? () => router.push(`/invoicing/recurring/new?from=${doc?.id}`) : undefined}
                />
              </div>
            )}
          </aside>
        </div>
      </div>

      {/* Phone: actions in a bar at the bottom */}
      {!viewer && (
        <Portal><div className="invoice-mobile-actions lg:hidden fixed inset-x-0 bottom-[var(--mobile-nav-h,0px)] md:bottom-0 z-30 border-t bg-background/95 backdrop-blur px-4 py-2.5 flex items-center gap-2">
          <div className="mr-auto min-w-0">
            <p className="text-xs text-muted-foreground leading-none">{doc?.type === "receipt" ? (doc.status === "paid" ? "Advance received" : "Advance") : doc?.status === "paid" ? "Paid in full" : showBalance ? "Balance due" : doc?.status === "cancelled" ? "Cancelled" : "Total"}</p>
            <p className={`font-semibold tabular-nums ${doc?.status === "paid" ? "text-green-600" : ""}`}>{formatINR(showBalance && doc?.status !== "paid" ? due : totals.total)}</p>
          </div>
          <MobileActions doc={doc} isNew={!id} label={label} busy={busy} dirty={dirty} due={due} canConvert={canConvert}
            onSave={save} onSend={openSend} post={post} onConvert={convert} onDelete={remove} onCancel={cancelDoc} isAdmin={isAdmin} advOn={advOn}
            onPay={() => payRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })}
            onDuplicate={() => router.push(`/invoicing/invoices/new?type=${doc?.type}&from=${doc?.id}`)} onRecur={role === "accountant" ? () => router.push(`/invoicing/recurring/new?from=${doc?.id}`) : undefined} />
        </div></Portal>
      )}

      {sendOpen && doc && <SendDialog doc={doc} onClose={() => setSendOpen(false)} act={act} />}
      <Toast msg={msg} onClose={clearMsg} />
    </div>
  );
}

// ── GST rules check ──────────────────────────────────────────────────────────

function Compliance({ check, issued }: { check: { errors: string[]; warnings: string[] }; issued: boolean }) {
  const ok = !check.errors.length && !check.warnings.length;
  if (ok) return (
    <p className="flex items-center gap-1.5 rounded-xl border border-green-500/40 bg-green-500/5 px-3 py-2 text-sm"><ShieldCheck className="w-4 h-4 text-green-600 shrink-0" /> Meets GST invoice rules</p>
  );
  return (
    <div className="rounded-xl border bg-card p-3 space-y-2 text-sm">
      {check.errors.length > 0 && <>
        <p className="font-medium flex items-center gap-1.5"><ShieldAlert className={`w-4 h-4 ${issued ? "text-red-600" : "text-amber-600"}`} /> {issued ? "Missing on this invoice" : "Still needed before issuing"}</p>
        <ul className="space-y-1 text-xs">{check.errors.map((e) => <li key={e} className="flex gap-1.5"><span className="text-amber-600" aria-hidden>○</span>{e}</li>)}</ul>
      </>}
      {check.warnings.length > 0 && <>
        <p className={`text-xs font-medium text-muted-foreground ${check.errors.length ? "pt-1" : ""}`}>Good to add</p>
        <ul className="space-y-1 text-xs text-muted-foreground">{check.warnings.map((w) => <li key={w} className="flex gap-1.5"><span aria-hidden>·</span>{w}</li>)}</ul>
      </>}
    </div>
  );
}

// ── Layout bits ──────────────────────────────────────────────────────────────

const Card = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="rounded-xl border bg-card p-4 md:p-5 space-y-4"><h2 className="font-semibold">{title}</h2>{children}</section>
);
const L = ({ label, children, wide, required, hint }: { label: string; children: React.ReactNode; wide?: boolean; required?: boolean; hint?: string }) => (
  <label className={`block space-y-1 ${wide ? "sm:col-span-2" : ""}`}>
    <span className="text-xs font-medium text-muted-foreground">{label}{required && <span className="text-red-500"> *</span>}</span>{children}
    {hint && <span className="block text-[11px] text-muted-foreground">{hint}</span>}
  </label>
);
const Row = ({ k, v }: { k: string; v: string }) => <div className="flex justify-between text-muted-foreground"><span>{k}</span><span className="tabular-nums text-foreground">{v}</span></div>;

const fmtShortDate = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

// ── Actions ──────────────────────────────────────────────────────────────────

type ActProps = {
  doc: Doc | null; isNew: boolean; label: string; busy: boolean; dirty: boolean; due: number; canConvert: boolean;
  onSave: () => Promise<Doc | null>; onSend: () => void; post: (path: string, payload: unknown, ok?: string) => Promise<unknown>;
  onConvert: () => void; onDelete: () => void; onCancel: () => void; onPay: () => void; onDuplicate: () => void; onRecur?: () => void;
  isAdmin: boolean;
  /** Advance payments are switched on (proforma and advance receipts) */
  advOn?: boolean;
};

type A = { key: string; label: string; icon: React.ElementType; run: () => void; primary?: boolean; danger?: boolean; href?: string };

/** Every action that applies to the document right now, in order of importance. */
function actionsFor(p: ActProps): A[] {
  const { doc, isNew, label, dirty, canConvert, post } = p;
  // An advance receipt is "due" until the money is recorded
  const due = doc?.type === "receipt" ? Math.max(0, doc.total - doc.paid) : p.due;
  const out: A[] = [];
  if (isNew || !doc) return [{ key: "create", label: `Create ${label.toLowerCase()}`, icon: CheckCircle2, run: () => { void p.onSave(); }, primary: true }];
  const isQuote = isEstimate(doc.type), isReceipt = doc.type === "receipt";
  if (doc.status === "draft") {
    if (dirty) out.push({ key: "save", label: "Save draft", icon: CheckCircle2, run: () => { void p.onSave(); }, primary: true });
    // An advance receipt is issued by recording the money received
    if (isReceipt && !dirty) out.push({ key: "pay", label: "Record money received", icon: Receipt, run: p.onPay, primary: true });
    out.push({ key: "send", label: dirty ? "Save and send" : "Send to customer", icon: Send, run: p.onSend, primary: !dirty && !isReceipt });
    out.push({ key: "sent", label: "Mark as sent", icon: CheckCircle2, run: () => { void post("/status", { status: "sent" }, "Marked as sent"); } });
  } else if (doc.status !== "cancelled") {
    if (!isQuote && due > 0) out.push({ key: "pay", label: isReceipt ? "Record money received" : "Record payment", icon: Receipt, run: p.onPay, primary: true });
    // Advance received against a proforma / quote: a GST receipt voucher for it
    if (isQuote && p.advOn && canConvert && !doc.convertedToId && doc.status !== "rejected") out.push({ key: "adv", label: "Record advance received", icon: Receipt, run: () => {}, href: `/invoicing/invoices/new?type=receipt&from=${doc.id}`, primary: doc.type === "proforma" });
    if (isQuote && doc.status === "sent") {
      out.push({ key: "acc", label: "Mark accepted", icon: CheckCircle2, run: () => { void post("/status", { status: "accepted" }, "Marked accepted"); }, primary: true });
      out.push({ key: "rej", label: "Mark declined", icon: Ban, run: () => { void post("/status", { status: "rejected" }, "Marked declined"); } });
    }
    if (isQuote && canConvert && !doc.convertedToId && doc.status !== "rejected") out.push({ key: "conv", label: "Turn into invoice", icon: ArrowRightCircle, run: p.onConvert, primary: doc.status === "accepted" && doc.type === "quote" });
    out.push({ key: "send", label: "Send again", icon: Send, run: p.onSend });
  }
  out.push({ key: "pdf", label: "Download PDF", icon: Download, run: () => {}, href: `/api/invoices/${doc.id}/pdf?download=1` });
  if (!isReceipt) out.push({ key: "dup", label: "Duplicate", icon: Copy, run: p.onDuplicate });
  if (!isQuote && !isReceipt && p.onRecur && !doc.recurringId) out.push({ key: "recur", label: "Make recurring", icon: Repeat, run: p.onRecur });
  if (!isQuote && doc.status === "sent" && doc.payments.length === 0) out.push({ key: "edit", label: "Edit again", icon: Undo2, run: () => { void post("/status", { status: "draft" }, "Back to draft. You can edit it again."); } });
  if (!isQuote && !["draft", "cancelled"].includes(doc.status) && (isReceipt ? !doc.adjustments?.length : doc.status !== "paid")) out.push({ key: "cancel", label: isReceipt ? "Cancel receipt" : "Cancel invoice", icon: Ban, run: p.onCancel, danger: true });
  // Archive hides a finished document from the lists; anything still owed must be paid or cancelled first
  const owed = (doc.type === "invoice" && ["sent", "partial", "overdue"].includes(doc.displayStatus)) || (isReceipt && doc.displayStatus === "received");
  if (doc.archivedAt) out.push({ key: "unarch", label: "Unarchive", icon: ArchiveRestore, run: () => { void post("/archive", { archived: false }, "Back in the list"); } });
  else if (!owed) out.push({ key: "arch", label: "Archive", icon: Archive, run: () => { void post("/archive", { archived: true }, "Archived. Find it under Status → Archived."); } });
  // Delete: drafts; for admins also quotes and cancelled invoices without payments
  const canDelete = !doc.adjustments?.length && (doc.status === "draft" || (p.isAdmin && doc.payments.length === 0 && (isQuote || doc.status === "cancelled")));
  if (canDelete) out.push({ key: "del", label: doc.status === "draft" ? "Delete draft" : `Delete ${label.toLowerCase()}`, icon: Trash2, run: p.onDelete, danger: true });
  return out;
}

function ActionButton({ a, busy, full }: { a: A; busy: boolean; full?: boolean }) {
  const cls = `${a.primary ? btnPrimary : btnGhost} ${full ? "w-full justify-start" : ""} ${a.danger ? "text-red-600 dark:text-red-400" : ""}`;
  const inner = <>{busy && a.primary ? <Loader2 className="w-4 h-4 animate-spin" /> : <a.icon className="w-4 h-4" />} {a.label}</>;
  return a.href
    ? <a className={cls} href={a.href} {...(a.href.startsWith("/api/") ? { target: "_blank", rel: "noreferrer" } : {})}>{inner}</a>
    : <button type="button" className={cls} disabled={busy} onClick={a.run}>{inner}</button>;
}

function ActionList(p: ActProps) {
  const list = actionsFor(p);
  const main = list.filter((a) => a.primary);
  const rest = list.filter((a) => !a.primary);
  return (
    <>
      {main.map((a) => <ActionButton key={a.key} a={a} busy={p.busy} full />)}
      <div className="grid gap-1 pt-1">
        {rest.map((a) => <ActionButton key={a.key} a={a} busy={p.busy} full />)}
      </div>
    </>
  );
}

function MobileActions(p: ActProps) {
  const [open, setOpen] = useState(false);
  const list = actionsFor(p);
  const main = list.find((a) => a.primary) ?? list[0];
  const rest = list.filter((a) => a !== main);
  return (
    <>
      {main && <ActionButton a={{ ...main, primary: true }} busy={p.busy} />}
      {rest.length > 0 && <button type="button" className={btnGhost + " !px-2.5"} aria-label="More actions" aria-expanded={open} onClick={() => setOpen(true)}><MoreHorizontal className="w-4 h-4" /></button>}
      {open && (
        <Portal><div className="fixed inset-0 z-40" onClick={() => setOpen(false)}>
          <div className="absolute inset-0 bg-black/40" />
          <div role="dialog" aria-label="More actions" onClick={(e) => e.stopPropagation()} className="absolute inset-x-0 bottom-[var(--mobile-nav-h,0px)] md:bottom-0 rounded-t-2xl border-t bg-popover p-3 pb-4 space-y-1">
            {rest.map((a) => (
              <div key={a.key} onClick={() => setOpen(false)}><ActionButton a={{ ...a, primary: false }} busy={p.busy} full /></div>
            ))}
          </div>
        </div></Portal>
      )}
    </>
  );
}

// ── Item description with saved-item suggestions ────────────────────────────

function ItemInput({ value, catalog, onChange, onPick }: { value: string; catalog: SavedItem[]; onChange: (v: string) => void; onPick: (c: SavedItem) => void }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const t = value.trim().toLowerCase();
  const hits = catalog.filter((c) => !t || c.name.toLowerCase().includes(t) || (c.hsn ?? "").includes(t)).filter((c) => c.name.toLowerCase() !== t).slice(0, 6);
  const show = open && hits.length > 0;
  const pick = (c: SavedItem) => { onPick(c); setOpen(false); };
  return (
    <div className="relative">
      <input className={field} value={value} maxLength={500} placeholder={catalog.length ? "Type, or pick a saved item" : "What you're billing for"}
        role="combobox" aria-expanded={show} aria-autocomplete="list"
        onChange={(e) => { onChange(e.target.value); setOpen(true); setActive(0); }}
        onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!show) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(hits.length - 1, a + 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
          if (e.key === "Enter") { e.preventDefault(); pick(hits[active]); }
          if (e.key === "Escape") setOpen(false);
        }} />
      {show && (
        <ul role="listbox" className="absolute z-20 mt-1 w-full min-w-[260px] rounded-lg border bg-popover shadow-lg overflow-hidden">
          {hits.map((c, i) => (
            <li key={c.id} role="option" aria-selected={i === active}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setActive(i)} onClick={() => pick(c)}
                className={`w-full text-left px-3 py-2 text-sm flex gap-3 ${i === active ? "bg-muted" : ""}`}>
                <span className="min-w-0 flex-1"><span className="block font-medium truncate">{c.name}</span><span className="block text-xs text-muted-foreground">{[c.hsn && `HSN ${c.hsn}`, `GST ${c.gstRate}%`].filter(Boolean).join(" · ")}</span></span>
                <span className="tabular-nums shrink-0">{formatINR(c.rate)}{c.unit ? <span className="text-xs text-muted-foreground"> /{c.unit}</span> : null}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ── Contact search ───────────────────────────────────────────────────────────

export function CustomerPicker({ kind, onPick }: { kind: "person" | "business"; onPick: (c: Customer) => void }) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Customer[]>([]);
  const [active, setActive] = useState(0);
  useEffect(() => {
    if (q.trim().length < 2) { setRows([]); return; }
    const t = setTimeout(async () => {
      const term = encodeURIComponent(q.trim());
      const [p, b] = await Promise.all([
        api<{ contacts: Omit<Customer, "kind">[] }>(`/api/contacts?q=${term}&limit=6`),
        api<Omit<Customer, "kind">[]>(`/api/companies?q=${term}`),
      ]);
      const people = (p.ok ? p.data.contacts : []).map((c) => ({ ...c, kind: "person" as const }));
      const firms = (b.ok && Array.isArray(b.data) ? b.data : []).slice(0, 6).map((c) => ({ ...c, kind: "business" as const }));
      // The kind chosen above comes first
      setRows(kind === "business" ? [...firms, ...people] : [...people, ...firms]); setActive(0);
    }, 200);
    return () => clearTimeout(t);
  }, [q, kind]);
  const pick = (c: Customer) => { onPick(c); setQ(""); setRows([]); };
  return (
    <div className="relative">
      <input className={field} aria-label="Search Contacts" placeholder={kind === "business" ? "Search businesses in Contacts…" : "Search Contacts…"} value={q} onChange={(e) => setQ(e.target.value)}
        role="combobox" aria-expanded={rows.length > 0} aria-controls="contact-results" aria-autocomplete="list"
        onKeyDown={(e) => {
          if (!rows.length) return;
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(rows.length - 1, a + 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
          if (e.key === "Enter") { e.preventDefault(); pick(rows[active]); }
          if (e.key === "Escape") setRows([]);
        }} />
      {q.trim().length >= 2 && (
        <ul id="contact-results" role="listbox" className="absolute z-10 mt-1 w-full rounded-xl border bg-popover shadow-lg overflow-hidden max-h-80 overflow-y-auto">
          {rows.length === 0 ? <li className="px-3 py-2 text-sm text-muted-foreground">Nobody matches. Type the customer in below; they&apos;re saved to Contacts.</li> : rows.map((c, i) => (
            <li key={c.kind + c.id} role="option" aria-selected={i === active}>
              <button type="button" className={`w-full text-left px-3 py-2 text-sm hover:bg-muted flex items-center gap-2.5 ${i === active ? "bg-muted" : ""}`} onMouseEnter={() => setActive(i)} onClick={() => pick(c)}>
                <span className={`grid place-items-center w-7 h-7 rounded-lg shrink-0 ${c.kind === "business" ? "tone-violet" : "tone-blue"}`}>{c.kind === "business" ? <Building2 className="w-3.5 h-3.5" /> : <User className="w-3.5 h-3.5" />}</span>
                <span className="min-w-0">
                  <span className="block font-medium truncate">{c.billingName || c.name}</span>
                  <span className="block text-xs text-muted-foreground truncate">{[c.kind === "business" ? "Business" : "Person", c.kind === "person" ? c.company : null, c.gstin, c.phone].filter(Boolean).join(" · ")}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ── Send dialog ──────────────────────────────────────────────────────────────

type Act = (path: string, init: RequestInit, okText?: string) => Promise<{ ok: boolean; data: Doc & { link?: string; waLink?: string; error?: string; sentRecipients?: string[]; failedRecipients?: string[]; delivery?: "delivered" | "pending"; viaTemplate?: boolean } }>;

function SendDialog({ doc, onClose, act }: { doc: Doc; onClose: () => void; act: Act }) {
  const [email, setEmail] = useState({ to: doc.customerEmail ?? "", cc: "", bcc: "" });
  const [showCopies, setShowCopies] = useState(false);
  const [phone, setPhone] = useState(doc.customerPhone ?? "");
  const [busy, setBusy] = useState<"" | "email" | "whatsapp" | "link">("");
  const [out, setOut] = useState<{ ok: boolean; text: string; link?: string; waLink?: string; email?: boolean } | null>(null);
  const label = docLabel(doc.type).toLowerCase();
  const [preview, setPreview] = useState<Messages | null>(null);

  // The exact text the customer gets (refreshed after a send: the amount due can change)
  useEffect(() => {
    let live = true;
    api<Messages>(`/api/invoices/${doc.id}/send`).then((r) => { if (live && r.ok) setPreview(r.data); });
    return () => { live = false; };
  }, [doc.id, doc.paid, doc.status]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);

  async function send(channel: "email" | "whatsapp" | "link") {
    if (busy) return;
    const parsed = channel === "email" ? parseInvoiceRecipients(email) : null;
    if (parsed && !parsed.recipients) { setOut({ ok: false, text: parsed.error, email: true }); return; }
    setBusy(channel); setOut(null);
    const recipients = channel === "email" ? email : channel === "whatsapp" ? { to: phone } : {};
    const r = await act("/send", { method: "POST", body: JSON.stringify({ channel, ...recipients }) });
    setBusy("");
    if (!r.ok) { setOut({ ok: false, text: r.data.error ?? "Couldn't send", email: channel === "email", waLink: r.data.waLink, link: r.data.link }); return; }
    if (channel === "email") {
      const sent = r.data.sentRecipients ?? [];
      const failed = r.data.failedRecipients ?? [];
      if (failed.length && parsed?.recipients) {
        const rejected = new Set(failed.map(address => address.toLowerCase()));
        const retry = (addresses: string[]) => addresses.filter(address => rejected.has(address.toLowerCase())).join(", ");
        setEmail({ to: retry(parsed.recipients.to), cc: retry(parsed.recipients.cc), bcc: retry(parsed.recipients.bcc) });
        setShowCopies(true);
      }
      const summary = sent.length === 1 ? `Emailed to ${sent[0]}.` : sent.length ? `Emailed to ${sent.length} recipients.` : "Email sent.";
      setOut({ ok: failed.length === 0, email: true, text: failed.length ? `${summary} The mail server rejected ${failed.join(", ")}. Only those addresses are left in the fields for retry.` : summary });
      return;
    }
    const how = r.data.viaTemplate ? " using your WhatsApp template (no reply from them in 24 hours)" : "";
    let text = channel === "whatsapp"
      ? r.data.delivery === "delivered" ? `Delivered on WhatsApp to ${phone}${how}.` : `Sent to ${phone}${how}. WhatsApp hasn't confirmed delivery yet; you'll get a notification if it isn't delivered.`
      : `Link ready${doc.status === "draft" ? "; marked as sent" : ""}`;
    if (channel === "link" && r.data.link) {
      try { await navigator.clipboard.writeText(r.data.link); text = `Link copied${doc.status === "draft" ? "; marked as sent" : ""}`; } catch { /* the link is shown to copy by hand */ }
    }
    setOut({ ok: true, text, link: r.data.link, waLink: r.data.waLink });
  }

  return (
    <Portal><div className="fixed inset-0 z-50 grid place-items-end sm:place-items-center" onClick={onClose}>
      <div className="absolute inset-0 bg-black/40" />
      <div role="dialog" aria-modal="true" aria-labelledby="send-title" onClick={(e) => e.stopPropagation()}
        className="relative w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl border bg-background p-5 flex flex-col gap-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start gap-3 max-md:-order-2">
          <div className="mr-auto"><h2 id="send-title" className="text-lg font-semibold">Send {doc.number}</h2>
            <p className="text-sm text-muted-foreground">{formatINR(doc.type === "invoice" ? Math.max(0, doc.total - doc.paid) : doc.total)} · {doc.customerName}{doc.status === "draft" ? `. Sending issues the ${label} and locks its items.` : ""}</p></div>
          <button type="button" aria-label="Close" className="p-1.5 rounded-lg hover:bg-muted" onClick={onClose}><X className="w-4 h-4" /></button>
        </div>

        <section aria-labelledby="invoice-email-title" className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p id="invoice-email-title" className="flex items-center gap-1.5 text-sm font-medium"><Mail className="w-4 h-4" /> Email with the PDF attached</p>
            <button type="button" aria-expanded={showCopies} aria-controls={showCopies ? "invoice-email-copies" : undefined}
              className="text-sm font-medium text-indigo-700 dark:text-indigo-300 hover:underline" disabled={!!busy}
              onClick={() => setShowCopies(value => !value)}>{showCopies ? "Hide Cc / Bcc" : "Show Cc / Bcc"}</button>
          </div>
          <label className="block space-y-1 text-sm">
            <span>To</span>
            <textarea className={field + " min-h-10"} rows={1} inputMode="email" autoCapitalize="none" spellCheck={false} maxLength={3000}
              value={email.to} disabled={!!busy} onChange={e => setEmail({ ...email, to: e.target.value })}
              placeholder="billing@example.com" aria-describedby="invoice-email-help" />
          </label>
          {showCopies && <div id="invoice-email-copies" className="space-y-2">
            {(["cc", "bcc"] as const).map(key => <label key={key} className="block space-y-1 text-sm">
              <span>{key === "cc" ? "Cc" : "Bcc"}</span>
              <textarea className={field + " min-h-10"} rows={1} inputMode="email" autoCapitalize="none" spellCheck={false} maxLength={3000}
                value={email[key]} disabled={!!busy} onChange={e => setEmail({ ...email, [key]: e.target.value })} />
            </label>)}
          </div>}
          <p id="invoice-email-help" className="text-xs text-muted-foreground">
            Separate addresses with commas, semicolons, or new lines. Up to {MAX_INVOICE_RECIPIENTS} recipients.
            {showCopies && " Bcc addresses are hidden from other recipients."}
          </p>
          <button type="button" className={btnPrimary} disabled={!!busy || !Object.values(email).some(value => value.trim())}
            onClick={() => send("email")}>{busy === "email" && <Loader2 className="w-4 h-4 animate-spin" />} Send email</button>
          <MessagePreview title="Preview email" subject={preview?.email.subject} text={preview?.email.text} link={preview?.link} />
          {out?.email && <p role={out.ok ? "status" : "alert"} className={`break-words rounded-lg p-2.5 text-sm ${out.ok ? "bg-green-500/10 text-green-700 dark:text-green-300" : "bg-red-500/10 text-red-700 dark:text-red-300"}`}>{out.text}</p>}
        </section>

        {/* Phones: WhatsApp first, it's how most customers get paid reminders */}
        <section className="space-y-2 max-md:-order-1">
          <p className="text-sm font-medium flex items-center gap-1.5"><MessageCircle className="w-4 h-4" /> WhatsApp the link</p>
          <div className="flex gap-2">
            <input className={field} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98765 43210" aria-label="Customer WhatsApp number" />
            <button type="button" className={btnPrimary + " shrink-0"} disabled={!!busy || !phone} onClick={() => send("whatsapp")}>{busy === "whatsapp" ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Send</button>
          </div>
          <p className="text-xs text-muted-foreground">Sends from your WhatsApp Business number. WhatsApp only delivers a typed message within 24 hours of the customer&apos;s last message; after that it sends your approved template (Billing settings → WhatsApp), or offers “Open in WhatsApp”.</p>
          <MessagePreview title="Preview WhatsApp message" text={preview?.whatsapp.text} link={preview?.link} />
        </section>

        <section className="space-y-2">
          <p className="text-sm font-medium flex items-center gap-1.5"><Link2 className="w-4 h-4" /> Share the link yourself</p>
          <button type="button" className={btnGhost} disabled={!!busy} onClick={() => send("link")}>{busy === "link" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Copy className="w-4 h-4" />} Copy customer link</button>
        </section>

        {out && !out.email && (
          <div role={out.ok ? "status" : "alert"} className={`rounded-lg p-3 text-sm space-y-2 ${out.ok ? "bg-green-500/10 text-green-700 dark:text-green-300" : "bg-red-500/10 text-red-700 dark:text-red-300"}`}>
            <p>{out.text}</p>
            {out.link && <input readOnly className={field + " text-foreground"} value={out.link} onFocus={(e) => e.currentTarget.select()} aria-label="Customer link" />}
            {out.waLink && <a className={btnGhost + " text-foreground"} href={out.waLink} target="_blank" rel="noreferrer"><MessageCircle className="w-4 h-4" /> Open in WhatsApp instead</a>}
          </div>
        )}
      </div>
    </div></Portal>
  );
}

type Messages = { link: string; email: { subject: string; text: string }; whatsapp: { text: string } };

/** The message as the customer will read it, with the customer link clickable to check it. */
function MessagePreview({ title, subject, text, link }: { title: string; subject?: string; text?: string; link?: string }) {
  if (!text) return null;
  const parts = link ? text.split(link) : [text];
  return (
    <details className="rounded-lg border bg-muted/30 text-sm">
      <summary className="cursor-pointer select-none px-3 py-2 font-medium">{title}</summary>
      <div className="space-y-1.5 border-t px-3 py-2">
        {subject && <p><span className="text-muted-foreground">Subject:</span> {subject}</p>}
        <p className="whitespace-pre-wrap break-words">{parts.map((p, i) => <span key={i}>{p}{i < parts.length - 1 && <a className="text-indigo-700 dark:text-indigo-300 underline" href={link} target="_blank" rel="noreferrer">{link}</a>}</span>)}</p>
        {subject && <p className="text-xs text-muted-foreground">The PDF is attached.</p>}
      </div>
    </details>
  );
}

// ── Payments ─────────────────────────────────────────────────────────────────

function Payments({ doc, act, busy, readOnly, confirm }: {
  doc: Doc; act: Act; busy: boolean; readOnly: boolean;
  confirm: (o: { title: string; body?: string; action: string; danger?: boolean }) => Promise<boolean>;
}) {
  const due = Math.max(0, doc.total - doc.paid);
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(localToday());
  const [method, setMethod] = useState("UPI");
  const [reference, setReference] = useState("");
  const [tds, setTds] = useState("");
  const [into, setInto] = useState("");
  const [deposit, setDeposit] = useState<{ id: string; name: string; sub: string }[]>([]);
  const canPay = !readOnly && doc.status !== "cancelled" && due > 0;
  const rv = doc.type === "receipt";
  // The customer's advance receipts not yet adjusted (tax invoices)
  const [advances, setAdvances] = useState<{ id: string; number: string; issueDate: string; total: number; left: number }[]>([]);
  useEffect(() => {
    if (!canPay || rv) return;
    api<{ advances: typeof advances }>(`/api/invoices/${doc.id}/advances`).then((r) => { if (r.ok) setAdvances(r.data.advances); });
  }, [canPay, rv, doc.id, doc.paid]);
  async function adjust(a: { id: string; number: string; left: number }) {
    const amt = Math.min(a.left, due);
    await act("/advances", { method: "POST", body: JSON.stringify({ receiptId: a.id }) }, `Advance ${a.number} of ${formatINR(amt)} adjusted`);
  }
  useEffect(() => {
    if (!canPay) return;
    api<{ accounts: { id: string; name: string; sub: string }[]; defaultId: string }>("/api/invoices/deposit-accounts").then((r) => { if (r.ok) { setDeposit(r.data.accounts); setInto(r.data.defaultId); } });
  }, [canPay]);
  // Cash goes to the cash account; anything else to the bank picked (Accounts on)
  useEffect(() => { if (!deposit.length) return; const c = deposit.find((a) => a.sub === "cash"); if (/cash/i.test(method) && c) setInto(c.id); else if (into === c?.id) setInto(deposit.find((a) => a.sub === "bank")?.id ?? into); }, [method, deposit]); // eslint-disable-line react-hooks/exhaustive-deps
  async function add() {
    const t = tds.trim() ? parseRupees(tds) ?? 0 : 0;
    const p = amount.trim() ? parseRupees(amount) : due - t;
    if (!p || p <= 0) return;
    const r = await act("/payments", { method: "POST", body: JSON.stringify({ amount: p, paidOn, method, reference, tds: t, accountId: into || undefined }) }, rv ? `Advance of ${formatINR(p)} received` : p + t >= due ? "Paid in full" : `Payment of ${formatINR(p)} recorded`);
    if (r.ok) { setAmount(""); setReference(""); setTds(""); }
  }
  async function removePayment(id: string, amt: number) {
    if (!(await confirm({ title: `Remove the ${formatINR(amt)} payment?`, body: "The balance due goes back up.", action: "Remove payment", danger: true }))) return;
    await act(`/payments?paymentId=${id}`, { method: "DELETE" }, "Payment removed");
  }
  return (
    <section className="rounded-xl border bg-card p-4 md:p-5 space-y-3">
      <h2 className="font-semibold flex items-center gap-2"><Receipt className="w-4 h-4" /> {rv ? "Money received" : "Payments"}</h2>
      {doc.payments.length === 0 ? <p className="text-sm text-muted-foreground">{rv ? "Record the advance when it reaches you: that issues the receipt." : "No payments recorded yet."}</p> : (
        <ul className="divide-y text-sm rounded-lg border">
          {doc.payments.map((p) => (
            <li key={p.id} className="px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-medium tabular-nums">{formatINR(p.amount)}{p.tds ? <span className="text-muted-foreground font-normal"> + {formatINR(p.tds)} TDS</span> : null}</span>
              <span className="text-muted-foreground">{fmtDate(p.paidOn)}{p.method ? ` · ${p.method}` : ""}{p.reference ? <> · {p.receiptId ? <Link className="text-indigo-600 hover:underline" href={`/invoicing/invoices/${p.receiptId}`}>{p.reference}</Link> : p.reference}</> : ""}{p.receiptId ? " (advance adjusted)" : ""}</span>
              {!readOnly && <button type="button" className="ml-auto text-xs text-muted-foreground hover:text-red-500" disabled={busy} onClick={() => removePayment(p.id, p.amount)}>Remove</button>}
            </li>
          ))}
        </ul>
      )}
      {canPay && !rv && advances.length > 0 && (
        <div className="rounded-lg border border-indigo-500/30 bg-indigo-500/5 p-3 space-y-2">
          <p className="text-sm font-medium">Advance received from this customer</p>
          <p className="text-xs text-muted-foreground">Set it off against this invoice. It shows as paid by advance; no new money is recorded.</p>
          <ul className="space-y-1.5">
            {advances.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <Link className="font-medium text-indigo-600 hover:underline" href={`/invoicing/invoices/${a.id}`}>{a.number}</Link>
                <span className="text-muted-foreground">{fmtDate(a.issueDate)} · {formatINR(a.left)} left{a.left < a.total ? ` of ${formatINR(a.total)}` : ""}</span>
                <button type="button" className={btnGhost + " ml-auto !py-1"} disabled={busy} onClick={() => adjust(a)}>Adjust {formatINR(Math.min(a.left, due))}</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {canPay && (
        <div className="rounded-lg bg-muted/40 p-3 space-y-3">
          <p className="text-sm font-medium">{rv ? "Record the advance received" : "Record a payment"}</p>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            <L label="Amount (₹)" hint={`Leave blank for the full ${formatINR(due)}`}><input className={field} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={String(due / 100)} /></L>
            <L label="Received on"><input type="date" className={field} value={paidOn} max={localToday()} onChange={(e) => setPaidOn(e.target.value)} /></L>
            <L label="Method"><SelectField className={field} value={method} onChange={(e) => setMethod(e.target.value)}>{METHODS.map((m) => <option key={m}>{m}</option>)}</SelectField></L>
            <L label="Reference"><input className={field} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UTR / cheque no." maxLength={100} /></L>
            {!rv && <L label="TDS deducted (₹)" hint="If the customer held back TDS"><input className={field} inputMode="decimal" value={tds} onChange={(e) => setTds(e.target.value)} placeholder="0" /></L>}
            {deposit.length > 0 && <L label="Received into"><SelectField className={field} value={into} onChange={(e) => setInto(e.target.value)}>{deposit.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</SelectField></L>}
          </div>
          <button type="button" className={btnPrimary} disabled={busy} onClick={add}><Receipt className="w-4 h-4" /> {rv ? `Record ${formatINR(amount.trim() ? parseRupees(amount) ?? 0 : due)} received` : amount.trim() ? "Record payment" : `Record full payment (${formatINR(due - (tds.trim() ? parseRupees(tds) ?? 0 : 0))}${tds.trim() ? " + TDS" : ""})`}</button>
        </div>
      )}
    </section>
  );
}
