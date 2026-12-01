"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { userHasApp } from "@/lib/apps";
import { useCurrentUser } from "@/components/auth/use-current-user";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Camera, Check, Copy, Download, ExternalLink, FileText, Loader2, MessageCircle, Phone, Plus, Printer, Send, Trash2, User, Wrench, X } from "lucide-react";
import { Sidebar } from "@/components/layout/sidebar";
import { usePublicConfig } from "@/components/auth/use-public-config";
import { flowFor, isOpen, JOB_PAYMENT_MODES, PAYMENT_MODES, POWER, SERVICE_TYPES, WARRANTY_DAYS, deviceName, partsTotal, statusOf, WARRANTY } from "@/lib/packs/repair/shared";
import { useEasyMode } from "@/components/packs/registry";
import { InvoicePreview } from "@/components/invoices/invoice-preview";
import { createDraft, type QuickLead } from "@/components/invoices/quick-invoice";
import { billableLines, useRepairConfig, DeviceFields, IntakeFields, StatusChip, api, bodyOf, btn, btnPrimary, draftOf, inp, lbl, rupees, shortDate, type JobDraft, type JobPart, type JobView, type Tech } from "./common";
import { SelectField } from "@/components/ui/select-field";
import { JobMessage } from "./job-message";

type DocStates = Partial<Record<"receipt" | "invoice" | "paid", { status: string; error: string | null; at: string }>>;
type Resp = { job: JobView; role: "manager" | "technician" | "sales"; technicians: Tech[]; customerToken?: string | null };
const newPart = (kind: JobPart["kind"] = "part"): JobPart => ({ id: Math.random().toString(36).slice(2, 10), kind, name: "", qty: 1, rate: 0, warrantyDays: 0 });

