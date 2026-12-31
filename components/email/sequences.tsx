"use client";

/** Automated emails: a series of emails that starts by itself (a new lead, an invoice sent…) and stops when they reply. */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, Clock, Loader2, Plus, Trash2, UserPlus, Workflow, X } from "lucide-react";
import { PhoneSheet } from "@/components/mobile/ui";
import { usePhoneAction } from "@/components/mobile/phone-action";
import { HandoffCard, type Handoff, type HandoffTo } from "@/components/marketing/handoff";
import { EmailBody } from "./blocks";
import { api, Empty, Field, fullTime, ghost, input, INVOICE_FIELDS, Metric, Notice, Page, pct, pill, primary, ResultCards, rupees, Title, Toggle, useEmailMeta, type Meta, type Results, type Stats } from "./shared";

type Trigger = { type: "manual" | "lead_created" | "lead_stage" | "contact_label" | "invoice_sent" | "invoice_overdue"; value?: string | null };
type Step = { id: string; wait: number; unit: "hours" | "days"; subject: string; body: string };
type Sequence = { id: string; name: string; mailboxId: string | null; trigger: Trigger; steps: Step[]; stopOnReply: boolean; active: boolean; handoff: Handoff | null; createdAt: string };
type Row = Sequence & { from: string | null; people: { active: number | null; done: number | null; stopped: number | null }; stats: Stats; results: Results };
type Person = { id: string; email: string; name: string | null; step: number; nextAt: string | null; status: string; reason: string | null; passed: number | null; createdAt: string };

const TRIGGER_LABEL: Record<Trigger["type"], string> = {
  manual: "Only when I add people", lead_created: "A new lead comes into the CRM", lead_stage: "A lead moves to a pipeline stage",
  contact_label: "A contact gets a label", invoice_sent: "An invoice is sent", invoice_overdue: "An invoice becomes overdue",
};
export const describe = (t: Trigger, meta: Meta | null) => t.type === "lead_stage" ? `A lead moves to ${meta?.stages.find((s) => s.id === t.value)?.name ?? "a stage"}` : t.type === "contact_label" ? `A contact is labelled ${t.value}` : TRIGGER_LABEL[t.type];
const newStep = (i: number): Step => ({ id: Math.random().toString(36).slice(2, 10), wait: i === 0 ? 0 : 3, unit: "days", subject: "", body: "<p>Hi {{first_name|there}},</p><p></p><p>Thanks,<br>Your team</p>" });

export const PRESETS: { name: string; trigger: Trigger; steps: Omit<Step, "id">[] }[] = [
  { name: "Welcome new leads", trigger: { type: "lead_created" }, steps: [
    { wait: 0, unit: "hours", subject: "Thanks for getting in touch, {{first_name|there}}", body: "<p>Hi {{first_name|there}},</p><p>Thanks for reaching out. We've got your details and someone from our team will contact you shortly.</p><p>If it's urgent, just reply to this email.</p><p>Thanks,<br>Your team</p>" },
    { wait: 2, unit: "days", subject: "Anything we can help with?", body: "<p>Hi {{first_name|there}},</p><p>Just checking in: did you get what you needed? Reply with any questions and we'll get back to you the same day.</p><p>Thanks,<br>Your team</p>" },
  ] },
  { name: "Overdue invoice reminders", trigger: { type: "invoice_overdue" }, steps: [
    { wait: 0, unit: "hours", subject: "Reminder: invoice {{invoice_number}} is due", body: "<p>Hi {{first_name|there}},</p><p>A friendly reminder that invoice <b>{{invoice_number}}</b> for <b>{{amount_due}}</b> was due on {{due_date}}.</p><p>You can see and pay it here: <a href=\"{{invoice_link}}\">{{invoice_link}}</a></p><p>Please ignore this if you've already paid. Thank you!</p>" },
    { wait: 5, unit: "days", subject: "Second reminder: invoice {{invoice_number}}", body: "<p>Hi {{first_name|there}},</p><p>Invoice <b>{{invoice_number}}</b> for <b>{{amount_due}}</b> is still open. Could you let us know when we can expect payment?</p><p><a href=\"{{invoice_link}}\">View invoice</a></p><p>Thank you.</p>" },
  ] },
];

