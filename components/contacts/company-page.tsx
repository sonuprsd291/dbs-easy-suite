"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, Globe, Mail, Pencil, Phone, Plus, Trash2, Users } from "lucide-react";
import { useCurrentUser } from "@/components/auth/use-current-user";
import { useConfirm } from "@/components/invoices/shared";
import { RowsSkeleton } from "@/components/ui/skeletons";
import { BILLING_KEYS } from "@/lib/billing";
import { GST_STATES } from "@/lib/gst";
import { COMPANY_FIELDS, COMPANY_KEYS } from "@/lib/contact-fields";
import { BillingFields, billingForm, emptyBilling, type BillingForm } from "./billing-fields";
import { DealsSection, InvoicesSection, ProjectsSection, Totals } from "./related";
import { Avatar, FormHead, CoreInputs, Field, JSON_HEADERS, LabelChip, LabelEditor, RecordShell, btnGhost, btnPrimary, card, fmtDate, inp, parseLabels,
  type CompanyRow, type Deal, type Invoices, type Proj, type Team } from "./shared";

type Person = { id: string; name: string; jobTitle: string | null; phone: string | null; email: string | null; labels: string | null };
type Detail = { company: CompanyRow; contacts: Person[]; deals: Deal[] | null; invoices: Invoices; projects: Proj[] | null; team: Team };
const SUGGEST = ["Customer", "Prospect", "Vendor", "Partner"];