/** One repair job: what came in, who's on it, the work and parts, and moving it along. */
export function RepairJobPage({ id }: { id: string }) {
  const router = useRouter();
  const { modules } = usePublicConfig();
  const { user: me } = useCurrentUser();
  // Invoices only for people who can open Billing
  const canBill = modules.includes("invoice") && userHasApp(me, "invoice");
  const [data, setData] = useState<Resp | null>(null);
  const [missing, setMissing] = useState(false);
  const [draft, setDraft] = useState<JobDraft | null>(null);
  const [parts, setParts] = useState<JobPart[]>([]);
  const [diagnosis, setDiagnosis] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState("");
  const [err, setErr] = useState("");
  const { itemLabel, statuses } = useRepairConfig();
  const easy = useEasyMode();
  const [copied, setCopied] = useState(false);
  const [origin, setOrigin] = useState("");
  useEffect(() => { setOrigin(window.location.origin); }, []);
  // The customer's page shows all their items, so it's the one link they need
  const statusUrl = data ? `${origin}/r/${data.customerToken ?? data.job.publicToken}` : "";
  /** Copy the customer's link; where the clipboard is blocked, select it in the box so it can be copied by hand */
  async function copyStatus() {
    try { await navigator.clipboard.writeText(statusUrl); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { const el = document.querySelector<HTMLInputElement>('input[aria-label="Status page link"]'); el?.focus(); el?.select(); try { document.execCommand("copy"); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* selected for a manual copy */ } }
  }
  const [hand, setHand] = useState({ work: "", paymentMode: "" });
  const [photoV, setPhotoV] = useState(0);
  const [docs, setDocs] = useState<DocStates>({});

  const load = useCallback(async () => {
    const r = await api<Resp>(`/api/repair/jobs/${id}`);
    if (!r.ok) { setMissing(true); return; }
    setData(r.data); setDraft(draftOf(r.data.job)); setParts(r.data.job.parts); setDiagnosis(r.data.job.diagnosis ?? ""); setDirty(false);
    setHand({ work: r.data.job.work ?? "", paymentMode: r.data.job.paymentMode ?? "" });
  }, [id]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void api<DocStates>(`/api/repair/jobs/${id}/docs`).then((r) => r.ok && setDocs(r.data)); }, [id, data]);
  async function sendDoc(kind: "receipt" | "invoice" | "paid") {
    setSaving(`doc-${kind}`); setErr("");
    const r = await api<DocStates>(`/api/repair/jobs/${id}/docs`, { method: "POST", body: JSON.stringify({ kind }) });
    setSaving("");
    if (!r.ok) setErr(r.error); else setDocs(r.data);
  }

  const job = data?.job;
  const tech = data?.role === "technician";
  const total = useMemo(() => partsTotal(parts), [parts]);
  // Inventory on: part names come from stock, and using them takes them out of stock
  const [stockParts, setStockParts] = useState<{ name: string; rate: number; qty: number; unit: string | null; serial: boolean }[]>([]);
  useEffect(() => { if (modules.includes("inventory")) void fetch("/api/repair/parts").then((r) => r.json()).then((d) => setStockParts(d.parts ?? [])).catch(() => {}); }, [modules]);

  async function patch(body: Record<string, unknown>, label: string) {
    setSaving(label); setErr("");
    const r = await api<JobView>(`/api/repair/jobs/${id}`, { method: "PATCH", body: JSON.stringify(body) });
    setSaving("");
    if (!r.ok) { setErr(r.error); return false; }
    await load();
    return true;
  }
  const handBody = () => ({ work: hand.work, ...(tech ? {} : { paymentMode: hand.paymentMode || null }) });
  const saveAll = () => patch({ ...(tech ? {} : bodyOf(draft!)), ...(tech ? { serial: draft!.serial, accessories: draft!.accessories, condition: draft!.condition, power: draft!.power, liquid: draft!.liquid === "1", physical: draft!.physical === "1" } : {}), diagnosis, parts: parts.filter((p) => p.name.trim()), ...handBody() }, "save");
  const setStatus = (status: string) => patch({ status, ...(dirty ? { diagnosis, parts: parts.filter((p) => p.name.trim()) } : {}) }, status);
  // Moving to "Payment received" with money still due on the invoice: record the payment on the invoice too
  // One line per way they paid: half cash, half UPI is two lines
  const [pay, setPay] = useState<{ status: string; due: number; lines: { amount: string; method: string }[] } | null>(null);
  const changeStatus = (status: string) => {
    const due = data?.job?.invoice ? Math.round((data.job.invoice.total - data.job.invoice.paid) * 100) / 100 : 0;
    if (statusOf(status, statuses).kind === "paid" && canBill && data?.job?.invoice && due > 0 && data.role !== "technician") { setPay({ status, due, lines: [{ amount: String(due), method: "UPI" }] }); return; }
    void setStatus(status);
  };
  async function confirmPay(record: boolean) {
    if (!pay || !data?.job?.invoice) return;
    let mode: string | null = null;
    if (record) {
      const lines = pay.lines.map((l) => ({ amount: Math.round(Number(l.amount) * 100), method: l.method })).filter((l) => l.amount > 0);
      if (!lines.length) { setErr("Enter the amount received"); return; }
      setSaving("pay"); setErr("");
      for (const l of lines) {
        const r = await api(`/api/invoices/${data.job.invoice.id}/payments`, { method: "POST", body: JSON.stringify(l) });
        if (!r.ok) { setSaving(""); setErr(r.error); await load(); return; }
      }
      setSaving("");
      mode = new Set(lines.map((l) => l.method)).size > 1 ? "Split" : lines[0].method;
    }
    const to = pay.status; setPay(null);
    if (mode) await patch({ status: to, paymentMode: mode, ...(dirty ? { diagnosis, parts: parts.filter((p) => p.name.trim()) } : {}) }, to);
    else await setStatus(to);
  }

  /** One invoice for every device this customer has in that isn't billed yet (this one first). Billing links them back once saved. */
  /**
   * One click: a draft invoice for every item this customer has in that isn't billed yet (this one first),
   * linked to those jobs, then shown in a popup to check and send. Diagnostic charges only where nothing else was done.
   */
  async function makeInvoice() {
    if (!job) return;
    setSaving("invoice"); setErr("");
    const [others, lead] = await Promise.all([
      api<{ jobs: JobView[] }>(`/api/repair/jobs?leadId=${job.leadId}&status=all`),
      api<QuickLead>(`/api/leads/${job.leadId}`),
    ]);
    const all = [job, ...(others.ok ? others.data.jobs.filter((j) => j.id !== job.id && !j.invoice && j.status !== "cancelled") : [])];
    const bill = billableLines(all, (j) => (j.id === job.id ? parts : j.parts));
    if (!bill.lines.length) { setSaving(""); setErr("Add parts or services (or an estimate) to bill first."); return; }
    const r = await createDraft("invoice", lead.ok ? { ...lead.data, id: job.leadId } : { id: job.leadId, name: job.customer?.name ?? "Customer" }, bill.lines, { notes: bill.notes, linkUrl: bill.linkUrl });
    setSaving("");
    if (!r.ok) { setErr(r.error); return; }
    await load();
    setPreview(r.invoice);
  }
  const [preview, setPreview] = useState<{ id: string; number: string; status: string; token?: string } | null>(null);
  async function sendInvoice() {
    if (!job?.invoice) return;
    setSaving("send"); setErr("");
    const r = await api<{ waLink?: string }>(`/api/invoices/${job.invoice.id}/send`, { method: "POST", body: JSON.stringify({ channel: "whatsapp" }) });
    setSaving("");
    if (!r.ok) setErr(r.error); else setSent(true);
  }
  const [sent, setSent] = useState(false);
  async function upload(kind: "photo" | "proof", file: File | undefined) {
    if (!file) return;
    const fd = new FormData(); fd.append("file", file);
    setSaving(kind); setErr("");
    const r = await fetch(`/api/repair/jobs/${id}/file?kind=${kind}`, { method: "POST", body: fd }).catch(() => null);
    setSaving("");
    if (!r?.ok) { setErr((await r?.json().catch(() => null))?.error ?? "Upload failed"); return; }
    setPhotoV((v) => v + 1); await load();
  }

  async function remove() {
    if (!job || !confirmDelete) { setConfirmDelete(true); return; }
    const r = await api(`/api/repair/jobs/${id}`, { method: "DELETE" });
    if (r.ok) router.push("/crm/repair"); else setErr(r.error);
  }
  const [confirmDelete, setConfirmDelete] = useState(false);

  const shell = (children: React.ReactNode) => (
    <div className="app-shell bg-background"><Sidebar /><main className="flex-1 min-w-0 overflow-y-auto">{children}</main></div>
  );
  if (missing) return shell(<div className="max-w-xl mx-auto p-8 text-center"><p className="font-semibold">This job doesn&apos;t exist or isn&apos;t yours.</p><Link href="/crm/repair" className="text-indigo-600 hover:underline text-sm">Back to repair jobs</Link></div>);
  if (!job || !draft) return shell(<div className="max-w-6xl mx-auto p-4 md:p-6 space-y-4"><div className="skeleton h-32 rounded-2xl" /><div className="skeleton h-96 rounded-2xl" /></div>);

  const st = statusOf(job.status, statuses);
  const steps = flowFor(job.serviceType, statuses, job.status);
  const idx = steps.indexOf(job.status);
  const nextAny = idx >= 0 && idx < steps.length - 1 ? statusOf(steps[idx + 1], statuses) : null;
  // Recording a payment is the front desk's: technicians don't get that step
  const next = nextAny && !(tech && nextAny.kind === "paid") ? nextAny : null;
  const overdue = job.promisedAt && isOpen(job.status, statuses) && job.status !== "ready" && job.status !== "paid" && Date.parse(job.promisedAt) < Date.now();
  const phoneDigits = (job.customer?.phone ?? "").replace(/\D/g, "");

  return shell(
    <div className="max-w-6xl mx-auto p-4 md:p-6 space-y-5 pb-24">
      <Link href="/crm/repair" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="w-4 h-4" /> Repair jobs</Link>

      <header className="rounded-2xl border bg-card overflow-hidden">
        <div className="h-1" style={{ backgroundColor: st.color }} />
        <div className="p-4 md:p-5 space-y-4">
          <div className="flex flex-wrap items-start gap-4">
            <span className="w-14 h-14 rounded-2xl grid place-items-center text-white shrink-0" style={{ backgroundColor: st.color }}><Wrench className="w-6 h-6" /></span>
            <div className="min-w-0 flex-1 basis-60">
              <h1 className="text-xl md:text-2xl font-bold leading-tight">{deviceName(job)}</h1>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                <span className="font-mono text-foreground">{job.code}</span><StatusChip status={job.status} />
                <span>Received {new Date(job.receivedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</span>
                {job.warranty !== "none" && <span className="text-[11px] font-medium px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">{WARRANTY.find((w) => w.id === job.warranty)?.label}</span>}
                {job.urgent && <span className="text-[11px] font-medium px-1.5 py-0.5 rounded-full bg-red-600 text-white">Urgent</span>}
                {job.serviceType !== "store" && <span className="text-[11px] font-medium px-1.5 py-0.5 rounded-full bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300">{SERVICE_TYPES.find((x) => x.id === job.serviceType)?.label}{job.slotDate ? ` · ${shortDate(job.slotDate)}${job.slot ? ` ${job.slot}` : ""}` : ""}</span>}
                {job.branch && <span>{job.branch} branch</span>}
                {overdue && <span className="text-[11px] font-medium px-1.5 py-0.5 rounded-full bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300">Past promised date</span>}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <a href={`/api/repair/jobs/${job.id}/docs?pdf=receipt`} target="_blank" rel="noreferrer" className={btn}><Printer className="w-4 h-4" /> Print receipt</a>
              {!tech && canBill && !job.invoice && <button className={btn} onClick={() => void makeInvoice()} disabled={saving === "invoice"}>{saving === "invoice" ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />} Make invoice</button>}
              {!tech && canBill && job.invoice && <button className={btn} onClick={() => setPreview({ id: job.invoice!.id, number: job.invoice!.number, status: job.invoice!.status, token: job.invoice!.token })}><FileText className="w-4 h-4" /> Invoice</button>}
              {data!.role === "manager" && (
                <button className={`${btn} ${confirmDelete ? "border-red-300 text-red-600" : "text-muted-foreground"}`} onClick={remove} onBlur={() => setConfirmDelete(false)} aria-label="Delete job">
                  <Trash2 className="w-4 h-4" />{confirmDelete && " Delete?"}
                </button>
              )}
            </div>
          </div>

          {/* Status: one click forward, or pick any */}
          <div className="flex flex-wrap items-center gap-2">
            <SelectField aria-label="Status" value={job.status} onChange={(e) => changeStatus(e.target.value)} className={`${inp} w-full sm:w-60`} disabled={!!saving}>
              {statuses.filter((s) => s.id === job.status || (s.on && !(tech && (s.kind === "paid" || s.kind === "cancelled")))).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </SelectField>
            {next && (
              <button className={btnPrimary + " h-10"} onClick={() => changeStatus(next.id)} disabled={!!saving}>
                {saving === next.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />} Mark {next.label.toLowerCase()}
              </button>
            )}
            <div className="flex flex-1 min-w-48 gap-1 items-center" aria-hidden>
              {steps.map((s, i) => {
                const pos = idx;
                return <span key={s} title={statusOf(s, statuses).label} className="flex-1 h-1.5 rounded-full" style={{ backgroundColor: i <= pos && job.status !== "cancelled" ? statusOf(s, statuses).color : "var(--muted)" }} />;
              })}
            </div>
          </div>
        </div>
      </header>

      {pay && job.invoice && (
        <section className="rounded-2xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/20 p-4 space-y-3" aria-label="Payment received">
          <p className="font-semibold">Payment for invoice {job.invoice.number}</p>
          {pay.lines.map((l, i) => {
            const set = (x: Partial<typeof l>) => setPay({ ...pay, lines: pay.lines.map((y, j) => (j === i ? { ...y, ...x } : y)) });
            return (
              <div key={i} className="flex flex-wrap items-end gap-3">
                <div><label htmlFor={`pay-amt-${i}`} className={lbl}>{pay.lines.length > 1 ? `Amount ${i + 1} (₹)` : "Amount received (₹)"}</label>
                  <input id={`pay-amt-${i}`} inputMode="decimal" value={l.amount} onChange={(e) => set({ amount: e.target.value.replace(/[^\d.]/g, "") })} className={`${inp} w-40 tabular-nums`} /></div>
                <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={`Paid by (${i + 1})`}>
                  {PAYMENT_MODES.map((m) => (
                    <button key={m} type="button" role="radio" aria-checked={l.method === m} onClick={() => set({ method: m })}
                      className={`h-10 px-3 rounded-lg border text-sm ${l.method === m ? "bg-emerald-600 text-white border-emerald-600" : "bg-card hover:bg-muted"}`}>{m}</button>
                  ))}
                </div>
                {pay.lines.length > 1 && <button type="button" aria-label="Remove this part" onClick={() => setPay({ ...pay, lines: pay.lines.filter((_, j) => j !== i) })} className="h-10 w-10 inline-flex items-center justify-center rounded-lg text-muted-foreground hover:text-red-500 hover:bg-muted"><X className="w-4 h-4" /></button>}
              </div>
            );
          })}
          {(() => {
            const got = pay.lines.reduce((s, l) => s + (Number(l.amount) || 0), 0), left = Math.round((pay.due - got) * 100) / 100;
            return (
              <div className="flex flex-wrap items-center gap-3 text-sm">
                {pay.lines.length < 4 && <button type="button" className={btn} onClick={() => setPay({ ...pay, lines: [...pay.lines, { amount: left > 0 ? String(left) : "", method: pay.lines.some((l) => l.method === "Cash") ? "UPI" : "Cash" }] })}><Plus className="w-4 h-4" /> Split payment (e.g. part cash, part UPI)</button>}
                <span className="tabular-nums text-muted-foreground">Total ₹{got.toLocaleString("en-IN")} of ₹{pay.due.toLocaleString("en-IN")}{left > 0 ? ` · ₹${left.toLocaleString("en-IN")} still due` : left < 0 ? " · more than the balance" : ""}</span>
              </div>
            );
          })()}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnPrimary} onClick={() => void confirmPay(true)} disabled={!!saving}>{saving === "pay" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Record payment</button>
            <button type="button" className={btn} onClick={() => void confirmPay(false)} disabled={!!saving}>Change status only</button>
            <button type="button" className={btn} onClick={() => setPay(null)} disabled={!!saving}>Cancel</button>
          </div>
        </section>
      )}
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}

      <div className="grid gap-5 lg:grid-cols-[20rem_minmax(0,1fr)] items-start">
        <aside className="space-y-4 min-w-0">
          <section className="rounded-2xl border bg-card p-4 space-y-3">
            <h2 className="text-sm font-semibold flex items-center gap-2"><User className="w-4 h-4 text-indigo-600" /> Customer</h2>
            {job.customer ? (
              <div className="space-y-1.5 text-sm">
                <p className="font-semibold">{job.customer.name}</p>
                {job.customer.company && <p className="text-muted-foreground">{job.customer.company}</p>}
                {job.customer.phone && <p className="flex items-center gap-2"><Phone className="w-3.5 h-3.5 text-muted-foreground" /><a href={`tel:${job.customer.phone}`} className="hover:underline">{job.customer.phone}</a>
                  {phoneDigits && <a href={`https://wa.me/${phoneDigits}`} target="_blank" rel="noreferrer" className="text-green-600" aria-label="WhatsApp"><MessageCircle className="w-3.5 h-3.5" /></a>}</p>}
                {job.customer.city && <p className="text-muted-foreground">{job.customer.city}</p>}
                {job.canOpenLead && <Link href={`/crm/leads/${job.leadId}`} className="inline-block text-indigo-600 hover:underline text-xs pt-1">Open lead</Link>}
              </div>
            ) : <p className="text-sm text-muted-foreground">The lead was deleted.</p>}
          </section>
          {job.customer?.phone && <JobMessage jobId={job.id} />}
          {job.invoice && canBill && (
            <section className="rounded-2xl border bg-card p-4 text-sm space-y-2">
              <h2 className="text-sm font-semibold flex items-center gap-2"><FileText className="w-4 h-4 text-indigo-600" /> Invoice {job.invoice.number}</h2>
              <p className="flex justify-between"><span className="text-muted-foreground">Total</span><b className="tabular-nums">{rupees(job.invoice.total)}</b></p>
              <p className="flex justify-between"><span className="text-muted-foreground">Status</span>
                <span className={job.invoice.paid >= job.invoice.total ? "text-emerald-600 font-medium" : "text-amber-600 font-medium"}>{job.invoice.paid >= job.invoice.total ? "Paid" : job.invoice.paid > 0 ? `${rupees(job.invoice.total - job.invoice.paid)} due` : job.invoice.status === "draft" ? "Draft" : "Unpaid"}</span></p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button className={btn} onClick={() => setPreview({ id: job.invoice!.id, number: job.invoice!.number, status: job.invoice!.status, token: job.invoice!.token })}><ExternalLink className="w-4 h-4" /> Preview</button>
                {!tech && <button className={btn} onClick={() => void sendInvoice()} disabled={saving === "send"}>{saving === "send" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} {sent ? "Link sent" : "Send link"}</button>}
              </div>
            </section>
          )}
          {/* Simple mode too: branch managers resend the receipt and invoice from here */}
          {!tech && (
            <section className="rounded-2xl border bg-card p-4 text-sm space-y-2">
              <h2 className="text-sm font-semibold flex items-center gap-2"><Send className="w-4 h-4 text-green-600" /> PDFs on WhatsApp</h2>
              {(["receipt", "invoice", "paid"] as const).filter((k) => k === "receipt" || (job.invoice && (k === "invoice" || job.invoice.paid >= job.invoice.total))).map((k) => {
                const d = docs[k];
                return (
                  <div key={k} className="flex items-center gap-2">
                    <span className="flex-1 min-w-0">{{ receipt: `${itemLabel} receipt`, invoice: "Invoice", paid: "Paid invoice" }[k]}
                      <span className={`block text-xs ${d?.status === "failed" ? "text-red-600" : "text-muted-foreground"}`}>{!d ? "Not sent" : d.status === "sent" ? `Sent ${shortDate(d.at)}` : d.status === "queued" ? `Sending… ${d.error ? `(retrying: ${d.error})` : ""}` : `Failed: ${d.error ?? ""}`}</span></span>
                    <a className={btn} href={k === "receipt" ? `/api/repair/jobs/${job.id}/docs?pdf=receipt&download=1` : `/api/invoices/${job.invoice!.id}/pdf?download=1`} download aria-label={`Download ${k} PDF`}><Download className="w-4 h-4" /></a>
                    <button className={btn} onClick={() => void sendDoc(k)} disabled={saving === `doc-${k}`}>{saving === `doc-${k}` ? <Loader2 className="w-4 h-4 animate-spin" /> : null}{d ? "Resend" : "Send"}</button>
                  </div>
                );
              })}
            </section>
          )}
          {!tech && !easy && (
            <section className="rounded-2xl border bg-card p-4 text-sm space-y-2">
              <h2 className="text-sm font-semibold">Customer&apos;s status page</h2>
              <p className="text-xs text-muted-foreground">Live status of all this customer&apos;s {itemLabel.toLowerCase()}s, with receipts and invoices. It&apos;s the link in your WhatsApp messages.</p>
              <input readOnly aria-label="Status page link" value={statusUrl} onFocus={(e) => e.currentTarget.select()} className="w-full h-9 rounded-lg border bg-muted/40 px-2.5 text-xs font-mono" />
              <div className="flex gap-2">
                <a href={`/r/${data!.customerToken ?? job.publicToken}`} className={btn}><ExternalLink className="w-4 h-4" /> View</a>
                <button className={btn} onClick={() => void copyStatus()}>{copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />} {copied ? "Copied" : "Copy link"}</button>
              </div>
            </section>
          )}
          <section className="rounded-2xl border bg-card p-4 text-sm space-y-2">
            <h2 className="text-sm font-semibold flex items-center gap-2"><Camera className="w-4 h-4 text-indigo-600" /> {itemLabel} photo</h2>
            {job.photoId && <img src={`/api/repair/jobs/${job.id}/file?kind=photo&v=${photoV}`} alt="Device as received" className="rounded-lg border w-full max-h-56 object-cover" />}
            <label className={`${btn} cursor-pointer`}>{saving === "photo" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />} {job.photoId ? "Replace photo" : "Add photo"}
              <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => void upload("photo", e.target.files?.[0])} /></label>
          </section>
          <section className="rounded-2xl border bg-card p-4 text-sm space-y-2">
            <h2 className="text-sm font-semibold">Timeline</h2>
            <p className="flex justify-between"><span className="text-muted-foreground">Received</span><span>{shortDate(job.receivedAt)}</span></p>
            {job.promisedAt && <p className="flex justify-between"><span className="text-muted-foreground">Promised</span><span className={overdue ? "text-red-600 font-medium" : ""}>{shortDate(job.promisedAt)}</span></p>}
            {job.readyAt && <p className="flex justify-between"><span className="text-muted-foreground">Ready</span><span>{shortDate(job.readyAt)}</span></p>}
            {job.deliveredAt && <p className="flex justify-between"><span className="text-muted-foreground">Delivered</span><span>{shortDate(job.deliveredAt)}</span></p>}
            <p className="flex justify-between"><span className="text-muted-foreground">Technician</span><span>{job.technicianName ?? "Not given yet"}</span></p>
          </section>
        </aside>

        <div className="space-y-4 min-w-0">
          <section className="rounded-2xl border bg-card p-4 md:p-5 space-y-4">
            <h2 className="font-semibold">{itemLabel} and problem</h2>
            {tech ? (
              <div className="grid gap-3 sm:grid-cols-2 text-sm">
                <p><span className="text-muted-foreground">Problem: </span>{job.issue}</p>
                <p><span className="text-muted-foreground">Warranty: </span>{WARRANTY.find((w) => w.id === job.warranty)?.label}</p>
                {(["serial", "accessories", "condition"] as const).map((k) => (
                  <div key={k}><label htmlFor={`t-${k}`} className={lbl}>{k === "serial" ? "Serial / service tag" : k === "accessories" ? "Received with" : "Condition"}</label>
                    <input id={`t-${k}`} value={draft[k]} onChange={(e) => { setDraft({ ...draft, [k]: e.target.value }); setDirty(true); }} className={inp} /></div>
                ))}
              </div>
            ) : <DeviceFields v={draft} set={(k, val) => { setDraft({ ...draft, [k]: val }); setDirty(true); }} techs={data!.technicians} />}
          </section>

          <details className="rounded-2xl border bg-card p-4 md:p-5 group">
            <summary className="font-semibold cursor-pointer list-none flex items-center gap-2"><span className="group-open:rotate-90 transition-transform text-muted-foreground">›</span> Intake details</summary>
            <div className="pt-4">
            {tech ? (
              <div className="grid gap-3 sm:grid-cols-3 text-sm">
                <p><span className="text-muted-foreground">Service: </span>{SERVICE_TYPES.find((x) => x.id === job.serviceType)?.label}</p>
                <div><label htmlFor="t-power" className={lbl}>Power</label>
                  <SelectField id="t-power" value={draft.power} onChange={(e) => { setDraft({ ...draft, power: e.target.value }); setDirty(true); }} className={inp}>{POWER.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</SelectField></div>
                <div className="flex flex-col gap-2 justify-end">
                  {(["liquid", "physical"] as const).map((k) => <label key={k} className="flex items-center gap-2"><input type="checkbox" className="w-4 h-4 accent-indigo-600" checked={draft[k] === "1"} onChange={(e) => { setDraft({ ...draft, [k]: e.target.checked ? "1" : "" }); setDirty(true); }} /> {k === "liquid" ? "Liquid damage" : "Physical damage"}</label>)}
                </div>
              </div>
            ) : <IntakeFields v={draft} set={(k, val) => { setDraft({ ...draft, [k]: val }); setDirty(true); }} />}
            </div>
          </details>

          <section className="rounded-2xl border bg-card p-4 md:p-5 space-y-4">
            <div><label htmlFor="j-diagnosis" className="font-semibold block mb-2">Diagnosis</label>
              <textarea id="j-diagnosis" value={diagnosis} onChange={(e) => { setDiagnosis(e.target.value); setDirty(true); }} rows={4} maxLength={3000}
                placeholder="What you found, and what needs doing" className={`${inp} h-auto py-2 resize-y`} /></div>

            <div className="space-y-2">
              <h3 className="font-semibold">Parts and services</h3>
              <div className="overflow-x-auto -mx-1">
                <table className="w-full text-sm min-w-[740px]">
                  <thead><tr className="text-xs text-muted-foreground text-left"><th className="font-medium px-1 pb-1 w-28">Type</th><th className="font-medium px-1 pb-1">Item</th><th className="font-medium px-1 pb-1 w-20">Qty</th><th className="font-medium px-1 pb-1 w-28">Rate (₹)</th><th className="font-medium px-1 pb-1 w-48">Warranty</th><th className="font-medium px-1 pb-1 w-24 text-right">Amount</th><th className="w-8" /></tr></thead>
                  <tbody>
                    {parts.map((p, i) => {
                      const upd = (patch: Partial<JobPart>) => { setParts((l) => l.map((x, j) => (j === i ? { ...x, ...patch } : x))); setDirty(true); };
                      return (
                        <tr key={p.id}>
                          <td className="p-1"><SelectField aria-label="Type" value={p.kind} onChange={(e) => upd({ kind: e.target.value as JobPart["kind"] })} className={`${inp} h-9 px-2`}><option value="part">Part</option><option value="service">Service</option></SelectField></td>
                          <td className="p-1"><input aria-label="Item" value={p.name} list={p.kind === "part" && stockParts.length ? "stock-parts" : undefined}
                            onChange={(e) => { const sp = stockParts.find((x) => x.name.toLowerCase() === e.target.value.trim().toLowerCase()); upd({ name: e.target.value, ...(sp && !p.rate ? { rate: sp.rate } : {}) }); }}
                            placeholder={p.kind === "part" ? "Display panel 14\"" : "Labour"} className={`${inp} h-9`} />
                            {p.kind === "part" && (() => { const sp = stockParts.find((x) => x.name.toLowerCase() === p.name.trim().toLowerCase()); return sp ? <span className={`block text-[11px] mt-0.5 ${sp.qty <= 0 ? "text-red-600" : "text-muted-foreground"}`}>{sp.serial ? "Pick its serial number in Inventory → Record stock" : `${sp.qty} ${sp.unit ?? ""} in stock · comes out of stock when saved`}</span> : null; })()}</td>
                          <td className="p-1"><input aria-label="Qty" inputMode="decimal" value={p.qty} onChange={(e) => upd({ qty: Number(e.target.value.replace(/[^\d.]/g, "")) || 0 })} className={`${inp} h-9 tabular-nums`} /></td>
                          <td className="p-1"><input aria-label="Rate" inputMode="decimal" value={p.rate || ""} onChange={(e) => upd({ rate: Number(e.target.value.replace(/[^\d.]/g, "")) || 0 })} className={`${inp} h-9 tabular-nums`} /></td>
                          <td className="p-1"><WarrantyPick days={p.warrantyDays ?? 0} onChange={(d) => upd({ warrantyDays: d })} inp={inp} /></td>
                          <td className="p-1 text-right tabular-nums">{rupees(p.qty * p.rate)}</td>
                          <td className="p-1"><button aria-label="Remove line" onClick={() => { setParts((l) => l.filter((_, j) => j !== i)); setDirty(true); }} className="p-1.5 rounded text-muted-foreground hover:text-red-500 hover:bg-muted"><X className="w-4 h-4" /></button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {stockParts.length > 0 && <datalist id="stock-parts">{stockParts.map((x) => <option key={x.name} value={x.name}>{`${x.qty} in stock`}</option>)}</datalist>}
              <div className="flex flex-wrap items-center gap-2">
                <button className={btn} onClick={() => { setParts((l) => [...l, newPart("part")]); setDirty(true); }}><Plus className="w-4 h-4" /> Part</button>
                <button className={btn} onClick={() => { setParts((l) => [...l, newPart("service")]); setDirty(true); }}><Plus className="w-4 h-4" /> Service</button>
                <p className="ml-auto text-sm">Total <b className="tabular-nums text-base">{rupees(total)}</b>{job.estimate ? <span className="text-muted-foreground"> · estimate {rupees(job.estimate)}</span> : null}</p>
              </div>
            </div>
          </section>

          <section className="rounded-2xl border bg-card p-4 md:p-5 space-y-4">
            <h2 className="font-semibold">Hand-over</h2>
            <div><label htmlFor="j-work" className={lbl}>Work done</label>
              <textarea id="j-work" value={hand.work} onChange={(e) => { setHand({ ...hand, work: e.target.value }); setDirty(true); }} rows={3} maxLength={3000}
                placeholder="What was done, and how it was tested" className={`${inp} h-auto py-2 resize-y`} /></div>
            {!tech && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div><label htmlFor="j-paymentMode" className={lbl}>Payment mode</label>
                  <SelectField id="j-paymentMode" value={hand.paymentMode} onChange={(e) => { setHand({ ...hand, paymentMode: e.target.value }); setDirty(true); }} className={inp}>
                    <option value="">Not paid yet</option>{JOB_PAYMENT_MODES.map((m) => <option key={m} value={m}>{m === "Split" ? "Split (e.g. part cash, part UPI)" : m}</option>)}
                  </SelectField></div>
                <div><span className={lbl}>Payment screenshot</span>
                  <div className="flex items-center gap-2">
                    {job.paymentProofId && <a href={`/api/repair/jobs/${job.id}/file?kind=proof&v=${photoV}`} target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline text-sm">View</a>}
                    <label className={`${btn} cursor-pointer`}>{saving === "proof" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />} {job.paymentProofId ? "Replace" : "Add"}
                      <input type="file" accept="image/*" className="sr-only" onChange={(e) => void upload("proof", e.target.files?.[0])} /></label>
                  </div></div>
              </div>
            )}
          </section>
        </div>
      </div>

      {preview && <InvoicePreview invoice={preview} onClose={() => setPreview(null)} onChanged={() => void load()} />}

      {dirty && (
        <div className="fixed bottom-4 left-4 right-20 md:left-auto md:right-48 z-30 rounded-xl border bg-card shadow-lg p-3 flex items-center gap-3">
          <span className="text-sm text-muted-foreground mr-auto">Unsaved changes</span>
          <button className={btn} onClick={() => void load()}>Discard</button>
          <button className={btnPrimary} onClick={() => void saveAll()} disabled={saving === "save"}>{saving === "save" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Save</button>
        </div>
      )}
    </div>
  );
}

/** Warranty on a line: a ready-made period, or Custom (a number of days, months or years) */
function WarrantyPick({ days, onChange, inp }: { days: number; onChange: (d: number) => void; inp: string }) {
  const preset = WARRANTY_DAYS.some((w) => w.d === days);
  const [custom, setCustom] = useState(!preset);
  const unit = days % 365 === 0 ? 365 : days % 30 === 0 ? 30 : 1;
  const [n, setN] = useState(preset ? "" : String(days / unit));
  const [u, setU] = useState(preset ? 30 : unit);
  if (!custom) {
    return (
      <SelectField aria-label="Warranty" value={String(days)} onChange={(e) => {
        if (e.target.value === "custom") { setCustom(true); setN(""); setU(30); return; }
        onChange(Number(e.target.value));
      }} className={`${inp} h-9 px-2`}>
        {WARRANTY_DAYS.map((w) => <option key={w.d} value={w.d}>{w.label}</option>)}
        <option value="custom">Custom…</option>
      </SelectField>
    );
  }
  const set = (nn: string, uu: number) => { setN(nn); setU(uu); onChange(Math.min(3650, Math.max(0, Math.round((Number(nn) || 0) * uu)))); };
  return (
    <div className="flex gap-1">
      <input aria-label="Warranty length" inputMode="numeric" value={n} placeholder="0" onChange={(e) => set(e.target.value.replace(/\D/g, "").slice(0, 4), u)} className={`${inp} h-9 px-2 w-12 tabular-nums`} />
      <SelectField aria-label="Warranty unit" value={String(u)} onChange={(e) => {
        if (e.target.value === "list") { setCustom(false); onChange(0); return; }
        set(n, Number(e.target.value));
      }} className={`${inp} h-9 px-1.5 min-w-[6.5rem]`}>
        <option value="1">days</option><option value="30">months</option><option value="365">years</option><option value="list">Back to list</option>
      </SelectField>
    </div>
  );
}
