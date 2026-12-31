"use client";

/** One automated series: what starts it, its messages and what their buttons do, and who's on it. */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Clock, Loader2, MessageCircle, Plus, Send, Trash2, UserPlus, X } from "lucide-react";
import { PhoneSheet } from "@/components/mobile/ui";
import { WaTemplateFields, tplReady } from "@/components/leads/wa-template-fields";
import type { WaTemplate } from "@/lib/wa-templates";
import { api, Field, fullTime, ghost, input, Metric, Notice, Page, pct, primary, ResultCards, Title, Toggle, type Results } from "@/components/marketing/shared";
import { HandoffCard } from "@/components/marketing/handoff";
import { costText, NotConnected, phone, reach, type Stats } from "./shared";
import { newStep, OnPill, TRIGGER_LABEL, type Branch, type Counts, type Meta, type Sequence, type Step, type TriggerType } from "./sequences";

type Person = { id: string; phone: string; name: string | null; leadId: string | null; stepId: string | null; nextAt: string | null; status: "active" | "done" | "stopped"; reason: string | null; passed: number | null };
type StepStats = { stepId: string; sent: number; read: number; replied: number; tapped: number; failed: number };
type Data = { sequence: Sequence; counts: Counts; people: Person[]; steps: StepStats[]; stats: Stats; results: Results; chats: boolean };
const INVOICE = [["Invoice number", "{{invoice_number}}"], ["Amount due", "{{amount_due}}"], ["Due date", "{{due_date}}"], ["Invoice link", "{{invoice_link}}"]];