/** One business: its details, its people, and everything it has across the apps */
export function CompanyPage({ id }: { id: string }) {
  const isNew = id === "new";
  const router = useRouter();
  const { isAdmin } = useCurrentUser();
  const { confirm, dialog } = useConfirm();
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState("");
  const [editing, setEditing] = useState(isNew);
  const load = () => fetch(`/api/companies/${id}`, { cache: "no-store" }).then(async (r) => (r.ok ? setD(await r.json()) : setErr((await r.json().catch(() => ({}))).error ?? "Not found")));
  useEffect(() => { if (!isNew) void load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (isNew) return <RecordShell><Back /><CompanyForm onSaved={(nid) => router.replace(`/contacts/companies/${nid}`)} onCancel={() => router.push("/contacts/companies")} /></RecordShell>;
  if (err) return <RecordShell><Back /><p className="text-muted-foreground py-16 text-center">{err}</p></RecordShell>;
  if (!d) return <RecordShell><Back /><RowsSkeleton rows={6} /></RecordShell>;
  const c = d.company;
  const owner = d.team.find((t) => t.id === c.ownerId)?.name;
  async function remove() {
    if (!(await confirm({ title: `Delete ${c.name}?`, body: "Its people stay in Contacts, without a company. Quotes and invoices keep the customer details they were made with.", action: "Delete", danger: true }))) return;
    await fetch(`/api/companies/${id}`, { method: "DELETE" });
    router.push("/contacts/companies");
  }

  return (
    <RecordShell>
      <Back />
      <header className={`${card} p-4 md:p-5 flex flex-wrap items-start gap-4`}>
        <Avatar name={c.name} company size="lg" />
        <div className="min-w-0 flex-1">
          <h1 className="text-xl md:text-2xl font-bold break-words">{c.name}</h1>
          <p className="text-sm text-muted-foreground">{[c.industry, c.size && `${c.size} employees`, [c.billingCity, GST_STATES.find((s) => s.code === c.billingState)?.name].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}</p>
          <div className="flex flex-wrap items-center gap-1.5 mt-2">
            {parseLabels(c.labels).map((l) => <LabelChip key={l} l={l} />)}
            <span className="text-xs text-muted-foreground">{owner ? `Account owner: ${owner}` : "No account owner"}</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {c.phone && <a className={btnGhost} href={`tel:${c.phone}`}><Phone className="w-4 h-4" /> Call</a>}
          {c.email && <a className={btnGhost} href={`mailto:${c.email}`}><Mail className="w-4 h-4" /> Email</a>}
          {c.website && <a className={btnGhost} href={/^https?:/.test(c.website) ? c.website : `https://${c.website}`} target="_blank" rel="noreferrer"><Globe className="w-4 h-4" /> Website</a>}
          {!editing && <button className={btnPrimary} onClick={() => setEditing(true)}><Pencil className="w-4 h-4" /> Edit</button>}
        </div>
      </header>

      <Totals deals={d.deals} invoices={d.invoices} projects={d.projects} />

      <div className="grid lg:grid-cols-[minmax(0,380px)_1fr] gap-4 items-start">
        <div className="space-y-4">
          {editing ? <CompanyForm initial={c} team={d.team} onSaved={() => { setEditing(false); void load(); }} onCancel={() => setEditing(false)} /> : <About c={c} team={d.team} />}
          {!editing && isAdmin && <button className="inline-flex items-center gap-1.5 text-sm text-red-600 hover:underline" onClick={remove}><Trash2 className="w-3.5 h-3.5" /> Delete this company</button>}
        </div>
        <div className="space-y-4 min-w-0">
          <section className={card}>
            <div className="flex items-center gap-2 px-4 py-3 border-b"><Users className="w-4 h-4 text-muted-foreground" />
              <h2 className="text-sm font-semibold mr-auto">People <span className="text-muted-foreground font-normal tabular-nums">{d.contacts.length}</span></h2>
              <Link className="inline-flex items-center gap-1 text-xs text-indigo-600 hover:underline" href={`/contacts/new?company=${c.id}`}><Plus className="w-3.5 h-3.5" /> Add person</Link></div>
            {d.contacts.length === 0 ? <p className="px-4 py-6 text-sm text-muted-foreground text-center">No people at this company yet.</p> : (
              <ul className="divide-y">{d.contacts.map((p) => (
                <li key={p.id}><Link href={`/contacts/${p.id}`} className="flex items-center gap-2.5 px-4 py-2.5 text-sm hover:bg-muted/40">
                  <Avatar name={p.name} size="sm" />
                  <span className="min-w-0 flex-1"><span className="block font-medium truncate">{p.name}</span><span className="block text-xs text-muted-foreground truncate">{[p.jobTitle, p.phone, p.email].filter(Boolean).join(" · ")}</span></span>
                  <span className="hidden sm:flex gap-1">{parseLabels(p.labels).slice(0, 2).map((l) => <LabelChip key={l} l={l} />)}</span>
                </Link></li>
              ))}</ul>
            )}
          </section>
          {d.deals && <DealsSection deals={d.deals} />}
          {d.invoices && <InvoicesSection invoices={d.invoices} newHref={`/invoicing/invoices/new?company=${c.id}`} />}
          {d.projects && <ProjectsSection projects={d.projects} />}
          {c.notes && !editing && <section className={`${card} p-4`}><h2 className="text-sm font-semibold mb-1">Notes</h2><p className="text-sm whitespace-pre-wrap">{c.notes}</p></section>}
        </div>
      </div>
      {dialog}
    </RecordShell>
  );
}

const Back = () => <Link href="/contacts/companies" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="w-4 h-4" /> Companies</Link>;
function Row({ l, v, href }: { l: string; v: React.ReactNode; href?: string }) {
  if (!v) return null;
  return <div className="grid grid-cols-[7.5rem_1fr] gap-2 py-1.5 text-sm"><dt className="text-muted-foreground">{l}</dt><dd className="min-w-0 break-words">{href ? <a className="hover:underline" href={href} target={href.startsWith("http") ? "_blank" : undefined} rel="noreferrer">{v}</a> : v}</dd></div>;
}
const stateName = (code: string | null | undefined) => GST_STATES.find((s) => s.code === code)?.name ?? code ?? "";

function About({ c, team }: { c: CompanyRow; team: Team }) {
  const billing = BILLING_KEYS.some((k) => c[k]);
  const web = c.website ? (/^https?:/.test(c.website) ? c.website : `https://${c.website}`) : undefined;
  return (
    <section className={`${card} p-4 space-y-3`}>
      <div><h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Company</h2>
        <dl><Row l="Phone" v={c.phone} href={c.phone ? `tel:${c.phone}` : undefined} /><Row l="Other phone" v={c.altPhone} href={c.altPhone ? `tel:${c.altPhone}` : undefined} />
          <Row l="Email" v={c.email} href={c.email ? `mailto:${c.email}` : undefined} /><Row l="Website" v={c.website?.replace(/^https?:\/\/(www\.)?/, "")} href={web} />
          <Row l="LinkedIn" v={c.linkedin?.replace(/^https?:\/\/(www\.)?/, "")} href={c.linkedin ?? undefined} /><Row l="Industry" v={c.industry} /><Row l="Employees" v={c.size} /></dl></div>
      <div><h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Billing &amp; tax</h2>
        {billing ? <dl><Row l="Legal name" v={c.billingName} /><Row l="GSTIN" v={c.gstin && <span className="font-mono">{c.gstin}</span>} /><Row l="PAN" v={c.pan && <span className="font-mono">{c.pan}</span>} />
          <Row l="Address" v={[c.billingAddress, c.billingCity, stateName(c.billingState), c.billingPincode, c.billingCountry].filter(Boolean).join(", ")} /><Row l="Ship to" v={c.shippingAddress} /></dl>
          : <p className="text-sm text-muted-foreground">No billing details. Add the GSTIN and address to invoice this company.</p>}</div>
      <div><h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">More</h2>
        <dl><Row l="Account owner" v={team.find((t) => t.id === c.ownerId)?.name} /><Row l="Source" v={c.source} /><Row l="Added" v={fmtDate(c.createdAt)} /></dl></div>
    </section>
  );
}

/** Add or edit a company: basics, profile, billing, labels and notes */
export function CompanyForm({ initial, team: team0, onSaved, onCancel }: { initial?: CompanyRow; team?: Team; onSaved: (id: string) => void; onCancel: () => void }) {
  const [team, setTeam] = useState<Team>(team0 ?? []);
  const [f, setF] = useState({ name: initial?.name ?? "", phone: initial?.phone ?? "", email: initial?.email ?? "", website: initial?.website ?? "", notes: initial?.notes ?? "" });
  const [core, setCore] = useState<Record<string, string>>(Object.fromEntries(COMPANY_KEYS.map((k) => [k, ((initial as Record<string, unknown> | undefined)?.[k] as string) ?? ""])));
  const [bill, setBill] = useState<BillingForm>(initial ? billingForm(initial) : emptyBilling());
  const [labels, setLabels] = useState<string[]>(parseLabels(initial?.labels));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => { if (!team0) void fetch("/api/contacts?limit=1", { cache: "no-store" }).then((r) => r.json()).then((x) => setTeam(x.team ?? [])); }, [team0]);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!f.name.trim()) { setMsg("Company name is required"); return; }
    setBusy(true); setMsg("");
    const body = JSON.stringify({ ...f, ...core, ...bill, labels });
    const r = initial ? await fetch(`/api/companies/${initial.id}`, { method: "PATCH", headers: JSON_HEADERS, body }) : await fetch("/api/companies", { method: "POST", headers: JSON_HEADERS, body });
    const x = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setMsg(x.error ?? "Couldn't save"); return; }
    if (!initial && x.existing) { setMsg(`${x.company.name} is already in Contacts: opening it`); }
    onSaved(initial ? initial.id : x.company.id);
  }
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const setC = (k: string, v: string) => setCore({ ...core, [k]: v });
  return (
    <form onSubmit={save} className={`${card} p-4 space-y-3 ${initial ? "" : "max-w-3xl"}`}>
      {!initial && <h1 className="text-xl font-bold">New company</h1>}
      <div className={`grid gap-3 ${initial ? "" : "sm:grid-cols-2"}`}>
        <FormHead t="Basics" />
        <Field label="Company name *"><input className={inp} value={f.name} onChange={set("name")} maxLength={200} autoFocus={!initial} /></Field>
        <Field label="Website"><input className={inp} value={f.website} onChange={set("website")} maxLength={200} placeholder="example.com" /></Field>
        <Field label="Phone"><input className={inp} type="tel" value={f.phone} onChange={set("phone")} maxLength={40} /></Field>
        <Field label="Email"><input className={inp} type="email" value={f.email} onChange={set("email")} maxLength={200} /></Field>
        <FormHead t="Profile" />
        <CoreInputs defs={COMPANY_FIELDS} only={["industry", "size", "altPhone", "linkedin"]} value={core} set={setC} team={team} />
        <FormHead t="More" />
        <CoreInputs defs={COMPANY_FIELDS} only={["ownerId", "source"]} value={core} set={setC} team={team} />
        <div className="sm:col-span-2"><span className="text-xs font-medium text-muted-foreground block mb-1">Labels</span><LabelEditor labels={labels} setLabels={setLabels} suggestions={SUGGEST} /></div>
        <div className="sm:col-span-2"><BillingFields kind="business" value={bill} onChange={setBill} /></div>
        <Field label="Notes" wide><textarea className={inp} rows={3} value={f.notes} onChange={set("notes")} maxLength={5000} /></Field>
      </div>
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button className={btnPrimary} disabled={busy}>{busy ? "Saving…" : initial ? "Save" : "Add company"}</button>
        <button type="button" className={btnGhost} onClick={onCancel}>Cancel</button>
        {msg && <span role="alert" className="text-sm text-red-600">{msg}</span>}
      </div>
    </form>
  );
}