export function EmailSequences() {
  const router = useRouter();
  const { meta } = useEmailMeta();
  const [rows, setRows] = useState<Row[] | null>(null);
  const load = useCallback(() => { void api<{ sequences: Row[] }>("/api/email/sequences").then((r) => r.ok && setRows(r.data.sequences)); }, []);
  useEffect(load, [load]);
  async function create(p?: (typeof PRESETS)[number]) {
    const steps = p ? p.steps.map((s, i) => ({ ...s, id: `s${i}` })) : [newStep(0)];
    if (!p) steps[0].subject = "Hello {{first_name|there}}";
    const r = await api<{ sequence: Sequence }>("/api/email/sequences", { method: "POST", body: JSON.stringify({ name: p?.name ?? "New automated emails", trigger: p?.trigger ?? { type: "manual" }, steps, active: false }) });
    if (r.ok) router.push(`/email/sequences/${r.data.sequence.id}`);
  }
  usePhoneAction({ label: "New", icon: Plus, onClick: () => void create() });
  const usable = PRESETS.filter((p) => (p.trigger.type.startsWith("invoice") ? meta?.billing : p.trigger.type.startsWith("lead") ? meta?.crm : true));
  return (
    <Page wide>
      <Title title="Automated emails" eyebrow="Email marketing" actions={<button type="button" onClick={() => create()} className="max-md:hidden m-press inline-flex h-10 items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white"><Plus className="w-4 h-4" /> New</button>} />
      <p className="text-sm text-muted-foreground">A series of emails that goes out by itself, spaced out over days, and stops as soon as the person replies.</p>
      {!rows ? <div className="phone-card h-40 animate-pulse" /> : !rows.length ? (
        <Empty icon={Workflow} title="Nothing automated yet" text="Start with one of these, or build your own.">
          <div className="flex flex-wrap justify-center gap-2">{usable.map((p) => <button key={p.name} type="button" onClick={() => create(p)} className={ghost}>{p.name}</button>)}<button type="button" onClick={() => create()} className={primary}><Plus className="w-4 h-4" /> Blank</button></div>
        </Empty>
      ) : (
        <>
          <ul className="space-y-2">
            {rows.map((s) => (
              <li key={s.id}><Link href={`/email/sequences/${s.id}`} className="phone-card flex flex-wrap items-center gap-x-4 gap-y-1 p-4 hover:bg-muted/60">
                <span className="min-w-0 flex-1 basis-60">
                  <span className="flex items-center gap-2"><span className="truncate font-semibold">{s.name}</span><span className={`${pill} ${s.active ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" : "bg-muted text-muted-foreground"}`}>{s.active ? "On" : "Off"}</span></span>
                  <span className="block truncate text-sm text-muted-foreground">{describe(s.trigger, meta)} · {s.steps.length} email{s.steps.length === 1 ? "" : "s"}</span>
                </span>
                <span className="flex gap-5 text-center text-sm tabular-nums">
                  <span><span className="block font-bold">{s.people.active ?? 0}</span><span className="text-xs text-muted-foreground">in progress</span></span>
                  <span><span className="block font-bold">{s.stats.sent}</span><span className="text-xs text-muted-foreground">sent</span></span>
                  <span><span className="block font-bold">{pct(s.stats.opened, s.stats.sent)}</span><span className="text-xs text-muted-foreground">opened</span></span>
                  {s.results.revenue != null ? <span><span className="block font-bold">{rupees(s.results.revenue)}</span><span className="text-xs text-muted-foreground">payments</span></span>
                    : s.results.leads != null && <span><span className="block font-bold">{s.results.leads}</span><span className="text-xs text-muted-foreground">leads</span></span>}
                </span>
              </Link></li>
            ))}
          </ul>
          {usable.length > 0 && <div className="flex flex-wrap items-center gap-2 text-sm"><span className="text-muted-foreground">Ready-made:</span>{usable.map((p) => <button key={p.name} type="button" onClick={() => create(p)} className="font-semibold text-indigo-600">{p.name}</button>)}</div>}
        </>
      )}
    </Page>
  );
}