export function WaSequencePage({ id }: { id: string }) {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [tpls, setTpls] = useState<WaTemplate[]>([]);
  const [s, setS] = useState<Sequence | null>(null);
  const [dirty, setDirty] = useState(false), [busy, setBusy] = useState(false), [gone, setGone] = useState(false);
  const [sheet, setSheet] = useState<{ kind: "add" } | { kind: "test"; step: Step } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback((keep = true) => {
    void api<Data>(`/api/wa/sequences/${id}`).then((r) => { if (r.ok) { setData(r.data); if (!keep) setS(r.data.sequence); } else if (r.data.error === "Not found") setGone(true); });
  }, [id]);
  useEffect(() => {
    load(false);
    void api<Meta>("/api/wa/sequences").then((r) => r.ok && setMeta(r.data));
    void api<WaTemplate[]>("/api/whatsapp/templates").then((r) => r.ok && setTpls(r.data));
    const t = setInterval(load, 20_000);
    return () => clearInterval(t);
  }, [load]);
  if (gone) return <Page><Title title="Automated messages" back={{ href: "/whatsapp/sequences", label: "Automated messages" }} /><p className="text-sm text-muted-foreground">This was deleted.</p></Page>;
  if (!s || !data || !meta) return <Page><div className="phone-card h-64 animate-pulse" /></Page>;

  const set = (p: Partial<Sequence>) => { setS({ ...s, ...p }); setDirty(true); };
  const setStep = (sid: string, p: Partial<Step>) => set({ steps: s.steps.map((x) => (x.id === sid ? { ...x, ...p } : x)) });
  const patch = async (extra: Partial<Sequence> = {}) => {
    setBusy(true);
    const r = await api<{ sequence: Sequence }>(`/api/wa/sequences/${id}`, { method: "PATCH", body: JSON.stringify({ ...s, ...extra }) });
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't save" }); return; }
    setS(r.data.sequence); setDirty(false); load();
    setMsg({ ok: true, text: extra.active ? "Switched on. It starts with the next person" : extra.active === false ? "Switched off. People on it wait until it's on again" : "Saved" });
  };
  const switchOn = () => { if (window.confirm(`Switch on “${s.name}”? From now on it sends by itself, and Meta may charge for each message.`)) void patch({ active: true }); };
  const remove = async () => {
    if (!window.confirm("Delete this, with its results? People on it won't get the rest.")) return;
    const r = await api(`/api/wa/sequences/${id}`, { method: "DELETE" });
    if (r.ok) router.push("/whatsapp/sequences"); else setMsg({ ok: false, text: r.data.error ?? "Couldn't delete" });
  };
  const act = async (body: object) => {
    const r = await api<{ started?: number; skipped?: number }>(`/api/wa/sequences/${id}/people`, { method: "POST", body: JSON.stringify(body) });
    if (!r.ok) { setMsg({ ok: false, text: r.data.error ?? "Couldn't do that" }); return false; }
    if (r.data.started != null) setMsg({ ok: true, text: `${r.data.started} started${r.data.skipped ? `, ${r.data.skipped} left out (opted out, already on it or no usable number)` : ""}` });
    load();
    return true;
  };

  const invoice = s.trigger.type.startsWith("invoice"), r = reach(data.stats), cost = costText(data.stats.cost);
  const types = (Object.keys(TRIGGER_LABEL) as TriggerType[]).filter((t) => t === s.trigger.type || (t.startsWith("lead") ? meta.crm : t.startsWith("invoice") ? meta.billing : true));
  const label = (sid: string | null) => s.steps.findIndex((x) => x.id === sid) + 1;
  return (
    <Page wide>
      <Title title={s.name} eyebrow={<span className="inline-flex items-center gap-2">Automated messages <OnPill on={s.active} /></span>} back={{ href: "/whatsapp/sequences", label: "Automated messages" }}
        actions={<>
          {dirty && <button type="button" onClick={() => patch()} disabled={busy} className={ghost}>{busy && <Loader2 className="w-4 h-4 animate-spin" />}Save</button>}
          <button type="button" onClick={() => (s.active ? patch({ active: false }) : switchOn())} disabled={busy} className={s.active ? ghost : primary}>{s.active ? "Switch off" : "Switch on"}</button>
        </>} />
      {!meta.connected && <NotConnected />}
      {data.sequence.note && <p role="status" className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">{data.sequence.note}</p>}
      <div className="grid gap-5 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-3">
          <div className="phone-card space-y-3 p-4">
            <Field label="Name (only you see it)"><input value={s.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} className={input} /></Field>
            <Field label="Starts when"><select value={s.trigger.type} onChange={(e) => set({ trigger: { type: e.target.value as TriggerType, value: null } })} className={input}>{types.map((t) => <option key={t} value={t}>{TRIGGER_LABEL[t]}</option>)}</select></Field>
            {s.trigger.type === "lead_stage" && <Field label="Stage"><select value={s.trigger.value ?? ""} onChange={(e) => set({ trigger: { ...s.trigger, value: e.target.value } })} className={input}><option value="">Pick a stage…</option>{meta.stages.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>}
            {s.trigger.type === "contact_label" && <Field label="Label"><input list="wa-labels" value={s.trigger.value ?? ""} onChange={(e) => set({ trigger: { ...s.trigger, value: e.target.value } })} placeholder="Customer" className={input} /><datalist id="wa-labels">{meta.labels.map((l) => <option key={l} value={l} />)}</datalist></Field>}
            {s.trigger.type === "button" && <Field label="Button" hint="The words on the button, as in the template"><input list="wa-buttons" value={s.trigger.value ?? ""} onChange={(e) => set({ trigger: { ...s.trigger, value: e.target.value } })} placeholder="Interested" className={input} /><datalist id="wa-buttons">{[...new Set(tpls.flatMap((t) => t.buttons.filter((b) => b.type === "QUICK_REPLY").map((b) => b.text)))].map((l) => <option key={l} value={l} />)}</datalist></Field>}
            {s.trigger.type === "invoice_overdue" && <p className="text-xs text-muted-foreground">Stops by itself once the invoice is paid.</p>}
            {s.trigger.type === "lead_created" && <p className="text-xs text-muted-foreground">Leads you import count as new too. Switch this off before importing a list.</p>}
          </div>
          {s.steps.map((st, i) => (
            <StepCard key={st.id} step={st} i={i} steps={s.steps} others={meta.sequences.filter((x) => x.id !== id)} invoice={invoice} stats={data.steps.find((x) => x.stepId === st.id)}
              tpl={tpls.find((t) => t.name === st.template.name && t.language === st.template.language)} set={(p) => setStep(st.id, p)} alone={!!s.steps[i - 1]?.end}
              remove={s.steps.length > 1 ? () => set({ steps: s.steps.filter((x) => x.id !== st.id).map((x) => ({ ...x, buttons: x.buttons.filter((b) => b.to !== st.id) })) }) : undefined} test={() => setSheet({ kind: "test", step: st })} />
          ))}
          {s.steps.length < 20 && <button type="button" onClick={() => set({ steps: [...s.steps, newStep(2)] })} className={`${ghost} w-full`}><Plus className="w-4 h-4" /> Add a message</button>}
        </div>
        <aside className="space-y-4">
          <div className="phone-card divide-y">
            <div className="py-2"><Toggle on={s.stopOnReply} onChange={(stopOnReply) => set({ stopOnReply })} label="Stop when they reply" hint="Tapping a button you've set up doesn't stop it" /></div>
            <div className="py-2"><Toggle on={s.optedInOnly} onChange={(optedInOnly) => set({ optedInOnly })} label="Only people with a recorded opt-in" hint="People who opted out are always left out" /></div>
          </div>
          <HandoffCard from="whatsapp" value={s.handoff} choices={meta.handoffTo} onChange={(handoff) => set({ handoff })} />
          <div className="grid grid-cols-2 gap-2">
            <Metric label="Sent" value={r.sent.toLocaleString("en-IN")} /><Metric label="Read" value={pct(r.read, r.sent)} /><Metric label="Replied" value={pct(data.stats.replied, r.sent)} /><Metric label="Opted out" value={data.stats.optedOut.toLocaleString("en-IN")} />
          </div>
          {cost && <Metric label="Meta's charge" {...cost} />}
          <button type="button" onClick={() => setSheet({ kind: "add" })} disabled={!data.sequence.active} className={`${ghost} w-full`}><UserPlus className="w-4 h-4" /> Add people by hand</button>
          {!data.sequence.active && <p className="text-center text-xs text-muted-foreground">Switch it on to add people.</p>}
          <button type="button" onClick={remove} className="flex w-full items-center justify-center gap-1.5 py-2 text-sm font-semibold text-red-600"><Trash2 className="w-4 h-4" /> Delete</button>
        </aside>
      </div>
      {r.sent > 0 && <ResultCards results={data.results} how="a reply, or 7 days of reading a message" what="messages" />}
      <section className="space-y-2">
        <h2 className="text-lg font-bold">People</h2>
        <p className="text-sm text-muted-foreground">{data.counts.active.toLocaleString("en-IN")} in progress, {data.counts.done.toLocaleString("en-IN")} finished, {data.counts.stopped.toLocaleString("en-IN")} stopped early.</p>
        {data.counts.failed > 0 && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
            <span className="min-w-0 flex-1">WhatsApp refused a message to {data.counts.failed.toLocaleString("en-IN")} of them.</span>
            {data.sequence.active && <button type="button" onClick={() => act({ retry: true })} className="font-semibold underline">Try again</button>}
          </div>
        )}
        {data.people.length > 0 && (
          <ul className="phone-card divide-y">
            {data.people.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{p.name || phone(p.phone)}</span>{p.name && <span className="block truncate text-xs text-muted-foreground">{phone(p.phone)}</span>}</span>
                <span className="max-w-[55%] text-right text-xs text-muted-foreground">{p.status === "active" ? `Message ${label(p.stepId) || 1} next${p.nextAt ? `, ${fullTime(p.nextAt)}` : ""}` : p.status === "done" ? (p.passed ? "Finished, carried on by email" : "Finished") : `Stopped${p.reason ? `: ${p.reason}` : ""}`}</span>
                {data.chats && p.leadId && <Link href={`/crm/leads/${p.leadId}`} aria-label={`Open ${p.name ?? "this person"} in the CRM`} title="Open in the CRM" className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted"><MessageCircle className="w-4 h-4" /></Link>}
                {p.status === "active" && <button type="button" onClick={() => act({ stop: p.id })} aria-label={`Stop for ${p.name ?? phone(p.phone)}`} title="Stop for this person" className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted"><X className="w-4 h-4" /></button>}
              </li>
            ))}
            {data.people.length === 300 && <li className="px-4 py-2.5 text-center text-xs text-muted-foreground">Showing the first 300.</li>}
          </ul>
        )}
      </section>
      {sheet?.kind === "add" && <AddPeople onClose={() => setSheet(null)} go={async (b) => { if (await act(b)) setSheet(null); }} />}
      {sheet?.kind === "test" && <Test id={id} step={sheet.step} onClose={() => setSheet(null)} said={setMsg} />}
      <Notice msg={msg} onClose={() => setMsg(null)} />
    </Page>
  );
}

function StepCard({ step: st, i, steps, others, tpl, stats, invoice, alone, set, remove, test }: {
  step: Step; i: number; steps: Step[]; others: { id: string; name: string; active: boolean }[]; tpl?: WaTemplate; stats?: StepStats; invoice: boolean; alone: boolean;
  set: (p: Partial<Step>) => void; remove?: () => void; test: () => void;
}) {
  // The template's own buttons, and any set up earlier for a template that has since changed
  const names = [...new Set([...(tpl?.buttons ?? []).filter((b) => b.type === "QUICK_REPLY").map((b) => b.text), ...st.buttons.map((b) => b.text)])];
  const pick = (text: string, v: string) => {
    const rest = st.buttons.filter((b) => b.text !== text), [kind, to] = v.split(":");
    set({ buttons: !v ? rest : [...rest, { text, do: kind as Branch["do"], ...(to ? { to } : {}) }] });
  };
  const last = i === steps.length - 1;
  return (
    <div>
      {alone ? <p className="py-2 text-center text-xs font-semibold text-muted-foreground">Only sent when a button leads here</p> : (
        <div className="flex items-center justify-center gap-2 py-2 text-xs font-semibold text-muted-foreground">
          <Clock className="w-3.5 h-3.5" /> {i === 0 ? "Wait" : "Then wait"}
          <input aria-label={`Wait before message ${i + 1}`} inputMode="numeric" value={st.wait} onChange={(e) => set({ wait: Math.min(365, Number(e.target.value.replace(/\D/g, "")) || 0) })} className="h-8 w-12 rounded-md border bg-card text-center tabular-nums" />
          <select aria-label={`Unit for message ${i + 1}`} value={st.unit} onChange={(e) => set({ unit: e.target.value as Step["unit"] })} className="h-8 rounded-md border bg-card px-1"><option value="minutes">minutes</option><option value="hours">hours</option><option value="days">days</option></select>
          {st.wait === 0 && <span className="font-normal">(straight away)</span>}
        </div>
      )}
      <div className="phone-card space-y-3 p-4">
        <div className="flex items-center gap-2">
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-indigo-600 text-xs font-bold text-white">{i + 1}</span>
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{stats ? `${stats.sent.toLocaleString("en-IN")} sent, ${pct(stats.read, stats.sent)} read, ${pct(stats.replied, stats.sent)} replied${stats.failed ? `, ${stats.failed} not sent` : ""}` : ""}</span>
          <button type="button" onClick={test} disabled={!tplReady(st.template)} className="px-2 py-1.5 text-xs font-semibold text-indigo-600 disabled:opacity-50">Send test</button>
          {remove && <button type="button" onClick={remove} aria-label={`Remove message ${i + 1}`} className="grid size-9 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-red-600"><Trash2 className="w-4 h-4" /></button>}
        </div>
        <WaTemplateFields field={input} value={st.template} onChange={(template) => set({ template, ...(template.name !== st.template.name ? { buttons: [] } : {}) })} quick="broadcast" />
        {invoice && st.template.params.length > 0 && <p className="text-xs text-muted-foreground">For the invoice, type: {INVOICE.map(([n, v]) => `${v} (${n.toLowerCase()})`).join(", ")}.</p>}
        {names.length > 0 && (
          <div className="space-y-2 border-t pt-3">
            <p className="text-sm font-semibold">When they tap a button</p>
            {names.map((n) => {
              const b = st.buttons.find((x) => x.text === n);
              return (
                <label key={n} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="min-w-28 font-medium">“{n}”</span>
                  <select value={b ? `${b.do}${b.to ? `:${b.to}` : ""}` : ""} onChange={(e) => pick(n, e.target.value)} className={`${input} min-w-48 flex-1`}>
                    <option value="">Treat it as a reply</option>
                    {steps.map((x, j) => x.id !== st.id && <option key={x.id} value={`goto:${x.id}`}>Send message {j + 1} now{x.template.name ? ` (${x.template.name})` : ""}</option>)}
                    {others.map((x) => <option key={x.id} value={`sequence:${x.id}`}>Move to “{x.name}”{x.active ? "" : " (off)"}</option>)}
                    <option value="stop">Stop the messages</option>
                  </select>
                </label>
              );
            })}
          </div>
        )}
        {!last && <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm"><input type="checkbox" checked={st.end} onChange={(e) => set({ end: e.target.checked })} /> End here unless they tap a button</label>}
      </div>
    </div>
  );
}

function AddPeople({ onClose, go }: { onClose: () => void; go: (b: object) => Promise<void> }) {
  const [segs, setSegs] = useState<{ id: string; name: string; people: number }[]>([]);
  const [segmentId, setSeg] = useState(""), [numbers, setNumbers] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => { void api<{ segments: typeof segs }>("/api/wa/segments").then((r) => r.ok && setSegs(r.data.segments)); }, []);
  return (
    <PhoneSheet title="Add people" onClose={onClose}>
      <div className="space-y-3">
        {segs.length > 0 && <Field label="Everyone in a segment"><select value={segmentId} onChange={(e) => setSeg(e.target.value)} className={input}><option value="">No, I&apos;ll type numbers</option>{segs.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.people.toLocaleString("en-IN")})</option>)}</select></Field>}
        {!segmentId && <Field label="WhatsApp numbers" hint="One per line"><textarea value={numbers} onChange={(e) => setNumbers(e.target.value)} rows={4} className={`${input} h-auto py-2`} /></Field>}
        <p className="text-xs text-muted-foreground">They start at message 1, and Meta may charge for each message. People who opted out are left out.</p>
        <button type="button" disabled={busy || (!segmentId && !numbers.trim())} onClick={async () => { setBusy(true); await go(segmentId ? { segmentId } : { numbers }); setBusy(false); }} className={`${primary} w-full`}>Start</button>
      </div>
    </PhoneSheet>
  );
}

function Test({ id, step, onClose, said }: { id: string; step: Step; onClose: () => void; said: (m: { ok: boolean; text: string }) => void }) {
  const [to, setTo] = useState(""), [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    const r = await api(`/api/wa/sequences/${id}/test`, { method: "POST", body: JSON.stringify({ to, template: step.template }) });
    setBusy(false);
    said(r.ok ? { ok: true, text: "Test sent" } : { ok: false, text: r.data.error ?? "Couldn't send" });
    if (r.ok) onClose();
  }
  return (
    <PhoneSheet title="Send a test" onClose={onClose}>
      <div className="space-y-3">
        <Field label="WhatsApp number" hint="Your own number. The message uses your name, and its buttons do nothing."><input type="tel" value={to} onChange={(e) => setTo(e.target.value)} placeholder="98765 43210" className={input} autoFocus /></Field>
        <button type="button" onClick={go} disabled={!to || busy} className={`${primary} w-full`}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Send test</button>
      </div>
    </PhoneSheet>
  );
}
