"use client";

import { AiScanButton } from "@/components/ui/ai-box";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, Mail, MessageCircle, Pencil, Phone, Trash2 } from "lucide-react";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { useConfirm } from "@/components/invoices/shared";
import { RowsSkeleton } from "@/components/ui/skeletons";
import { BILLING_KEYS } from "@/lib/billing";
import { GST_STATES } from "@/lib/gst";
import { PERSON_FIELDS, PERSON_KEYS } from "@/lib/contact-fields";
import { BillingFields, billingForm, emptyBilling, type BillingForm } from "./billing-fields";
import { DealsSection, InvoicesSection, ProjectsSection, Totals } from "./related";
import { Avatar, FormHead, CompanyInput, CoreInputs, Field, JSON_HEADERS, LabelChip, LabelEditor, RecordShell, btnGhost, btnPrimary, card, fmtDate, inp, parseLabels,
  type Deal, type Invoices, type PersonRow, type Proj, type Team } from "./shared";

type Detail = { contact: PersonRow; company: { id: string; name: string; industry: string | null; website: string | null } | null; conversationId: string | null;
  leads: Deal[]; invoices: Invoices; projects: Proj[] | null; crm: boolean; team: Team };
const SUGGEST = ["Customer", "Prospect", "Lead", "Partner", "Vendor"];
const digits = (p: string) => p.replace(/\D/g, "").replace(/^0+/, "");
const waLink = (p: string) => { const d = digits(p); return `https://wa.me/${d.length === 10 ? "91" + d : d}`; };