export function EmailSequence({ id }: { id: string }) {
  const router = useRouter();
  const { meta } = useEmailMeta();
  const [s, setS] = useState<Sequence | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [results, setResults] = useState<Results | null>(null);
  const [dirty, setDirty] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [handoffTo, setHandoffTo] = useState<HandoffTo>(null);
  useEffect(() => { void api<{ handoffTo: HandoffTo }>("/api/email/sequences").then((r) => r.ok && setHandoffTo(r.data.handoffTo)); }, []);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback((keep = false) => {
    void api<{ sequence: Sequence; people: Person[]; stats: Stats; results: Results }>(`/api/email/sequences/${id}`).then((r) => { if (r.ok) { if (!keep) setS(r.data.sequence); setPeople(r.data.people); setStats(r.data.stats); setResults(r.data.results); } });
  }, [id]);
  useEffect(() => load(), [load]);
  const set = (p: Partial<Sequence>) => { setS((x) => (x ? { ...x, ...p } : x)); setDirty(true); };
  const setStep = (i: number, p: Partial<Step>) => s && set({ steps: s.steps.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  async function save(extra: Partial<Sequence> = {}) {
    if (!s) return;
    setBusy(true);
    const r = await api<{ sequence: Sequence }>(`/api/email/sequences/${id}`, { method: "PATCH", body: JSON.stringify({ ...s, ...extra }) });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't save" }); return; }
    setS(r.data.sequence); setDirty(false);
    setMsg({ ok: true, text: extra.active === true ? "Switched on: it starts with the next event" : extra.active === false ? "Switched off" : "Saved" });
    load(true);
  }
  async function remove() {
    if (!window.confirm("Delete these automated emails? People in progress won't get the rest.")) return;
    await api(`/api/email/sequences/${id}`, { method: "DELETE" }); router.push("/email/sequences");
  }
  async function stop(e: Person) { await api(`/api/email/sequences/${id}/enroll`, { method: "POST", body: JSON.stringify({ stop: e.id }) }); load(true); }
  if (!s) return <Page><div className="phone-card h-64 animate-pulse" /></Page>;
  const invoice = s.trigger.type.startsWith("invoice");
  const trig: Trigger["type"][] = ["manual", ...(meta?.crm ? (["lead_created", "lead_stage"] as const) : []), "contact_label", ...(meta?.billing ? (["invoice_sent", "invoice_overdue"] as const) : [])];
  return (
    <Page wide>
      <Title title={s.name} eyebrow="Automated emails" back={{ href: "/email/sequences", label: "Automated emails" }}
        actions={<>
          {dirty && <button type="button" onClick={() => save()} disabled={busy} className={ghost}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}Save</button>}
          <button type="button" onClick={() => save({ active: !s.active })} disabled={busy} className={s.active ? ghost : primary}>{s.active ? "Switch off" : "Switch on"}</button>
        </>} />
      <div className="grid gap-5 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-3">
          <div className="phone-card space-y-3 p-4">
            <Field label="Name"><input value={s.name} onChange={(e) => set({ name: e.target.value })} className={input} /></Field>
            <Field label="Starts when">
              <select value={s.trigger.type} onChange={(e) => set({ trigger: { type: e.target.value as Trigger["type"], value: null } })} className={input}>{trig.map((t) => <option key={t} value={t}>{TRIGGER_LABEL[t]}</option>)}</select>
            </Field>
            {s.trigger.type === "lead_stage" && <Field label="Stage"><select value={s.trigger.value ?? ""} onChange={(e) => set({ trigger: { ...s.trigger, value: e.target.value } })} className={input}><option value="">Pick a stage…</option>{meta?.stages.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>}
            {s.trigger.type === "contact_label" && <Field label="Label"><input list="email-labels" value={s.trigger.value ?? ""} onChange={(e) => set({ trigger: { ...s.trigger, value: e.target.value } })} placeholder="Customer" className={input} /><datalist id="email-labels">{meta?.labels.map((l) => <option key={l} value={l} />)}</datalist></Field>}
            {s.trigger.type === "invoice_overdue" && <p className="text-xs text-muted-foreground">Stops by itself once the invoice is paid.</p>}
          </div>
          {s.steps.map((st, i) => (
            <div key={st.id}>
              <div className="flex items-center justify-center gap-2 py-1 text-xs font-semibold text-muted-foreground">
                <ArrowDown className="w-3.5 h-3.5" /><Clock className="w-3.5 h-3.5" />
                {i === 0 ? "Wait" : "Then wait"}
                <input aria-label={`Wait before email ${i + 1}`} inputMode="numeric" value={st.wait} onChange={(e) => setStep(i, { wait: Math.min(365, Number(e.target.value.replace(/\D/g, "")) || 0) })} className="h-7 w-12 rounded-md border bg-card text-center tabular-nums" />
                <select aria-label="Unit" value={st.unit} onChange={(e) => setStep(i, { unit: e.target.value as Step["unit"] })} className="h-7 rounded-md border bg-card px-1"><option value="hours">hours</option><option value="days">days</option></select>
                {i === 0 && st.wait === 0 && <span className="font-normal">(straight away)</span>}
              </div>
              <div className="phone-card p-4">
                <div className="flex items-center gap-2">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-indigo-600 text-xs font-bold text-white">{i + 1}</span>
                  <button type="button" onClick={() => setOpen(open === st.id ? null : st.id)} className="min-w-0 flex-1 truncate text-left font-semibold">{st.subject || "No subject yet"}</button>
                  {s.steps.length > 1 && <button type="button" onClick={() => set({ steps: s.steps.filter((_, j) => j !== i) })} aria-label={`Remove email ${i + 1}`} className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-red-600"><Trash2 className="w-4 h-4" /></button>}
                </div>
                {(open === st.id || !st.subject) && (
                  <div className="mt-3 space-y-3">
                    <Field label="Subject"><input value={st.subject} onChange={(e) => setStep(i, { subject: e.target.value })} className={input} /></Field>
                    <EmailBody value={st.body} onChange={(body) => setStep(i, { body })} extraFields={invoice ? INVOICE_FIELDS : []} minHeight={200} />
                  </div>
                )}
              </div>
            </div>
          ))}
          {s.steps.length < 20 && <button type="button" onClick={() => { const n = newStep(s.steps.length); set({ steps: [...s.steps, n] }); setOpen(n.id); }} className={`${ghost} w-full`}><Plus className="w-4 h-4" /> Add another email</button>}
        </div>
        <aside className="space-y-4">
          <Field label="Send from">
            <select value={s.mailboxId ?? ""} onChange={(e) => set({ mailboxId: e.target.value || null })} className={input}>
              <option value="">{meta?.mailboxes[0] ? `${meta.mailboxes[0].address} (first mailbox)` : "Connect a mailbox first"}</option>
              {meta?.mailboxes.map((m) => <option key={m.id} value={m.id}>{m.address}</option>)}
            </select>
          </Field>
          <div className="phone-card"><Toggle on={s.stopOnReply} onChange={(v) => set({ stopOnReply: v })} label="Stop when they reply" hint="Their reply comes into the Inbox; the rest isn't sent" /></div>
          <HandoffCard from="email" value={s.handoff} choices={handoffTo} opensOff={meta?.settings?.trackOpens === false} onChange={(handoff) => set({ handoff })} />
          {stats && <div className="grid grid-cols-2 gap-2"><Metric label="Sent" value={stats.sent} /><Metric label="Opened" value={pct(stats.opened, stats.sent)} /><Metric label="Replied" value={pct(stats.replied, stats.sent)} /><Metric label="Bounced" value={pct(stats.bounced, stats.sent)} /></div>}
          <button type="button" onClick={() => setAdding(true)} className={`${ghost} w-full`}><UserPlus className="w-4 h-4" /> Add people by hand</button>
          <button type="button" onClick={remove} className="flex w-full items-center justify-center gap-1.5 py-2 text-sm font-semibold text-red-600"><Trash2 className="w-4 h-4" /> Delete</button>
        </aside>
      </div>
      {results && !!stats?.sent && <ResultCards results={results} />}
      <section className="space-y-2">
        <h2 className="text-lg font-bold">People</h2>
        {!people.length ? <p className="text-sm text-muted-foreground">{s.active ? "No one yet. They're added when it next starts." : "Switch it on to start, or add people by hand."}</p> : (
          <ul className="phone-card divide-y">
            {people.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-x-3 px-4 py-2.5 text-sm">
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{p.name || p.email}</span>{p.name && <span className="block truncate text-xs text-muted-foreground">{p.email}</span>}</span>
                <span className="text-xs text-muted-foreground">
                  {p.status === "active" ? `Email ${p.step + 1} of ${s.steps.length}${p.nextAt ? ` · ${fullTime(p.nextAt)}` : ""}` : p.passed ? "Carried on in WhatsApp" : p.status === "done" ? "All sent" : `Stopped${p.reason ? ` (${p.reason})` : ""}`}
                </span>
                {p.status === "active" && <button type="button" onClick={() => stop(p)} aria-label={`Stop for ${p.email}`} className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-muted"><X className="w-4 h-4" /></button>}
              </li>
            ))}
          </ul>
        )}
      </section>
      {adding && <AddByHand id={id} onClose={() => setAdding(false)} onDone={(t) => { setAdding(false); load(true); setMsg({ ok: true, text: t }); }} />}
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

function AddByHand({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: (t: string) => void }) {
  const [emails, setEmails] = useState(""), [listId, setListId] = useState(""), [err, setErr] = useState("");
  const [lists, setLists] = useState<{ id: string; name: string; members: number }[]>([]);
  useEffect(() => { void api<{ lists: typeof lists }>("/api/email/lists").then((r) => r.ok && setLists(r.data.lists)); }, []);
  async function go() {
    const r = await api<{ started: number; already: number }>(`/api/email/sequences/${id}/enroll`, { method: "POST", body: JSON.stringify(listId ? { listId } : { emails }) });
    if (!r.ok) { setErr(r.data.error ?? "Couldn't add"); return; }
    onDone(`${r.data.started} started${r.data.already ? `, ${r.data.already} already on it` : ""}`);
  }
  return (
    <PhoneSheet title="Add people" onClose={onClose}>
      <div className="space-y-3">
        {lists.length > 0 && <Field label="Everyone on a list"><select value={listId} onChange={(e) => setListId(e.target.value)} className={input}><option value="">No, I&apos;ll type emails</option>{lists.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.members})</option>)}</select></Field>}
        {!listId && <Field label="Emails" hint="Separated by commas or new lines"><textarea value={emails} onChange={(e) => setEmails(e.target.value)} rows={4} className={`${input} h-auto py-2`} /></Field>}
        <p className="text-xs text-muted-foreground">It must be switched on for emails to go out.</p>
        {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
        <button type="button" onClick={go} disabled={!listId && !emails.trim()} className={`${primary} w-full`}>Start</button>
      </div>
    </PhoneSheet>
  );
}