/** One person: who they are, how to reach them, and everything they have across the apps */
export function PersonPage({ id }: { id: string }) {
  const isNew = id === "new";
  const router = useRouter();
  const { isAdmin } = useCurrentUser();
  const { confirm, dialog } = useConfirm();
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState("");
  const [editing, setEditing] = useState(isNew);
  const load = () => fetch(`/api/contacts/${id}`, { cache: "no-store" }).then(async (r) => (r.ok ? setD(await r.json()) : setErr((await r.json().catch(() => ({}))).error ?? "Not found")));
  useEffect(() => { if (!isNew) void load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (isNew) return <RecordShell><Back /><PersonForm onSaved={(nid) => router.replace(`/contacts/${nid}`)} onCancel={() => router.push("/contacts")} /></RecordShell>;
  if (err) return <RecordShell><Back /><p className="text-muted-foreground py-16 text-center">{err}</p></RecordShell>;
  if (!d) return <RecordShell><Back /><RowsSkeleton rows={6} /></RecordShell>;
  const c = d.contact;
  const owner = d.team.find((t) => t.id === c.ownerId)?.name;
  async function remove() {
    if (!(await confirm({ title: `Delete ${c.name}?`, body: "Their deals, quotes and invoices stay; they just lose the link to this person.", action: "Delete", danger: true }))) return;
    await fetch(`/api/contacts/${id}`, { method: "DELETE" });
    router.push("/contacts");
  }

  return (
    <RecordShell>
      <Back />
      <header className={`${card} p-4 md:p-5 flex flex-wrap items-start gap-4`}>
        <Avatar name={c.name} size="lg" />
        <div className="min-w-0 flex-1">
          <h1 className="text-xl md:text-2xl font-bold break-words">{c.name}</h1>
          <p className="text-sm text-muted-foreground">
            {[c.jobTitle, c.department].filter(Boolean).join(", ")}{(c.jobTitle || c.department) && (d.company || c.company) ? " at " : ""}
            {d.company ? <Link className="text-foreground hover:underline" href={`/contacts/companies/${d.company.id}`}>{d.company.name}</Link> : c.company}
          </p>
          <div className="flex flex-wrap items-center gap-1.5 mt-2">
            {parseLabels(c.labels).map((l) => <LabelChip key={l} l={l} />)}
            <span className="text-xs text-muted-foreground">{owner ? `Owner: ${owner}` : "No owner"}</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {c.phone && <a className={btnGhost} href={`tel:${c.phone}`}><Phone className="w-4 h-4" /> Call</a>}
          {c.phone && (d.conversationId ? <Link className={btnGhost} href="/crm/inbox"><MessageCircle className="w-4 h-4" /> WhatsApp</Link>
            : <a className={btnGhost} href={waLink(c.phone)} target="_blank" rel="noreferrer"><MessageCircle className="w-4 h-4" /> WhatsApp</a>)}
          {c.email && <a className={btnGhost} href={`mailto:${c.email}`}><Mail className="w-4 h-4" /> Email</a>}
          {!editing && <button className={btnPrimary} onClick={() => setEditing(true)}><Pencil className="w-4 h-4" /> Edit</button>}
        </div>
      </header>

      <Totals deals={d.crm ? d.leads : null} invoices={d.invoices} projects={d.projects} />

      <div className="grid lg:grid-cols-[minmax(0,380px)_1fr] gap-4 items-start">
        <div className="space-y-4">
          {editing ? <PersonForm initial={c} company={d.company?.name ?? c.company ?? ""} team={d.team} onSaved={() => { setEditing(false); void load(); }} onCancel={() => setEditing(false)} />
            : <About c={c} team={d.team} />}
          {!editing && isAdmin && <button className="inline-flex items-center gap-1.5 text-sm text-red-600 hover:underline" onClick={remove}><Trash2 className="w-3.5 h-3.5" /> Delete this person</button>}
        </div>
        <div className="space-y-4 min-w-0">
          {d.crm && <DealsSection deals={d.leads} />}
          {d.invoices && <InvoicesSection invoices={d.invoices} newHref={`/invoicing/invoices/new?contact=${c.id}`} />}
          {d.projects && <ProjectsSection projects={d.projects} />}
          {c.notes && !editing && <section className={`${card} p-4`}><h2 className="text-sm font-semibold mb-1">Notes</h2><p className="text-sm whitespace-pre-wrap">{c.notes}</p></section>}
        </div>
      </div>
      {dialog}
    </RecordShell>
  );
}

const Back = () => <Link href="/contacts" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="w-4 h-4" /> People</Link>;

function Row({ l, v, href }: { l: string; v: React.ReactNode; href?: string }) {
  if (!v) return null;
  return <div className="grid grid-cols-[7.5rem_1fr] gap-2 py-1.5 text-sm"><dt className="text-muted-foreground">{l}</dt><dd className="min-w-0 break-words">{href ? <a className="hover:underline" href={href} target={href.startsWith("http") ? "_blank" : undefined} rel="noreferrer">{v}</a> : v}</dd></div>;
}
const stateName = (code: string | null | undefined) => GST_STATES.find((s) => s.code === code)?.name ?? code ?? "";

function About({ c, team }: { c: PersonRow; team: Team }) {
  const billing = BILLING_KEYS.some((k) => c[k]);
  return (
    <section className={`${card} p-4 space-y-3`}>
      <div><h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Contact</h2>
        <dl><Row l="Phone" v={c.phone} href={c.phone ? `tel:${c.phone}` : undefined} /><Row l="Other phone" v={c.altPhone} href={c.altPhone ? `tel:${c.altPhone}` : undefined} />
          <Row l="Email" v={c.email} href={c.email ? `mailto:${c.email}` : undefined} /><Row l="Other email" v={c.altEmail} href={c.altEmail ? `mailto:${c.altEmail}` : undefined} />
          <Row l="Prefers" v={c.preferredChannel} />{!c.phone && !c.email && <p className="text-sm text-muted-foreground">No phone or email yet.</p>}</dl></div>
      <div><h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Work</h2>
        <dl><Row l="Job title" v={c.jobTitle} /><Row l="Department" v={c.department} /><Row l="LinkedIn" v={c.linkedin?.replace(/^https?:\/\/(www\.)?/, "")} href={c.linkedin ?? undefined} /></dl>
        {!c.jobTitle && !c.department && !c.linkedin && <p className="text-sm text-muted-foreground">Not filled in.</p>}</div>
      <div><h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Billing &amp; tax</h2>
        {billing ? <dl><Row l="Bill to" v={c.billingName} /><Row l="GSTIN" v={c.gstin && <span className="font-mono">{c.gstin}</span>} /><Row l="PAN" v={c.pan && <span className="font-mono">{c.pan}</span>} />
          <Row l="Address" v={[c.billingAddress, c.billingCity, stateName(c.billingState), c.billingPincode, c.billingCountry].filter(Boolean).join(", ")} /><Row l="Ship to" v={c.shippingAddress} /></dl>
          : <p className="text-sm text-muted-foreground">No billing details. Add them to invoice this person.</p>}</div>
      <div><h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">More</h2>
        <dl><Row l="Owner" v={team.find((t) => t.id === c.ownerId)?.name} /><Row l="Source" v={c.source} /><Row l="Birthday" v={c.birthday && fmtDate(c.birthday)} /><Row l="Added" v={fmtDate(c.createdAt)} /></dl></div>
    </section>
  );
}

type CardScan = { name: string; company: string; jobTitle: string; phone: string; altPhone: string; email: string; altEmail: string; website: string; linkedin: string; address: string; city: string; state: string; pincode: string; gstin: string };

/** Add or edit a person: basics, work, billing, more, labels and notes */
export function PersonForm({ initial, company: company0 = "", team: team0, onSaved, onCancel }: { initial?: PersonRow; company?: string; team?: Team; onSaved: (id: string) => void; onCancel: () => void }) {
  const [team, setTeam] = useState<Team>(team0 ?? []);
  const [f, setF] = useState({ name: initial?.name ?? "", phone: initial?.phone ?? "", email: initial?.email ?? "", notes: initial?.notes ?? "" });
  const [company, setCompany] = useState(company0);
  const [core, setCore] = useState<Record<string, string>>(Object.fromEntries(PERSON_KEYS.map((k) => [k, ((initial as Record<string, unknown> | undefined)?.[k] as string) ?? ""])));
  const [bill, setBill] = useState<BillingForm>(initial ? billingForm(initial) : emptyBilling());
  const [labels, setLabels] = useState<string[]>(parseLabels(initial?.labels));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    if (team0) return;
    void fetch("/api/contacts?limit=1", { cache: "no-store" }).then((r) => r.json()).then((x) => setTeam(x.team ?? []));
    const co = new URLSearchParams(location.search).get("company");
    if (co) void fetch(`/api/companies/${co}`).then((r) => (r.ok ? r.json() : null)).then((x) => x && setCompany(x.company.name));
  }, [team0]);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!f.name.trim()) { setMsg("Name is required"); return; }
    setBusy(true); setMsg("");
    const body = JSON.stringify({ ...f, company, ...core, ...bill, labels });
    const r = initial ? await fetch(`/api/contacts/${initial.id}`, { method: "PATCH", headers: JSON_HEADERS, body }) : await fetch("/api/contacts", { method: "POST", headers: JSON_HEADERS, body });
    const x = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setMsg(x.error ?? "Couldn't save"); return; }
    onSaved(initial ? initial.id : x.contact.id);
  }
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const setC = (k: string, v: string) => setCore({ ...core, [k]: v });
  return (
    <form onSubmit={save} className={`${card} p-4 space-y-3 ${initial ? "" : "max-w-3xl"}`}>
      {!initial && <h1 className="text-xl font-bold">New person</h1>}
      {!initial && <AiScanButton<CardScan> label="Fill from visiting card" url="/api/ai/card" onRead={(r) => {
        setF((x) => ({ ...x, name: r.name || x.name, phone: r.phone || x.phone, email: r.email || x.email, notes: r.website && !x.notes.includes(r.website) ? [x.notes, r.website].filter(Boolean).join("\n") : x.notes }));
        if (r.company) setCompany(r.company);
        setCore((x) => ({ ...x, ...(r.jobTitle && { jobTitle: r.jobTitle }), ...(r.altPhone && { altPhone: r.altPhone }), ...(r.altEmail && { altEmail: r.altEmail }), ...(r.linkedin && { linkedin: r.linkedin }) }));
        setBill((x) => ({ ...x, ...(r.address && { billingAddress: r.address }), ...(r.city && { billingCity: r.city }), ...(r.state && { billingState: r.state }), ...(r.pincode && { billingPincode: r.pincode }), ...(r.gstin && { gstin: r.gstin }) }));
      }} />}
      <div className={`grid gap-3 ${initial ? "" : "sm:grid-cols-2"}`}>
        <FormHead t="Basics" />
        <Field label="Full name *"><input className={inp} value={f.name} onChange={set("name")} maxLength={200} autoFocus={!initial} /></Field>
        <Field label="Company"><CompanyInput value={company} onChange={setCompany} /></Field>
        <Field label="Phone"><input className={inp} type="tel" value={f.phone} onChange={set("phone")} maxLength={40} /></Field>
        <Field label="Email"><input className={inp} type="email" value={f.email} onChange={set("email")} maxLength={200} /></Field>
        <CoreInputs defs={PERSON_FIELDS} only={["altPhone", "altEmail", "preferredChannel"]} value={core} set={setC} team={team} />
        <FormHead t="Work" />
        <CoreInputs defs={PERSON_FIELDS} only={["jobTitle", "department", "linkedin"]} value={core} set={setC} team={team} />
        <FormHead t="More" />
        <CoreInputs defs={PERSON_FIELDS} only={["ownerId", "source", "birthday"]} value={core} set={setC} team={team} />
        <div className="sm:col-span-2"><span className="text-xs font-medium text-muted-foreground block mb-1">Labels</span><LabelEditor labels={labels} setLabels={setLabels} suggestions={SUGGEST} /></div>
        <div className="sm:col-span-2"><BillingFields kind="person" value={bill} onChange={setBill} /></div>
        <Field label="Notes" wide><textarea className={inp} rows={3} value={f.notes} onChange={set("notes")} maxLength={5000} /></Field>
      </div>
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button className={btnPrimary} disabled={busy}>{busy ? "Saving…" : initial ? "Save" : "Add person"}</button>
        <button type="button" className={btnGhost} onClick={onCancel}>Cancel</button>
        {msg && <span role="alert" className="text-sm text-red-600">{msg}</span>}
      </div>
    </form>
  );
}
